'use strict'
/**
 * Authenticated encryption for credentials at rest (WhatsApp access tokens,
 * integration secrets). AES-256-GCM with a random 96-bit IV per value.
 *
 * Key: INTEGRATIONS_ENCRYPTION_KEY = 32 random bytes, base64-encoded
 *   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
 *
 * Fails closed: without a valid key nothing is encrypted or decrypted, and
 * callers must treat the integration as unavailable. Plaintext is never
 * returned by API responses or written to logs.
 *
 * Stored format: "v1:<iv b64>:<tag b64>:<ciphertext b64>"
 */
const crypto = require('crypto')

class SecretBoxError extends Error {}

function getKey(env = process.env) {
  const raw = env.INTEGRATIONS_ENCRYPTION_KEY
  if (!raw) throw new SecretBoxError('INTEGRATIONS_ENCRYPTION_KEY is not set — integration credentials cannot be stored')
  const key = Buffer.from(raw, 'base64')
  if (key.length !== 32) throw new SecretBoxError('INTEGRATIONS_ENCRYPTION_KEY must be 32 bytes, base64-encoded')
  return key
}

function encrypt(plaintext, env) {
  if (typeof plaintext !== 'string' || !plaintext) throw new SecretBoxError('nothing to encrypt')
  const key = getKey(env)
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), ct.toString('base64')].join(':')
}

function decrypt(stored, env) {
  const parts = String(stored || '').split(':')
  if (parts.length !== 4 || parts[0] !== 'v1') throw new SecretBoxError('unrecognised ciphertext format')
  const key = getKey(env)
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(parts[1], 'base64'))
  decipher.setAuthTag(Buffer.from(parts[2], 'base64'))
  try {
    return Buffer.concat([decipher.update(Buffer.from(parts[3], 'base64')), decipher.final()]).toString('utf8')
  } catch { throw new SecretBoxError('credential could not be decrypted (wrong key or tampered value)') }
}

/** Last 4 characters only, for UI display ("••••abcd"). */
const mask = s => (s ? `••••${String(s).slice(-4)}` : null)

module.exports = { encrypt, decrypt, mask, SecretBoxError }
