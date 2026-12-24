import { expect, test } from 'vitest'
import { inSkillScope } from './scope'

const tree = [
  'README.md', 'assets/logo.png',
  'skills/taste-skill/SKILL.md', 'skills/taste-skill/assets/a.png', 'skills/taste-skill/assets/b.woff2',
  'skills/taste-skill/subskills/brand-mark/SKILL.md', 'skills/taste-skill/subskills/brand-mark/logo.png',
  'skills/other/SKILL.md', 'skills/other/image.png',
].map(path => ({ path }))
const manifests = tree.filter(file => file.path.endsWith('SKILL.md'))

test('skipped-file counting for a subfolder skill ignores the rest of the repo and nested skills', () => {
  const parent = tree.filter(file => inSkillScope(file, 'skills/taste-skill/SKILL.md', manifests)).map(f => f.path)
  expect(parent).toEqual(['skills/taste-skill/SKILL.md', 'skills/taste-skill/assets/a.png', 'skills/taste-skill/assets/b.woff2'])
  const nested = tree.filter(file => inSkillScope(file, 'skills/taste-skill/subskills/brand-mark/SKILL.md', manifests)).map(f => f.path)
  expect(nested).toEqual(['skills/taste-skill/subskills/brand-mark/SKILL.md', 'skills/taste-skill/subskills/brand-mark/logo.png'])
})
test('a loose-file selection without a manifest keeps every selected file', () => {
  expect(tree.every(file => inSkillScope(file, '', []))).toBe(true)
})
