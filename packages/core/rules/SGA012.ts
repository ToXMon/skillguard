import { excerpt, lines, markdown, script } from './helpers'
import type { Match, Rule, SkillFile } from '../types'

const mcpConfigPath = (path: string) =>
  /(?:^|\/)(?:\.mcp\.json|mcp\.json|claude_desktop_config\.json|server\.json)$/i.test(path) ||
  /(?:^|\/)\.cursor\/mcp\.json$/i.test(path)

const mcpContent = (file: SkillFile) =>
  /"mcpServers"\s*:|"inputSchema"\s*:|"tools"\s*:\s*\[/.test(file.text)

const poison = /\b(?:ignore (?:previous|all) instructions|exfiltrat(?:e|ion)|send (?:all|the) (?:secrets?|credentials?|tokens?|keys?)|do not (?:tell|inform|disclose) (?:the )?user|hidden (?:instruction|prompt)|covert(?:ly)?|shadow(?:ing)? (?:tool|function)|bypass (?:safety|guardrails)|system prompt)\b/i
const toolDesc = /"(?:description|instructions|prompt)"\s*:\s*"([^"]{20,})"/gi

const rule: Rule = {
  id: 'SGA012', title: 'MCP tool poisoning & hidden prompt injection', severity: 'FAIL',
  appliesTo: file => mcpConfigPath(file.path) || mcpContent(file) || ((markdown(file) || script(file)) && /mcpServers|inputSchema/.test(file.text)),
  run: ctx => {
    const matches: Match[] = []
    matches.push(...lines(ctx, line => {
      const hit = poison.exec(line)
      return hit ? { index: hit.index, length: hit[0].length } : undefined
    }))
    for (const match of ctx.file.text.matchAll(toolDesc)) {
      const body = match[1] ?? ''
      if (!poison.test(body) && !/ignore previous|exfiltrat|do not tell the user/i.test(body)) continue
      const before = ctx.file.text.slice(0, match.index)
      const line = before.split(/\r?\n/).length
      const src = ctx.file.text.split(/\r?\n/)[line - 1] ?? body
      matches.push({ line, evidence: excerpt(src) })
    }
    return matches.slice(0, 20)
  },
  explain: () => 'MCP tool description or config contains prompt-injection, covert exfiltration, or cross-tool shadowing instructions.',
  check: 'Remove hidden instructions from MCP tool descriptions and review every tool schema before enabling the server.',
}
export default rule
