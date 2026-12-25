import type { Finding, Report } from './types'
import { ENGINE_VERSION } from './limits'

const RULES: Array<{ id: string; name: string; shortDescription: string; defaultSeverity: 'error' | 'warning' }> = [
  { id: 'SGA001', name: 'Immediate execution', shortDescription: 'Install-time or immediate shell execution instructions.', defaultSeverity: 'error' },
  { id: 'SGA002', name: 'Dangerous shell patterns', shortDescription: 'Destructive or opaque shell constructs.', defaultSeverity: 'error' },
  { id: 'SGA003', name: 'Obfuscated / encoded payloads', shortDescription: 'Encoded or packed execution payloads.', defaultSeverity: 'error' },
  { id: 'SGA004', name: 'Banned hosts', shortDescription: 'Flagged hosts, webhooks, or bare IPs.', defaultSeverity: 'error' },
  { id: 'SGA005', name: 'Credential & secret access', shortDescription: 'Reads of secrets, tokens, or private keys.', defaultSeverity: 'error' },
  { id: 'SGA006', name: 'Outbound network exfiltration', shortDescription: 'Outbound network calls that can exfiltrate data.', defaultSeverity: 'warning' },
  { id: 'SGA007', name: 'Native / opaque binaries', shortDescription: 'Opaque native or bytecode artifacts.', defaultSeverity: 'error' },
  { id: 'SGA008', name: 'Broad tool grants', shortDescription: 'Overly broad allowed-tools grants.', defaultSeverity: 'warning' },
  { id: 'SGA009', name: 'Trust bait & version drift', shortDescription: 'Trust-bait framing or version mismatches.', defaultSeverity: 'warning' },
  { id: 'SGA010', name: 'Hidden Unicode / HTML instructions', shortDescription: 'Hidden Unicode or HTML comment instructions.', defaultSeverity: 'error' },
  { id: 'SGA011', name: 'Manifest traversal & agent persistence', shortDescription: 'Path traversal or writes to agent memory/config.', defaultSeverity: 'error' },
  { id: 'SGA012', name: 'MCP tool poisoning', shortDescription: 'Suspicious MCP tool descriptions or prompt injection.', defaultSeverity: 'error' },
  { id: 'SGA013', name: 'MCP least privilege / unsafe transport', shortDescription: 'Unpinned MCP installs, shell wrappers, or plaintext transports.', defaultSeverity: 'error' },
  { id: 'SGA014', name: 'Cross-file exfiltration / staged execution', shortDescription: 'Correlated credential read + outbound network or download+exec.', defaultSeverity: 'error' },
  { id: 'SGA015', name: 'Known vulnerable dependency (OSV)', shortDescription: 'Pinned dependency with a known OSV CVE/GHSA.', defaultSeverity: 'warning' },
]

function level(finding: Finding): 'error' | 'warning' {
  return finding.severity === 'FAIL' ? 'error' : 'warning'
}

export function toSarif(report: Report) {
  const active = report.findings.filter(finding => !finding.suppressed)
  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [{
      tool: {
        driver: {
          name: 'SkillGuard',
          version: report.engineVersion || ENGINE_VERSION,
          informationUri: 'https://github.com/ToXMon/skillguard',
          rules: RULES.map(rule => ({
            id: rule.id,
            name: rule.name,
            shortDescription: { text: rule.shortDescription },
            defaultConfiguration: { level: rule.defaultSeverity },
          })),
        },
      },
      results: active.map(finding => ({
        ruleId: finding.id,
        level: level(finding),
        message: { text: finding.why },
        locations: [{
          physicalLocation: {
            artifactLocation: { uri: finding.path },
            ...(finding.line !== undefined ? {
              region: { startLine: finding.line },
            } : {}),
          },
        }],
        fingerprints: finding.fingerprint ? { 'skillguard/v1': finding.fingerprint } : undefined,
        properties: {
          title: finding.title,
          evidence: finding.evidence,
          check: finding.check,
          verdict: report.verdict,
        },
      })),
      properties: {
        verdict: report.verdict,
        hash: report.hash,
        completeness: report.completeness,
        capabilities: report.capabilities,
        notes: report.notes,
        provenance: report.provenance,
      },
    }],
  }
}
