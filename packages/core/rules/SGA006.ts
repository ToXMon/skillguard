import { script, lines } from './helpers'
import type { Rule } from '../types'

const rule: Rule = {
  id: 'SGA006', title: 'Network egress', severity: 'WARN',
  appliesTo: script,
  run: ctx => lines(ctx, line => {
    const call = /\b(?:curl|wget|fetch|Invoke-WebRequest)\b/i.exec(line)
    if (!call) return undefined
    const undeclared = !/https?:\/\//i.test(line) || [...line.matchAll(/https?:\/\/([\w.-]+)/gi)].some(match => !ctx.domains.has(match[1].toLowerCase()))
    return undeclared ? { index: call.index, length: call[0].length } : undefined
  }),
  explain: () => 'This network call may reach a host the skill does not declare.',
  check: 'Check the destination and what data the call sends.',
}
export default rule
