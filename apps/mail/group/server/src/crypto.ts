// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import crypto from 'node:crypto'
import { config } from './config'

const ALG = 'aes-256-gcm'

/** AES-256-GCM encrypt -> base64(iv|tag|ciphertext). Used for IMAP/SMTP passwords. */
export function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv(ALG, config.encKey, iv)
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return Buffer.concat([iv, tag, ct]).toString('base64')
}
export function decryptSecret(enc: string): string {
  const raw = Buffer.from(enc, 'base64')
  const iv = raw.subarray(0, 12), tag = raw.subarray(12, 28), ct = raw.subarray(28)
  const decipher = crypto.createDecipheriv(ALG, config.encKey, iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8')
}

/** scrypt password/PIN hashing -> scrypt$N$r$p$salt$hash */
export function hashSecret(secret: string): string {
  const salt = crypto.randomBytes(16)
  const N = 16384, r = 8, p = 1
  const hash = crypto.scryptSync(secret, salt, 64, { N, r, p, maxmem: 64 * 1024 * 1024 })
  return `scrypt$${N}$${r}$${p}$${salt.toString('hex')}$${hash.toString('hex')}`
}
export function verifySecret(secret: string, stored: string): boolean {
  try {
    const [scheme, N, r, p, saltHex, hashHex] = stored.split('$')
    if (scheme !== 'scrypt') return false
    const expected = Buffer.from(hashHex, 'hex')
    const hash = crypto.scryptSync(secret, Buffer.from(saltHex, 'hex'), expected.length, { N: +N, r: +r, p: +p, maxmem: 64 * 1024 * 1024 })
    return crypto.timingSafeEqual(hash, expected)
  } catch { return false }
}

export function randomToken(bytes = 32): string { return crypto.randomBytes(bytes).toString('base64url') }
export function uuid(): string { return crypto.randomUUID() }
