// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import { ImapFlow } from 'imapflow'
import { simpleParser, type AddressObject } from 'mailparser'
import { db } from '../db'
import { decryptSecret } from '../crypto'
import { parseSearchQuery, type SearchCriteria } from './search'
import { groupThreads } from './threads'

export interface Account {
  id: string; user_id: string; label: string; email: string; from_name: string; reply_to: string
  imap_host: string; imap_port: number; imap_secure: number
  smtp_host: string; smtp_port: number; smtp_secure: number; smtp_starttls: number
  username: string; secret_enc: string; color: string
}

export function getAccount(userId: string, accountId: string): Account | null {
  return (db.prepare('SELECT * FROM email_accounts WHERE id=? AND user_id=?').get(accountId, userId) as any) || null
}
export function accountPassword(a: Account): string { return decryptSecret(a.secret_enc) }

// Limity czasu połączeń IMAP (ms): bez nich zawieszony serwer zdalny blokuje kolejkę zapytań konta.
const IMAP_CONNECT_TIMEOUT_MS = 15_000
const IMAP_GREETING_TIMEOUT_MS = 12_000
const IMAP_SOCKET_TIMEOUT_MS = 150_000   // dłuższy niż IDLE_MS puli: bezczynne połączenie zamykamy sami, zanim zrobi to gniazdo

export function buildClient(a: { imap_host: string; imap_port: number; imap_secure: number; username: string }, pass: string): ImapFlow {
  const client = new ImapFlow({
    host: a.imap_host, port: a.imap_port, secure: !!a.imap_secure,
    auth: { user: a.username, pass },
    logger: false, emitLogs: false, clientInfo: { name: 'Danaco Mail', vendor: 'Danaco Group' },
    connectionTimeout: IMAP_CONNECT_TIMEOUT_MS, greetingTimeout: IMAP_GREETING_TIMEOUT_MS, socketTimeout: IMAP_SOCKET_TIMEOUT_MS,
    // Bez automatycznego IDLE: stan skrzynki odświeżamy jawnie (NOOP) przy każdym odczycie listy,
    // dzięki czemu „odśwież" zawsze widzi nowe wiadomości, a połączenie nie tkwi w trybie IDLE.
    disableAutoIdle: true,
  })
  // Zdarzenie „error" bez obsługi kończy cały proces Node — rozłączenie pojedynczego konta nie może go zabijać.
  client.on('error', (e: any) => { if (e?.code !== 'ETIMEOUT') console.warn('[imap] błąd połączenia:', e?.code || '', String(e?.message || e)) })
  return client
}

// ---------- serialized connection pool (1 reused connection per account) ----------
interface Pooled { client: ImapFlow; idle: NodeJS.Timeout | null }
const pool = new Map<string, Pooled>()
const locks = new Map<string, Promise<unknown>>()
const IDLE_MS = 120_000

async function ensure(a: Account): Promise<Pooled> {
  const cur = pool.get(a.id)
  if (cur && cur.client.usable) return cur
  if (cur) { try { await cur.client.logout() } catch { /* ignore */ } pool.delete(a.id) }
  const client = buildClient(a, accountPassword(a))
  try { await client.connect() } catch (e) { try { client.close() } catch { /* ignore */ } throw e }
  const p: Pooled = { client, idle: null }
  pool.set(a.id, p)
  return p
}
function touch(p: Pooled, id: string) {
  if (p.idle) clearTimeout(p.idle)
  p.idle = setTimeout(async () => { try { await p.client.logout() } catch { /* ignore */ } pool.delete(id) }, IDLE_MS)
}
/** Zamyka i usuwa z puli połączenie konta (po zmianie hasła/serwera albo usunięciu konta). */
export async function dropClient(accountId: string): Promise<void> {
  const p = pool.get(accountId)
  if (!p) return
  pool.delete(accountId)
  if (p.idle) clearTimeout(p.idle)
  try { await p.client.logout() } catch { try { p.client.close() } catch { /* ignore */ } }
}
// Błędy aplikacyjne (np. brak wiadomości) nie psują połączenia — nie ma powodu go zrywać.
const APP_ERRORS = new Set(['not_found', 'attachment_not_found', 'inline_not_found'])
export async function withImap<T>(a: Account, fn: (c: ImapFlow) => Promise<T>): Promise<T> {
  const prev = locks.get(a.id) || Promise.resolve()
  let release!: () => void
  const gate = new Promise<void>(r => { release = r })
  const tail = prev.then(() => gate)
  locks.set(a.id, tail)
  await prev.catch(() => {})
  try {
    const p = await ensure(a)
    try {
      const r = await fn(p.client)
      touch(p, a.id)
      return r
    } catch (e: any) {
      const keep = p.client.usable && (APP_ERRORS.has(String(e?.message)) || !!e?.responseStatus)
      if (keep) touch(p, a.id)
      else {
        try { await p.client.logout() } catch { try { p.client.close() } catch { /* ignore */ } }
        if (p.idle) clearTimeout(p.idle)
        if (pool.get(a.id) === p) pool.delete(a.id)
      }
      throw e
    }
  } finally {
    release()
    if (locks.get(a.id) === tail) locks.delete(a.id)   // bez tego mapa rosłaby o wpis na każde konto bez końca
  }
}

