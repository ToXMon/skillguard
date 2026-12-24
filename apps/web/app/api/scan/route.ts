import { EnvHttpProxyAgent, fetch as githubFetch } from 'undici'
import {
  checkVersions, makeReport, MAX_FILE_BYTES, MAX_FILES, MAX_TOTAL_BYTES, scanFile,
  type Finding, type SkillFile,
} from '@skillguard/core'
import { sourceFrom } from '../../../lib/source'
import { inSkillScope } from '../../../lib/scope'

export const runtime = 'nodejs'
const dispatcher = new EnvHttpProxyAgent()
const windowMs = 60_000
const requests = new Map<string, { count: number; reset: number }>()
const privateRepo = "That repo is private or doesn't exist. Public repos only, or drop the files here instead."
const skillPath = /(?:^|\/)SKILL\.md$/i
const textPath = /(?:\.(?:md|txt|[cm]?[jt]sx?|py|sh|bash|zsh|fish|ps1|rb|pl|go|php|bat|cmd|lua|json|ya?ml|toml|ini|cfg|env|xml|html|sql|npmrc)|(?:^|\/)(?:Dockerfile|Makefile|README|LICENSE|NOTICE|CHANGELOG|\.env))$/i
const binaryPath = /(?:^|\/)(?:node_modules|\.venv)(?:\/|$)|\.(?:exe|dll|so|dylib|wasm|bin|class)$/i
const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/')
type TreeFile = { path: string; size?: number; type: string }
type GitTree = { tree: TreeFile[]; truncated?: boolean }

