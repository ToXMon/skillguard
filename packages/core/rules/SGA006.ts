import { script, markdown, lines, codeOrMarkdownCode } from './helpers'
import type { Rule } from '../types'

const localOrPrivateHost = /^(?:localhost|0\.0\.0\.0|127(?:\.\d{1,3}){3}|10(?:\.\d{1,3}){3}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}|192\.168(?:\.\d{1,3}){2}|\[?(?:::1|0:0:0:0:0:0:0:1)\]?)$/i
const networkCall = /\b(?:curl|wget|Invoke-WebRequest)\b|\bfetch\s*\(|\b(?:requests\.(?:get|post|put|patch|delete|request|Session)|urllib\.request\.(?:urlopen|Request)|httpx\.(?:get|post|put|patch|delete|Client|AsyncClient)|aiohttp\.ClientSession|axios\.(?:get|post|put|patch|delete|request)|https?\.request)\b|\bnc\s+-[a-z]*\s+\S+/i

const rule: Rule = {
  id: 'SGA006', title: 'Network egress', severity: 'WARN',
  appliesTo: file => script(file) || markdown(file),
  run: ctx => lines(ctx, line => {
    const call = networkCall.exec(line)
    if (!call) return undefined
    const urls = [...line.matchAll(/https?:\/\/([\w.:[\]-]+)/gi)]
    if (!urls.length) return { index: call.index, length: call[0].length }
    const undeclared = urls.some(match => {
      try {
        const host = new URL(match[0]).hostname.toLowerCase().replace(/\.$/, '')
        return !localOrPrivateHost.test(host) && !ctx.domains.has(host)
      } catch {
        return true
      }
    })
    return undeclared ? { index: call.index, length: call[0].length } : undefined
  }, codeOrMarkdownCode),
  explain: () => 'This network call may reach a host the skill does not declare.',
  check: 'Check the destination and what data the call sends.',
}
export default rule
