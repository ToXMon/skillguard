import { skill, script, matching, codeOnly, withoutComments, markdown } from './helpers'
import type { Rule } from '../types'

const rule: Rule = {
  id: 'SGA003', title: 'Dynamic eval', severity: 'FAIL',
  appliesTo: file => script(file) || skill(file),
  // In Markdown, only code (fenced, indented, inline, frontmatter) is checked, so prose such as "an eval (prompt tuning)" is not a call.
  run: matching(/\b(?:eval|runInThisContext|execSync)\s*\(|\bnew\s+Function\s*\(|\b(?:exec|spawn)\s*\(\s*(?:atob|Buffer\.from)\s*\(|base64\s+(?:-d|--decode).*\|\s*(?:ba)?sh\b/i, file => markdown(file) ? codeOnly(file) : withoutComments(file)),
  explain: () => 'This line executes code assembled or decoded at runtime.',
  check: 'Trace the input to the execution call before trusting it.',
}
export default rule