class GithubError extends Error {
  constructor(public status: number, message: string) { super(message) }
}
export async function GET(request: Request) {
  const url = new URL(request.url)
  const provided = url.searchParams.get('source') ?? ''
  const source = provided.length <= 2048 ? sourceFrom(provided) : undefined
  if (!source) return Response.json({ error: 'Paste a public GitHub repository, folder, or file link.' }, { status: 400 })
  const now = Date.now()
  for (const [key, value] of requests) if (value.reset <= now) requests.delete(key)
  const ip = request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || 'unknown'
  const limit = requests.get(ip) ?? { count: 0, reset: now + windowMs }
  if (limit.count >= 8 || requests.size >= 10_000) {
    return Response.json({ error: `Too many scans. Retry in ${Math.ceil((limit.reset - now) / 1000)} seconds.` },
      { status: 429, headers: { 'Retry-After': String(Math.ceil((limit.reset - now) / 1000)) } })
  }
  requests.set(ip, { ...limit, count: limit.count + 1 })

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const encoder = new TextEncoder()
      const emit = (event: object) => {
        if (!request.signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'))
      }
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(28_000)])
      const slug = encodeURIComponent(source.owner) + '/' + encodeURIComponent(source.repo)
      const readRaw = async (ref: string, path: string): Promise<SkillFile | undefined> => {
        const raw = await githubFetch('https://raw.githubusercontent.com/' + slug + '/' + encodePath(ref) + '/' + encodePath(path),
          { signal, dispatcher, redirect: 'error', headers: { 'User-Agent': 'SkillGuard' } })
        if (raw.status === 404) return
        if (!raw.ok) throw new Error('GitHub could not return that file. Try again or drop the files here.')
        const reader = raw.body?.getReader()
        if (!reader) return
        const decoder = new TextDecoder()
        let bytes = 0
        let text = ''
        while (true) {
          const { value, done } = await reader.read()
          if (done) break
          bytes += value.byteLength
          if (bytes > MAX_FILE_BYTES) { await reader.cancel(); return }
          text += decoder.decode(value, { stream: true })
        }
        text += decoder.decode()
        return { path, text: text.includes('\0') ? '' : text, binary: text.includes('\0') }
      }
      const api = async <T,>(path: string): Promise<T> => {
        const response = await githubFetch('https://api.github.com/repos/' + slug + path, {
          signal, dispatcher, redirect: 'error',
          headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'SkillGuard',
            ...(process.env.SKILLGUARD_GITHUB_TOKEN ? { Authorization: 'Bearer ' + process.env.SKILLGUARD_GITHUB_TOKEN } : {}),
          },
        })
        if (response.status === 429 || response.headers.get('x-ratelimit-remaining') === '0' && !response.ok) {
          const reset = Number(response.headers.get('x-ratelimit-reset')) * 1000
          const when = Math.max(1, Math.ceil((reset - Date.now()) / 1000)) || 60
          throw new GithubError(429, `GitHub is rate limiting requests. Try again in ${reset ? when : 60} seconds, or drop the files here.`)
        }
        if (!response.ok) throw new GithubError(response.status, response.status === 404 ? privateRepo : 'GitHub could not complete the request. Try again or drop the files here.')
        return (await response.json()) as T
      }

      try {
        emit({ type: 'status', message: `Connecting to ${source.owner}/${source.repo}` })
        if ((source.view === 'blob' || source.view === 'raw') && source.parts.length >= 2) {
          const ref = source.parts[0]
          const path = source.parts.slice(1).join('/')
          const file = await readRaw(ref, path)
          if (file) {
            const findings = scanFile(file)
            const notes = skillPath.test(path) ? [] : ['No SKILL.md found. Scanning loose files.']
            emit({ type: 'skills', skills: [path] })
            emit({ type: 'file', skill: path, path, findings })
            emit({ type: 'report', skill: path, report: await makeReport([file], findings, notes) })
            return
          }
        }
        const repo = await api<{ default_branch: string; private: boolean; created_at: string; pushed_at: string }>('')
        if (repo.private) throw new Error(privateRepo)
        let tree: GitTree | undefined
        let root = source.parts.join('/')
        let ref = repo.default_branch
        if (source.view) {
          const possible = Math.min(source.parts.length - (source.view === 'tree' ? 0 : 1), 8)
          for (let length = 1; length <= possible; length++) {
            const candidate = source.parts.slice(0, length).join('/')
            try {
              const result = await api<GitTree>('/git/trees/' + encodeURIComponent(candidate) + '?recursive=1')
              const prefix = source.parts.slice(length).join('/')
              if (!prefix || result.truncated || result.tree.some(file => file.path === prefix || file.path.startsWith(prefix + '/'))) {
                tree = result; ref = candidate; root = prefix
                break
              }
            } catch (error) {
              if (!(error instanceof GithubError) || error.status !== 404) throw error
            }
          }
          if (!tree) throw new Error('That GitHub path or revision could not be found. Check the link or drop the files here.')
        } else {
          tree = await api<GitTree>('/git/trees/' + encodeURIComponent(ref) + '?recursive=1')
        }
        const selected = tree.tree.filter(file => file.type === 'blob' &&
          (!root || file.path === root || file.path.startsWith(root + '/')))
        const manifests = selected.filter(file => skillPath.test(file.path))
        const scopes = manifests.length ? manifests.slice(0, 12).map(file => file.path) : ['']
        if (!selected.length) throw new Error('There are no files at that path. Try a different GitHub link or drop the files here.')
        emit({ type: 'skills', skills: scopes.map(path => path || 'Loose files') })
        const sharedNotes: string[] = []
        if (!manifests.length) sharedNotes.push('No SKILL.md found. Scanning loose files.')
        if (tree.truncated || manifests.length > scopes.length) sharedNotes.push('GitHub returned a partial repository listing or the first-pass skill limit was reached.')
        const maxPerSkill = Math.floor(MAX_FILES / scopes.length)
        const budgetPerSkill = Math.floor(MAX_TOTAL_BYTES / scopes.length)
        for (const scope of scopes) {
          const inSkill = (file: TreeFile) => inSkillScope(file, scope, manifests)
          const candidates = selected.filter(file => inSkill(file) &&
            (textPath.test(file.path) || binaryPath.test(file.path) || file.path === root))
          candidates.sort((a, b) => Number(b.path === scope) - Number(a.path === scope))
          const files: SkillFile[] = []
          const findings: Finding[] = []
          let fetchedBytes = 0
          // Count only files that belong to this skill's folder, not the rest of the selected tree.
          let skipped = selected.filter(file => inSkill(file) &&
            !(textPath.test(file.path) || binaryPath.test(file.path) || file.path === root)).length
          const accept = (file: SkillFile) => {
            files.push(file)
            const matches = scanFile(file, files.find(item => item.path === scope))
            findings.push(...matches)
            emit({ type: 'file', skill: scope || 'Loose files', path: file.path, findings: matches })
          }
          const load = async (file: TreeFile): Promise<SkillFile | undefined> => {
            if (binaryPath.test(file.path)) return { path: file.path, text: '', binary: true }
            if (file.size === undefined || file.size > MAX_FILE_BYTES) return
            const loaded = await readRaw(ref, file.path)
            if (loaded) fetchedBytes += file.size
            return loaded
          }
          if (scope && candidates[0]?.path === scope) {
            const first = await load(candidates.shift()!)
            if (first) accept(first)
            else skipped++
          }
          const remainder = candidates.slice(0, Math.max(0, maxPerSkill - files.length))
          skipped += candidates.length - remainder.length
          for (let start = 0; start < remainder.length; start += 6) {
            if (fetchedBytes >= budgetPerSkill) { skipped += remainder.length - start; break }
            await Promise.all(remainder.slice(start, start + 6).map(async item => {
              const file = await load(item)
              if (file && fetchedBytes <= budgetPerSkill) accept(file)
              else skipped++
            }))
          }
          const notes = [...sharedNotes]
          if (skipped) notes.push(`${skipped} files skipped because of scan limits or unsupported file types.`)
          if (!files.length) notes.push('No supported files could be read for this selection.')
          findings.push(...checkVersions(files))
          if (Date.now() - Date.parse(repo.created_at) < 7 * 86400_000 &&
              Math.abs(Date.parse(repo.pushed_at) - Date.parse(repo.created_at)) < 86400_000) {
            findings.push({ id: 'SGA009', title: 'Install-bait signals', severity: 'WARN',
              path: scope || source.repo, evidence: 'Repository created ' + repo.created_at.slice(0, 10),
              why: 'This repository is new and has little visible activity.',
              check: 'Review its authorship and commit history before installing.' })
          }
          if (files.length) emit({ type: 'report', skill: scope || 'Loose files', report: await makeReport(files, findings, notes) })
          else emit({ type: 'unavailable', skill: scope || 'Loose files', message: notes.at(-1) })
        }
      } catch (error) {
        emit({ type: 'error', message: signal.aborted ?
          'GitHub took too long to respond. Try a direct skill link or drop the files here.' :
          error instanceof Error && !(error instanceof TypeError) ? error.message : 'Could not reach GitHub. Try again or drop the files here.' })
      } finally {
        if (!request.signal.aborted) controller.close()
      }
    },
  })
  return new Response(stream, {
    headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no', 'X-Content-Type-Options': 'nosniff' },
  })
}
