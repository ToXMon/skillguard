import type { Report } from '@skillguard/core'

type CacheEntry = { report: Report; expires: number }

export class ScanCache {
  private map = new Map<string, CacheEntry>()
  constructor(private maxEntries = 256, private ttlMs = 30 * 60 * 1000) {}

  key(parts: { commitSha: string; engineVersion: string; tier: string; osv: boolean; sourceUrl?: string }): string {
    return [parts.commitSha, parts.engineVersion, parts.tier, parts.osv ? 'osv' : 'no-osv', parts.sourceUrl || ''].join('|')
  }

  get(key: string, now = Date.now()): Report | undefined {
    const hit = this.map.get(key)
    if (!hit) return undefined
    if (hit.expires <= now) {
      this.map.delete(key)
      return undefined
    }
    // refresh LRU
    this.map.delete(key)
    this.map.set(key, hit)
    return structuredClone(hit.report)
  }

  set(key: string, report: Report, now = Date.now()): void {
    if (this.map.has(key)) this.map.delete(key)
    this.map.set(key, { report: structuredClone(report), expires: now + this.ttlMs })
    while (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value
      if (oldest === undefined) break
      this.map.delete(oldest)
    }
  }

  get size() { return this.map.size }
  clear() { this.map.clear() }
}

export const defaultScanCache = new ScanCache()