/** Ujednolicony opis błędu IMAP/SMTP dla API: stabilny kod + czytelny szczegół (bez haseł). */
export function describeError(e: any): { code: string; detail: string } {
  const raw = String(e?.responseText || e?.message || e || '')
  const c = String(e?.code || '')
  const smtp = Number(e?.responseCode) || 0
  if (smtp === 452 || /rate limit/i.test(raw)) return { code: 'rate_limited', detail: 'Serwer pocztowy ograniczył liczbę wiadomości do tego odbiorcy (limit na godzinę). Spróbuj ponownie później.' }
  if (smtp === 552 || /message size|too large/i.test(raw)) return { code: 'message_too_large', detail: 'Wiadomość przekracza limit rozmiaru serwera pocztowego (' + raw + ').' }
  if (c === 'EENVELOPE' || (smtp >= 550 && smtp <= 553 && /RCPT|MAIL/i.test(String(e?.command || '')))) return { code: 'recipient_rejected', detail: 'Serwer odrzucił nadawcę lub odbiorcę: ' + raw }
  if (c === 'EAUTH' || e?.authenticationFailed || /AUTHENTICATIONFAILED|Invalid credentials|authentication failed|535/i.test(raw + ' ' + (e?.response || ''))) {
    return { code: 'auth_failed', detail: 'Serwer odrzucił login lub hasło konta pocztowego. Zaktualizuj hasło w ustawieniach konta.' }
  }
  if (/ETIMEDOUT|ESOCKETTIMEDOUT|timeout|timed out/i.test(c + ' ' + raw)) return { code: 'timeout', detail: 'Serwer pocztowy nie odpowiedział w wymaganym czasie.' }
  if (/ECONNREFUSED|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|ECONNRESET|NoConnection/i.test(c + ' ' + raw)) return { code: 'connect_failed', detail: 'Nie można połączyć się z serwerem pocztowym (' + (c || 'brak połączenia') + ').' }
  if (/certificate|CERT_|TLS|SSL/i.test(c + ' ' + raw)) return { code: 'tls_failed', detail: 'Błąd szyfrowanego połączenia z serwerem pocztowym: ' + raw }
  if (/not_found|NONEXISTENT|doesn't exist|Mailbox not found/i.test(raw)) return { code: 'not_found', detail: raw }
  return { code: 'error', detail: raw || 'Nieznany błąd serwera pocztowego.' }
}

// ---------- helpers ----------
function fmtAddr(a: any) { return { name: a?.name || '', address: a?.address || '' } }
function addrList(list: any): { name: string; address: string }[] { return Array.isArray(list) ? list.map(fmtAddr) : [] }
function fromAddressObject(ao?: AddressObject | AddressObject[]): { name: string; address: string }[] {
  if (!ao) return []
  const arr = Array.isArray(ao) ? ao : [ao]
  const out: { name: string; address: string }[] = []
  for (const a of arr) for (const v of (a.value || [])) out.push({ name: v.name || '', address: v.address || '' })
  return out
}
function hasAttachments(node: any): boolean {
  if (!node) return false
  if (node.disposition && String(node.disposition).toLowerCase() === 'attachment') return true
  if (Array.isArray(node.childNodes)) return node.childNodes.some(hasAttachments)
  return false
}
// Identyfikatory wiadomości do wątkowania (Message-ID / In-Reply-To / References)
const stripId = (v?: string | null) => { const t = (v || '').trim(); return t ? t.replace(/^<|>$/g, '') : null }
function refsFromHeaders(h?: Buffer): string[] {
  if (!h) return []
  const m = /(?:^|\r?\n)references:((?:.|\r?\n[ \t])*)/i.exec(h.toString('utf8'))
  if (!m) return []
  return (m[1].match(/<[^<>]+>/g) || []).map(x => x.slice(1, -1))
}
function mapEnvelope(m: any) {
  const env = m.envelope || {}
  const flags: Set<string> = m.flags || new Set()
  const from = addrList(env.from)
  return {
    uid: m.uid,
    subject: env.subject || '(bez tematu)',
    from, fromText: from[0] ? (from[0].name || from[0].address) : '',
    to: addrList(env.to),
    date: (env.date instanceof Date ? env.date.toISOString() : env.date) || (m.internalDate instanceof Date ? m.internalDate.toISOString() : m.internalDate) || null,
    flags: Array.from(flags),
    seen: flags.has('\\Seen'), flagged: flags.has('\\Flagged'), answered: flags.has('\\Answered'), draft: flags.has('\\Draft'),
    size: m.size || 0,
    hasAttachments: hasAttachments(m.bodyStructure),
    messageId: stripId(env.messageId),
    inReplyTo: stripId(env.inReplyTo),
    references: refsFromHeaders(m.headers),
  }
}
const FETCH_LIST = { uid: true, envelope: true, flags: true, internalDate: true, size: true, bodyStructure: true, headers: ['references'] }

// Bez IDLE serwer nie wypycha zmian — NOOP przed odczytem listy dociąga świeże EXISTS/EXPUNGE/FLAGS.
async function refreshMailbox(c: ImapFlow) { try { await c.noop() } catch { /* błąd połączenia ujawni się w następnym poleceniu */ } }

// ---------- operations ----------
export async function listFolders(a: Account) {
  return withImap(a, async (c) => {
    // LIST-STATUS (RFC 5819) zwraca liczniki wszystkich folderów jednym poleceniem; gdy serwer go nie ma,
    // imapflow sam wraca do osobnych STATUS — wynik ten sam, ale bez N zapytań na serwerze z LIST-STATUS.
    let list: any[]
    try { list = await c.list({ statusQuery: { messages: true, unseen: true } }) } catch { list = await c.list() }
    const out: any[] = []
    for (const f of list) {
      const noselect = (f.flags as Set<string> | undefined)?.has('\\Noselect')
      let messages: number | null = null, unseen: number | null = null
      if (!noselect) {
        if (f.status && (f.status.messages !== undefined || f.status.unseen !== undefined)) { messages = f.status.messages ?? null; unseen = f.status.unseen ?? null }
        else { try { const st = await c.status(f.path, { messages: true, unseen: true }); messages = st.messages ?? null; unseen = st.unseen ?? null } catch { /* ignore */ } }
      }
      out.push({ path: f.path, name: f.name, delimiter: f.delimiter || '/', specialUse: f.specialUse || null, subscribed: f.subscribed !== false, messages, unseen })
    }
    return out
  })
}

export async function listMessages(a: Account, folder: string, opts: { limit?: number; offset?: number; search?: string } = {}) {
  const limit = Math.min(Math.max(opts.limit || 50, 1), 200)
  const offset = Math.max(opts.offset || 0, 0)
  return withImap(a, async (c) => {
    const lock = await c.getMailboxLock(folder)
    try {
      await refreshMailbox(c)
      if (opts.search && opts.search.trim()) {
        const { criteria, extraText, needsAttachment } = parseSearchQuery(opts.search)
        const all = await searchUids(c, criteria, extraText)
        if (needsAttachment) {          // IMAP nie ma kryterium załącznika — filtr po bodyStructure
          const scan = all.slice(0, 400)
          const items: any[] = []
          if (scan.length) for await (const m of c.fetch(scan.join(','), FETCH_LIST, { uid: true })) items.push(mapEnvelope(m))
          const withAtt = items.filter(i => i.hasAttachments).sort((x, y) => y.uid - x.uid)
          return { total: withAtt.length, offset, limit, messages: withAtt.slice(offset, offset + limit) }
        }
        const page = all.slice(offset, offset + limit)
        const items: any[] = []
        if (page.length) for await (const m of c.fetch(page.join(','), FETCH_LIST, { uid: true })) items.push(mapEnvelope(m))
        items.sort((x, y) => y.uid - x.uid)
        return { total: all.length, offset, limit, messages: items }
      }
      const mb = c.mailbox && typeof c.mailbox !== 'boolean' ? c.mailbox : null
      const total = mb ? mb.exists : 0
      const state = { uidNext: mb ? mb.uidNext : null, uidValidity: mb ? String(mb.uidValidity) : null }
      if (!total) return { total: 0, offset, limit, messages: [], ...state }
      const end = total - offset
      if (end < 1) return { total, offset, limit, messages: [], ...state }
      const start = Math.max(1, end - limit + 1)
      const items: any[] = []
      for await (const m of c.fetch(`${start}:${end}`, FETCH_LIST)) items.push(mapEnvelope(m))
      items.sort((x, y) => y.uid - x.uid)
      return { total, offset, limit, messages: items, ...state }
    } finally { lock.release() }
  })
}

export async function getMessage(a: Account, folder: string, uid: number, markSeen = true) {
  return withImap(a, async (c) => {
    const lock = await c.getMailboxLock(folder)
    try {
      const msg = await c.fetchOne(String(uid), { uid: true, source: true, flags: true }, { uid: true })
      if (!msg || !msg.source) throw new Error('not_found')
      const parsed = await simpleParser(msg.source as Buffer)
      const flags = (msg.flags as Set<string>) || new Set<string>()
      if (markSeen && !flags.has('\\Seen')) { try { await c.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true }); flags.add('\\Seen') } catch { /* ignore */ } }
      return {
        uid,
        subject: parsed.subject || '(bez tematu)',
        from: fromAddressObject(parsed.from), to: fromAddressObject(parsed.to), cc: fromAddressObject(parsed.cc),
        date: parsed.date ? parsed.date.toISOString() : null,
        messageId: parsed.messageId || null, inReplyTo: parsed.inReplyTo || null,
        references: Array.isArray(parsed.references) ? parsed.references : (parsed.references ? [parsed.references] : []),
        html: parsed.html || null, text: parsed.text || null,
        flags: Array.from(flags),
        attachments: (parsed.attachments || []).map((att, i) => ({
          index: i, filename: att.filename || `zalacznik-${i + 1}`, contentType: att.contentType || 'application/octet-stream',
          size: att.size || (att.content ? (att.content as Buffer).length : 0), cid: att.cid || null, inline: att.contentDisposition === 'inline',
        })),
      }
    } finally { lock.release() }
  })
}

