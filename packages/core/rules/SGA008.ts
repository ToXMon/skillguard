import { skill } from './helpers'
import type { Rule } from '../types'

const shellTool = /^(?:bash|shell|terminal|exec|cmd|powershell)\b/i
const writeTool = /^(?:write|edit|notebookedit|filewrite)\b/i
const webTool = /^(?:webfetch|websearch|network|http|fetch)\b/i

const shellDesc = /\b(?:run|execute|build|test|install|command|shell|cli|terminal|script|deploy|compile|lint|debug|browser)\b/i
const writeDesc = /\b(?:write|edit|create|modify|update|save|format|refactor|fix|generate|scaffold|build)\b/i
const webDesc = /\b(?:web|url|http|fetch|download|search|api|online|remote|browse|scrape|lookup|query)\b/i

function isExcess(tool: string, description: string): boolean {
  const t = tool.trim()
  if (/^(?:\*|all)$/i.test(t)) return true
  if (shellTool.test(t)) return !shellDesc.test(description)
  if (writeTool.test(t)) return !writeDesc.test(description)
  if (webTool.test(t)) return !webDesc.test(description)
  return false
}

const rule: Rule = {
  id: 'SGA008', title: 'Tool-scope creep', severity: 'WARN',
  appliesTo: skill,
  run: ctx => {
    const excess = ctx.tools.filter(tool => isExcess(tool, ctx.description))
    if (!excess.length) return []
    const lineIndex = ctx.file.text.split(/\r?\n/).findIndex(line => /^\s*allowed-tools\s*:/i.test(line))
    return [{
      line: lineIndex >= 0 ? lineIndex + 1 : undefined,
      evidence: excess.join(', ').slice(0, 280),
    }]
  },
  explain: () => 'The manifest grants tools beyond the actions described for this skill.',
  check: 'Compare each grant with the stated purpose and remove unused permissions.',
}
export default rule
