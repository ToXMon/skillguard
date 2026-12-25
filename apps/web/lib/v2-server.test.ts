import { describe, expect, it, beforeEach } from 'vitest'
import { makeReport, type Finding, type Report, type SkillFile } from '@skillguard/core'
import { ScanCache } from './scan-cache'
import { mergeFailClosed, runDeepTriage } from './deep-triage'
import { finalizeServerReport } from './finalize-server-report'

describe('ScanCache', () => {
  it('returns HIT then expires / evicts', async () => {
    const cache = new ScanCache(2, 50)
    const report = await makeReport([{ path: 'SKILL.md', text: '---\nname: a\n---\n' }], [])
    const key = cache.key({ commitSha: 'a'.repeat(40), engineVersion: '2.0.0', tier: 'static', osv: true })
    expect(cache.get(key)).toBeUndefined()
    cache.set(key, report)
    expect(cache.get(key)?.hash).toBe(report.hash)
    await new Promise(r => setTimeout(r, 60))
    expect(cache.get(key)).toBeUndefined()
  })
})

describe('fail-closed deep triage', () => {
  beforeEach(() => { delete process.env.SKILLGUARD_LLM_API_KEY })

  it('notes missing LLM key and never removes deterministic findings', async () => {
    const findings: Finding[] = [{
      id: 'SGA001', title: 'Immediate execution', severity: 'FAIL', path: 'SKILL.md', evidence: 'run immediately', why: 'x', check: 'y',
    }]
    const files: SkillFile[] = [{ path: 'SKILL.md', text: '---\nname: x\n---\nrun immediately\n' }]
    const report = await makeReport(files, findings)
    expect(report.verdict).toBe('AVOID')
    const triage = await runDeepTriage(files, report)
    expect(triage.notes[0]).toMatch(/not configured/)
    const merged = mergeFailClosed(report, triage)
    expect(merged.findings.some(f => f.id === 'SGA001' && f.severity === 'FAIL')).toBe(true)
    expect(merged.verdict).toBe('AVOID')
  })

  it('appends only WARN LLM advisories when configured', async () => {
    process.env.SKILLGUARD_LLM_API_KEY = 'test-key'
    const files: SkillFile[] = [{ path: 'SKILL.md', text: '---\nname: x\n---\nhello\n' }]
    const report = await makeReport(files, [])
    const fetchImpl = async () => new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ summary: 'ok', advisories: [{ title: 'Soft trust bait', why: 'wording' }] }) } }],
    }), { status: 200 })
    const triage = await runDeepTriage(files, report, { fetchImpl: fetchImpl as unknown as typeof fetch })
    expect(triage.findings[0]?.id).toBe('LLM')
    expect(triage.findings[0]?.severity).toBe('WARN')
    const merged = mergeFailClosed(report, triage)
    expect(merged.verdict).toBe('NO_FINDINGS') // merge preserves original verdict; LLM is WARN-only advisory
    expect(merged.findings.some(f => f.id === 'LLM')).toBe(true)
    delete process.env.SKILLGUARD_LLM_API_KEY
  })
})

describe('finalizeServerReport OSV fail-closed completeness', () => {
  it('marks scan INCOMPLETE when OSV lookup fails on pinned dependencies', async () => {
    const files: SkillFile[] = [
      { path: 'SKILL.md', text: '---\nname: clean\n---\n# Clean skill\n' },
      { path: 'package.json', text: JSON.stringify({ name: 'clean', dependencies: { lodash: '4.17.21' } }) },
    ]
    const failingFetch = async () => new Response('upstream error', { status: 503 })
    const report = await finalizeServerReport(files, [], [], {
      osv: true,
      osvFetchImpl: failingFetch as unknown as typeof fetch,
      sign: false,
    })
    expect(report.verdict).toBe('INCOMPLETE')
    expect(report.completeness.status).toBe('partial')
    expect(report.completeness.skippedReasons.some(r => /OSV.dev returned HTTP 503/.test(r))).toBe(true)
  })

  it('stays NO_FINDINGS when skill has no pinned dependencies even if OSV fetch would fail', async () => {
    const files: SkillFile[] = [
      { path: 'SKILL.md', text: '---\nname: clean\n---\n# Clean skill\n' },
    ]
    const failingFetch = async () => { throw new Error('network down') }
    const report = await finalizeServerReport(files, [], [], {
      osv: true,
      osvFetchImpl: failingFetch as unknown as typeof fetch,
      sign: false,
    })
    expect(report.verdict).toBe('NO_FINDINGS')
    expect(report.completeness.status).toBe('complete')
  })
})