export async function getAttachment(a: Account, folder: string, uid: number, index: number) {
  return withImap(a, async (c) => {
    const lock = await c.getMailboxLock(folder)
    try {
      const msg = await c.fetchOne(String(uid), { uid: true, source: true }, { uid: true })
      if (!msg || !msg.source) throw new Error('not_found')
      const parsed = await simpleParser(msg.source as Buffer)
      const att = (parsed.attachments || [])[index]
      if (!att) throw new Error('attachment_not_found')
      return { filename: att.filename || `zalacznik-${index + 1}`, contentType: att.contentType || 'application/octet-stream', content: att.content as Buffer }
    } finally { lock.release() }
  })
}

// Zwraca załącznik osadzony (inline) o podanym Content-ID (cid:) — do renderu obrazów w treści.
export async function getInline(a: Account, folder: string, uid: number, cid: string) {
  const wanted = cid.replace(/^<|>$/g, '').trim().toLowerCase()
  return withImap(a, async (c) => {
    const lock = await c.getMailboxLock(folder)
    try {
      const msg = await c.fetchOne(String(uid), { uid: true, source: true }, { uid: true })
      if (!msg || !msg.source) throw new Error('not_found')
      const parsed = await simpleParser(msg.source as Buffer)
      const att = (parsed.attachments || []).find(x => (x.cid || '').replace(/^<|>$/g, '').trim().toLowerCase() === wanted)
      if (!att) throw new Error('inline_not_found')
      return { filename: att.filename || 'inline', contentType: att.contentType || 'application/octet-stream', content: att.content as Buffer }
    } finally { lock.release() }
  })
}

