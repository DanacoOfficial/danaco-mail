// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import type { Request, Response, NextFunction } from 'express'
import { db } from '../db'
import { randomToken } from '../crypto'
import { config } from '../config'

export const SESSION_COOKIE = 'dm_session'
const TTL_MS = 1000 * 60 * 60 * 24 * 30

export function createSession(userId: string, ua?: string) {
  const id = randomToken(32)
  const now = new Date()
  const expires = new Date(now.getTime() + TTL_MS)
  db.prepare('INSERT INTO sessions (id,user_id,created_at,expires_at,user_agent) VALUES (?,?,?,?,?)')
    .run(id, userId, now.toISOString(), expires.toISOString(), ua || '')
  return { id, expires }
}
export function setSessionCookie(res: Response, id: string, expires: Date) {
  res.cookie(SESSION_COOKIE, id, { httpOnly: true, secure: config.isProd, sameSite: 'lax', expires, path: '/' })
}
export function clearSession(res: Response, id?: string) {
  if (id) db.prepare('DELETE FROM sessions WHERE id=?').run(id)
  res.clearCookie(SESSION_COOKIE, { path: '/' })
}

export interface AuthedRequest extends Request {
  userId?: string; sessionId?: string; user?: { id: string; email: string; display_name: string }
}
export function authMiddleware(req: AuthedRequest, res: Response, next: NextFunction) {
  const sid = req.cookies?.[SESSION_COOKIE]
  if (!sid) return res.status(401).json({ error: 'unauthenticated' })
  const sess = db.prepare('SELECT * FROM sessions WHERE id=?').get(sid) as any
  if (!sess || new Date(sess.expires_at) < new Date()) {
    if (sess) db.prepare('DELETE FROM sessions WHERE id=?').run(sid)
    return res.status(401).json({ error: 'session_expired' })
  }
  const user = db.prepare('SELECT id,email,display_name FROM users WHERE id=?').get(sess.user_id) as any
  if (!user) return res.status(401).json({ error: 'no_user' })
  req.userId = user.id; req.sessionId = sid; req.user = user
  next()
}
