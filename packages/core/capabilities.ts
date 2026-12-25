import type { CapabilityEntry, CapabilityFlag, CapabilityManifest, Finding } from './types'

const RULE_CAPS: Record<string, CapabilityFlag[]> = {
  SGA001: ['shell'],
  SGA002: ['shell'],
  SGA003: ['shell'],
  SGA004: ['network'],
  SGA005: ['secrets'],
  SGA006: ['network'],
  SGA007: ['nativeCode'],
  SGA008: ['shell'],
  SGA010: ['shell'],
  SGA011: ['agentConfigWrite', 'filesystemWrite'],
  SGA012: ['mcp'],
  SGA013: ['mcp', 'shell'],
  SGA014: ['secrets', 'network'],
  SGA015: ['network'],
}

function empty(): CapabilityManifest {
  const flags: CapabilityFlag[] = [
    'shell', 'network', 'filesystemWrite', 'secrets', 'mcp', 'agentConfigWrite', 'nativeCode',
  ]
  return Object.fromEntries(flags.map(flag => [flag, { present: false, evidence: [] as CapabilityEntry['evidence'] }])) as CapabilityManifest
}

export function buildCapabilities(findings: Finding[]): CapabilityManifest {
  const caps = empty()
  for (const finding of findings) {
    if (finding.suppressed) continue
    const mapped = RULE_CAPS[finding.id] ?? []
    for (const flag of mapped) {
      const entry = caps[flag]
      entry.present = true
      if (entry.evidence.length < 12) {
        entry.evidence.push({
          path: finding.path,
          ...(finding.line !== undefined ? { line: finding.line } : {}),
          ruleId: finding.id,
        })
      }
    }
  }
  return caps
}
