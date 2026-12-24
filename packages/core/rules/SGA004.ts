import hosts from './banned-hosts.json'
import { lines } from './helpers'
import type { Rule } from '../types'

// Loopback and unspecified local addresses are documentation examples, not remote endpoints.
const localHost = /^(?:localhost|0\.0\.0\.0|127(?:\.\d{1,3}){3}|\[?(?:::1|0:0:0:0:0:0:0:1)\]?)$/i

function flaggedEndpoint(line: string) {
  const endpoints = line.matchAll(/\bhttps?:\/\/[^\s<>"'`]+/gi)
  for (const match of endpoints) {
    const endpoint = match[0]
    try {
      const host = new URL(endpoint.replace(/[),.;]+$/, '')).hostname.toLowerCase().replace(/\.$/, '')
      if (localHost.test(host)) continue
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
  explain: () => 'This line references a flagged hosting domain or a bare IP endpoint.',
  check: 'Verify who controls the endpoint and why the skill needs it.',
}
export default rule
