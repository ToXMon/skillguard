'use client'

import { useEffect, useRef, useState, type DragEvent } from 'react'
import type { Finding, Report, SkillFile, Verdict } from '@skillguard/core'
import { toSarif } from '@skillguard/core/sarif'
import { MAX_FILE_BYTES } from '@skillguard/core/limits'
import { droppedFiles, readPicked, type ReadPickedResult } from '../lib/local-files'
import { readReportLink, reportLink } from '../lib/permalink'
import { fetchPublicKey, verifyAttestationBrowser } from '../lib/verify-attestation'
import { sourceFrom } from '../lib/source'

type Entry = { path: string; findings: Finding[] }
type Event =
  | { type: 'status'; message: string }
  | { type: 'error'; message: string }
  | { type: 'skills'; skills: string[] }
  | { type: 'file'; skill: string; path: string; findings: Finding[] }
  | { type: 'unavailable'; skill: string; message: string }
  | { type: 'report'; skill: string; report: Report }
  | { type: 'done' }
const local = 'Local files'
const tick = () => new Promise<void>(resolve => setTimeout(resolve, 0))
const skillPath = /(^|\/)SKILL\.md$/i

export default function Home() {
  const [value, setValue] = useState('')
  const [entries, setEntries] = useState<Record<string, Entry[]>>({})
  const [reports, setReports] = useState<Record<string, Report>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [skills, setSkills] = useState<string[]>([])
  const [selected, setSelected] = useState(local)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [drag, setDrag] = useState(false)
  const [copy, setCopy] = useState('')
  const [shared, setShared] = useState(false)
  const [attestationVerified, setAttestationVerified] = useState(false)
  const [attestationMeta, setAttestationMeta] = useState<{ keyId?: string; ephemeral?: boolean }>({})
  const input = useRef<HTMLTextAreaElement>(null)
  const filePicker = useRef<HTMLInputElement>(null)
  const folderPicker = useRef<HTMLInputElement>(null)
  const request = useRef<AbortController | null>(null)
  const sequence = useRef(0)
  const depth = useRef(0)
  const report = reports[selected]
  const log = entries[selected] ?? []
  const git = sourceFrom(value)

  useEffect(() => {
    folderPicker.current?.setAttribute('webkitdirectory', '')
    async function loadLink() {
      if (!location.hash.startsWith('#report/')) return
      const decoded = readReportLink(location.hash)
      if (!decoded) { setError('This report link is incomplete or invalid. You can start a new scan below.'); return }
      setReports({ 'Shared report': decoded })
      setSelected('Shared report')
      setShared(true)
      setAttestationVerified(false)
      setAttestationMeta({})
      if (decoded.attestation) {
        const key = await fetchPublicKey()
        if (key) {
          const result = await verifyAttestationBrowser(decoded, key)
          if (result.ok) {
            setAttestationVerified(true)
            setAttestationMeta({ keyId: result.keyId, ephemeral: key.ephemeral })
          }
        }
      }
    }
    void loadLink()
    window.addEventListener('hashchange', () => { void loadLink() })
    if (!location.hash && matchMedia('(pointer: fine)').matches) input.current?.focus({ preventScroll: true })
    return () => { window.removeEventListener('hashchange', loadLink); request.current?.abort(); sequence.current++ }
  }, [])

  function begin(message: string) {
    request.current?.abort()
    request.current = null
    const id = ++sequence.current
    setEntries({}); setReports({}); setErrors({}); setSkills([]); setSelected(local)
    setStatus(message); setError(''); setCopy(''); setBusy(true); setShared(false); setAttestationVerified(false); setAttestationMeta({})
    if (location.hash) history.replaceState(null, '', location.pathname + location.search)
    return id
  }
  function record(skill: string, entry: Entry) {
    setEntries(previous => ({ ...previous, [skill]: [...(previous[skill] ?? []), entry] }))
  }
  async function runLocal(produce: () => Promise<ReadPickedResult>) {
    const id = begin('Reading local input')
    try {
      const [{ checkVersions, makeReport, scanFile }, produced] = await Promise.all([
        import('@skillguard/core'), produce(),
      ])
      const { files, notes, skippedFiles, skippedReasons, truncated } = produced
      const manifests = files.filter(file => skillPath.test(file.path))
      const findings: Finding[] = []
      const ordered = [...manifests, ...files.filter(file => !skillPath.test(file.path))]
      for (const [index, file] of ordered.entries()) {
        if (id !== sequence.current) return
        const scope = manifests.filter(item => file.path.startsWith(item.path.slice(0, item.path.lastIndexOf('/') + 1)))
          .sort((a, b) => b.path.length - a.path.length)[0]
        const matches = scanFile(file, scope)
        findings.push(...matches)
        record(local, { path: file.path, findings: matches })
        if (index % 8 === 0) await tick()
      }
      findings.push(...checkVersions(files))
      const result = await makeReport(files, findings, notes, { skippedFiles, skippedReasons, truncated })
      if (id === sequence.current) setReports({ [local]: result })
    } catch (reason) {
      if (id === sequence.current) setError(reason instanceof Error ? reason.message : 'Could not read these files.')
    } finally {
      if (id === sequence.current) setBusy(false)
    }
  }
  function scanText(text: string) {
    if (!text.trim()) return
    if (sourceFrom(text)) { void runGit(text); return }
    if (/^(?:https?:\/\/|www\.)\S+$/i.test(text.trim())) {
      setError('Only public GitHub links can be fetched. Paste the skill text or choose its files.')
      return
    }
    void runLocal(async () => {
      if (new TextEncoder().encode(text).length > MAX_FILE_BYTES) throw new Error('Pasted text exceeds 256 KB. Choose smaller files to scan.')
      return { files: [{ path: 'SKILL.md', text }], notes: [], skippedFiles: 0, skippedReasons: [], truncated: false }
    })
  }
  async function runGit(text: string) {
    const id = begin('Connecting to GitHub')
    const abort = new AbortController()
    request.current = abort
    try {
      const response = await fetch('/api/scan?source=' + encodeURIComponent(text.trim()), { signal: abort.signal })
      if (!response.ok) throw new Error((await response.json()).error)
      if (!response.body) throw new Error('GitHub scan returned no data.')
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let sawDone = false
      while (true) {
        const { value: chunk, done } = await reader.read()
        if (done || id !== sequence.current) break
        buffer += decoder.decode(chunk, { stream: true })
        const rows = buffer.split('\n')
        buffer = rows.pop() ?? ''
        for (const row of rows) {
          if (!row) continue
          const event = JSON.parse(row) as Event
          if (event.type === 'error') throw new Error(event.message)
          if (event.type === 'done') { sawDone = true; continue }
          if (event.type === 'status') setStatus(event.message)
          if (event.type === 'skills') { setSkills(event.skills); setSelected(event.skills[0]) }
          if (event.type === 'file') record(event.skill, event)
          if (event.type === 'unavailable') setErrors(previous => ({ ...previous, [event.skill]: event.message }))
          if (event.type === 'report') setReports(previous => ({ ...previous, [event.skill]: event.report }))
        }
      }
      if (buffer.trim() && id === sequence.current) {
        const event = JSON.parse(buffer) as Event
        if (event.type === 'error') throw new Error(event.message)
        if (event.type === 'done') sawDone = true
      }
      if (id === sequence.current && !sawDone) {
        throw new Error('GitHub scan stream ended unexpectedly before finishing. Try again or drop the files here.')
      }
    } catch (reason) {
      if (id === sequence.current) setError(reason instanceof Error ? reason.message : 'Could not scan that GitHub link.')
    } finally {
      if (id === sequence.current) setBusy(false)
    }
  }
  function drop(event: DragEvent) {
    event.preventDefault()
    depth.current = 0
    setDrag(false)
    if (!event.dataTransfer.files.length && ![...event.dataTransfer.items].some(item => item.kind === 'file')) return
    const droppedPromise = droppedFiles(event.dataTransfer)
    void runLocal(async () => {
      const { picked, dropped, reasons } = await droppedPromise
      return readPicked(picked, dropped, reasons)
    })
  }
  async function share(result: Report) {
    try {
      const link = reportLink(result)
      await navigator.clipboard.writeText(link)
      setCopy('Report link copied.')
    } catch {
      setCopy('Copy the report link below.')
    }
  }
  return <div className="shell"
    onDragOver={event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault() }}
    onDragEnter={event => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); depth.current++; setDrag(true) } }}
    onDragLeave={() => { depth.current = Math.max(0, depth.current - 1); if (!depth.current) setDrag(false) }}
    onDrop={drop}>
    <header className="masthead"><a className="brand" href="/" aria-label="SkillGuard home"><span aria-hidden="true" className="brand-mark">⌘</span>SkillGuard</a><span className="mast-note">Static skill scanner</span></header>
    <main id="content">
      {shared && report && <ReportCard report={report} imported verified={attestationVerified} attestationMeta={attestationMeta} share={share} copy={copy} />}
      <section className="hero" aria-labelledby="hero-title">
        <h1 id="hero-title">Scan an agent skill<span>.</span></h1>
        <p className="intro">Static pre-install check for third-party agent skills. Inspects files against deterministic rules and cites every match.</p>
        <div className="input-card">
          <label htmlFor="scan-input" className="input-label"><span aria-hidden="true">›_</span> Scan input</label>
          <textarea id="scan-input" ref={input} value={value} spellCheck={false}
            placeholder="Paste skill text or a GitHub link…"
            onChange={event => setValue(event.target.value)}
            onPaste={event => {
              const text = event.clipboardData.getData('text')
              if (text.trim()) { event.preventDefault(); setValue(text); scanText(text) }
            }}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing && (event.ctrlKey || event.metaKey || git)) {
                event.preventDefault(); scanText(value)
              }
            }} />
          <div className="input-actions">
            <div className="pick-actions">
              <button type="button" onClick={() => filePicker.current?.click()}>Choose files</button>
              <button type="button" onClick={() => folderPicker.current?.click()}>Choose folder</button>
            </div>
            {value.trim() ? <button type="button" className="scan-action" onClick={() => scanText(value)}>{git ? 'Fetch GitHub skill' : 'Scan text'} <span aria-hidden="true">↗</span></button>
              : <span className="drop-note">Drop files, folders, or ZIPs anywhere</span>}
          </div>
          <input hidden type="file" multiple ref={filePicker} onChange={event => {
            const picked = [...(event.target.files ?? [])].map(file => ({ file, path: file.name }))
            event.target.value = ''
            if (picked.length) void runLocal(() => readPicked(picked))
          }} />
          <input hidden type="file" multiple ref={folderPicker} onChange={event => {
            const picked = [...(event.target.files ?? [])].map(file => ({ file, path: file.webkitRelativePath || file.name }))
            event.target.value = ''
            if (picked.length) void runLocal(() => readPicked(picked))
          }} />
        </div>
        <div className="scan-meta"><span><i aria-hidden="true" /> Paste and file scans stay on this device</span><span>15 deterministic rules · SARIF · Ed25519 attestations</span></div>
      </section>
      {(busy || log.length > 0 || error || skills.length > 0 || (!shared && report)) && <section className="results" aria-label="Scan results">
        {skills.length > 1 && <div className="skill-list" role="group" aria-label="Skills found">
          {skills.map(skill => <button key={skill} aria-pressed={selected === skill} onClick={() => { setSelected(skill); setCopy('') }}>{skill}</button>)}
        </div>}
        {(error || errors[selected]) && <div className="scan-error" role="alert"><p>{error || errors[selected]}</p><button onClick={() => filePicker.current?.click()}>Choose local files</button></div>}
        {report && !shared && <ReportCard report={report} imported={false} verified={false} attestationMeta={{}} share={share} copy={copy} />}
        {(busy || log.length > 0) && <details className="log" open={busy || !report}>
          <summary>Scan log {log.length > 0 && <span>{log.length} files</span>}</summary>
          <div className="log-lines" role="log" aria-label="Live scan">
            {busy && <div className="log-row"><span>›</span>{status}</div>}
            {log.map(({ path, findings }, index) => <div key={path + index}>
              <div className="log-row"><span>{findings.length ? String(findings.length).padStart(2, '0') : '✓'}</span><span>{path}</span></div>
              {findings.map((finding, matchIndex) => <div className="log-evidence" key={matchIndex}>
                <span>{finding.id}{finding.line ? ':' + finding.line : ''}</span> {finding.evidence}
              </div>)}
            </div>)}
          </div>
        </details>}
      </section>}
    </main>
    <footer><span>SkillGuard</span><span>Static rule-based scan · Review findings before installing</span></footer>
    {drag && <div className="drop-overlay" aria-hidden="true"><strong>Drop to scan</strong><span>Files stay on this device</span></div>}
  </div>
}

