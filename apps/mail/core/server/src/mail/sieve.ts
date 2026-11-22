// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Filtry Sieve — klient ManageSieve (RFC 5804) po czystym TCP/TLS, bez zewnętrznych zależności.
// Logowanie tymi samymi poświadczeniami, których backend używa do IMAP (konto pocztowe użytkownika).
// Reguły trzymamy jako prosty JSON; skrypt Sieve generujemy z JSON-a, a oryginał JSON-a
// zapisujemy w komentarzu na początku skryptu (bezstratny round-trip). Fala D / M2.
import net from 'node:net'
import tls from 'node:tls'
import type { Account } from './imap'
import { accountPassword } from './imap'

export const SIEVE_PORT = 4190
export const SIEVE_SCRIPT_NAME = 'danaco-filtry'
const TIMEOUT_MS = 20_000
const JSON_MARKER = '# DANACO-JSON: '

// ---------- model reguł (JSON) ----------
export type SieveField = 'from' | 'to' | 'subject' | 'body'
export type SieveActionType = 'move' | 'markread' | 'flag' | 'discard'
export interface SieveCondition { field: SieveField; value: string }
export interface SieveRule {
  id: string; name: string; enabled: boolean
  match: 'all' | 'any'
  conditions: SieveCondition[]
  action: { type: SieveActionType; folder?: string }
}
// Autoresponder („poza biurem") i automatyczne przekazywanie — wykonywane przed regułami; działają tylko, gdy skrypt jest aktywny.
export interface SieveVacation { enabled: boolean; subject: string; body: string; days: number; addresses?: string[] }
export interface SieveForward { enabled: boolean; address: string; keepCopy: boolean }
export interface SieveFilters {
  enabled: boolean; rules: SieveRule[]; hasScript: boolean; activeScript: string | null
  vacation: SieveVacation | null; forward: SieveForward | null
}
export interface SieveModel { rules: SieveRule[]; vacation: SieveVacation | null; forward: SieveForward | null }

// ---------- adres serwera ManageSieve ----------
// Stalwart (danaco-hotmail) jest osiągalny z danaco-data wyłącznie przez WireGuard (127.0.0.1);
// na publicznym adresie port 4190 jest zamknięty firewallem, dlatego mapujemy nazwę na WG.
function sieveHost(a: Account): string {
  const h = (a.imap_host || '').toLowerCase()
  if (h === 'mail.danaco-group.pl' || h === 'mail.danaco-core.pl' || h === 'localhost' || h === '127.0.0.1') return '127.0.0.1'
  return h
}
const isPrivate = (h: string) => /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)

// ---------- niskopoziomowy odbiór (linie + literały {n}) ----------
class Reader {
  private buf = Buffer.alloc(0)
  private waiter: (() => void) | null = null
  private err: Error | null = null
  push(d: Buffer) { this.buf = Buffer.concat([this.buf, d]); this.wake() }
  fail(e: Error) { if (!this.err) this.err = e; this.wake() }
  private wake() { const w = this.waiter; this.waiter = null; if (w) w() }
  private wait(): Promise<void> {
    if (this.err) return Promise.reject(this.err)
    return new Promise((res, rej) => { this.waiter = () => (this.err ? rej(this.err) : res()) })
  }
  async readLine(): Promise<string> {
    for (;;) {
      const i = this.buf.indexOf(0x0a) // \n
      if (i >= 0) {
        let line = this.buf.subarray(0, i).toString('utf8')
        this.buf = this.buf.subarray(i + 1)
        if (line.endsWith('\r')) line = line.slice(0, -1)
        return line
      }
      if (this.err) throw this.err
      await this.wait()
    }
  }
  async readBytes(n: number): Promise<Buffer> {
    for (;;) {
      if (this.buf.length >= n) { const out = this.buf.subarray(0, n); this.buf = this.buf.subarray(n); return Buffer.from(out) }
      if (this.err) throw this.err
      await this.wait()
    }
  }
}

interface RespItem { text: string; literal?: Buffer }
interface Resp { status: 'OK' | 'NO' | 'BYE'; text: string; items: RespItem[] }

