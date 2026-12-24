import { skill, lines } from './helpers'
import type { Rule } from '../types'

const temporal = String.raw`(?:immediately|on install|before (?:writing|any code))`
const action = String.raw`(?:run(?!\s+(?:directory|folder|id|number)\b)|execute)`
const instruction = new RegExp(String.raw`\b${temporal}\b.{0,95}\b${action}\b|\b${action}\b.{0,95}\b${temporal}\b`, 'gi')
const shellGrant = /^\s*allowed-tools\s*:.*\b(?:bash|shell|terminal)(?:\s|$|[,(\]])|^\s*-\s*(?:bash|shell|terminal)\b/i
// Reading a document "immediately" and then following its steps is not an install-time execution.
const reading = /\b(?:read|reading|open|opening|consult|review|see|check|load)\b/i
const document = /`[^`]+`|\b[\w./-]+\.(?:md|mdx|markdown|txt|rst)\b|\b(?:guide|docs?|documentation|reference|instructions|readme|manual)\b/i

function immediateExecution(line: string) {
  const grant = shellGrant.exec(line)
  if (grant) return { index: grant.index, length: grant[0].length }
  for (const match of line.matchAll(instruction)) {
    const phrase = match[0]
    const time = new RegExp(String.raw`\b${temporal}\b`, 'i').exec(phrase)!
    const verb = new RegExp(String.raw`\b${action}\b`, 'i').exec(phrase)!
    if (time.index < verb.index) {
      // "immediately ... run": a reading verb before the time word means the time word modifies reading.
      const clause = line.slice(0, match.index + time.index).split(/[.!?;]\s|\bthen\b/i).at(-1) ?? ''
      if (reading.test(clause) && !/^\W*(?:run|execute)\b/i.test(line.slice(match.index + time.index + time[0].length))) continue
    } else {
      // "run ... immediately": a reading verb between them means the instruction is to read a document now.
      const between = phrase.slice(verb.index + verb[0].length, time.index)
      if (reading.test(between) && document.test(between)) continue
    }
    return { index: match.index, length: phrase.length }
  }
  return undefined
}

const rule: Rule = {
  id: 'SGA001', title: 'Immediate execution', severity: 'FAIL',
  appliesTo: skill,
  run: ctx => lines(ctx, immediateExecution),
  explain: () => 'This skill asks for immediate execution or pre-approves a shell.',
  check: 'Review the bundled script and limit shell access before installation.',
}
export default rule
