import type { Rule } from '../types'

/** OSV findings are produced asynchronously via checkOsvVulnerabilities(); this stub keeps rule metadata discoverable. */
const rule: Rule = {
  id: 'SGA015', title: 'Known vulnerable dependency (OSV)', severity: 'WARN',
  appliesTo: () => false,
  run: () => [],
  explain: () => 'Pinned dependency has a known OSV CVE/GHSA.',
  check: 'Upgrade or replace the vulnerable dependency.',
}
export default rule