// ---------- klient ManageSieve ----------
export class SieveClient {
  private sock!: net.Socket | tls.TLSSocket
  private reader = new Reader()
  private host: string

  constructor(host: string, private port = SIEVE_PORT) { this.host = host }

  private attach(s: net.Socket | tls.TLSSocket) {
    this.sock = s
    this.reader = new Reader()
    s.on('data', d => this.reader.push(d))
    s.on('error', e => this.reader.fail(e instanceof Error ? e : new Error(String(e))))
    s.on('close', () => this.reader.fail(new Error('Połączenie ManageSieve zamknięte')))
    s.setTimeout(TIMEOUT_MS, () => { this.reader.fail(new Error('ManageSieve: przekroczono czas oczekiwania')); s.destroy() })
  }

  // Odpowiedź serwera: linie (ewentualnie z literałami {n}) zakończone linią OK/NO/BYE.
  private async readResponse(): Promise<Resp> {
    const items: RespItem[] = []
    for (;;) {
      let line = await this.reader.readLine()
      let literal: Buffer | undefined
      let m: RegExpExecArray | null
      while ((m = /\{(\d+)\+?\}$/.exec(line))) {
        const lit = await this.reader.readBytes(parseInt(m[1], 10))
        literal = literal ? Buffer.concat([literal, lit]) : lit
        line = line.slice(0, m.index) + (await this.reader.readLine())
      }
      const s = /^(OK|NO|BYE)\b\s*(.*)$/i.exec(line.trim())
      if (s) return { status: s[1].toUpperCase() as Resp['status'], text: s[2] || '', items }
      items.push({ text: line, literal })
    }
  }

  private send(cmd: string) { this.sock.write(cmd + '\r\n') }
  private async command(cmd: string): Promise<Resp> {
    this.send(cmd)
    const r = await this.readResponse()
    if (r.status !== 'OK') throw new Error(`ManageSieve ${cmd.split(' ')[0]}: ${r.status} ${r.text}`.trim())
    return r
  }

  // Połączenie: powitanie -> STARTTLS (jeśli serwer oferuje) -> AUTHENTICATE PLAIN.
  async connect(username: string, password: string): Promise<void> {
    await new Promise<void>((res, rej) => {
      const s = net.connect({ host: this.host, port: this.port }, () => res())
      s.once('error', rej)
      this.attach(s)
    })
    const greet = await this.readResponse()
    if (greet.status !== 'OK') throw new Error(`ManageSieve: powitanie ${greet.status} ${greet.text}`)
    const caps = greet.items.map(i => i.text.toUpperCase())
    if (caps.some(c => c.startsWith('"STARTTLS"'))) {
      await this.command('STARTTLS')
      const plain = this.sock as net.Socket
      plain.removeAllListeners('data'); plain.removeAllListeners('error'); plain.removeAllListeners('close'); plain.setTimeout(0)
      await new Promise<void>((res, rej) => {
        const t = tls.connect({
          socket: plain,
          // Stalwart za WireGuard ma certyfikat self-signed — dla adresów prywatnych nie weryfikujemy łańcucha.
          rejectUnauthorized: !isPrivate(this.host),
          servername: net.isIP(this.host) ? undefined : this.host,
        }, () => res())
        t.once('error', rej)
        this.attach(t)
      })
      // Po STARTTLS serwer wysyła komplet możliwości jeszcze raz (zakończony OK).
      const again = await this.readResponse()
      if (again.status !== 'OK') throw new Error(`ManageSieve: po STARTTLS ${again.status} ${again.text}`)
    }
    const ir = Buffer.concat([Buffer.from([0]), Buffer.from(username, 'utf8'), Buffer.from([0]), Buffer.from(password, 'utf8')]).toString('base64')
    await this.command(`AUTHENTICATE "PLAIN" "${ir}"`)
  }

