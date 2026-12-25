import {
  checkOsvVulnerabilities, makeReport, type Finding, type MakeReportOptions,
  type Report, type SkillFile,
} from '@skillguard/core'
import { signReport } from '@skillguard/core/attestation'
import { runDeepTriage, mergeFailClosed } from './deep-triage'

export type FinalizeOptions = MakeReportOptions & {
  osv?: boolean
  tier?: 'static' | 'deep'
  sign?: boolean
}

export async function finalizeServerReport(
  files: SkillFile[],
  findings: Finding[],
  notes: string[],
  options: FinalizeOptions = {},
): Promise<Report> {
  const nextFindings = [...findings]
  const nextNotes = [...notes]
  if (options.osv) {
    const osv = await checkOsvVulnerabilities(files)
    nextFindings.push(...osv.findings)
    if (osv.note) nextNotes.push(osv.note)
  }
  let report = await makeReport(files, nextFindings, nextNotes, options)
  if (options.tier === 'deep') {
    const triage = await runDeepTriage(files, report)
    report = mergeFailClosed(report, triage)
  }
  if (options.sign !== false) report = signReport(report)
  return report
}
