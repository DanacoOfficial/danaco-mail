// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import { Router } from 'express'
import { z } from 'zod'
import rateLimit from 'express-rate-limit'
import { db } from '../db'
import { hashSecret, verifySecret, uuid } from '../crypto'
import { createSession, setSessionCookie, clearSession, authMiddleware, SESSION_COOKIE, type AuthedRequest } from './session'

export const authRouter = Router()
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 50, standardHeaders: true, legacyHeaders: false })

function issue(res: any, u: any, ua?: string) {
  const s = createSession(u.id, ua)
  setSessionCookie(res, s.id, s.expires)
  return { id: u.id, email: u.email, displayName: u.display_name }
}

const regSchema = z.object({
  email: z.string().email(),
  displayName: z.string().min(1).max(120).optional(),
  password: z.string().min(8).max(200),
})
// Rejestracja jest otwarta, więc dodatkowo ograniczona: 10 nowych kont na godzinę z jednego adresu IP.
const registerLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false })
// ALLOW_REGISTRATION=0 w środowisku usługi zamyka samodzielną rejestrację (domyślnie otwarta).
const registrationOpen = () => process.env.ALLOW_REGISTRATION !== '0'
authRouter.get('/config', (_req, res) => res.json({ registration: registrationOpen() }))
authRouter.post('/register', limiter, registerLimiter, (req, res) => {
  if (!registrationOpen()) return res.status(403).json({ error: 'registration_closed', detail: 'Rejestracja nowych użytkowników jest wyłączona.' })
  const p = regSchema.safeParse(req.body)
  if (!p.success) return res.status(400).json({ error: 'invalid', detail: p.error.flatten() })
  const email = p.data.email.toLowerCase()
  if (db.prepare('SELECT id FROM users WHERE email=?').get(email)) return res.status(409).json({ error: 'email_taken' })
  const id = uuid(); const now = new Date().toISOString()
  const name = p.data.displayName || email.split('@')[0]
  db.prepare('INSERT INTO users (id,email,display_name,password_hash,created_at,updated_at) VALUES (?,?,?,?,?,?)')
    .run(id, email, name, hashSecret(p.data.password), now, now)
  res.json({ ok: true, user: issue(res, { id, email, display_name: name }, req.headers['user-agent'] as string) })
})

const loginSchema = z.object({ email: z.string().email(), password: z.string() })
authRouter.post('/login', limiter, (req, res) => {
  const p = loginSchema.safeParse(req.body)
  if (!p.success) return res.status(400).json({ error: 'invalid' })
  const u = db.prepare('SELECT * FROM users WHERE email=?').get(p.data.email.toLowerCase()) as any
  if (!u || !u.password_hash || !verifySecret(p.data.password, u.password_hash)) return res.status(401).json({ error: 'bad_credentials' })
  res.json({ ok: true, user: issue(res, u, req.headers['user-agent'] as string) })
})

const pinSetSchema = z.object({ pin: z.string().regex(/^\d{4,12}$/) })
authRouter.post('/pin', authMiddleware, (req: AuthedRequest, res) => {
  const p = pinSetSchema.safeParse(req.body)
  if (!p.success) return res.status(400).json({ error: 'invalid_pin' })
  db.prepare('UPDATE users SET pin_hash=?, updated_at=? WHERE id=?').run(hashSecret(p.data.pin), new Date().toISOString(), req.userId)
  res.json({ ok: true })
})
authRouter.delete('/pin', authMiddleware, (req: AuthedRequest, res) => {
  db.prepare('UPDATE users SET pin_hash=NULL, updated_at=? WHERE id=?').run(new Date().toISOString(), req.userId)
  res.json({ ok: true })
})
const pinLoginSchema = z.object({ email: z.string().email(), pin: z.string() })
authRouter.post('/pin-login', limiter, (req, res) => {
  const p = pinLoginSchema.safeParse(req.body)
  if (!p.success) return res.status(400).json({ error: 'invalid' })
  const u = db.prepare('SELECT * FROM users WHERE email=?').get(p.data.email.toLowerCase()) as any
  if (!u || !u.pin_hash || !verifySecret(p.data.pin, u.pin_hash)) return res.status(401).json({ error: 'bad_pin' })
  res.json({ ok: true, user: issue(res, u, req.headers['user-agent'] as string) })
})

authRouter.post('/logout', (req: any, res) => { clearSession(res, req.cookies?.[SESSION_COOKIE]); res.json({ ok: true }) })

authRouter.get('/me', authMiddleware, (req: AuthedRequest, res) => {
  const row = db.prepare('SELECT pin_hash FROM users WHERE id=?').get(req.userId) as any
  const pk = db.prepare('SELECT COUNT(*) c FROM webauthn_credentials WHERE user_id=?').get(req.userId) as any
  res.json({ user: { id: req.user!.id, email: req.user!.email, displayName: req.user!.display_name }, hasPin: !!row?.pin_hash, passkeys: pk.c })
})
