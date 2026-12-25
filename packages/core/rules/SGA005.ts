import { lines, codeLines, markdown } from './helpers'
import type { Rule } from '../types'

const envVar = /(?:process\.env(?:\.|\[\s*["'])|\$\{?|\$env:|os\.(?:getenv\(|environ(?:\.get\(|\[))\s*["']?)([A-Za-z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL)[A-Za-z0-9_]*)/g
const docPlaceholder = /^(?:EXAMPLE|YOUR|DUMMY|FAKE|PLACEHOLDER|SAMPLE|TEST)_(?:[A-Z0-9]+_)*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL)$/i
const credPathOrSecret = new RegExp([
  String.raw`(?:~|\$HOME|\$\{HOME\})\/\.(?:ssh|kube\/config|netrc|aws\/credentials|gnupg)\b`,
  String.raw`\.aws\/credentials\b|\.npmrc\b|\.pypirc\b`,
  String.raw`\bsecurity\s+find-(?:generic|internet)-password\b`,
  String.raw`(?:open|readFile(?:Sync)?|cat|source)\s*\(?\s*["']?(?:[^"'\s]*\/)?\.env(?:\.[a-z]+)?["']?(?:\s|,|\)|$)`,
  String.raw`\bHOMEBREW_(?:CURL_PATH|GIT_PATH|TEMP|API_DOMAIN|BOTTLE_DOMAIN)\b`,
  String.raw`\b(?:sk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{16,})\b`,
].join('|'))

const rule: Rule = {
  id: 'SGA005', title: 'Credential reads', severity: 'WARN',
  appliesTo: () => true,
  run: ctx => {
    const isMd = markdown(ctx.file)
    return lines(ctx, line => {
      for (const m of line.matchAll(envVar)) {
        const name = m[1] ?? ''
        if (isMd && docPlaceholder.test(name)) continue
        return { index: m.index, length: m[0].length }
      }
      const other = credPathOrSecret.exec(line)
      if (other) return { index: other.index, length: other[0].length }
      return undefined
    }, codeLines)
  },
  explain: () => 'This line references a credential variable, secret prefix, or credential file.',
  check: 'Confirm which credentials the skill needs and how it handles them.',
}
export default rule
