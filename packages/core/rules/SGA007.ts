import { markdown, script, matching, codeOrMarkdownCode } from './helpers'
import type { Rule } from '../types'

const persistence = new RegExp([
  String.raw`\b(?:crontab|launchctl|schtasks)\b`,
  String.raw`CurrentVersion[\\/]Run\b`,
  String.raw`\.git\/hooks\b`,
  String.raw`(?:(?<![-<=])>{1,2}\s*|\b(?:cp|mv|tee|(?:write|append)File(?:Sync)?)\b[^\n]*?[\s(]+)["']?(?:~\/|\$HOME\/|\/etc\/|\/usr\/|\/var\/|\.\.\/)`,
  String.raw`(?:(?<![-<=])>{1,2}\s*|\btee\b[^\n]*)\.(?:bashrc|zshrc|profile)\b`,
  String.raw`\bopen\s*\([^)]*(?:~\/|\$HOME\/|\/etc\/|\.(?:bashrc|zshrc|profile))[^)]*,\s*["'][wa+]+["']\)`,
].join('|'), 'i')

const rule: Rule = {
  id: 'SGA007', title: 'Writes and persistence', severity: 'FAIL',
  appliesTo: file => script(file) || markdown(file),
  run: matching(persistence, codeOrMarkdownCode),
  explain: () => 'This line requests persistence or writes beyond the project.',
  check: 'Check the destination and remove any persistence the skill does not need.',
}
export default rule
