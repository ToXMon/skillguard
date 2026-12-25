import type { BaselineFile, Finding, Report, Verdict } from './types'

function normalizeEvidence(evidence: string): string {
  return evidence.replace(/\s+/g, ' ').trim().slice(0, 280)
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function findingFingerprint(finding: Pick<Finding, 'id' | 'path' | 'evidence'>): Promise<string> {
  return sha256Hex(finding.id + '\0' + finding.path + '\0' + normalizeEvidence(finding.evidence))
}

export async function withFingerprints(findings: Finding[]): Promise<Finding[]> {
  return Promise.all(findings.map(async finding => ({
    ...finding,
    fingerprint: finding.fingerprint ?? await findingFingerprint(finding),
  })))
}

export async function applyBaseline(report: Report, baseline: BaselineFile | undefined): Promise<Report> {
  if (!baseline?.fingerprints?.length) {
    return {
      ...report,
      findings: await withFingerprints(report.findings),
      baselineApplied: false,
      suppressedCount: 0,
    }
  }
  const blocked = new Set(baseline.fingerprints)
  const stamped = (await withFingerprints(report.findings)).map(finding => {
    const fingerprint = finding.fingerprint!
    if (!blocked.has(fingerprint)) return finding
    return { ...finding, suppressed: true }
  })
  const active = stamped.filter(finding => !finding.suppressed)
  const verdict: Verdict =
    active.some(finding => finding.severity === 'FAIL') ? 'AVOID' :
    active.length ? 'CAUTION' :
    report.completeness.status === 'partial' ? 'INCOMPLETE' : 'NO_FINDINGS'
  return {
    ...report,
    findings: stamped.sort((a, b) =>
      a.path < b.path ? -1 : a.path > b.path ? 1 :
      ((a.line ?? 0) - (b.line ?? 0)) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : a.evidence < b.evidence ? -1 : a.evidence > b.evidence ? 1 : 0)
    ),
    verdict,
    baselineApplied: true,
    suppressedCount: stamped.length - active.length,
  }
}

export async function createBaseline(report: Report): Promise<BaselineFile> {
  const stamped = await withFingerprints(report.findings.filter(finding => !finding.suppressed))
  return {
    version: 1,
    engineVersion: report.engineVersion,
    createdAt: new Date().toISOString(),
    fingerprints: [...new Set(stamped.map(finding => finding.fingerprint!).filter(Boolean))].sort(),
  }
}

export function parseBaseline(raw: string): BaselineFile {
  const parsed = JSON.parse(raw) as BaselineFile
  if (parsed.version !== 1 || !Array.isArray(parsed.fingerprints) || !parsed.fingerprints.every(item => typeof item === 'string')) {
    throw new Error('Invalid .skillguard-baseline.json')
  }
  return parsed
}
