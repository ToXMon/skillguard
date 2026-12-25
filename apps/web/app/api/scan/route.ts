import { sourceFrom } from '../../../lib/source'
import { defaultLimiter } from '../../../lib/rate-limit'
import { scanGithubSource } from '../../../lib/github-scan'

export const runtime = 'nodejs'

export async function GET(request: Request) {
  const url = new URL(request.url)
  const provided = url.searchParams.get('source') ?? ''
  const source = provided.length <= 2048 ? sourceFrom(provided) : undefined
  if (!source) return Response.json({ error: 'Paste a public GitHub repository, folder, or file link.' }, { status: 400 })

  const ip = defaultLimiter.extractClientIp(request.headers)
  const rate = defaultLimiter.checkRateLimit(ip)
  if (!rate.allowed) {
    return Response.json(
      { error: 'Too many scans. Retry in ' + rate.retryAfterSec + ' seconds.' },
      { status: 429, headers: { 'Retry-After': String(rate.retryAfterSec) } },
    )
  }
  if (!defaultLimiter.tryAcquireSlot()) {
    return Response.json(
      { error: 'Scanner is busy handling other GitHub scans. Retry in a few seconds or drop the files locally.' },
      { status: 503, headers: { 'Retry-After': '5' } },
    )
  }

  let released = false
  const release = () => {
    if (!released) {
      released = true
      defaultLimiter.releaseSlot()
    }
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const encoder = new TextEncoder()
      const emit = (event: object) => {
        if (!request.signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'))
      }
      try {
        await scanGithubSource({
          sourceUrl: provided,
          signal: AbortSignal.any([request.signal, AbortSignal.timeout(28_000)]),
          osv: true,
          tier: 'static',
          onEvent: emit,
        })
      } catch (error) {
        emit({
          type: 'error',
          message: request.signal.aborted
            ? 'GitHub took too long to respond. Try a direct skill link or drop the files here.'
            : error instanceof Error && !(error instanceof TypeError)
              ? error.message
              : 'Could not reach GitHub. Try again or drop the files here.',
        })
      } finally {
        release()
        if (!request.signal.aborted) controller.close()
      }
    },
    cancel() {
      release()
    },
  })
  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
