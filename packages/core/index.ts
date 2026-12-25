import matter from 'gray-matter'
import { parse } from 'yaml'
import { z } from 'zod'
import type { Completeness, Finding, ManifestData, Provenance, Report, SkillFile, Verdict } from './types'
import { ENGINE_VERSION, MAX_FILE_BYTES, MAX_FILES, MAX_TOTAL_BYTES } from './limits'
import { buildCapabilities } from './capabilities'
import { withFingerprints } from './baseline'
import { correlateCrossFile } from './rules/SGA014'
import SGA001 from './rules/SGA001'
import SGA002 from './rules/SGA002'
import SGA003 from './rules/SGA003'
import SGA004 from './rules/SGA004'
import SGA005 from './rules/SGA005'
import SGA006 from './rules/SGA006'
import SGA007 from './rules/SGA007'
import SGA008 from './rules/SGA008'
import SGA009 from './rules/SGA009'
import SGA010 from './rules/SGA010'
import SGA011 from './rules/SGA011'
import SGA012 from './rules/SGA012'
import SGA013 from './rules/SGA013'
import SGA014 from './rules/SGA014'
import SGA015 from './rules/SGA015'
import { benignMediaPath, dangerousBinaryPath, hasShebang, markdown, script, skill } from './rules/helpers'

export type { Completeness, Finding, ManifestData, Provenance, Report, SkillFile, Verdict }
export type { Attestation, BaselineFile, CapabilityManifest, CapabilityFlag } from './types'
export type MakeReportOptions = {
  skippedFiles?: number
  skippedReasons?: string[]
  truncated?: boolean
  provenance?: Provenance
}
export const rules = [SGA001, SGA002, SGA003, SGA004, SGA005, SGA006, SGA007, SGA008, SGA009, SGA010, SGA011, SGA012, SGA013, SGA014, SGA015]
export { ENGINE_VERSION, MAX_FILES, MAX_FILE_BYTES, MAX_TOTAL_BYTES } from './limits'
export { benignMediaPath, dangerousBinaryPath, hasShebang, markdown, script, skill }
export { buildCapabilities } from './capabilities'
export { applyBaseline, createBaseline, findingFingerprint, parseBaseline, withFingerprints } from './baseline'
export { checkOsvVulnerabilities, parseDependencies } from './osv'
export { toSarif } from './sarif'
export { correlateCrossFile } from './rules/SGA014'

const list = z.union([z.string(), z.array(z.string())])
const manifestSchema = z.object({
  name: z.string().optional(), description: z.string().optional(),
  'allowed-tools': list.optional(), domains: list.optional(),
  version: z.union([z.string(), z.number()]).optional(),
}).passthrough()

function parseManifest(file?: SkillFile): { data?: ManifestData; error?: boolean } {
  if (!file || file.text.split(/\r?\n/, 1)[0].replace(/^\uFEFF/, '').trim() !== '---') return {}
  try {
    const parsed = manifestSchema.safeParse(matter(file.text, {
      language: 'yaml', engines: { yaml: source => parse(source, { maxAliasCount: 0 }) ?? {} },
    }).data)
    if (parsed.success) return { data: parsed.data }
    return { error: true }
  } catch {
    return { error: true }
  }
}

function asList(value?: string | string[]) {
  if (Array.isArray(value)) return value
  if (!value) return []
  if (value.includes(',')) return value.split(',').map(item => item.trim()).filter(Boolean)
  return value.split(/\s+/).filter(Boolean)
}

export function scanFile(file: SkillFile, scope?: SkillFile): Finding[] {
  const { data: metadata, error: manifestError } = parseManifest(skill(file) ? file : scope)
  const context = {
    file,
    tools: asList(metadata?.['allowed-tools']),
    description: metadata?.description ?? '',
    domains: new Set(asList(metadata?.domains).map(host => host.toLowerCase())),
    manifest: metadata,
    manifestError,
  }
  return rules.flatMap(rule => rule.appliesTo(file) ? rule.run(context).map(match => ({
    ...match, id: rule.id, severity: rule.severity, title: rule.title, path: file.path,
    why: rule.explain(match), check: rule.check,
  })) : [])
}

function dirOf(path: string): string {
  const idx = path.lastIndexOf('/')
  return idx < 0 ? '' : path.slice(0, idx + 1)
}

export function checkVersions(files: SkillFile[]): Finding[] {
  const manifests = files.filter(skill)
  if (!manifests.length) return []
  return files.filter(file => /(^|\/)package\.json$/.test(file.path)).flatMap(file => {
    const scope = manifests
      .filter(m => file.path.startsWith(dirOf(m.path)))
      .sort((a, b) => dirOf(b.path).length - dirOf(a.path).length)[0]
    if (!scope) return []
    const version = parseManifest(scope).data?.version
    if (version === undefined) return []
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

function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

export function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort((a, b) =>
    cmpStr(a.path, b.path) ||
    ((a.line ?? 0) - (b.line ?? 0)) ||
    cmpStr(a.id, b.id) ||
    cmpStr(a.evidence, b.evidence)
  )
}

export async function finalizeFindings(findings: Finding[]): Promise<Finding[]> {
  return withFingerprints(sortFindings([...findings, ...correlateCrossFile(findings)]))
}

export async function makeReport(
  files: SkillFile[],
  findings: Finding[],
  notes: string[] = [],
  options: MakeReportOptions = {},
): Promise<Report> {
  const canonical = [...files]
    .sort((a, b) => cmpStr(a.path, b.path))
    .map(file => [file.path, file.text, Boolean(file.binary)])
  const hashPayload = [ENGINE_VERSION, { MAX_FILES, MAX_FILE_BYTES, MAX_TOTAL_BYTES }, canonical]
  const input = new TextEncoder().encode(JSON.stringify(hashPayload))
  const digest = await crypto.subtle.digest('SHA-256', input)
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')

  const sortedFindings = await finalizeFindings(findings)
  const skippedFiles = options.skippedFiles ?? 0
  const skippedReasons = [...(options.skippedReasons ?? [])]
  const truncated = Boolean(options.truncated)
  const malformedManifest = files.some(f => skill(f) && parseManifest(f).error)
  if (malformedManifest && !skippedReasons.includes('Malformed SKILL.md YAML frontmatter')) {
    skippedReasons.push('Malformed SKILL.md YAML frontmatter')
  }
  const status: Completeness['status'] =
    skippedFiles > 0 || truncated || skippedReasons.length > 0 ? 'partial' : 'complete'
  const completeness: Completeness = {
    status,
    scannedFiles: files.length,
    skippedFiles,
    skippedReasons,
    truncated,
  }
  const active = sortedFindings.filter(finding => !finding.suppressed)
  const verdict: Verdict =
    active.some(finding => finding.severity === 'FAIL') ? 'AVOID' :
    active.length ? 'CAUTION' :
    status === 'partial' ? 'INCOMPLETE' : 'NO_FINDINGS'

  return {
    version: 2,
    engineVersion: ENGINE_VERSION,
    hash,
    verdict,
    files: files.length,
    completeness,
    findings: sortedFindings,
    notes,
    capabilities: buildCapabilities(sortedFindings),
    ...(options.provenance ? { provenance: options.provenance } : {}),
  }
}
