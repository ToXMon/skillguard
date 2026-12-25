import type { Finding, SkillFile } from './types'

export type OsvPackage = { ecosystem: 'npm' | 'PyPI'; name: string; version: string; path: string; line?: number }
export type OsvOptions = {
  timeoutMs?: number
  fetchImpl?: typeof fetch
}

type OsvVuln = {
  id?: string
  summary?: string
  severity?: Array<{ type?: string; score?: string }>
  database_specific?: { severity?: string }
  aliases?: string[]
}

type OsvBatchResponse = { results?: Array<{ vulns?: OsvVuln[] }> }

const SEMVER = /^\d+(?:\.\d+){0,3}(?:[-+][\w.-]+)?$/
const REQ = /^([A-Za-z0-9_.-]+)\s*==\s*([A-Za-z0-9_.+-]+)\s*(?:#.*)?$/

export function parseDependencies(files: SkillFile[]): OsvPackage[] {
  const out: OsvPackage[] = []
  const seen = new Set<string>()
  const push = (pkg: OsvPackage) => {
    const key = pkg.ecosystem + ':' + pkg.name + '@' + pkg.version
    if (seen.has(key)) return
    seen.add(key)
    out.push(pkg)
  }
  for (const file of files) {
    if (/(^|\/)package\.json$/i.test(file.path)) {
      try {
        const json = JSON.parse(file.text) as {
          dependencies?: Record<string, string>
          devDependencies?: Record<string, string>
          optionalDependencies?: Record<string, string>
        }
        const buckets = [json.dependencies, json.devDependencies, json.optionalDependencies]
        for (const bucket of buckets) {
          if (!bucket) continue
          for (const [name, raw] of Object.entries(bucket)) {
            const version = String(raw).replace(/^[~^>=<\s]+/, '').trim()
            if (!SEMVER.test(version)) continue
            const line = file.text.split(/\r?\n/).findIndex(row => row.includes('"' + name + '"'))
            push({ ecosystem: 'npm', name, version, path: file.path, line: line < 0 ? undefined : line + 1 })
          }
        }
      } catch { /* ignore malformed manifests */ }
    }
    if (/(^|\/)requirements(?:-\w+)?\.txt$/i.test(file.path)) {
      file.text.split(/\r?\n/).forEach((row, index) => {
        const match = REQ.exec(row.trim())
        if (!match) return
        push({ ecosystem: 'PyPI', name: match[1], version: match[2], path: file.path, line: index + 1 })
      })
    }
    if (/(^|\/)pyproject\.toml$/i.test(file.path)) {
      const lines = file.text.split(/\r?\n/)
      let inDeps = false
      for (let i = 0; i < lines.length; i++) {
        const row = lines[i].trim()
        if (/^\[(?:project\.)?dependencies\]|^\[tool\.poetry\.dependencies\]/.test(row)) { inDeps = true; continue }
        if (row.startsWith('[')) { inDeps = false; continue }
        if (!inDeps) continue
        const eq = /^([A-Za-z0-9_.-]+)\s*=\s*["']([^"']+)["']/.exec(row)
        if (eq && SEMVER.test(eq[2].replace(/^[~^>=<\s]+/, ''))) {
          push({ ecosystem: 'PyPI', name: eq[1], version: eq[2].replace(/^[~^>=<\s]+/, ''), path: file.path, line: i + 1 })
        }
        const arr = /^["']([A-Za-z0-9_.-]+)==([A-Za-z0-9_.+-]+)["']/.exec(row)
        if (arr) push({ ecosystem: 'PyPI', name: arr[1], version: arr[2], path: file.path, line: i + 1 })
      }
    }
  }
  return out
}

function severityOf(vuln: OsvVuln): 'FAIL' | 'WARN' {
  const labeled = (vuln.database_specific?.severity || '').toUpperCase()
  if (labeled === 'CRITICAL' || labeled === 'HIGH') return 'FAIL'
  if (labeled === 'MEDIUM' || labeled === 'LOW') return 'WARN'
  const cvss = vuln.severity?.find(item => item.type === 'CVSS_V3' || item.type === 'CVSS_V4')?.score
  const score = cvss ? Number(/([0-9]+(?:\.[0-9]+)?)/.exec(cvss)?.[1]) : NaN
  if (!Number.isNaN(score) && score >= 7) return 'FAIL'
  return 'WARN'
}

export async function checkOsvVulnerabilities(
  files: SkillFile[],
  options: OsvOptions = {},
): Promise<{ findings: Finding[]; note?: string; incompleteReason?: string }> {
  const packages = parseDependencies(files)
  if (!packages.length) return { findings: [] }
  const timeoutMs = options.timeoutMs ?? 4000
  const fetchImpl = options.fetchImpl ?? fetch
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetchImpl('https://api.osv.dev/v1/querybatch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        queries: packages.map(pkg => ({
          package: { name: pkg.name, ecosystem: pkg.ecosystem },
          version: pkg.version,
        })),
      }),
      signal: controller.signal,
    })
    if (!response.ok) {
      const reason = 'OSV.dev returned HTTP ' + response.status + '; CVE check skipped.'
      return { findings: [], note: reason, incompleteReason: reason }
    }
    const body = await response.json() as OsvBatchResponse
    const findings: Finding[] = []
    ;(body.results ?? []).forEach((result, index) => {
      const pkg = packages[index]
      if (!pkg || !result?.vulns?.length) return
      for (const vuln of result.vulns.slice(0, 5)) {
        const id = vuln.id || vuln.aliases?.find(alias => /^CVE-|^GHSA-/.test(alias)) || 'unknown'
        const severity = severityOf(vuln)
        findings.push({
          id: 'SGA015',
          title: 'Known vulnerable dependency (OSV)',
          severity,
          path: pkg.path,
          line: pkg.line,
          evidence: pkg.name + '@' + pkg.version + ' -> ' + id,
          why: (vuln.summary || 'OSV.dev reports a known vulnerability for this pinned dependency.') +
            ' See https://osv.dev/vulnerability/' + encodeURIComponent(id),
          check: 'Upgrade or replace the dependency, or pin a patched version before installing the skill.',
        })
      }
    })
    return { findings }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown error'
    const reason = 'OSV.dev unreachable (' + message + '); CVE check skipped.'
    return { findings: [], note: reason, incompleteReason: reason }
  } finally {
    clearTimeout(timer)
  }
}
