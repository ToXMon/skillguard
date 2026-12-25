import hosts from './banned-hosts.json'
import { lines } from './helpers'
import type { Rule } from '../types'

// Loopback, unspecified, and RFC 1918 private lab addresses are not public remote endpoints.
const localOrPrivateHost = /^(?:localhost|0\.0\.0\.0|127(?:\.\d{1,3}){3}|10(?:\.\d{1,3}){3}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}|192\.168(?:\.\d{1,3}){2}|\[?(?:::1|0:0:0:0:0:0:0:1)\]?)$/i

function flaggedEndpoint(line: string) {
  const endpoints = line.matchAll(/\bhttps?:\/\/[^\s<>"'`]+/gi)
  for (const match of endpoints) {
    const endpoint = match[0]
    try {
      const parsed = new URL(endpoint.replace(/[),.;]+$/, ''))
      const host = parsed.hostname.toLowerCase().replace(/\.$/, '')
      if (localOrPrivateHost.test(host)) continue
      if (host === 'discord.com' && parsed.pathname.startsWith('/api/webhooks/')) {
        return { index: match.index, length: endpoint.length }
      }
      if (hosts.some(domain => host === domain || host.endsWith('.' + domain)) ||
        /^(?:\d{1,3}\.){3}\d{1,3}$|^\[/.test(host)) return { index: match.index, length: endpoint.length }
    } catch {
      // Prose can contain placeholders and malformed URLs.
    }
  }
  return undefined
}

const rule: Rule = {
  id: 'SGA004', title: 'Banned hosts', severity: 'FAIL',
  appliesTo: () => true,
  run: ctx => lines(ctx, flaggedEndpoint),
  explain: () => 'This line references a flagged hosting/tunnel domain, webhook, or bare IP endpoint.',
  check: 'Verify who controls the endpoint and why the skill needs it.',
}
export default rule
