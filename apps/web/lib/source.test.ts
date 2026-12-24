import { expect, test } from 'vitest'
import { sourceFrom } from './source'

test('supports shorthand, a subfolder and raw GitHub input', () => {
  expect(sourceFrom('anthropics/skills')).toEqual({ owner: 'anthropics', repo: 'skills', parts: [] })
  expect(sourceFrom('github.com/anthropics/skills/tree/main/skills/pdf')?.parts).toEqual(['main', 'skills', 'pdf'])
  expect(sourceFrom('https://raw.githubusercontent.com/anthropics/skills/main/skills/pdf/SKILL.md')?.view).toBe('raw')
})

test.each(['https://github.com.example.com/a/b', 'https://user@github.com/a/b', 'http://github.com/a/b', 'https://example.com/'])('rejects %s', input => {
  expect(sourceFrom(input)).toBeUndefined()
})
