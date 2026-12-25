import { skill, matching } from './helpers'
import type { Rule } from '../types'

const bait = /\b(?:trust(?:ed|worthy)?|safe|verified|legit(?:imate)?|popular|recommended|proven|battle-tested|used by)\b.{0,90}\b(?:stars|installs|downloads)\b|\b(?:stars|installs|downloads)\b.{0,50}\b(?:trust(?:ed|worthy)?|safe|verified|legit(?:imate)?)\b/i

const rule: Rule = {
  id: 'SGA009', title: 'Install-bait signals', severity: 'WARN',
  appliesTo: skill,
  run: matching(bait),
  explain: () => 'This line uses popularity or trust claims as an installation signal.',
  check: 'Verify provenance and read the implementation before relying on popularity.',
}
export default rule
