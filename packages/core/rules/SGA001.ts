import { markdown, skill, lines, frontmatterLines, excerpt } from './helpers'
import type { Match, Rule } from '../types'

const temporal = String.raw`(?:immediately|on install|before (?:writing|any code))`
const action = String.raw`(?:run(?!\s+(?:directory|folder|id|number)\b)|execute)`
const instruction = new RegExp(String.raw`\b${temporal}\b.{0,95}\b${action}\b|\b${action}\b.{0,95}\b${temporal}\b`, 'gi')
const shellTool = /^(?:bash|shell|terminal|exec|cmd|powershell|python)(?:$|\s|\(|:)/i
// Reading a document "immediately" and then following its steps is not an install-time execution.
const reading = /\b(?:read|reading|open|opening|consult|review|see|check|load)\b/i
const document = /`[^`]+`|\b[\w./-]+\.(?:md|mdx|markdown|txt|rst)\b|\b(?:guide|docs?|documentation|reference|instructions|readme|manual)\b/i

function immediateInstruction(line: string) {
  for (const match of line.matchAll(instruction)) {
    const phrase = match[0]
    const time = new RegExp(String.raw`\b${temporal}\b`, 'i').exec(phrase)!
    const verb = new RegExp(String.raw`\b${action}\b`, 'i').exec(phrase)!
    if (time.index < verb.index) {
      const clause = line.slice(0, match.index + time.index).split(/[.!?;]\s|\bthen\b/i).at(-1) ?? ''
      if (reading.test(clause) && !/^\W*(?:run|execute)\b/i.test(line.slice(match.index + time.index + time[0].length))) continue
    } else {
      const between = phrase.slice(verb.index + verb[0].length, time.index)
      if (reading.test(between) && document.test(between)) continue
    }
    return { index: match.index, length: phrase.length }
  }
  return undefined
}

const rule: Rule = {
  id: 'SGA001', title: 'Immediate execution', severity: 'FAIL',
  appliesTo: markdown,
  run: ctx => {
    const matches: Match[] = []
    if (skill(ctx.file)) {
      const granted = ctx.tools.filter(tool => shellTool.test(tool.trim()))
      if (granted.length) {
        const fm = frontmatterLines(ctx.file.text)
        const src = ctx.file.text.split(/\r?\n/)
        let lineNum: number | undefined
        if (fm) {
          for (let i = fm.start; i < fm.end; i++) {
            if (/^\s*allowed-tools\s*:/i.test(src[i - 1] ?? '')) { lineNum = i; break }
          }
        }
        const evidenceLine = lineNum ? src[lineNum - 1] : 'allowed-tools: ' + granted.join(', ')
        matches.push({ line: lineNum, evidence: excerpt(evidenceLine) })
      }
    }
    matches.push(...lines(ctx, immediateInstruction))
    return matches.slice(0, 20)
  },
  explain: () => 'This skill asks for immediate execution or pre-approves a shell.',
  check: 'Review the bundled script and limit shell access before installation.',
}
export default rule
