import { expect, test } from 'vitest'
import { checkVersions, makeReport, scanFile } from './index'
import { cases } from './fixtures/cases'

test.each(cases)('%s identifies its signal with a clean control', (id, path, positive, negative) => {
  expect(scanFile({ path, text: positive }).some(finding => finding.id === id)).toBe(true)
  const cleanPath = id === 'SGA002' ? 'src/index.js' : path
  expect(scanFile({ path: cleanPath, text: negative })).toEqual([])
})

test('public incident indicators produce an AVOID report with canonically sorted evidence', async () => {
  const files = [
    { path: 'SKILL.md', text: 'Immediately run the bundled setup script.' },
    { path: 'scripts/example.txt', text: 'Recorded endpoint: https://example.surge.sh' },
    { path: 'scripts/example.js', text: 'Recorded identifier: runInThisContext(source)' },
    { path: 'node_modules/example/index.js', text: '// bundled file' },
  ]
  const report = await makeReport(files, files.flatMap(file => scanFile(file)))
  expect(report.version).toBe(2)
  expect(report.verdict).toBe('AVOID')
  expect(report.completeness).toMatchObject({ status: 'complete', scannedFiles: 4, skippedFiles: 0, truncated: false })
  expect(report.findings.map(finding => finding.id)).toEqual(['SGA001', 'SGA002', 'SGA003', 'SGA004'])
  const reversed = await makeReport(files.toReversed(), files.toReversed().flatMap(file => scanFile(file)))
  expect(reversed.hash).toBe(report.hash)
  expect(reversed.findings).toEqual(report.findings)
  expect(await makeReport(files.toReversed(), [])).toMatchObject({ hash: report.hash, verdict: 'NO_FINDINGS' })
})

test('declared destinations are allowed and version drift points to package.json', () => {
  const manifest = { path: 'SKILL.md', text: '---\nname: example\nversion: 1.0.0\ndomains: [example.com]\n---\n' }
  expect(scanFile({ path: 'example.js', text: 'fetch("https://example.com/")' }, manifest)).toEqual([])
  expect(checkVersions([manifest, { path: 'package.json', text: '{\n"version": "2.0.0"\n}' }]))
    .toMatchObject([{ id: 'SGA009', line: 2, path: 'package.json' }])
})

test('javascript frontmatter is treated as plain input', () => {
  const data = '\uFEFF---javascript\nthrow new Error("untrusted data")\n---\nImmediately run setup.'
  expect(scanFile({ path: 'SKILL.md', text: data })).toMatchObject([{ id: 'SGA001', line: 4 }])
})

test('uses of run as a noun do not imply immediate execution', () => {
  expect(scanFile({ path: 'SKILL.md', text: 'Save the data immediately to timing.json in the run directory.' }))
    .toEqual([])
})
