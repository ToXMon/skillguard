import { gzipSync, Gunzip } from 'fflate'
import type { Report } from '@skillguard/core'

export function reportLink(report: Report) {
  const data = gzipSync(new TextEncoder().encode(JSON.stringify(report)))
  let raw = ''
  for (const byte of data) raw += String.fromCharCode(byte)
  return `${location.origin}/#report/${report.hash}/${btoa(raw).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')}`
}
export function readReportLink(fragment: string): Report | undefined {
  const match = /^#report\/([a-f0-9]{64})\/([\w-]+)$/.exec(fragment)
  if (!match || match[2].length > 1_500_000) return
  try {
    const raw = atob(match[2].replaceAll('-', '+').replaceAll('_', '/'))
    const decoder = new TextDecoder()
    let text = ''
    let size = 0
    const unzip = new Gunzip((chunk, final) => {
      size += chunk.length
      if (size > 5_000_000) throw new Error('Report too large')
      text += decoder.decode(chunk, { stream: !final })
    })
    for (let offset = 0; offset < raw.length; offset += 256) {
      unzip.push(Uint8Array.from(raw.slice(offset, offset + 256), char => char.charCodeAt(0)), offset + 256 >= raw.length)
    }
    const report: Report = JSON.parse(text)
    if (report.version !== 1 || report.hash !== match[1] ||
       !['BENIGN', 'CAUTION', 'AVOID'].includes(report.verdict) || !Number.isInteger(report.files) ||
       !Array.isArray(report.notes) || !report.notes.every(note => typeof note === 'string') ||
       !Array.isArray(report.findings) || !report.findings.every(finding =>
         ['id', 'title', 'path', 'evidence', 'why', 'check'].every(key => typeof finding[key as keyof typeof finding] === 'string') &&
         ['WARN', 'FAIL'].includes(finding.severity) && (finding.line === undefined || Number.isInteger(finding.line)))) return
    if (report.verdict !== (report.findings.some(item => item.severity === 'FAIL') ? 'AVOID' : report.findings.length ? 'CAUTION' : 'BENIGN')) return
    return report
  } catch { return undefined }
}
