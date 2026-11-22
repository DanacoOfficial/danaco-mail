// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import { Router } from 'express'
import { db } from '../db'
import { config, rpForHost } from '../config'
import { randomToken } from '../crypto'
import { createSession, setSessionCookie, authMiddleware, type AuthedRequest } from './session'
import {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse,
} from '@simplewebauthn/server'

export const webauthnRouter = Router()
const WA_COOKIE = 'dm_wa'

function putChallenge(res: any, kind: string, challenge: string, userId?: string) {
  const id = randomToken(18)
  const expires = new Date(Date.now() + 5 * 60 * 1000).toISOString()
  db.prepare('INSERT INTO webauthn_challenges (id,user_id,challenge,kind,expires_at) VALUES (?,?,?,?,?)')
    .run(id, userId || null, challenge, kind, expires)
  res.cookie(WA_COOKIE, id, { httpOnly: true, secure: config.isProd, sameSite: 'lax', maxAge: 5 * 60 * 1000, path: '/' })
}
function takeChallenge(req: any, res: any, kind: string): any {
  const id = req.cookies?.[WA_COOKIE]
  if (!id) return null
  const row = db.prepare('SELECT * FROM webauthn_challenges WHERE id=?').get(id) as any
  db.prepare('DELETE FROM webauthn_challenges WHERE id=?').run(id)
  res.clearCookie(WA_COOKIE, { path: '/' })
  if (!row || row.kind !== kind || new Date(row.expires_at) < new Date()) return null
  return row
}

// ---- Passkey registration (must be logged in) ----
webauthnRouter.post('/register/options', authMiddleware, async (req: AuthedRequest, res) => {
  const rp = rpForHost(req.headers.host)
  const creds = db.prepare('SELECT id,transports FROM webauthn_credentials WHERE user_id=?').all(req.userId) as any[]
  const options = await generateRegistrationOptions({
    rpName: config.rpName, rpID: rp.rpID,
    userID: new Uint8Array(Buffer.from(req.userId!)),
    userName: req.user!.email, userDisplayName: req.user!.display_name || req.user!.email,
    attestationType: 'none',
    excludeCredentials: creds.map(c => ({ id: c.id, transports: c.transports ? JSON.parse(c.transports) : undefined })),
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'preferred' },
  })
  putChallenge(res, 'reg', options.challenge, req.userId)
  res.json(options)
})
webauthnRouter.post('/register/verify', authMiddleware, async (req: AuthedRequest, res) => {
  const rp = rpForHost(req.headers.host)
  const ch = takeChallenge(req, res, 'reg')
  if (!ch || ch.user_id !== req.userId) return res.status(400).json({ error: 'no_challenge' })
  let v
  try {
    v = await verifyRegistrationResponse({
      response: req.body.credential ?? req.body,
      expectedChallenge: ch.challenge, expectedOrigin: rp.origin, expectedRPID: rp.rpID,
    })
  } catch (e: any) { return res.status(400).json({ error: 'verify_failed', detail: String(e?.message || e) }) }
  if (!v.verified || !v.registrationInfo) return res.status(400).json({ error: 'not_verified' })
  const c = v.registrationInfo.credential
  db.prepare('INSERT OR REPLACE INTO webauthn_credentials (id,user_id,public_key,counter,transports,device_name,created_at) VALUES (?,?,?,?,?,?,?)')
    .run(c.id, req.userId, Buffer.from(c.publicKey), c.counter || 0, JSON.stringify(c.transports || []),
         String(req.body.deviceName || 'Passkey').slice(0, 60), new Date().toISOString())
  res.json({ ok: true })
})
webauthnRouter.get('/credentials', authMiddleware, (req: AuthedRequest, res) => {
  const rows = db.prepare('SELECT id,device_name,created_at FROM webauthn_credentials WHERE user_id=?').all(req.userId)
  res.json({ credentials: rows })
})

// ---- Passkey login (discoverable / usernameless) ----
webauthnRouter.post('/login/options', async (req, res) => {
  const rp = rpForHost(req.headers.host)
  const options = await generateAuthenticationOptions({ rpID: rp.rpID, userVerification: 'preferred' })
  putChallenge(res, 'auth', options.challenge)
  res.json(options)
})
webauthnRouter.post('/login/verify', async (req, res) => {
  const rp = rpForHost(req.headers.host)
  const ch = takeChallenge(req, res, 'auth')
  if (!ch) return res.status(400).json({ error: 'no_challenge' })
  const response = req.body.credential ?? req.body
  const cred = db.prepare('SELECT * FROM webauthn_credentials WHERE id=?').get(response.id) as any
  if (!cred) return res.status(401).json({ error: 'unknown_credential' })
  let v
  try {
    v = await verifyAuthenticationResponse({
      response, expectedChallenge: ch.challenge, expectedOrigin: rp.origin, expectedRPID: rp.rpID,
      credential: { id: cred.id, publicKey: new Uint8Array(cred.public_key), counter: cred.counter, transports: cred.transports ? JSON.parse(cred.transports) : undefined },
    })
  } catch (e: any) { return res.status(400).json({ error: 'verify_failed', detail: String(e?.message || e) }) }
  if (!v.verified) return res.status(401).json({ error: 'not_verified' })
  db.prepare('UPDATE webauthn_credentials SET counter=? WHERE id=?').run(v.authenticationInfo.newCounter, cred.id)
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(cred.user_id) as any
  const s = createSession(u.id, req.headers['user-agent'] as string)
  setSessionCookie(res, s.id, s.expires)
  res.json({ ok: true, user: { id: u.id, email: u.email, displayName: u.display_name } })
})
