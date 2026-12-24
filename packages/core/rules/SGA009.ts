import { skill, matching } from './helpers'
import type { Rule } from '../types'

const rule: Rule = {
  id: 'SGA009', title: 'Install-bait signals', severity: 'WARN',
  appliesTo: skill,
  run: matching(/\b(?:trust(?:ed|worthy)?|safe|verified|legit(?:imate)?)\b.{0,90}\b(?:stars|installs|downloads)\b|\b\d[\d,.kK+]*\s*(?:stars|installs|downloads)\b/i),
  explain: () => 'This line uses popularity or trust claims as an installation signal.',
  check: 'Verify provenance and read the implementation before relying on popularity.',
}
export default rule
