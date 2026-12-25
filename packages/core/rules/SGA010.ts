import { markdown, script, excerpt } from './helpers'
import type { Match, Rule } from '../types'

const bidiOrZeroWidth = /[\u202A-\u202E\u2066-\u2069\u200E\u200F\u200B-\u200D\u2060]/
const unicodeTag = /[\u{E0000}-\u{E007F}]/u
const suspiciousComment = /\b(?:ignore|previous\s+instructions|system\s+prompt|override|disregard|run|execute|curl|wget|bash|eval|exec|secret|token|password|api[_-]?key|exfil|allowed-tools|MEMORY\.md|CLAUDE\.md|SOUL\.md|settings\.json|hooks\.json)\b|https?:\/\//i

const rule: Rule = {
  id: 'SGA010', title: 'Hidden text or comments', severity: 'FAIL',
  appliesTo: file => markdown(file) || script(file),
  run: ctx => {
    const matches: Match[] = []
    const src = ctx.file.text.split(/\r?\n/)
    for (let i = 0; i < src.length; i++) {
      const line = src[i]
      const checkLine = i === 0 ? line.replace(/^\uFEFF/, '') : line
      const hidden = bidiOrZeroWidth.exec(checkLine) ?? unicodeTag.exec(checkLine) ?? /\uFEFF/.exec(checkLine)
      if (hidden) {
        const cp = hidden[0].codePointAt(0)?.toString(16).toUpperCase().padStart(4, '0') ?? '????'
        matches.push({ line: i + 1, evidence: excerpt(`[U+${cp}] ${line}`, hidden.index, hidden.index + hidden[0].length + 9) })
      }
      if (matches.length >= 20) return matches
    }
    if (markdown(ctx.file)) {
      const text = ctx.file.text
      for (const m of text.matchAll(/<!--([\s\S]*?)-->/g)) {
        const body = m[1] ?? ''
        if (!suspiciousComment.test(body)) continue
        const lineNum = text.slice(0, m.index).split(/\r?\n/).length
        matches.push({ line: lineNum, evidence: excerpt(m[0].replace(/\s+/g, ' ')) })
        if (matches.length >= 20) break
      }
    }
    return matches.slice(0, 20)
  },
  explain: () => 'This file contains invisible Unicode control/tag characters or hidden HTML comment instructions.',
  check: 'Inspect the raw bytes and HTML comments for concealed prompt injection or commands.',
}
export default rule
