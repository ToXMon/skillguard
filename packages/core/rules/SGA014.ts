import type { Finding } from '../types'

/** Package-level correlator: credential/env reads + outbound network, or download + execute across files. */
export function correlateCrossFile(findings: Finding[]): Finding[] {
  const active = findings.filter(f => !f.suppressed)
  const secretHits = active.filter(f => f.id === 'SGA005')
  const networkHits = active.filter(f => f.id === 'SGA004' || f.id === 'SGA006')
  const shellHits = active.filter(f => f.id === 'SGA001' || f.id === 'SGA002' || f.id === 'SGA003' || f.id === 'SGA008')
  const downloadish = active.filter(f =>
    (f.id === 'SGA006' || f.id === 'SGA004') &&
    /curl|wget|fetch|requests\.|urllib|http\.get|download/i.test(f.evidence + ' ' + f.why)
  )
  const out: Finding[] = []
  const seen = new Set<string>()

  const emit = (source: Finding, sink: Finding, why: string) => {
    if (source.path === sink.path) return // same-file already covered by per-file rules
    const key = source.path + '->' + sink.path + ':' + source.id + '+' + sink.id
    if (seen.has(key)) return
    seen.add(key)
    out.push({
      id: 'SGA014',
      title: 'Cross-file / multi-stage exfiltration or staged execution',
      severity: 'FAIL',
      path: sink.path,
      line: sink.line,
      evidence: source.path + (source.line ? ':' + source.line : '') + ' + ' + sink.path + (sink.line ? ':' + sink.line : ''),
      why,
      check: 'Review both files together. Credential reads plus outbound calls, or download-then-execute across files, are high-risk staged behaviors.',
    })
  }

  for (const secret of secretHits) {
    for (const net of networkHits) emit(secret, net,
      'This skill reads sensitive credentials/env in one file and performs outbound network activity in another — a classic multi-stage exfiltration pattern.')
  }
  for (const dl of downloadish) {
    for (const sh of shellHits) emit(dl, sh,
      'This skill downloads or fetches remote content in one file and executes shell/encoded payloads in another — staged remote execution.')
  }
  return out.slice(0, 20)
}

// Placeholder default for rules array consumers that expect a Rule module shape.
import type { Rule } from '../types'
const rule: Rule = {
  id: 'SGA014', title: 'Cross-file / multi-stage exfiltration or staged execution', severity: 'FAIL',
  appliesTo: () => false,
  run: () => [],
  explain: () => 'Correlated multi-file credential + network or download + execute pattern.',
  check: 'Review correlated source and sink files together.',
}
export default rule
