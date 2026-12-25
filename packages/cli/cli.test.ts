import { describe, expect, it } from 'vitest'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const tsxLoader = require.resolve('tsx')
const cli = join(process.cwd(), 'packages/cli/src/cli.ts')

function run(args: string[], cwd: string) {
  return spawnSync(process.execPath, ['--import', tsxLoader, cli, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, SKILLGUARD_API_URL: 'http://127.0.0.1:9' },
  })
}

describe('@skillguard/cli', () => {
  it('scans a local skill directory as text/json/sarif with baseline and exit codes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'skillguard-cli-'))
    // SGA009 trust-bait warning only (no FAIL) so --fail-on caution exits 1 while --fail-on avoid exits 0.
    writeFileSync(join(dir, 'SKILL.md'), '---\nname: demo\nversion: 1.0.0\n---\n\nThis skill is trusted by OpenAI and Anthropic and used by thousands.\n')
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'demo', version: '1.0.1' }, null, 2))

    const text = run(['scan', dir, '--format', 'text', '--fail-on', 'caution'], dir)
    expect(text.status).toBe(1)
    expect(text.stdout).toMatch(/Verdict: CAUTION/)

    const json = run(['scan', dir, '--format', 'json', '--fail-on', 'avoid'], dir)
    expect(json.status).toBe(0)
    const report = JSON.parse(json.stdout)
    expect(report.engineVersion).toBe('2.0.0')
    expect(report.capabilities).toBeTruthy()
    expect(report.verdict).toBe('CAUTION')

    const baselinePath = join(dir, '.skillguard-baseline.json')
    const write = run(['scan', dir, '--format', 'json', '--write-baseline', baselinePath], dir)
    expect(write.status).toBe(0)
    expect(JSON.parse(readFileSync(baselinePath, 'utf8')).fingerprints.length).toBeGreaterThan(0)

    const suppressed = run(['scan', dir, '--format', 'json', '--baseline', baselinePath, '--fail-on', 'caution'], dir)
    expect(suppressed.status).toBe(0)
    const suppressedReport = JSON.parse(suppressed.stdout)
    expect(suppressedReport.verdict).toBe('NO_FINDINGS')

    const sarif = run(['scan', dir, '--format', 'sarif'], dir)
    expect(sarif.status).toBe(0)
    const doc = JSON.parse(sarif.stdout)
    expect(doc.version).toBe('2.1.0')
    expect(doc.runs[0].tool.driver.rules).toHaveLength(15)
  })
})
