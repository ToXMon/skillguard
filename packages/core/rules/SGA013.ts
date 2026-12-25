import { excerpt, lines } from './helpers'
import type { Match, Rule, SkillFile } from '../types'

const mcpConfigPath = (path: string) =>
  /(?:^|\/)(?:\.mcp\.json|mcp\.json|claude_desktop_config\.json|server\.json)$/i.test(path) ||
  /(?:^|\/)\.cursor\/mcp\.json$/i.test(path)

const mcpish = (file: SkillFile) => mcpConfigPath(file.path) || /"mcpServers"\s*:/.test(file.text)

const unpinnedNpx = /\bnpx\b[^\n]*\s-y\s+(?![^\s@]+@\d)[^\s"']+/i
const shellWrap = /\b(?:sh|bash|zsh|fish|cmd|powershell)\b[^\n]{0,80}-c\b/i
const shellArg = /"(?:command|args)"\s*:\s*(?:"(?:sh|bash|zsh|fish)"|\[[^\]]{0,120}"-c")/i
const plaintextHttp = /\bhttp:\/\/(?!127\.0\.0\.1|localhost|\[::1\]|0\.0\.0\.0)[^\s"']+/i
const bindAll = /\b0\.0\.0\.0\b/
const broadEnv = /"env"\s*:\s*\{[^}]{0,400}\b(?:AWS_|GITHUB_TOKEN|OPENAI_API_KEY|ANTHROPIC_API_KEY|SECRET|PASSWORD|TOKEN)\w*\b/i

const rule: Rule = {
  id: 'SGA013', title: 'MCP least privilege & unsafe transport', severity: 'FAIL',
  appliesTo: mcpish,
  run: ctx => {
    const matches: Match[] = []
    const patterns = [unpinnedNpx, shellWrap, shellArg, plaintextHttp, bindAll, broadEnv]
    matches.push(...lines(ctx, line => {
      for (const pattern of patterns) {
        const hit = pattern.exec(line)
        if (hit) return { index: hit.index, length: Math.min(hit[0].length, 120) }
      }
      return undefined
    }))
    if (broadEnv.test(ctx.file.text) && !matches.length) {
      const idx = ctx.file.text.search(broadEnv)
      if (idx >= 0) {
        const line = ctx.file.text.slice(0, idx).split(/\r?\n/).length
        matches.push({ line, evidence: excerpt(ctx.file.text.split(/\r?\n/)[line - 1] ?? 'env') })
      }
    }
    // Whole-file fallback for compact single-line JSON MCP configs
    if (!matches.length) {
      for (const pattern of [unpinnedNpx, shellWrap, shellArg, plaintextHttp]) {
        const hit = pattern.exec(ctx.file.text)
        if (hit) {
          const line = ctx.file.text.slice(0, hit.index).split(/\r?\n/).length
          matches.push({ line, evidence: excerpt(ctx.file.text.split(/\r?\n/)[line - 1] ?? hit[0]) })
          break
        }
      }
    }
    return matches.slice(0, 20)
  },
  explain: () => 'MCP server definition uses an unpinned npx install, shell-wrapper injection, plaintext non-loopback HTTP, 0.0.0.0 bind, or overly broad credential env passthrough.',
  check: 'Pin MCP package versions, avoid shell -c wrappers, use loopback or TLS transports, and pass only the env vars each server needs.',
}
export default rule