export async function setFlag(a: Account, folder: string, uid: number, flag: string, value: boolean) {
  return withImap(a, async (c) => {
    const lock = await c.getMailboxLock(folder)
    try {
      if (value) await c.messageFlagsAdd(String(uid), [flag], { uid: true })
      else await c.messageFlagsRemove(String(uid), [flag], { uid: true })
      return true
    } finally { lock.release() }
  })
}

async function specialFolder(c: ImapFlow, use: string): Promise<string | null> {
  const list = await c.list()
  return list.find(f => f.specialUse === use)?.path || null
}

export async function moveMessage(a: Account, src: string, uid: number, dest: string) {
  return withImap(a, async (c) => {
    const lock = await c.getMailboxLock(src)
    try { const r = await c.messageMove(String(uid), dest, { uid: true }); return { moved: true, to: dest, uidMap: uidMapOf(r) } } finally { lock.release() }
  })
}

// Mapa starych UID na nowe (COPYUID) — pozwala interfejsowi odnaleźć przeniesioną wiadomość i ją cofnąć.
function uidMapOf(r: any): Record<string, number> {
  const out: Record<string, number> = {}
  const m = r && r.uidMap
  if (m && typeof m.forEach === 'function') m.forEach((to: number, from: number) => { out[String(from)] = to })
  return out
}