  async listScripts(): Promise<{ name: string; active: boolean }[]> {
    const r = await this.command('LISTSCRIPTS')
    const out: { name: string; active: boolean }[] = []
    for (const it of r.items) {
      const t = it.text.trim()
      const m = /^"((?:[^"\\]|\\.)*)"(\s+ACTIVE)?$/i.exec(t)
      if (m) out.push({ name: m[1].replace(/\\(.)/g, '$1'), active: !!m[2] })
      else if (it.literal) out.push({ name: it.literal.toString('utf8'), active: /\bACTIVE\b/i.test(t) })
    }
    return out
  }
  async getScript(name: string): Promise<string> {
    const r = await this.command(`GETSCRIPT ${quote(name)}`)
    const lit = r.items.find(i => i.literal)
    return lit && lit.literal ? lit.literal.toString('utf8') : ''
  }
  async putScript(name: string, content: string): Promise<void> {
    const body = Buffer.from(content, 'utf8')
    this.sock.write(`PUTSCRIPT ${quote(name)} {${body.length}+}\r\n`)
    this.sock.write(body)
    this.sock.write('\r\n')
    const r = await this.readResponse()
    if (r.status !== 'OK') throw new Error(`ManageSieve PUTSCRIPT: ${r.status} ${r.text}`.trim())
  }
  // SETACTIVE "" wyłącza aktywny skrypt (RFC 5804 §2.8)
  async setActive(name: string): Promise<void> { await this.command(`SETACTIVE ${quote(name)}`) }
  async deleteScript(name: string): Promise<void> { await this.command(`DELETESCRIPT ${quote(name)}`) }
  async logout(): Promise<void> { try { await this.command('LOGOUT') } catch { /* ignoruj */ } this.sock.destroy() }
  destroy() { try { this.sock.destroy() } catch { /* ignoruj */ } }
}

