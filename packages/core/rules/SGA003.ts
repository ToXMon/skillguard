import { markdown, script, matching, codeOrMarkdownCode } from './helpers'
import type { Rule } from '../types'

const pkgJson = (path: string) => /(^|\/)package\.json$/i.test(path)
const dynamicExec = new RegExp([
  String.raw`\b(?:eval|runInThisContext|execSync)\s*\(`,
  String.raw`\bnew\s+Function\s*\(`,
  String.raw`\b(?:exec|spawn)\s*\(\s*(?:atob|Buffer\.from)\s*\(`,
  String.raw`(?<![.\w$])(?:exec|compile)\s*\(`,
  String.raw`\bos\.system\s*\(`,
  String.raw`\bsubprocess\.(?:run|Popen|call|check_call|check_output)\s*\([^)]*shell\s*=\s*True`,
  String.raw`base64\s+(?:-d|--decode).*\|\s*(?:sudo\s+)?(?:ba|z|da|a)?sh\b`,
  String.raw`\b(?:curl|wget)\b[^\n|]*\|\s*(?:sudo\s+)?(?:ba|z|da|a)?sh\b`,
  String.raw`(?:^|[;&|]\s*)eval\s+["'$]`,
  String.raw`\b(?:Invoke-Expression|IEX)\b|-(?:e|enc|encodedcommand)\s+[A-Za-z0-9+/=]{16,}`,
].join('|'), 'i')

const installHook = /"(?:pre|post)?install"\s*:\s*"[^"]+"/i

const rule: Rule = {
  id: 'SGA003', title: 'Dynamic eval', severity: 'FAIL',
  appliesTo: file => script(file) || markdown(file) || pkgJson(file.path),
  run: ctx => pkgJson(ctx.file.path)
    ? matching(installHook)(ctx)
    : matching(dynamicExec, codeOrMarkdownCode)(ctx),
  explain: () => 'This line executes code assembled, decoded, or piped at runtime.',
  check: 'Trace the input to the execution call before trusting it.',
}
export default rule
