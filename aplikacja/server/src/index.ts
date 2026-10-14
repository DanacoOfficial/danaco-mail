import express from 'express'
import cookieParser from 'cookie-parser'
import helmet from 'helmet'
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { config } from './config'
import './db'
import { authRouter } from './auth/routes'
import { webauthnRouter } from './auth/webauthn'
import { mailRouter } from './mail/routes'
import { hotmailRouter } from './hotmail/routes'
import { eadminRouter } from './eadmin/routes'

const here = path.dirname(fileURLToPath(import.meta.url))
const app = express()
app.set('trust proxy', 1)
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }))
app.use(express.json({ limit: '25mb' }))
app.use(cookieParser())

app.get('/health', (_req, res) => res.json({ ok: true, service: 'danaco-mail', ts: new Date().toISOString() }))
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

app.listen(config.port, config.host, () => console.log(`[danaco-mail] listening on ${config.host}:${config.port} env=${config.env} origin=${config.appOrigin} rpID=${config.rpID}`))