export async function deleteMessage(a: Account, folder: string, uid: number) {
  return withImap(a, async (c) => {
    const trash = await specialFolder(c, '\\Trash')
    const lock = await c.getMailboxLock(folder)
    try {
      if (trash && trash !== folder) { const r = await c.messageMove(String(uid), trash, { uid: true }); return { moved: true, to: trash, uidMap: uidMapOf(r) } }
      await c.messageDelete(String(uid), { uid: true })
      return { deleted: true }
    } finally { lock.release() }
  })
}

// ---------- folder operations ----------
export async function createFolder(a: Account, path: string) {
  return withImap(a, async (c) => { await c.mailboxCreate(path); return { ok: true, path } })
}
export async function renameFolder(a: Account, path: string, newPath: string) {
  return withImap(a, async (c) => { await c.mailboxRename(path, newPath); return { ok: true, path: newPath } })
}
export async function deleteFolder(a: Account, path: string) {
  return withImap(a, async (c) => { await c.mailboxDelete(path); return { ok: true } })
}
export async function markAllSeen(a: Account, folder: string) {
  return withImap(a, async (c) => {
    const lock = await c.getMailboxLock(folder)
    try { await c.messageFlagsAdd('1:*', ['\\Seen']); return { ok: true } } finally { lock.release() }
  })
}
export async function emptyFolder(a: Account, folder: string) {
  return withImap(a, async (c) => {
    const trash = await specialFolder(c, '\\Trash')
    const lock = await c.getMailboxLock(folder)
    try {
      if (trash && trash !== folder) { try { await c.messageMove('1:*', trash); return { moved: true } } catch { /* fallthrough */ } }
      await c.messageDelete('1:*'); return { deleted: true }
    } finally { lock.release() }
  })
}
export async function bulkFlag(a: Account, folder: string, uids: number[], flag: string, value: boolean) {
  if (!uids.length) return { ok: true }
  return withImap(a, async (c) => {
    const lock = await c.getMailboxLock(folder)
    try { const s = uids.join(','); if (value) await c.messageFlagsAdd(s, [flag], { uid: true }); else await c.messageFlagsRemove(s, [flag], { uid: true }); return { ok: true } } finally { lock.release() }
  })
}
export async function bulkMove(a: Account, folder: string, uids: number[], dest: string) {
  if (!uids.length) return { ok: true }
  return withImap(a, async (c) => {
    const lock = await c.getMailboxLock(folder)
    try { const r = await c.messageMove(uids.join(','), dest, { uid: true }); return { ok: true, to: dest, uidMap: uidMapOf(r) } } finally { lock.release() }
  })
}
export async function bulkDelete(a: Account, folder: string, uids: number[]) {
  if (!uids.length) return { ok: true }
  return withImap(a, async (c) => {
    const trash = await specialFolder(c, '\\Trash')
    const lock = await c.getMailboxLock(folder)
    try {
      const s = uids.join(',')
      if (trash && trash !== folder) { const r = await c.messageMove(s, trash, { uid: true }); return { moved: true, to: trash, uidMap: uidMapOf(r) } }
      await c.messageDelete(s, { uid: true }); return { deleted: true }
    } finally { lock.release() }
  })
}

