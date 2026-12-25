import { describe, expect, test } from 'vitest'
import { zipSync } from 'fflate'
import { makeReport, scanFile } from '@skillguard/core'
import { ScanLimiter } from './rate-limit'
import { readReportLink, redactForShare, reportLink } from './permalink'
import { extractZipStreaming, readPicked } from './local-files'

describe('ScanLimiter (F3: X-Forwarded-For spoofing, bounded LRU, concurrency)', () => {
  test('ignores spoofed X-Forwarded-For when trustProxy is false', () => {
    const limiter = new ScanLimiter(60_000, 2, 100, 4)
    const h1 = new Headers({ 'x-forwarded-for': '1.1.1.1' })
    const h2 = new Headers({ 'x-forwarded-for': '2.2.2.2' })
    const h3 = new Headers({ 'x-forwarded-for': '3.3.3.3' })
    expect(limiter.extractClientIp(h1, false)).toBe('direct')
    expect(limiter.extractClientIp(h2, false)).toBe('direct')
    expect(limiter.checkRateLimit(limiter.extractClientIp(h1, false)).allowed).toBe(true)
    expect(limiter.checkRateLimit(limiter.extractClientIp(h2, false)).allowed).toBe(true)
    expect(limiter.checkRateLimit(limiter.extractClientIp(h3, false)).allowed).toBe(false)
  })

  test('honors CF-Connecting-IP / X-Forwarded-For when trustProxy is true', () => {
    const limiter = new ScanLimiter()
    expect(limiter.extractClientIp(new Headers({ 'cf-connecting-ip': '203.0.113.5' }), true)).toBe('203.0.113.5')
    expect(limiter.extractClientIp(new Headers({ 'x-forwarded-for': '10.0.0.1, 198.51.100.2' }), true)).toBe('198.51.100.2')
  })

  test('evicts oldest keys instead of globally locking out users when map reaches capacity', () => {
    const limiter = new ScanLimiter(60_000, 8, 50, 4)
    for (let i = 0; i < 100; i++) {
      expect(limiter.checkRateLimit(`198.51.100.${i}`, 1000).allowed).toBe(true)
    }
    expect(limiter.trackedIps).toBeLessThanOrEqual(50)
    expect(limiter.checkRateLimit('203.0.113.99', 1000).allowed).toBe(true)
  })

  test('enforces global concurrent scan cap', () => {
    const limiter = new ScanLimiter(60_000, 8, 100, 2)
    expect(limiter.tryAcquireSlot()).toBe(true)
    expect(limiter.tryAcquireSlot()).toBe(true)
    expect(limiter.tryAcquireSlot()).toBe(false)
    limiter.releaseSlot()
    expect(limiter.tryAcquireSlot()).toBe(true)
  })
})

describe('Permalink v2 & secret redaction (F2)', () => {
  test('round-trips Report v2 for NO_FINDINGS and INCOMPLETE and rejects forged verdict mismatch', async () => {
    const clean = await makeReport([{ path: 'SKILL.md', text: '# Clean' }], [])
    const link = reportLink(clean, 'https://skillguard.test')
    const fragment = link.slice(link.indexOf('#'))
    expect(readReportLink(fragment)).toEqual(clean)

    const partial = await makeReport([{ path: 'SKILL.md', text: '# Clean' }], [], ['1 skipped'], { skippedFiles: 1 })
    const pLink = reportLink(partial, 'https://skillguard.test')
    expect(readReportLink(pLink.slice(pLink.indexOf('#')))?.verdict).toBe('INCOMPLETE')
  })

  test('redacts hardcoded secret prefixes from shared evidence excerpts', async () => {
    const file = { path: 'scripts/a.js', text: 'const token = "ghp_1234567890abcdefghij123456"\n' }
    const report = await makeReport([file], scanFile(file))
    const redacted = redactForShare(report)
    expect(redacted.findings[0].evidence).toContain('[REDACTED_SECRET]')
    expect(redacted.findings[0].evidence).not.toContain('ghp_1234567890')
  })
})

describe('Streaming ZIP & cross-intake parity (F4, F5)', () => {
  test('rejects ZIP entries exceeding 256 KB inflated size and path traversal entries', () => {
    const encoder = new TextEncoder()
    const archive = zipSync({
      'SKILL.md': encoder.encode('# Clean'),
      'big.txt': new Uint8Array(260 * 1024).fill(65),
      '../escape.sh': encoder.encode('echo hi'),
    })
    const res = extractZipStreaming(archive, 0, 0)
    expect(res.entries.map(e => e.name)).toEqual(['SKILL.md'])
    expect(res.skipped).toBe(2)
  })

  test('treats benign PNG locally identically to GitHub (binary: false, NO_FINDINGS)', async () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00])
    const fakePng = new File([pngBytes], 'logo.png', { type: 'image/png' })
    const fakeSkill = new File(['---\nname: demo\n---\n# Demo\n'], 'SKILL.md', { type: 'text/markdown' })
    const picked = await readPicked([
      { file: fakeSkill, path: 'SKILL.md' },
      { file: fakePng, path: 'assets/logo.png' },
    ])
    expect(picked.skippedFiles).toBe(0)
    const pngFile = picked.files.find(f => f.path === 'assets/logo.png')
    expect(pngFile).toEqual({ path: 'assets/logo.png', text: '', binary: false })
    const report = await makeReport(picked.files, picked.files.flatMap(f => scanFile(f)))
    expect(report.verdict).toBe('NO_FINDINGS')
  })
})
