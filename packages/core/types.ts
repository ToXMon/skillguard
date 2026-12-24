export type SkillFile = { path: string; text: string; binary?: boolean }
export type Finding = {
  id: string; title: string; severity: 'FAIL' | 'WARN'; path: string
  line?: number; evidence: string; why: string; check: string
}
export type Context = {
  file: SkillFile; tools: string[]; description: string; domains: Set<string>
}
export type Match = Pick<Finding, 'line' | 'evidence'>
export type Rule = Pick<Finding, 'id' | 'title' | 'severity' | 'check'> & {
  appliesTo: (file: SkillFile) => boolean
  run: (ctx: Context) => Match[]
  explain: (match: Match) => string
}
export type Report = {
  version: 1; hash: string; verdict: 'BENIGN' | 'CAUTION' | 'AVOID'
  files: number; findings: Finding[]; notes: string[]
}
