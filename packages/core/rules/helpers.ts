import type { Context, Match, SkillFile } from '../types'
export const skill = (file: SkillFile) => /(^|\/)SKILL\.md$/i.test(file.path)
export const script = (file: SkillFile) => /\.(?:[cm]?[jt]sx?|py|sh|bash|zsh|fish|ps1|rb|pl|go|php|bat|cmd|lua)$/i.test(file.path)
export const markdown = (file: SkillFile) => /\.(?:md|markdown|mdx)$/i.test(file.path)
export const EVIDENCE_LIMIT = 280

/** Trim a line for display, keeping the matched span visible when the line is long. */
export function excerpt(line: string, start?: number, end?: number): string {
  const lead = line.length - line.trimStart().length
  const text = line.trim()
  if (text.length <= EVIDENCE_LIMIT) return text
  const from = Math.max(0, (start ?? lead) - lead)
  const to = Math.max(from, (end ?? start ?? lead) - lead)
  const span = Math.min(to - from, EVIDENCE_LIMIT - 2)
  let windowStart = Math.max(0, Math.min(from - Math.floor((EVIDENCE_LIMIT - 2 - span) / 2), text.length - (EVIDENCE_LIMIT - 2)))
  let windowEnd = Math.min(text.length, windowStart + EVIDENCE_LIMIT - 2)
  const prefix = windowStart > 0 ? '…' : ''
  const suffix = windowEnd < text.length ? '…' : ''
  if (!prefix) windowEnd = Math.min(text.length, windowStart + EVIDENCE_LIMIT - suffix.length)
  if (!suffix) windowStart = Math.max(0, windowEnd - (EVIDENCE_LIMIT - prefix.length))
  return prefix + text.slice(windowStart, windowEnd) + suffix
}

const mask = (chars: string[], from: number, to: number) => {
  for (let i = from; i < to; i++) if (chars[i] !== '\n' && chars[i] !== '\r') chars[i] = ' '
}

const slashComments = /\.(?:[cm]?[jt]sx?|go|php)$/i
const hashComments = /\.(?:py|sh|bash|zsh|fish|ps1|rb|pl|php|ya?ml|toml|ini|cfg|env)$|(?:^|\/)\.env$/i
const dashComments = /\.(?:lua|sql)$/i

/**
 * Blank out code comments while preserving every offset and line break, so findings
 * keep their original line numbers and evidence. Markdown is returned unchanged:
 * "#" there is a heading, not a comment.
 */
