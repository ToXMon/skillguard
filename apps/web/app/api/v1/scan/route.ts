import { sourceFrom } from '../../../../lib/source'
import { defaultLimiter } from '../../../../lib/rate-limit'
import { scanGithubSource } from '../../../../lib/github-scan'

export const runtime = 'nodejs'

function parseOsv(value: string | null | undefined): boolean {
  if (value == null) return true
  const v = value.trim().toLowerCase()
  return !(v === '0' || v === 'false' || v === 'no' || v === 'off')
}

async function handle(request: Request) {
  const url = new URL(request.url)
  let sourceUrl = url.searchParams.get('url') || url.searchParams.get('source') || ''
  let tier: 'static' | 'deep' = url.searchParams.get('tier') === 'deep' ? 'deep' : 'static'
  let format = (url.searchParams.get('format') || 'json').toLowerCase()
  let osv = parseOsv(url.searchParams.get('osv'))

  if (request.method === 'POST') {
    try {
      const body = await request.json() as { url?: string; source?: string; tier?: string; osv?: boolean | string; format?: string }
      sourceUrl = body.url || body.source || sourceUrl
      if (body.tier === 'deep') tier = 'deep'
      if (body.format) format = body.format.toLowerCase()
      if (body.osv !== undefined) osv = typeof body.osv === 'boolean' ? body.osv : parseOsv(String(body.osv))
    } catch {
      return Response.json({ error: 'Invalid JSON body.' }, { status: 400 })
    }
  }

  if (!sourceUrl || sourceUrl.length > 2048 || !sourceFrom(sourceUrl)) {
    return Response.json({ error: 'Provide a public GitHub repository, folder, or file link as url.' }, { status: 400 })
  }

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
      { error: 'Scanner is busy handling other GitHub scans. Retry in a few seconds.' },
      { status: 503, headers: { 'Retry-After': '5' } },
    )
  }

  try {
    if (format === 'ndjson') {
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          const encoder = new TextEncoder()
          const emit = (event: object) => {
            if (!request.signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'))
          }
          try {
            const result = await scanGithubSource({
              sourceUrl,
              signal: AbortSignal.any([request.signal, AbortSignal.timeout(28_000)]),
              osv,
              tier,
              onEvent: emit,
            })
            emit({ type: 'meta', cache: result.cache })
          } catch (error) {
            emit({ type: 'error', message: error instanceof Error ? error.message : 'Scan failed' })
          } finally {
            defaultLimiter.releaseSlot()
            if (!request.signal.aborted) controller.close()
          }
        },
        cancel() { defaultLimiter.releaseSlot() },
      })
      return new Response(stream, {
        headers: {
          'Content-Type': 'application/x-ndjson; charset=utf-8',
          'Cache-Control': 'no-store, no-transform',
          'X-Content-Type-Options': 'nosniff',
        },
      })
    }

    const result = await scanGithubSource({
      sourceUrl,
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(28_000)]),
      osv,
      tier,
    })
    const report = result.reports[0]?.report
    if (!report) return Response.json({ error: 'No report produced for that source.' }, { status: 404 })
    return Response.json(
      {
        report,
        reports: result.reports,
        capabilities: report.capabilities,
        attestation: report.attestation,
        cache: result.cache,
      },
      {
        headers: {
          'Cache-Control': 'no-store',
          'X-SkillGuard-Cache': result.cache,
          'X-Content-Type-Options': 'nosniff',
        },
      },
    )
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : 'Scan failed' },
      { status: 502 },
    )
  } finally {
    if (format !== 'ndjson') defaultLimiter.releaseSlot()
  }
}

export async function GET(request: Request) { return handle(request) }
export async function POST(request: Request) { return handle(request) }