// UID-y spełniające kryteria; dodatkowe frazy TEXT przecinane po UID-ach (AND)
async function searchUids(c: ImapFlow, criteria: SearchCriteria, extraText: string[]): Promise<number[]> {
  let uids = new Set<number>((((await c.search(criteria as any, { uid: true })) || []) as number[]))
  for (const t of extraText) {
    if (!uids.size) break
    const r = new Set<number>((((await c.search({ text: t } as any, { uid: true })) || []) as number[]))
    uids = new Set([...uids].filter(u => r.has(u)))
  }
  return [...uids].sort((x, y) => y - x)
}

// ---------- wątki / wyszukiwanie pełnotekstowe (Fala C) ----------
// Wątki: skanujemy do `scan` najnowszych wiadomości folderu i grupujemy po
// Message-ID / In-Reply-To / References (groupThreads — logika czysta, testowana jednostkowo).
export async function listThreads(a: Account, folder: string, opts: { limit?: number; offset?: number; scan?: number } = {}) {
  const limit = Math.min(Math.max(opts.limit || 50, 1), 200)
  const offset = Math.max(opts.offset || 0, 0)
  const scan = Math.min(Math.max(opts.scan || 500, 50), 1000)
  return withImap(a, async (c) => {
    const lock = await c.getMailboxLock(folder)
    try {
      await refreshMailbox(c)
      const mb = c.mailbox && typeof c.mailbox !== 'boolean' ? c.mailbox : null
      const total = mb ? mb.exists : 0
      if (!total) return { totalThreads: 0, totalMessages: 0, scanned: 0, offset, limit, threads: [] }
      const start = Math.max(1, total - scan + 1)
      const rows: any[] = []
      for await (const m of c.fetch(`${start}:${total}`, FETCH_LIST)) rows.push(mapEnvelope(m))
      const groups = groupThreads(rows)
      const page = groups.slice(offset, offset + limit)
      return {
        totalThreads: groups.length, totalMessages: total, scanned: rows.length, offset, limit,
        threads: page.map(g => ({
          id: g[0].messageId || `uid:${g[0].uid}`,
          subject: g[0].subject, date: g[0].date, count: g.length,
          unseen: g.filter((x: any) => !x.seen).length,
          flagged: g.some((x: any) => x.flagged),
          hasAttachments: g.some((x: any) => x.hasAttachments),
          messages: g,
        })),
      }
    } finally { lock.release() }
  })
}

// Wyszukiwanie pełnotekstowe po wszystkich folderach konta (IMAP SEARCH; indeks FTS
// utrzymuje serwer Stalwart). Wyniki scalone, z polem `folder`, od najnowszych.
export async function searchAllFolders(a: Account, query: string, opts: { limit?: number; perFolder?: number } = {}) {
  const limit = Math.min(Math.max(opts.limit || 100, 1), 300)
  const perFolder = Math.min(Math.max(opts.perFolder || 60, 1), 200)
  const { criteria, extraText, needsAttachment } = parseSearchQuery(query)
  return withImap(a, async (c) => {
    const folders = (await c.list()).filter(f => !(f.flags as Set<string> | undefined)?.has('\\Noselect'))
    const out: any[] = []
    for (const f of folders) {
      let lock
      try { lock = await c.getMailboxLock(f.path) } catch { continue }
      try {
        const pick = (await searchUids(c, criteria, extraText)).slice(0, perFolder)
        if (pick.length) for await (const m of c.fetch(pick.join(','), FETCH_LIST, { uid: true })) {
          const row = mapEnvelope(m)
          if (needsAttachment && !row.hasAttachments) continue
          out.push({ ...row, folder: f.path })
        }
      } catch { /* pomiń folder z błędem */ } finally { lock.release() }
    }
    out.sort((x, y) => (y.date || '').localeCompare(x.date || ''))
    return { total: out.length, query, messages: out.slice(0, limit) }
  })
}

export async function testConnection(cfg: { imap_host: string; imap_port: number; imap_secure: number; username: string }, pass: string) {
  const client = buildClient(cfg, pass)
  await client.connect()
  const list = await client.list()
  await client.logout()
  return { ok: true, folders: list.length }
}
