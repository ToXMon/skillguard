export type SkillFile = { path: string; text: string; binary?: boolean }
export type Verdict = 'NO_FINDINGS' | 'INCOMPLETE' | 'CAUTION' | 'AVOID'
export type Finding = {
  id: string; title: string; severity: 'FAIL' | 'WARN'; path: string
  line?: number; evidence: string; why: string; check: string
  fingerprint?: string
  suppressed?: boolean
}
export type ManifestData = {
  name?: string
  description?: string
  'allowed-tools'?: string | string[]
  domains?: string | string[]
  version?: string | number
  [key: string]: unknown
}
export type Context = {
  file: SkillFile; tools: string[]; description: string; domains: Set<string>
  manifest?: ManifestData; manifestError?: boolean
}
export type Match = Pick<Finding, 'line' | 'evidence'>
export type Rule = Pick<Finding, 'id' | 'title' | 'severity' | 'check'> & {
  appliesTo: (file: SkillFile) => boolean
  run: (ctx: Context) => Match[]
  explain: (match: Match) => string
}
export type Completeness = {
  status: 'complete' | 'partial'
  scannedFiles: number
  skippedFiles: number
  skippedReasons: string[]
  truncated: boolean
}
export type Provenance = {
  source?: string
  commitSha?: string
  repoCreatedAt?: string
  repoPushedAt?: string
}
export type CapabilityEvidence = { path: string; line?: number; ruleId: string }
export type CapabilityFlag =
  | 'shell'
  | 'network'
  | 'filesystemWrite'
  | 'secrets'
  | 'mcp'
  | 'agentConfigWrite'
  | 'nativeCode'
export type CapabilityEntry = {
  present: boolean
  evidence: CapabilityEvidence[]
}
export type CapabilityManifest = Record<CapabilityFlag, CapabilityEntry>
export type Attestation = {
  alg: 'Ed25519'
  keyId: string
  signedAt: string
  signature: string
  payloadHash: string
  ephemeral?: boolean
}
export type Report = {
  version: 2
  engineVersion: string
  hash: string
  verdict: Verdict
  files: number
  completeness: Completeness
  findings: Finding[]
  notes: string[]
  provenance?: Provenance
  capabilities?: CapabilityManifest
  attestation?: Attestation
  baselineApplied?: boolean
  suppressedCount?: number
}

export type BaselineFile = {
  version: 1
  engineVersion?: string
  createdAt?: string
  fingerprints: string[]
}