const verdictLabels: Record<Verdict, string> = {
  NO_FINDINGS: 'NO FINDINGS',
  INCOMPLETE: 'INCOMPLETE',
  CAUTION: 'CAUTION',
  AVOID: 'AVOID',
}

function ReportCard({ report, imported, verified = false, attestationMeta = {}, share, copy }: {
  report: Report; imported: boolean; verified?: boolean; attestationMeta?: { keyId?: string; ephemeral?: boolean }; share: (report: Report) => void; copy: string
}) {
  const skipped = report.completeness.skippedFiles
  const activeFindings = report.findings.filter(finding => !finding.suppressed)
  const descriptions: Record<Verdict, string> = {
    NO_FINDINGS: `No rules fired in the ${report.files} scanned files. This is a static check, not a guarantee of safety—review permissions and run untrusted skills in a sandbox.`,
    INCOMPLETE: `${skipped > 0 ? skipped : 'Some'} files were skipped due to scan limits or unsupported formats. Unscanned files were not checked.`,
    CAUTION: 'Review the warnings before installing.',
    AVOID: 'Resolve the flagged behavior before installing.',
  }
  const clearanceClass = imported && !verified
    ? 'clearance clearance-imported'
    : `clearance verdict-${report.verdict.toLowerCase()}`
  const caps = report.capabilities
    ? Object.entries(report.capabilities).filter(([, value]) => value.present).map(([key]) => key)
    : []

  function download(kind: 'json' | 'sarif') {
    const payload = kind === 'sarif' ? toSarif(report) : report
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = kind === 'sarif' ? 'skillguard-report.sarif.json' : 'skillguard-report.json'
    anchor.click()
    URL.revokeObjectURL(url)
  }

  return <div className="report">
    {imported && verified && (
      <div className="verified-banner" role="status">
        <strong>Verified Server Attestation</strong>
        Ed25519 signature matched this instance public key
        {attestationMeta.keyId ? <> (<code>{attestationMeta.keyId}</code>)</> : null}
        {report.provenance?.commitSha ? <> · commit <code>{report.provenance.commitSha.slice(0, 7)}</code></> : null}
        {attestationMeta.ephemeral ? <> · ephemeral signing key</> : null}.
      </div>
    )}
    {imported && !verified && (
      <div className="imported-banner" role="alert">
        <strong>Imported report link — unverified.</strong>
        Generated elsewhere and not re-checked by this browser, or the Ed25519 attestation did not verify against this instance. Re-scan the source to verify.
      </div>
    )}
    <div className={clearanceClass}>
      <div className="report-label">{imported && !verified ? 'Imported scan verdict (unverified)' : imported ? 'Imported scan verdict (attested)' : 'Scan verdict'}</div>
      <div className="verdict-line">
        <h2>{verdictLabels[report.verdict]}</h2>
        <span>{report.files} scanned{skipped > 0 ? ` · ${skipped} skipped` : ''} · {activeFindings.length} findings</span>
      </div>
      <p>{descriptions[report.verdict]}</p>
      {report.completeness.status === 'partial' && report.verdict !== 'INCOMPLETE' && (
        <div className="partial-warning" role="status">
          Incomplete scan: {skipped > 0 ? `${skipped} files were skipped` : 'some files were omitted'} due to scan limits or unsupported formats. Unscanned files were not checked.
        </div>
      )}
      {caps.length > 0 && (
        <div className="capability-strip" aria-label="Capability manifest">
          {caps.map(cap => <span key={cap} className="capability-chip">{cap}</span>)}
        </div>
      )}
      <div className="hash">
        SHA-256 <code>{report.hash}</code>
        {report.provenance?.commitSha && <> · commit <code>{report.provenance.commitSha.slice(0, 7)}</code></>}
        {imported && !verified && <span className="hash-note">Identifies scanned inputs only; does not cryptographically sign this report.</span>}
      </div>
      <div className="share-row">
        <button onClick={() => share(report)}>Copy report link <span aria-hidden="true">↗</span></button>
        <button type="button" onClick={() => download('json')}>Download JSON</button>
        <button type="button" onClick={() => download('sarif')}>Download SARIF</button>
        <span>Shared links verify only when the embedded Ed25519 attestation matches this instance.</span>
      </div>
      <span className="copy-status" role="status">{copy}</span>
      {copy.startsWith('Copy the') && <input readOnly aria-label="Report link" value={reportLink(report)} onFocus={event => event.target.select()} />}
    </div>
    {report.notes.length > 0 && <ul className="report-notes">{report.notes.map(note => <li key={note}>{note}</li>)}</ul>}
    {(['FAIL', 'WARN'] as const).map(severity => {
      const findings = activeFindings.filter(finding => finding.severity === severity)
      return findings.length > 0 && <section className="findings" key={severity}>
        <h3>{severity === 'FAIL' ? 'Failures' : 'Warnings'} <span>{findings.length}</span></h3>
        {findings.map((finding, index) => <article className="finding" key={finding.id + finding.path + index}>
          <div className="finding-title"><code>{finding.id}</code><h4>{finding.title}</h4></div>
          <div className="finding-path">{finding.path}{finding.line ? ':' + finding.line : ''}</div>
          <pre><mark>{finding.evidence}</mark></pre>
          <p>{finding.why}</p><p className="check">{finding.check}</p>
        </article>)}
      </section>
    })}
  </div>
}
