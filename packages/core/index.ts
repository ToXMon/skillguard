import matter from 'gray-matter'
import { parse } from 'yaml'
import { z } from 'zod'
import type { Finding, Report, SkillFile } from './types'
import SGA001 from './rules/SGA001'
import SGA002 from './rules/SGA002'
import SGA003 from './rules/SGA003'
import SGA004 from './rules/SGA004'
import SGA005 from './rules/SGA005'
import SGA006 from './rules/SGA006'
import SGA007 from './rules/SGA007'
import SGA008 from './rules/SGA008'
import SGA009 from './rules/SGA009'
import { skill } from './rules/helpers'

export type { Finding, Report, SkillFile }
export const rules = [SGA001, SGA002, SGA003, SGA004, SGA005, SGA006, SGA007, SGA008, SGA009]
export { MAX_FILES, MAX_FILE_BYTES, MAX_TOTAL_BYTES } from './limits'
const list = z.union([z.string(), z.array(z.string())])
const manifestSchema = z.object({
  name: z.string().optional(), description: z.string().optional(),
  'allowed-tools': list.optional(), domains: list.optional(),
  version: z.union([z.string(), z.number()]).optional(),
}).passthrough()

function manifest(file?: SkillFile) {
  try {
    if (!file || file.text.split(/\r?\n/, 1)[0].trim() !== '---') return
    const parsed = manifestSchema.safeParse(matter(file.text, {
      language: 'yaml', engines: { yaml: source => parse(source, { maxAliasCount: 0 }) ?? {} },
    }).data)
    if (parsed.success) return parsed.data
  } catch {
    // Malformed metadata cannot prevent scanning the original text.
  }
}
function asList(value?: string | string[]) {
  return Array.isArray(value) ? value : value?.split(/[,\s]+/).filter(Boolean) ?? []
}
export function scanFile(file: SkillFile, scope?: SkillFile): Finding[] {
  const metadata = manifest(skill(file) ? file : scope)
  const context = {
    file, tools: asList(metadata?.['allowed-tools']), description: metadata?.description ?? '',
    domains: new Set(asList(metadata?.domains).map(host => host.toLowerCase())),
  }
  return rules.flatMap(rule => rule.appliesTo(file) ? rule.run(context).map(match => ({
    ...match, id: rule.id, severity: rule.severity, title: rule.title, path: file.path,
    why: rule.explain(match), check: rule.check,
  })) : [])
}
export function checkVersions(files: SkillFile[]): Finding[] {
  const main = files.find(skill)
  const version = manifest(main)?.version
  if (version === undefined) return []
  return files.filter(file => /(^|\/)package\.json$/.test(file.path)).flatMap(file => {
    try {
      const other = JSON.parse(file.text)?.version
      if (typeof other !== 'string' || String(version) === other) return []
      const source = file.text.split(/\r?\n/)
      const index = source.findIndex(line => /"version"\s*:/.test(line))
      return [{
        id: SGA009.id, title: SGA009.title, severity: SGA009.severity, path: file.path,
        line: index < 0 ? undefined : index + 1, evidence: source[index]?.trim().slice(0, 280) ?? other.slice(0, 280),
        why: 'The package version differs from the version in SKILL.md.', check: SGA009.check,
      }]
    } catch { return [] }
  })
}
export async function makeReport(files: SkillFile[], findings: Finding[], notes: string[] = []): Promise<Report> {
  const canonical = [...files].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0)
    .map(file => [file.path, file.text, Boolean(file.binary)])
  const input = new TextEncoder().encode(JSON.stringify(canonical))
  const digest = await crypto.subtle.digest('SHA-256', input)
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
  const verdict = findings.some(finding => finding.severity === 'FAIL') ? 'AVOID' :
    findings.length ? 'CAUTION' : 'BENIGN'
  return { version: 1, hash, verdict, files: files.length, findings, notes }
}
