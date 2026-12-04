// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import express, { type NextFunction, type Request, type Response } from 'express'
import cookieParser from 'cookie-parser'
import helmet from 'helmet'
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { config } from './config'
import { db, purgeExpired } from './db'
import { authRouter } from './auth/routes'
import { webauthnRouter } from './auth/webauthn'
import { mailRouter } from './mail/routes'
import { hotmailRouter } from './hotmail/routes'
import { eadminRouter } from './eadmin/routes'

const here = path.dirname(fileURLToPath(import.meta.url))
const startedAt = Date.now()
const app = express()
app.set('trust proxy', 1)
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }))
app.use(express.json({ limit: '25mb' }))
app.use(cookieParser())

// Dziennik żądań: tylko błędy serwera i wolne odpowiedzi (jedna linia na zdarzenie, bez treści i bez parametrów zapytania).
app.use((req, res, next) => {
  const t0 = Date.now()
  res.on('finish', () => {
    const ms = Date.now() - t0
    if (res.statusCode >= 500 || ms > 5000) console.warn(`[http] ${req.method} ${req.path} -> ${res.statusCode} ${ms}ms`)
  })
  next()
})
// Odpowiedzi API zależą od stanu skrzynki i sesji — przeglądarka i proxy nie mogą ich zatrzymywać.
app.use('/api', (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next() })

app.get('/health', (_req, res) => {
  try {
    db.prepare('SELECT 1').get()
    res.json({ ok: true, service: 'danaco-mail', ts: new Date().toISOString(), uptime: Math.round((Date.now() - startedAt) / 1000) })
  } catch (e: any) {
    res.status(503).json({ ok: false, service: 'danaco-mail', error: 'db_unavailable', detail: String(e?.message || e) })
  }
})
app.use('/api/auth/webauthn', webauthnRouter)
app.use('/api/auth', authRouter)
app.use('/api/mail', mailRouter)
app.use('/api/hotmail', hotmailRouter)
app.use('/api/eadmin', eadminRouter)

const webDist = path.resolve(here, '../../web/dist')
if (fs.existsSync(webDist)) {
  app.use(express.static(webDist, { setHeaders: (res, p) => {
    if (p.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate')
    else if (p.includes('assets')) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
  } }))
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path === '/health') return next()
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate')
    res.sendFile(path.join(webDist, 'index.html'))
  })
}

app.use((req, res) => { if (!res.headersSent) res.status(404).json({ error: 'not_found', path: req.path }) })

// Błędy parsera i oprogramowania warstwy pośredniej zwracamy jako JSON (domyślnie Express oddaje HTML ze stosem wywołań).
app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
  if (res.headersSent) return
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'too_large', detail: 'Żądanie jest zbyt duże (limit 25 MB).' })
  if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) return res.status(400).json({ error: 'invalid_json', detail: 'Nieprawidłowy JSON w treści żądania.' })
  console.error(`[http] nieobsłużony błąd ${req.method} ${req.path}:`, String(err?.stack || err))
  res.status(500).json({ error: 'internal', detail: 'Wewnętrzny błąd serwera.' })
})

process.on('unhandledRejection', (r) => console.error('[proces] nieobsłużone odrzucenie obietnicy:', String((r as any)?.stack || r)))
process.on('uncaughtException', (e) => { console.error('[proces] nieprzechwycony wyjątek:', String(e?.stack || e)); setTimeout(() => process.exit(1), 100) })

const server = app.listen(config.port, config.host, () => console.log(`[danaco-mail] listening on ${config.host}:${config.port} env=${config.env} origin=${config.appOrigin} rpID=${config.rpID}`))
server.on('error', (e: any) => { console.error('[danaco-mail] nie można nasłuchiwać:', String(e?.message || e)); process.exit(1) })

const purge = () => { try { const r = purgeExpired(); if (r.sessions || r.challenges) console.log(`[db] usunięto wygasłe sesje: ${r.sessions}, wyzwania: ${r.challenges}`) } catch (e: any) { console.warn('[db] czyszczenie nie powiodło się:', String(e?.message || e)) } }
purge()
setInterval(purge, 6 * 3600 * 1000).unref()

let stopping = false
function shutdown(sig: string) {
  if (stopping) return
  stopping = true
  console.log(`[danaco-mail] ${sig}: zamykanie`)
  server.close(() => { try { db.close() } catch { /* ignore */ } process.exit(0) })
  server.closeIdleConnections()                                     // połączenia keep-alive bez żądania nie blokują zamknięcia
  setTimeout(() => server.closeAllConnections(), 3000).unref()      // trwające żądania mają 3 s na zakończenie
  setTimeout(() => process.exit(0), 6000).unref()
}
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
