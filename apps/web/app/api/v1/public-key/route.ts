import { publicKeyResponse } from '@skillguard/core/attestation'

export const runtime = 'nodejs'

export async function GET() {
  return Response.json(publicKeyResponse(), {
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json',
    },
  })
}
