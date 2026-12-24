import { matching, codeLines } from './helpers'
import type { Rule } from '../types'

const rule: Rule = {
  id: 'SGA005', title: 'Credential reads', severity: 'WARN',
  appliesTo: () => true,
  run: matching(/(?:process\.env(?:\.|\[\s*["\x27])|\$\{?|\$env:|os\.(?:getenv\(|environ\[)\s*["\x27]?)[A-Z_]*(?:KEY|TOKEN|SECRET)[A-Z_]*|(?:~|\$HOME|\$\{HOME\})\/\.ssh\b|\.aws\/credentials\b|\.npmrc\b/, codeLines),
  explain: () => 'This line references a credential variable or credential file.',
  check: 'Confirm which credentials the skill needs and how it handles them.',
}
export default rule
