// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const SERVER_ROOT = path.resolve(here, '..')

function loadEnvFile(p: string) {
  if (!fs.existsSync(p)) return
  for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/)
    if (!m) continue
    let val = m[2]
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1)
    if (process.env[m[1]] === undefined) process.env[m[1]] = val
  }
}
loadEnvFile(path.join(SERVER_ROOT, '.env'))

const DATA_DIR = path.resolve(SERVER_ROOT, process.env.DATA_DIR || './data')
fs.mkdirSync(DATA_DIR, { recursive: true })

const secretsPath = path.join(DATA_DIR, 'secrets.json')
let persisted: Record<string, string> = {}
if (fs.existsSync(secretsPath)) { try { persisted = JSON.parse(fs.readFileSync(secretsPath, 'utf8')) } catch { /* ignore */ } }
function ensureSecret(envKey: string, bytes = 32): string {
  const fromEnv = process.env[envKey]
  let v = fromEnv && !fromEnv.startsWith('CHANGEME') ? fromEnv : persisted[envKey]
  if (!v) {
    v = crypto.randomBytes(bytes).toString('hex')
    persisted[envKey] = v
    fs.writeFileSync(secretsPath, JSON.stringify(persisted, null, 2))
    try { fs.chmodSync(secretsPath, 0o600) } catch { /* win */ }
  }
  return v
}

export const config = {
  env: process.env.NODE_ENV || 'development',
  isProd: (process.env.NODE_ENV || 'development') === 'production',
  port: parseInt(process.env.PORT || '8090', 10),
  // Fala 2 (2026-10-07): nasluch tylko lokalnie - usluga stoi za Caddy. HOST nadpisuje.
  host: process.env.HOST || '127.0.0.1',
  appOrigin: process.env.APP_ORIGIN || 'http://localhost:5173',
  rpID: process.env.RP_ID || 'localhost',
  rpName: process.env.RP_NAME || 'Danaco Mail',
  sessionSecret: ensureSecret('SESSION_SECRET'),
  encKey: Buffer.from(ensureSecret('ENC_KEY'), 'hex'),
  dataDir: DATA_DIR,
  serverRoot: SERVER_ROOT,
}

// --- Obsługa wielu domen (WebAuthn RP per host) ---
const ALLOWED_HOSTS = (process.env.APP_HOSTS || 'mail.danaco-core.pl,mail.danaco-group.pl')
  .split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
export function rpForHost(host?: string): { rpID: string; origin: string } {
  const h = (host || '').split(':')[0].toLowerCase()
  if (h === 'localhost' || h === '127.0.0.1') return { rpID: 'localhost', origin: config.appOrigin }
  if (ALLOWED_HOSTS.includes(h)) return { rpID: h, origin: 'https://' + h }
  return { rpID: config.rpID, origin: config.appOrigin }
}
export const allowedHosts = ALLOWED_HOSTS
