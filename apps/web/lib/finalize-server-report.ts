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
  osvFetchImpl?: typeof fetch
}

export async function finalizeServerReport(
  files: SkillFile[],
  findings: Finding[],
  notes: string[],
  options: FinalizeOptions = {},
): Promise<Report> {
  const nextFindings = [...findings]
  const nextNotes = [...notes]
  const nextSkippedReasons = [...(options.skippedReasons ?? [])]
  if (options.osv) {
    const osv = await checkOsvVulnerabilities(files, { fetchImpl: options.osvFetchImpl })
    nextFindings.push(...osv.findings)
    if (osv.note) nextNotes.push(osv.note)
    if (osv.incompleteReason && !nextSkippedReasons.includes(osv.incompleteReason)) {
      nextSkippedReasons.push(osv.incompleteReason)
    }
  }
  let report = await makeReport(files, nextFindings, nextNotes, {
    ...options,
    skippedReasons: nextSkippedReasons,
  })
  if (options.tier === 'deep') {
    const triage = await runDeepTriage(files, report)
    report = mergeFailClosed(report, triage)
  }
  if (options.sign !== false) report = signReport(report)
  return report
}
