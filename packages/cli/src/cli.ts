#!/usr/bin/env node
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import {
  applyBaseline, checkOsvVulnerabilities, checkVersions, createBaseline,
  makeReport, parseBaseline, scanFile, toSarif, type Finding, type Report, type SkillFile,
} from '@skillguard/core'
import { MAX_FILE_BYTES, MAX_FILES, MAX_TOTAL_BYTES } from '@skillguard/core/limits'

type Format = 'text' | 'json' | 'sarif'
type FailOn = 'avoid' | 'caution' | 'incomplete'

function usage(): never {
  console.error(`skillguard scan <dir-or-file-or-github-url> [options]

Options:
  --format text|json|sarif   Output format (default: text)
  --baseline <file>          Suppress findings listed in baseline
  --write-baseline <file>    Write a baseline from this scan
  --osv                      Enable live OSV.dev CVE check
  --fail-on avoid|caution|incomplete   CI exit threshold (default: avoid)
`)
  process.exit(2)
}

function parseArgs(argv: string[]) {
  const args = [...argv]
  if (args[0] === 'scan') args.shift()
  let target = ''
  let format: Format = 'text'
  let baselinePath: string | undefined
  let writeBaseline: string | undefined
  let osv = false
  let failOn: FailOn = 'avoid'
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--format') { format = args[++i] as Format; continue }
    if (arg === '--baseline') { baselinePath = args[++i]; continue }
    if (arg === '--write-baseline') { writeBaseline = args[++i]; continue }
    if (arg === '--osv') { osv = true; continue }
    if (arg === '--fail-on') { failOn = args[++i] as FailOn; continue }
    if (arg.startsWith('-')) usage()
    if (!target) target = arg
    else usage()
  }
  if (!target) usage()
  if (!['text', 'json', 'sarif'].includes(format)) usage()
  if (!['avoid', 'caution', 'incomplete'].includes(failOn)) usage()
  return { target, format, baselinePath, writeBaseline, osv, failOn }
}

function collectLocal(target: string): { files: SkillFile[]; notes: string[]; skippedFiles: number; skippedReasons: string[]; truncated: boolean } {
  const root = resolve(target)
  const files: SkillFile[] = []
  const skippedReasons: string[] = []
  let skippedFiles = 0
  let truncated = false
  let total = 0
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (name === 'node_modules' || name === '.git' || name === '.next' || name === 'dist') continue
      const full = join(dir, name)
      const st = statSync(full)
      if (st.isDirectory()) { walk(full); continue }
      if (files.length >= MAX_FILES) { truncated = true; skippedFiles++; continue }
      if (st.size > MAX_FILE_BYTES) { skippedFiles++; skippedReasons.push(relative(root, full) + ' exceeds file size limit'); continue }
      if (total + st.size > MAX_TOTAL_BYTES) { truncated = true; skippedFiles++; continue }
      const buf = readFileSync(full)
      const binary = buf.includes(0)
      const text = binary ? '' : buf.toString('utf8')
      total += buf.length
      files.push({ path: relative(root, full) || name, text, binary })
    }
  }
  const st = statSync(root)
  if (st.isDirectory()) walk(root)
  else {
    const buf = readFileSync(root)
    const binary = buf.includes(0)
    files.push({ path: root.split(/[\\/]/).pop() || 'file', text: binary ? '' : buf.toString('utf8'), binary })
  }
  return { files, notes: [], skippedFiles, skippedReasons: [...new Set(skippedReasons)], truncated }
}

async function scanGithub(url: string, osv: boolean): Promise<Report> {
  const endpoint = process.env.SKILLGUARD_API_URL || 'http://127.0.0.1:3000'
  const response = await fetch(endpoint.replace(/\/$/, '') + '/api/v1/scan?url=' + encodeURIComponent(url) + (osv ? '&osv=1' : '') + '&format=json')
  if (!response.ok) throw new Error('Remote scan failed: HTTP ' + response.status + ' ' + await response.text())
  const body = await response.json() as { report?: Report } & Report
  return (body.report ?? body) as Report
}

function exitCode(report: Report, failOn: FailOn): number {
  if (failOn === 'incomplete' && (report.verdict === 'INCOMPLETE' || report.verdict === 'CAUTION' || report.verdict === 'AVOID')) return 1
  if (failOn === 'caution' && (report.verdict === 'CAUTION' || report.verdict === 'AVOID')) return 1
  if (failOn === 'avoid' && report.verdict === 'AVOID') return 1
  return 0
}

function printText(report: Report) {
  console.log('Verdict: ' + report.verdict)
  console.log('Engine:  ' + report.engineVersion)
  console.log('Hash:    ' + report.hash)
  console.log('Files:   ' + report.files + ' (completeness: ' + report.completeness.status + ')')
  if (report.suppressedCount) console.log('Suppressed: ' + report.suppressedCount)
  if (report.capabilities) {
    const present = Object.entries(report.capabilities).filter(([, v]) => v.present).map(([k]) => k)
    console.log('Capabilities: ' + (present.length ? present.join(', ') : 'none'))
  }
  for (const note of report.notes) console.log('Note: ' + note)
  const active = report.findings.filter(f => !f.suppressed)
  for (const finding of active) {
    console.log('')
    console.log('[' + finding.severity + '] ' + finding.id + ' ' + finding.title)
    console.log('  at ' + finding.path + (finding.line ? ':' + finding.line : ''))
    console.log('  ' + finding.evidence)
    console.log('  ' + finding.why)
  }
  if (!active.length) console.log('\nNo active findings.')
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  let report: Report
  if (/^https?:\/\/(?:www\.)?github\.com\//i.test(opts.target)) {
    report = await scanGithub(opts.target, opts.osv)
  } else {
    const local = collectLocal(opts.target)
    const findings: Finding[] = []
    for (const file of local.files) findings.push(...scanFile(file))
    findings.push(...checkVersions(local.files))
    const notes = [...local.notes]
    const skippedReasons = [...local.skippedReasons]
    if (opts.osv) {
      const osv = await checkOsvVulnerabilities(local.files)
      findings.push(...osv.findings)
      if (osv.note) notes.push(osv.note)
      if (osv.incompleteReason && !skippedReasons.includes(osv.incompleteReason)) {
        skippedReasons.push(osv.incompleteReason)
      }
    }
    report = await makeReport(local.files, findings, notes, {
      skippedFiles: local.skippedFiles,
      skippedReasons,
      truncated: local.truncated,
      provenance: { source: 'file:' + resolve(opts.target) },
    })
  }
  if (opts.baselinePath) {
    report = await applyBaseline(report, parseBaseline(readFileSync(opts.baselinePath, 'utf8')))
  }
  if (opts.writeBaseline) {
    writeFileSync(opts.writeBaseline, JSON.stringify(await createBaseline(report), null, 2) + '\n')
  }
  if (opts.format === 'json') console.log(JSON.stringify(report, null, 2))
  else if (opts.format === 'sarif') console.log(JSON.stringify(toSarif(report), null, 2))
  else printText(report)
  process.exit(exitCode(report, opts.failOn))
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(2)
})