export function withoutComments(file: SkillFile): string {
  const text = file.text
  const slash = slashComments.test(file.path)
  const hash = hashComments.test(file.path)
  const dash = dashComments.test(file.path)
  if (markdown(file) || !(slash || hash || dash)) return text
  const chars = text.split('')
  const regexAllowedAfter = /[(,=:[!&|?{};+\-*%<>~^]$|\b(?:return|typeof|case|do|else|in|of|new|delete|void|throw|yield|await)$/
  let i = 0
  let previous = ''
  while (i < text.length) {
    const c = text[i]
    const next = text[i + 1]
    if (slash && c === '/' && next === '/') {
      const end = text.indexOf('\n', i)
      mask(chars, i, end < 0 ? text.length : end)
      i = end < 0 ? text.length : end
      continue
    }
    if (slash && c === '/' && next === '*') {
      const close = text.indexOf('*/', i + 2)
      const end = close < 0 ? text.length : close + 2
      mask(chars, i, end)
      i = end
      continue
    }
    if (slash && c === '/' && (previous === '' || regexAllowedAfter.test(previous))) {
      // Skip regex literals so "//" or "/*" inside them is not read as a comment.
      let j = i + 1
      let inClass = false
      let closed = false
      while (j < text.length && text[j] !== '\n') {
        if (text[j] === '\\') { j += 2; continue }
        if (text[j] === '[') inClass = true
        else if (text[j] === ']') inClass = false
        else if (text[j] === '/' && !inClass) { closed = true; break }
        j++
      }
      if (closed) { i = j + 1; previous = '/'; continue }
    }
    if (c === '"' || c === "'" || (slash && c === '`')) {
      let j = i + 1
      while (j < text.length && text[j] !== c && (c === '`' || text[j] !== '\n')) {
        if (text[j] === '\\') j++
        j++
      }
      i = Math.min(text.length, j + 1)
      previous = c
      continue
    }
    if (hash && c === '#') {
      const before = text[i - 1] ?? '\n'
      const shell = /\.(?:sh|bash|zsh|fish)$/i.test(file.path)
      const boundary = !shell || /\s/.test(before) || /[;&|()]/.test(before)
      if (boundary && !(i === 0 && next === '!')) {
        const end = text.indexOf('\n', i)
        mask(chars, i, end < 0 ? text.length : end)
        i = end < 0 ? text.length : end
        continue
      }
    }
    if (dash && c === '-' && next === '-') {
      const end = text.indexOf('\n', i)
      mask(chars, i, end < 0 ? text.length : end)
      i = end < 0 ? text.length : end
      continue
    }
    if (!/\s/.test(c)) previous = (previous + c).slice(-12)
    else if (c === '\n') previous = ''
    else previous += c
    i++
  }
  return chars.join('')
}

/**
 * Blank Markdown prose outside fenced and inline code, indented code blocks, and
 * frontmatter, preserving offsets and line breaks. Non-Markdown files are unchanged.
 */
export function codeOnly(file: SkillFile): string {
  const text = file.text
  if (!markdown(file)) return text
  const chars = text.split('')
  const source = text.split(/(?<=\n)/)
  let offset = 0
  let fence: string | undefined
  let frontmatter = /^\uFEFF?---\r?\n/.test(text)
  source.forEach((raw, index) => {
    const line = raw.replace(/\r?\n$/, '')
    const start = offset
    offset += raw.length
    if (frontmatter) {
      if (index > 0 && /^(?:---|\.\.\.)\s*$/.test(line)) frontmatter = false
      return
    }
    const fenceMatch = /^\s{0,3}(`{3,}|~{3,})/.exec(line)
    if (fence) {
      if (fenceMatch && fenceMatch[1][0] === fence[0] && fenceMatch[1].length >= fence.length &&
        line.trim() === fenceMatch[1]) fence = undefined
      return
    }
    if (fenceMatch) { fence = fenceMatch[1]; return }
    if (/^(?: {4}|\t)/.test(line)) return
    // Prose line: keep only inline code spans.
    let cursor = 0
    for (const span of line.matchAll(/(`+)(?!`)(.+?)(?<!`)\1(?!`)/g)) {
      mask(chars, start + cursor, start + span.index)
      cursor = span.index + span[0].length
    }
    mask(chars, start + cursor, start + line.length)
  })
  return chars.join('')
}

/** Transforms the scanned text (offsets preserved) before matching. */
export type TextFilter = (file: SkillFile) => string

export function lines(ctx: Context, find: (line: string) => { index: number; length: number } | undefined,
  filter?: TextFilter): Match[] {
  const original = ctx.file.text.split(/\r?\n/)
  const scanned = filter ? filter(ctx.file).split(/\r?\n/) : original
  return original.flatMap((line, index) => {
    const subject = scanned ? scanned[index] : line
    const hit = find(subject)
    return hit ? [{ line: index + 1, evidence: excerpt(line, hit.index, hit.index + hit.length) }] : []
  }).slice(0, 20)
}

/** Marks a rule as scanning code only: comments in code files are ignored. */
export const codeLines: TextFilter = withoutComments

export const matching = (pattern: RegExp, filter?: TextFilter) => (ctx: Context) =>
  lines(ctx, line => {
    const match = pattern.exec(line)
    return match ? { index: match.index, length: match[0].length } : undefined
  }, filter)
