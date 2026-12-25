import { Gunzip, gzipSync } from 'fflate'
import type { Report, Verdict } from '@skillguard/core'

const secretValue = /\b(?:sk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{16,})\b/g

export function redactForShare(report: Report): Report {
  return {
    ...report,
    findings: report.findings.map(finding => ({
      ...finding,
      evidence: finding.evidence.replace(secretValue, '[REDACTED_SECRET]'),
    })),
  }
}

export function reportLink(report: Report, origin = typeof location !== 'undefined' ? location.origin : ''): string {
  const safe = redactForShare(report)
  const packed = gzipSync(new TextEncoder().encode(JSON.stringify(safe)), { mtime: 0 })
  let rawBytes = ''
  for (let offset = 0; offset < packed.length; offset += 8192) {
    rawBytes += String.fromCharCode(...packed.subarray(offset, offset + 8192))
  }
  return origin + '/#report/' + safe.hash + '/' + btoa(rawBytes).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

const VALID_VERDICTS: Verdict[] = ['NO_FINDINGS', 'INCOMPLETE', 'CAUTION', 'AVOID']

export function readReportLink(fragment: string): Report | undefined {
  const match = /^#report\/([a-f0-9]{64})\/([\w-]+)$/.exec(fragment)
  if (!match || match[2].length > 1_500_000) return
  try {
    const rawBytes = atob(match[2].replaceAll('-', '+').replaceAll('_', '/'))
    const decoder = new TextDecoder()
    let text = ''
    let size = 0
    const unzip = new Gunzip((chunk, final) => {
      size += chunk.length
      if (size > 5_000_000) throw new Error('Report too large')
      text += decoder.decode(chunk, { stream: !final })
    })
    for (let offset = 0; offset < rawBytes.length; offset += 256) {
      unzip.push(Uint8Array.from(rawBytes.slice(offset, offset + 256), char => char.charCodeAt(0)), offset + 256 >= rawBytes.length)
    }
    const report: Report = JSON.parse(text)
    if (
      report.version !== 2 ||
      typeof report.engineVersion !== 'string' ||
      report.hash !== match[1] ||
      !VALID_VERDICTS.includes(report.verdict) ||
      !Number.isInteger(report.files) ||
      !report.completeness ||
      !['complete', 'partial'].includes(report.completeness.status) ||
      !Number.isInteger(report.completeness.scannedFiles) ||
      !Number.isInteger(report.completeness.skippedFiles) ||
      typeof report.completeness.truncated !== 'boolean' ||
      !Array.isArray(report.completeness.skippedReasons) ||
      !report.completeness.skippedReasons.every(reason => typeof reason === 'string') ||
      !Array.isArray(report.notes) ||
      !report.notes.every(note => typeof note === 'string') ||
      !Array.isArray(report.findings) ||
      !report.findings.every(finding =>
        ['id', 'title', 'path', 'evidence', 'why', 'check'].every(key => typeof finding[key as keyof typeof finding] === 'string') &&
        ['WARN', 'FAIL'].includes(finding.severity) &&
        (finding.line === undefined || Number.isInteger(finding.line)))
    ) return
    const active = report.findings.filter(item => !item.suppressed)
    const expectedVerdict: Verdict =
      active.some(item => item.severity === 'FAIL') ? 'AVOID' :
      active.length ? 'CAUTION' :
      report.completeness.status === 'partial' ? 'INCOMPLETE' : 'NO_FINDINGS'
    if (report.verdict !== expectedVerdict) return
    return report
  } catch { return undefined }
}
