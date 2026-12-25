import type { Attestation, Report } from '@skillguard/core'

export type PublicKeyInfo = {
  alg: 'Ed25519'
  keyId: string
  publicKeyPem: string
  publicKeySpkiBase64: string
  ephemeral: boolean
}

function b64ToBytes(b64: string): Uint8Array {
  const normalized = b64.replace(/-/g, '+').replace(/_/g, '/')
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4))
  const bin = atob(normalized + pad)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
}

export function canonicalPayload(report: Report): string {
  const { attestation: _omit, ...rest } = report
  return JSON.stringify(rest)
}

export async function verifyAttestationBrowser(
  report: Report,
  key: PublicKeyInfo,
): Promise<{ ok: true; keyId: string } | { ok: false; reason: string }> {
  const attestation = report.attestation as Attestation | undefined
  if (!attestation) return { ok: false, reason: 'missing attestation' }
  if (attestation.alg !== 'Ed25519') return { ok: false, reason: 'unsupported alg' }
  if (attestation.keyId !== key.keyId) return { ok: false, reason: 'keyId mismatch' }
  const hash = await sha256Hex(canonicalPayload(report))
  if (hash !== attestation.payloadHash) return { ok: false, reason: 'payload hash mismatch' }
  try {
    const spki = b64ToBytes(key.publicKeySpkiBase64)
    const cryptoKey = await crypto.subtle.importKey('spki', spki.buffer as ArrayBuffer, { name: 'Ed25519' }, false, ['verify'])
    const ok = await crypto.subtle.verify('Ed25519', cryptoKey, b64ToBytes(attestation.signature).buffer as ArrayBuffer, new TextEncoder().encode(attestation.payloadHash))
    return ok ? { ok: true, keyId: attestation.keyId } : { ok: false, reason: 'bad signature' }
  } catch {
    return { ok: false, reason: 'verification error' }
  }
}

export async function fetchPublicKey(origin = ''): Promise<PublicKeyInfo | undefined> {
  try {
    const response = await fetch((origin || '') + '/api/v1/public-key', { cache: 'no-store' })
    if (!response.ok) return undefined
    return await response.json() as PublicKeyInfo
  } catch {
    return undefined
  }
}
