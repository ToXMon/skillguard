export const WINDOW_MS = 60_000
export const MAX_REQUESTS_PER_WINDOW = 8
export const MAX_TRACKED_IPS = 10_000
export const MAX_CONCURRENT_SCANS = 8

type Bucket = { count: number; reset: number }

export class ScanLimiter {
  private readonly buckets = new Map<string, Bucket>()
  private active = 0

  constructor(
    private readonly windowMs = WINDOW_MS,
    private readonly maxRequests = MAX_REQUESTS_PER_WINDOW,
    private readonly maxTracked = MAX_TRACKED_IPS,
    private readonly maxConcurrent = MAX_CONCURRENT_SCANS,
  ) {}

  extractClientIp(headers: Headers, trustProxy = isProxyTrusted()): string {
    if (!trustProxy) return 'direct'
    const cf = headers.get('cf-connecting-ip')?.trim()
    if (cf) return cf
    const xff = headers.get('x-forwarded-for')
    if (xff) {
      const rightmost = xff.split(',').at(-1)?.trim()
      if (rightmost) return rightmost
    }
    const real = headers.get('x-real-ip')?.trim()
    if (real) return real
    return 'direct'
  }

  checkRateLimit(ip: string, now = Date.now()): { allowed: true } | { allowed: false; retryAfterSec: number } {
    const existing = this.buckets.get(ip)
    if (existing && existing.reset <= now) {
      this.buckets.delete(ip)
    }
    const current = this.buckets.get(ip)
    if (current) {
      // Refresh LRU position
      this.buckets.delete(ip)
      if (current.count >= this.maxRequests) {
        this.buckets.set(ip, current)
        return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((current.reset - now) / 1000)) }
      }
      this.buckets.set(ip, { count: current.count + 1, reset: current.reset })
      return { allowed: true }
    }
    // Bounded LRU eviction: never globally lock out all users when full.
    if (this.buckets.size >= this.maxTracked) {
      // First prune a small batch of expired entries, then evict oldest LRU key if still full.
      let pruned = 0
      for (const [key, val] of this.buckets) {
        if (val.reset <= now) {
          this.buckets.delete(key)
          if (++pruned >= 32) break
        }
      }
      while (this.buckets.size >= this.maxTracked) {
        const oldest = this.buckets.keys().next().value
        if (oldest === undefined) break
        this.buckets.delete(oldest)
      }
    }
    this.buckets.set(ip, { count: 1, reset: now + this.windowMs })
    return { allowed: true }
  }

  tryAcquireSlot(): boolean {
    if (this.active >= this.maxConcurrent) return false
    this.active++
    return true
  }

  releaseSlot(): void {
    this.active = Math.max(0, this.active - 1)
  }

  get activeScans(): number {
    return this.active
  }

  get trackedIps(): number {
    return this.buckets.size
  }

  reset(): void {
    this.buckets.clear()
    this.active = 0
  }
}

export function isProxyTrusted(): boolean {
  const rawVal = process.env.SKILLGUARD_TRUST_PROXY?.trim().toLowerCase()
  return rawVal === '1' || rawVal === 'true' || rawVal === 'yes'
}

export const defaultLimiter = new ScanLimiter()
