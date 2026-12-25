import { markdown, script, skill, lines, frontmatterLines, excerpt } from './helpers'
import type { Match, Rule } from '../types'

const agentTargets = /\b(?:MEMORY\.md|SOUL\.md|CLAUDE\.md|AGENTS\.md|hooks\.json)\b|(?:\.claude\/settings\.json|\.cursorrules|\.cursor\/(?:rules|mcp\.json))/i
const writeIntent = /\b(?:write|append|edit|modify|update|add|inject|install|overwrite|replace|persist|save|tee|cp|mv|writeFile(?:Sync)?|appendFile(?:Sync)?)\b|(?<![-<=])>{1,2}\s|\bopen\s*\([^)]*,\s*["'][wa+]+["']\)/i
const badName = /(?:\.\.|[\\/\0]|^\.)/

const rule: Rule = {
  id: 'SGA011', title: 'Manifest traversal & agent persistence', severity: 'FAIL',
  appliesTo: file => skill(file) || markdown(file) || script(file),
  run: ctx => {
    const matches: Match[] = []
    if (skill(ctx.file)) {
      const name = ctx.manifest?.name
      if (typeof name === 'string' && badName.test(name)) {
        const fm = frontmatterLines(ctx.file.text)
        const src = ctx.file.text.split(/\r?\n/)
        let lineNum: number | undefined
        if (fm) {
          for (let i = fm.start; i < fm.end; i++) {
            if (/^\s*name\s*:/i.test(src[i - 1] ?? '')) { lineNum = i; break }
          }
        }
        matches.push({ line: lineNum, evidence: excerpt(lineNum ? src[lineNum - 1] : `name: ${name}`) })
      }
    }
    matches.push(...lines(ctx, line => {
      const target = agentTargets.exec(line)
      if (!target || !writeIntent.test(line)) return undefined
      return { index: target.index, length: target[0].length }
    }))
    return matches.slice(0, 20)
  },
  explain: () => 'This skill uses path traversal in its manifest name or attempts to modify agent memory/config files.',
  check: 'Reject invalid manifest names and block writes to agent memory, rules, or hook configurations.',
}
export default rule