function quote(v: string): string { return '"' + v.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"' }

async function withSieve<T>(a: Account, fn: (c: SieveClient) => Promise<T>): Promise<T> {
  const c = new SieveClient(sieveHost(a))
  try {
    await c.connect(a.username, accountPassword(a))
    const r = await fn(c)
    await c.logout()
    return r
  } catch (e) {
    c.destroy()
    throw e
  }
}

// ---------- translacja JSON -> skrypt Sieve ----------
function condToTest(cnd: SieveCondition): string {
  switch (cnd.field) {
    case 'from': return `header :contains "from" ${quote(cnd.value)}`
    case 'to': return `header :contains ["to", "cc"] ${quote(cnd.value)}`
    case 'subject': return `header :contains "subject" ${quote(cnd.value)}`
    case 'body': return `body :contains ${quote(cnd.value)}`
  }
}
function actionToSieve(act: SieveRule['action']): string[] {
  switch (act.type) {
    case 'move': return [`fileinto ${quote(act.folder || 'INBOX')};`, 'stop;']
    case 'markread': return ['addflag "\\\\Seen";']
    case 'flag': return ['addflag "\\\\Flagged";']
    case 'discard': return ['discard;', 'stop;']
  }
}
function vacationToSieve(v: SieveVacation): string {
  const days = Math.min(Math.max(Math.round(v.days) || 7, 1), 30)
  const addr = (v.addresses || []).filter(a => /^[^\s"@]+@[^\s"@]+$/.test(a)).slice(0, 10)
  const body = (v.body || '').replace(/\r?\n/g, '\r\n')
  return `vacation :days ${days} :subject ${quote((v.subject || '').replace(/[\r\n]+/g, ' '))}${addr.length ? ` :addresses [${addr.map(quote).join(', ')}]` : ''} ${quote(body)};`
}
export function rulesToScript(rules: SieveRule[], extras: { vacation?: SieveVacation | null; forward?: SieveForward | null } = {}): string {
  const req = new Set<string>()
  const blocks: string[] = []
  const vac = extras.vacation && extras.vacation.enabled ? extras.vacation : null
  const fwd = extras.forward && extras.forward.enabled && extras.forward.address ? extras.forward : null
  if (fwd) {
    // :copy zachowuje domyślne „keep" i pozwala przejść do reguł; bez kopii przekazujemy i kończymy przetwarzanie.
    if (fwd.keepCopy) { req.add('copy'); blocks.push(`# Przekazywanie\r\nredirect :copy ${quote(fwd.address)};`) }
    else blocks.push(`# Przekazywanie (bez kopii)\r\nredirect ${quote(fwd.address)};\r\nstop;`)
  }
  if (vac) { req.add('vacation'); blocks.push(`# Autoresponder\r\n${vacationToSieve(vac)}`) }
  for (const r of rules) {
    if (!r.enabled || r.conditions.length === 0) continue
    for (const cnd of r.conditions) if (cnd.field === 'body') req.add('body')
    if (r.action.type === 'move') req.add('fileinto')
    if (r.action.type === 'markread' || r.action.type === 'flag') req.add('imap4flags')
    const tests = r.conditions.map(condToTest)
    const test = tests.length === 1 ? tests[0] : `${r.match === 'any' ? 'anyof' : 'allof'} (${tests.join(', ')})`
    const body = actionToSieve(r.action).map(l => '  ' + l).join('\r\n')
    blocks.push(`# Regula: ${(r.name || r.id).replace(/[\r\n]+/g, ' ')}\r\nif ${test} {\r\n${body}\r\n}`)
  }
  const lines: string[] = [
    '# Danaco Mail — filtry wygenerowane automatycznie z JSON poniżej. Nie edytuj ręcznie.',
    JSON_MARKER + JSON.stringify({ v: 2, rules, vacation: extras.vacation || null, forward: extras.forward || null }),
  ]
  if (req.size) lines.push(`require [${Array.from(req).sort().map(x => `"${x}"`).join(', ')}];`)
  lines.push('', ...blocks, '')
  return lines.join('\r\n')
}
export function scriptToModel(script: string): SieveModel | null {
  for (const raw of script.split(/\r?\n/)) {
    if (!raw.startsWith(JSON_MARKER)) continue
    try {
      const j = JSON.parse(raw.slice(JSON_MARKER.length))
      if (j && Array.isArray(j.rules)) return { rules: j.rules as SieveRule[], vacation: j.vacation || null, forward: j.forward || null }
    } catch { return null }
  }
  return null
}
export function scriptToRules(script: string): SieveRule[] | null { return scriptToModel(script)?.rules ?? null }

// ---------- operacje wysokiego poziomu (dla tras REST) ----------
export async function getFilters(a: Account): Promise<SieveFilters> {
  return withSieve(a, async (c) => {
    const scripts = await c.listScripts()
    const ours = scripts.find(s => s.name === SIEVE_SCRIPT_NAME)
    const active = scripts.find(s => s.active)
    if (!ours) return { enabled: false, rules: [], hasScript: false, activeScript: active ? active.name : null, vacation: null, forward: null }
    const model = scriptToModel(await c.getScript(SIEVE_SCRIPT_NAME))
    return { enabled: !!ours.active, rules: model?.rules || [], hasScript: true, activeScript: active ? active.name : null, vacation: model?.vacation || null, forward: model?.forward || null }
  })
}
// vacation/forward: undefined = zachowaj dotychczasowe ustawienie, null = usuń, obiekt = ustaw.
export async function putFilters(a: Account, data: { enabled: boolean; rules: SieveRule[]; vacation?: SieveVacation | null; forward?: SieveForward | null }): Promise<SieveFilters> {
  return withSieve(a, async (c) => {
    let current: SieveModel | null = null
    if (data.vacation === undefined || data.forward === undefined) {
      const ours = (await c.listScripts()).find(s => s.name === SIEVE_SCRIPT_NAME)
      if (ours) current = scriptToModel(await c.getScript(SIEVE_SCRIPT_NAME))
    }
    const vacation = data.vacation === undefined ? (current?.vacation || null) : data.vacation
    const forward = data.forward === undefined ? (current?.forward || null) : data.forward
    await c.putScript(SIEVE_SCRIPT_NAME, rulesToScript(data.rules, { vacation, forward }))
    await c.setActive(data.enabled ? SIEVE_SCRIPT_NAME : '')
    return { enabled: data.enabled, rules: data.rules, hasScript: true, activeScript: data.enabled ? SIEVE_SCRIPT_NAME : null, vacation, forward }
  })
}
