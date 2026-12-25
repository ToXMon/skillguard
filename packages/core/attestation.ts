import { createHash, generateKeyPairSync, createPrivateKey, createPublicKey, sign, verify, type KeyObject } from 'node:crypto'
import type { Attestation, Report } from './types'

export type SigningKey = {
  privateKey: KeyObject
  publicKey: KeyObject
  keyId: string
  ephemeral: boolean
  publicKeyPem: string
  publicKeySpkiDer: Buffer
}

function keyIdFromPublic(publicKey: KeyObject): string {
  const spki = publicKey.export({ type: 'spki', format: 'der' }) as Buffer
  return createHash('sha256').update(spki).digest('hex').slice(0, 16)
}

function loadFromEnv(raw: string): SigningKey {
  const trimmed = raw.trim()
  let privateKey: KeyObject
  if (trimmed.includes('BEGIN')) {
    privateKey = createPrivateKey(trimmed)
  } else {
    const der = Buffer.from(trimmed.replace(/\s+/g, ''), 'base64')
    privateKey = createPrivateKey({ key: der, format: 'der', type: 'pkcs8' })
  }
  const publicKey = createPublicKey(privateKey)
  return {
    privateKey,
    publicKey,
    keyId: keyIdFromPublic(publicKey),
    ephemeral: false,
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    publicKeySpkiDer: publicKey.export({ type: 'spki', format: 'der' }) as Buffer,
  }
}

function generateEphemeral(): SigningKey {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  return {
    privateKey,
    publicKey,
    keyId: keyIdFromPublic(publicKey),
    ephemeral: true,
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    publicKeySpkiDer: publicKey.export({ type: 'spki', format: 'der' }) as Buffer,
  }
}

let cached: SigningKey | undefined

export function getSigningKey(): SigningKey {
  if (cached) return cached
  const env = process.env.SKILLGUARD_SIGNING_KEY?.trim()
  cached = env ? loadFromEnv(env) : generateEphemeral()
  return cached
}

/** Reset cached key (tests only). */
export function resetSigningKeyCache(): void {
  cached = undefined
}

export function canonicalAttestationPayload(report: Report): string {
  const { attestation: _omit, ...rest } = report
  return JSON.stringify(rest)
}

export function payloadHash(report: Report): string {
  return createHash('sha256').update(canonicalAttestationPayload(report)).digest('hex')
}

export function signReport(report: Report, key = getSigningKey()): Report {
  const hash = payloadHash(report)
  const signature = sign(null, Buffer.from(hash, 'utf8'), key.privateKey).toString('base64url')
  const attestation: Attestation = {
    alg: 'Ed25519',
    keyId: key.keyId,
    signedAt: new Date().toISOString(),
    signature,
    payloadHash: hash,
    ...(key.ephemeral ? { ephemeral: true } : {}),
  }
  return { ...report, attestation }
}

export function verifyReportAttestation(
  report: Report,
  publicKeyPemOrDer: string | Buffer,
  expectedKeyId?: string,
): { ok: true; keyId: string } | { ok: false; reason: string } {
  const attestation = report.attestation
  if (!attestation) return { ok: false, reason: 'missing attestation' }
  if (attestation.alg !== 'Ed25519') return { ok: false, reason: 'unsupported alg' }
  if (expectedKeyId && attestation.keyId !== expectedKeyId) return { ok: false, reason: 'keyId mismatch' }
  const hash = payloadHash(report)
  if (hash !== attestation.payloadHash) return { ok: false, reason: 'payload hash mismatch' }
  let publicKey: KeyObject
  try {
    if (typeof publicKeyPemOrDer === 'string' && publicKeyPemOrDer.includes('BEGIN')) {
      publicKey = createPublicKey(publicKeyPemOrDer)
    } else {
      const der = typeof publicKeyPemOrDer === 'string'
        ? Buffer.from(publicKeyPemOrDer.replace(/\s+/g, ''), 'base64')
        : publicKeyPemOrDer
      publicKey = createPublicKey({ key: der, format: 'der', type: 'spki' })
    }
  } catch {
    return { ok: false, reason: 'invalid public key' }
  }
  const actualKeyId = keyIdFromPublic(publicKey)
  if (attestation.keyId !== actualKeyId) return { ok: false, reason: 'keyId mismatch' }
  try {
    const ok = verify(null, Buffer.from(attestation.payloadHash, 'utf8'), publicKey, Buffer.from(attestation.signature, 'base64url'))
    return ok ? { ok: true, keyId: attestation.keyId } : { ok: false, reason: 'bad signature' }
  } catch {
    return { ok: false, reason: 'verification error' }
  }
}

export function publicKeyResponse(key = getSigningKey()) {
  return {
    alg: 'Ed25519' as const,
    keyId: key.keyId,
    publicKeyPem: key.publicKeyPem,
    publicKeySpkiBase64: key.publicKeySpkiDer.toString('base64'),
    ephemeral: key.ephemeral,
  }
}
