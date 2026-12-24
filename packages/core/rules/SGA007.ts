import { skill, script, matching, codeLines } from './helpers'
import type { Rule } from '../types'

const rule: Rule = {
  id: 'SGA007', title: 'Writes and persistence', severity: 'FAIL',
  appliesTo: file => script(file) || skill(file),
  run: matching(/\b(?:crontab|launchctl|schtasks)\b|CurrentVersion[\\/]Run\b|(?:>>?|\b(?:cp|mv|tee|writeFile(?:Sync)?)\b).*?\s*["\x27]?(?:~\/|\$HOME\/|\/etc\/|\/usr\/|\/var\/|\.\.\/)|(?:>>?|\btee\b).*\.(?:bashrc|zshrc|profile)\b/i, codeLines),
  explain: () => 'This line requests persistence or writes beyond the project.',
  check: 'Check the destination and remove any persistence the skill does not need.',
}
export default rule
