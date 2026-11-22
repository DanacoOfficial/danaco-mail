// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import { Router } from 'express'
import { z } from 'zod'
import rateLimit from 'express-rate-limit'
import { db } from '../db'
import { uuid, encryptSecret, decryptSecret } from '../crypto'
import { authMiddleware, type AuthedRequest } from '../auth/session'
import { PROVIDER_PRESETS, presetForEmail } from './presets'
import { getAccount, listFolders, listMessages, getMessage, getAttachment, getInline, setFlag, moveMessage, deleteMessage, testConnection,
  createFolder, renameFolder, deleteFolder, markAllSeen, emptyFolder, bulkFlag, bulkMove, bulkDelete, listThreads, searchAllFolders, dropClient, describeError, type Account } from './imap'
import { sendMail, saveDraft, removeDraft, verifySmtp } from './smtp'
import { startScheduler, toOutgoing } from './scheduler'
import { assertHostAllowed, HostNotAllowed } from './hostguard'
import { getFilters, putFilters, type SieveRule } from './sieve'
import { listEvents, saveEvent, deleteEvent, listContacts, saveContact, deleteContact } from './dav'

export const mailRouter = Router()
mailRouter.use(authMiddleware)

function publicAccount(a: any) {
  return {
    id: a.id, label: a.label, email: a.email, fromName: a.from_name, replyTo: a.reply_to,
    imapHost: a.imap_host, imapPort: a.imap_port, imapSecure: !!a.imap_secure,
    smtpHost: a.smtp_host, smtpPort: a.smtp_port, smtpSecure: !!a.smtp_secure, smtpStarttls: !!a.smtp_starttls,
    username: a.username, color: a.color, sortOrder: a.sort_order,
  }
}
function need(req: AuthedRequest, res: any): Account | null {
  const a = getAccount(req.userId!, req.params.accountId)
  if (!a) { res.status(404).json({ error: 'account_not_found' }); return null }
  return a
}
// Błąd serwera pocztowego → odpowiedź JSON: `error` (kategoria), `code` (stabilny kod), `detail` (opis dla użytkownika).
const ierr = (res: any, e: any, code = 502, tag = 'imap') => {
  const d = describeError(e)
  const status = d.code === 'not_found' ? 404 : code
  if (status >= 500) console.warn(`[${tag}] ${d.code}: ${d.detail}`)
  return res.status(status).json({ error: tag, code: d.code, detail: d.detail })
}
/** Sprawdza adresy serwerów konta; zwraca false (i odpowiada 400), gdy wskazują sieć wewnętrzną. */
async function hostsOk(res: any, ...hosts: (string | undefined)[]): Promise<boolean> {
  try { for (const h of hosts) if (h) await assertHostAllowed(h); return true }
  catch (e) { if (e instanceof HostNotAllowed) { res.status(400).json({ error: 'host_not_allowed', code: 'host_not_allowed', detail: e.message }); return false } throw e }
}

mailRouter.get('/presets', (_req, res) => res.json({ presets: PROVIDER_PRESETS }))
mailRouter.get('/preset', (req, res) => res.json({ preset: presetForEmail(String(req.query.email || '')) }))

mailRouter.get('/accounts', (req: AuthedRequest, res) => {
  const rows = db.prepare('SELECT * FROM email_accounts WHERE user_id=? ORDER BY sort_order, created_at').all(req.userId)
  res.json({ accounts: rows.map(publicAccount) })
})

const acctSchema = z.object({
  label: z.string().max(120).optional(),
  email: z.string().email(),
  fromName: z.string().max(120).optional(),
  replyTo: z.string().max(200).optional().or(z.literal('')),
  imapHost: z.string().min(1), imapPort: z.number().int().positive(), imapSecure: z.boolean().default(true),
  smtpHost: z.string().min(1), smtpPort: z.number().int().positive(), smtpSecure: z.boolean().default(false), smtpStarttls: z.boolean().default(true),
  username: z.string().min(1), password: z.string().min(1), color: z.string().max(20).optional(),
})
// Dodawanie i testowanie kont łączy serwer z dowolnym hostem zewnętrznym — limit prób chroni przed użyciem webmaila
// do zgadywania haseł na cudzych serwerach (i przed utratą reputacji adresu IP poczty).
const probeLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 40, standardHeaders: true, legacyHeaders: false })
const MAX_ACCOUNTS_PER_USER = 25
mailRouter.post('/accounts', probeLimiter, async (req: AuthedRequest, res) => {
  const p = acctSchema.safeParse(req.body)
  if (!p.success) return res.status(400).json({ error: 'invalid', detail: p.error.flatten() })
  const count = (db.prepare('SELECT COUNT(*) c FROM email_accounts WHERE user_id=?').get(req.userId) as { c: number }).c
  if (count >= MAX_ACCOUNTS_PER_USER) return res.status(400).json({ error: 'too_many_accounts', code: 'too_many_accounts', detail: `Limit kont pocztowych na użytkownika: ${MAX_ACCOUNTS_PER_USER}.` })
  if (!await hostsOk(res, p.data.imapHost, p.data.smtpHost)) return
  const d = p.data, id = uuid(), now = new Date().toISOString()
  db.prepare(`INSERT INTO email_accounts (id,user_id,label,email,from_name,reply_to,imap_host,imap_port,imap_secure,smtp_host,smtp_port,smtp_secure,smtp_starttls,username,secret_enc,color,sort_order,created_at,updated_at)
    VALUES (@id,@user_id,@label,@email,@from_name,@reply_to,@imap_host,@imap_port,@imap_secure,@smtp_host,@smtp_port,@smtp_secure,@smtp_starttls,@username,@secret_enc,@color,0,@now,@now)`)
    .run({ id, user_id: req.userId, label: d.label || d.email, email: d.email.toLowerCase(), from_name: d.fromName || '', reply_to: d.replyTo || '',
      imap_host: d.imapHost, imap_port: d.imapPort, imap_secure: d.imapSecure ? 1 : 0,
      smtp_host: d.smtpHost, smtp_port: d.smtpPort, smtp_secure: d.smtpSecure ? 1 : 0, smtp_starttls: d.smtpStarttls ? 1 : 0,
      username: d.username, secret_enc: encryptSecret(d.password), color: d.color || '#0b3d2e', now })
  res.json({ ok: true, account: publicAccount(getAccount(req.userId!, id)) })
})

const updSchema = acctSchema.partial()
mailRouter.put('/accounts/:accountId', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  const p = updSchema.safeParse(req.body); if (!p.success) return res.status(400).json({ error: 'invalid', detail: p.error.flatten() })
  if (!await hostsOk(res, p.data.imapHost, p.data.smtpHost)) return
  const d: any = p.data, fields: string[] = [], vals: any = { id: a.id }
  const map: Record<string, string> = { label: 'label', email: 'email', fromName: 'from_name', replyTo: 'reply_to', imapHost: 'imap_host', imapPort: 'imap_port', smtpHost: 'smtp_host', smtpPort: 'smtp_port', username: 'username', color: 'color' }
  for (const k of Object.keys(map)) if (d[k] !== undefined) { fields.push(`${map[k]}=@${map[k]}`); vals[map[k]] = d[k] }
  for (const [k, col] of [['imapSecure', 'imap_secure'], ['smtpSecure', 'smtp_secure'], ['smtpStarttls', 'smtp_starttls']] as const)
    if (d[k] !== undefined) { fields.push(`${col}=@${col}`); vals[col] = d[k] ? 1 : 0 }
  if (d.password) { fields.push('secret_enc=@secret_enc'); vals.secret_enc = encryptSecret(d.password) }
  fields.push('updated_at=@updated_at'); vals.updated_at = new Date().toISOString()
  db.prepare(`UPDATE email_accounts SET ${fields.join(',')} WHERE id=@id`).run(vals)
  await dropClient(a.id)   // połączenie z puli miało stare hasło/serwer — następne zapytanie otworzy nowe
  res.json({ ok: true, account: publicAccount(getAccount(req.userId!, a.id)) })
})
mailRouter.delete('/accounts/:accountId', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  db.prepare('DELETE FROM email_accounts WHERE id=?').run(a.id)
  db.prepare("DELETE FROM scheduled_messages WHERE account_id=? AND status IN ('pending','error')").run(a.id)
  await dropClient(a.id)
  res.json({ ok: true })
})
mailRouter.post('/accounts/:accountId/test', probeLimiter, async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  const pass = decryptSecret(a.secret_enc)
  const out: any = {}
  try { out.imap = await testConnection(a, pass) } catch (e: any) { const d = describeError(e); out.imap = { ok: false, error: d.detail, code: d.code } }
  try { out.smtp = await verifySmtp(a, pass) } catch (e: any) { const d = describeError(e); out.smtp = { ok: false, error: d.detail, code: d.code } }
  res.json(out)
})

const testSchema = z.object({
  imapHost: z.string(), imapPort: z.number().int().positive(), imapSecure: z.boolean().default(true),
  smtpHost: z.string().optional(), smtpPort: z.number().int().positive().optional(), smtpSecure: z.boolean().optional(), smtpStarttls: z.boolean().optional(),
  username: z.string(), password: z.string(),
})
mailRouter.post('/accounts-test', probeLimiter, async (req: AuthedRequest, res) => {
  const p = testSchema.safeParse(req.body); if (!p.success) return res.status(400).json({ error: 'invalid', detail: p.error.flatten() })
  if (!await hostsOk(res, p.data.imapHost, p.data.smtpHost)) return
  const d = p.data, out: any = {}
  try { out.imap = await testConnection({ imap_host: d.imapHost, imap_port: d.imapPort, imap_secure: d.imapSecure ? 1 : 0, username: d.username }, d.password) }
  catch (e: any) { const x = describeError(e); out.imap = { ok: false, error: x.detail, code: x.code } }
  if (d.smtpHost && d.smtpPort) {
    try { out.smtp = await verifySmtp({ smtp_host: d.smtpHost, smtp_port: d.smtpPort, smtp_secure: d.smtpSecure ? 1 : 0, smtp_starttls: d.smtpStarttls ? 1 : 0, username: d.username }, d.password) }
    catch (e: any) { const x = describeError(e); out.smtp = { ok: false, error: x.detail, code: x.code } }
  }
  res.json(out)
})

mailRouter.get('/:accountId/folders', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  try { res.json({ folders: await listFolders(a) }) } catch (e) { ierr(res, e) }
})
mailRouter.get('/:accountId/messages', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  try {
    res.json(await listMessages(a, String(req.query.folder || 'INBOX'), {
      limit: parseInt(String(req.query.limit || '50'), 10), offset: parseInt(String(req.query.offset || '0'), 10),
      search: req.query.search ? String(req.query.search) : undefined,
    }))
  } catch (e) { ierr(res, e) }
})
// Widok wątków/konwersacji — grupowanie po Message-ID / In-Reply-To / References (Fala C)
mailRouter.get('/:accountId/threads', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  try {
    res.json(await listThreads(a, String(req.query.folder || 'INBOX'), {
      limit: parseInt(String(req.query.limit || '50'), 10), offset: parseInt(String(req.query.offset || '0'), 10),
      scan: parseInt(String(req.query.scan || '500'), 10),
    }))
  } catch (e) { ierr(res, e) }
})
// Wyszukiwanie pełnotekstowe po wszystkich folderach konta (IMAP SEARCH / FTS Stalwarta)
mailRouter.get('/:accountId/search', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  const q = String(req.query.q || '').trim()
  if (!q) return res.status(400).json({ error: 'q_required' })
  try { res.json(await searchAllFolders(a, q, { limit: parseInt(String(req.query.limit || '100'), 10) })) } catch (e) { ierr(res, e) }
})
// Filtry Sieve (ManageSieve) — reguly po stronie serwera poczty; JSON <-> skrypt Sieve (Fala D / M2)
mailRouter.get('/:accountId/filters', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  try { res.json(await getFilters(a)) } catch (e) { ierr(res, e, 502, 'sieve') }
})
const filterCondSchema = z.object({ field: z.enum(['from', 'to', 'subject', 'body']), value: z.string().min(1).max(500) })
const filterRuleSchema = z.object({
  id: z.string().min(1).max(40),
  name: z.string().max(120).default(''),
  enabled: z.boolean().default(true),
  match: z.enum(['all', 'any']).default('all'),
  conditions: z.array(filterCondSchema).min(1).max(10),
  action: z.object({ type: z.enum(['move', 'markread', 'flag', 'discard']), folder: z.string().max(300).optional() }),
})
const vacationSchema = z.object({
  enabled: z.boolean(), subject: z.string().max(200).default(''), body: z.string().min(1).max(4000), days: z.number().int().min(1).max(30).default(7),
  addresses: z.array(z.string().email()).max(10).optional(),
})
const forwardSchema = z.object({ enabled: z.boolean(), address: z.string().email().max(200), keepCopy: z.boolean().default(true) })
// vacation/forward: pominięte = bez zmian, null = usuń, obiekt = ustaw (działają tylko przy aktywnym skrypcie, enabled=true).
const filtersSchema = z.object({
  enabled: z.boolean().default(true), rules: z.array(filterRuleSchema).max(50).default([]),
  vacation: vacationSchema.nullable().optional(), forward: forwardSchema.nullable().optional(),
})
mailRouter.put('/:accountId/filters', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  const p = filtersSchema.safeParse(req.body); if (!p.success) return res.status(400).json({ error: 'invalid', detail: p.error.flatten() })
  for (const r of p.data.rules) if (r.action.type === 'move' && !r.action.folder) return res.status(400).json({ error: 'invalid', detail: 'folder_required' })
  if (p.data.forward?.enabled && p.data.forward.address.toLowerCase() === a.email.toLowerCase()) return res.status(400).json({ error: 'invalid', detail: 'forward_to_self' })
  try { res.json(await putFilters(a, { enabled: p.data.enabled, rules: p.data.rules as SieveRule[], vacation: p.data.vacation, forward: p.data.forward })) } catch (e) { ierr(res, e, 502, 'sieve') }
})

// ---------- Kalendarz i kontakty — CalDAV/CardDAV przez Stalwart (Fala D / M3) ----------
const isoDate = /^\d{4}-\d{2}-\d{2}$/
const isoDateTime = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?Z?)?$/
const eventSchema = z.object({
  href: z.string().max(600).optional(), uid: z.string().max(200).optional(), etag: z.string().max(200).optional(),
  summary: z.string().min(1).max(500),
  start: z.string().regex(isoDateTime),
  end: z.string().regex(isoDateTime).optional().or(z.literal('')),
  location: z.string().max(500).optional(), description: z.string().max(5000).optional(),
})
mailRouter.get('/:accountId/calendar', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  const from = String(req.query.from || ''), to = String(req.query.to || '')
  if (!isoDate.test(from) || !isoDate.test(to)) return res.status(400).json({ error: 'range_required' })
  try { res.json({ events: await listEvents(a, from, to) }) } catch (e) { ierr(res, e, 502, 'dav') }
})
mailRouter.post('/:accountId/calendar', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  const p = eventSchema.omit({ href: true, etag: true }).safeParse(req.body); if (!p.success) return res.status(400).json({ error: 'invalid', detail: p.error.flatten() })
  try { res.json({ ok: true, event: await saveEvent(a, { ...p.data, end: p.data.end || null }) }) } catch (e) { ierr(res, e, 502, 'dav') }
})
mailRouter.put('/:accountId/calendar', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  const p = eventSchema.safeParse(req.body); if (!p.success) return res.status(400).json({ error: 'invalid', detail: p.error.flatten() })
  if (!p.data.href || !p.data.uid) return res.status(400).json({ error: 'invalid', detail: 'href_uid_required' })
  try { res.json({ ok: true, event: await saveEvent(a, { ...p.data, end: p.data.end || null }) }) } catch (e) { ierr(res, e, 502, 'dav') }
})
mailRouter.delete('/:accountId/calendar', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  const href = String(req.query.href || '')
  if (!href) return res.status(400).json({ error: 'href_required' })
  try { await deleteEvent(a, href); res.json({ ok: true }) } catch (e) { ierr(res, e, 502, 'dav') }
})
const contactSchema = z.object({
  href: z.string().max(600).optional(), uid: z.string().max(200).optional(), etag: z.string().max(200).optional(),
  fn: z.string().min(1).max(300),
  emails: z.array(z.string().max(200)).max(10).default([]),
  tels: z.array(z.string().max(50)).max(10).default([]),
  org: z.string().max(300).optional(), note: z.string().max(2000).optional(),
})
mailRouter.get('/:accountId/contacts', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  try { res.json({ contacts: await listContacts(a) }) } catch (e) { ierr(res, e, 502, 'dav') }
})
mailRouter.post('/:accountId/contacts', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  const p = contactSchema.omit({ href: true, etag: true }).safeParse(req.body); if (!p.success) return res.status(400).json({ error: 'invalid', detail: p.error.flatten() })
  try { res.json({ ok: true, contact: await saveContact(a, p.data) }) } catch (e) { ierr(res, e, 502, 'dav') }
})
mailRouter.put('/:accountId/contacts', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  const p = contactSchema.safeParse(req.body); if (!p.success) return res.status(400).json({ error: 'invalid', detail: p.error.flatten() })
  if (!p.data.href || !p.data.uid) return res.status(400).json({ error: 'invalid', detail: 'href_uid_required' })
  try { res.json({ ok: true, contact: await saveContact(a, p.data) }) } catch (e) { ierr(res, e, 502, 'dav') }
})
mailRouter.delete('/:accountId/contacts', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  const href = String(req.query.href || '')
  if (!href) return res.status(400).json({ error: 'href_required' })
  try { await deleteContact(a, href); res.json({ ok: true }) } catch (e) { ierr(res, e, 502, 'dav') }
})

mailRouter.get('/:accountId/message', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  const uid = parseInt(String(req.query.uid || ''), 10)
  if (!uid) return res.status(400).json({ error: 'uid_required' })
  try { res.json(await getMessage(a, String(req.query.folder || 'INBOX'), uid, req.query.markSeen !== '0')) } catch (e) { ierr(res, e) }
})
mailRouter.get('/:accountId/attachment', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  try {
    const att = await getAttachment(a, String(req.query.folder || 'INBOX'), parseInt(String(req.query.uid || ''), 10), parseInt(String(req.query.index || '0'), 10))
    // inline=1 (podgląd w ramce) tylko dla typów bezpiecznych w tej samej domenie; HTML, SVG i resztę zawsze pobieramy.
    const inline = req.query.inline === '1' && /^(application\/pdf|image\/(png|jpe?g|gif|webp|bmp|avif)|text\/plain|audio\/[\w.+-]+|video\/[\w.+-]+)(;|$)/i.test(att.contentType)
    res.setHeader('Content-Type', inline && /^text\//i.test(att.contentType) ? 'text/plain; charset=utf-8' : att.contentType)
    res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(att.filename)}`)
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.send(att.content)
  } catch (e) { ierr(res, e) }
})

// Obraz osadzony (cid:) do renderu w treści wiadomości. Zawsze same-origin — nie otwiera
// furtki na zasoby zdalne (blokada obrazów zewnętrznych działa niezależnie w kliencie).
mailRouter.get('/:accountId/inline', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  const cid = String(req.query.cid || '')
  if (!cid) return res.status(400).json({ error: 'cid_required' })
  try {
    const att = await getInline(a, String(req.query.folder || 'INBOX'), parseInt(String(req.query.uid || ''), 10), cid)
    res.setHeader('Content-Type', att.contentType)
    res.setHeader('Cache-Control', 'private, max-age=300')
    res.send(att.content)
  } catch (e) { ierr(res, e) }
})

const flagSchema = z.object({ folder: z.string(), uid: z.number().int(), flag: z.string(), value: z.boolean() })
mailRouter.post('/:accountId/flag', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  const p = flagSchema.safeParse(req.body); if (!p.success) return res.status(400).json({ error: 'invalid' })
  try { await setFlag(a, p.data.folder, p.data.uid, p.data.flag, p.data.value); res.json({ ok: true }) } catch (e) { ierr(res, e) }
})
const moveSchema = z.object({ folder: z.string(), uid: z.number().int(), dest: z.string() })
mailRouter.post('/:accountId/move', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  const p = moveSchema.safeParse(req.body); if (!p.success) return res.status(400).json({ error: 'invalid' })
  try { res.json(await moveMessage(a, p.data.folder, p.data.uid, p.data.dest)) } catch (e) { ierr(res, e) }
})
const delSchema = z.object({ folder: z.string(), uid: z.number().int() })
mailRouter.post('/:accountId/delete', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  const p = delSchema.safeParse(req.body); if (!p.success) return res.status(400).json({ error: 'invalid' })
  try { res.json(await deleteMessage(a, p.data.folder, p.data.uid)) } catch (e) { ierr(res, e) }
})
const sendSchema = z.object({
  to: z.array(z.string().email()).min(1), cc: z.array(z.string().email()).optional(), bcc: z.array(z.string().email()).optional(),
  subject: z.string().default(''), html: z.string().optional(), text: z.string().optional(),
  inReplyTo: z.string().optional(), references: z.array(z.string()).optional(),
  attachments: z.array(z.object({ filename: z.string(), contentBase64: z.string(), contentType: z.string().optional() })).optional(),
  priority: z.enum(['high', 'normal', 'low']).optional(), sensitivity: z.string().optional(), readReceipt: z.boolean().optional(), replyTo: z.string().optional(),
  draftUid: z.number().int().positive().optional(),   // szkic, który po wysłaniu ma zniknąć z folderu szkiców
})
mailRouter.post('/:accountId/send', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  const p = sendSchema.safeParse(req.body); if (!p.success) return res.status(400).json({ error: 'invalid', detail: p.error.flatten() })
  const d = p.data
  try {
    const sent = await sendMail(a, toOutgoing(d))
    let draftDeleted = false
    if (d.draftUid) { try { draftDeleted = await removeDraft(a, d.draftUid) } catch { /* szkic mógł już zniknąć — wysyłka się powiodła */ } }
    res.json({ ...sent, draftDeleted })
  } catch (e) { ierr(res, e, 502, 'smtp') }
})
mailRouter.post('/:accountId/draft', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  const p = sendSchema.partial({ to: true }).extend({ replaceUid: z.number().int().positive().optional() }).safeParse({ to: [], ...req.body })
  if (!p.success) return res.status(400).json({ error: 'invalid', detail: p.error.flatten() })
  try { res.json(await saveDraft(a, toOutgoing({ ...p.data, to: p.data.to || [] }), p.data.replaceUid)) } catch (e) { ierr(res, e, 502, 'imap') }
})
mailRouter.post('/:accountId/schedule', (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  const p = sendSchema.extend({ sendAt: z.string() }).safeParse(req.body); if (!p.success) return res.status(400).json({ error: 'invalid', detail: p.error.flatten() })
  // Harmonogram porównuje terminy jako napisy ISO-8601 w UTC — każdy termin sprowadzamy do tej postaci.
  const when = new Date(p.data.sendAt)
  if (isNaN(when.getTime())) return res.status(400).json({ error: 'invalid', detail: 'sendAt: nieprawidłowa data (oczekiwany format ISO-8601).' })
  const sendAt = when.toISOString()
  const id = uuid(), now = new Date().toISOString()
  db.prepare('INSERT INTO scheduled_messages (id,user_id,account_id,payload,send_at,status,created_at) VALUES (?,?,?,?,?,?,?)')
    .run(id, req.userId, a.id, JSON.stringify({ ...p.data, sendAt }), sendAt, 'pending', now)
  res.json({ ok: true, id, sendAt })
})
mailRouter.get('/scheduled', (req: AuthedRequest, res) => {
  // Domyślnie tylko oczekujące i w trakcie; `?failed=1` dodaje nieudane (z opisem błędu), aby UI mógł je pokazać.
  const statuses = req.query.failed === '1' ? "('pending','sending','error')" : "('pending','sending')"
  const rows = db.prepare(`SELECT id,account_id,send_at,status,payload,attempts,last_error FROM scheduled_messages WHERE user_id=? AND status IN ${statuses} ORDER BY send_at`).all(req.userId) as any[]
  res.json({ scheduled: rows.map(r => { const d = JSON.parse(r.payload); return { id: r.id, accountId: r.account_id, sendAt: r.send_at, status: r.status, subject: d.subject, to: d.to, attempts: r.attempts || 0, error: r.last_error || null } }) })
})
mailRouter.delete('/scheduled/:id', (req: AuthedRequest, res) => {
  db.prepare("DELETE FROM scheduled_messages WHERE id=? AND user_id=? AND status IN ('pending','error')").run(req.params.id, req.userId)
  res.json({ ok: true })
})

const folderSchema = z.object({ path: z.string().min(1) })
mailRouter.post('/:accountId/folders', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  const p = folderSchema.safeParse(req.body); if (!p.success) return res.status(400).json({ error: 'invalid' })
  try { res.json(await createFolder(a, p.data.path)) } catch (e) { ierr(res, e) }
})
mailRouter.put('/:accountId/folders', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  const p = z.object({ path: z.string().min(1), newPath: z.string().min(1) }).safeParse(req.body); if (!p.success) return res.status(400).json({ error: 'invalid' })
  try { res.json(await renameFolder(a, p.data.path, p.data.newPath)) } catch (e) { ierr(res, e) }
})
mailRouter.delete('/:accountId/folders', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  const p = folderSchema.safeParse(req.body); if (!p.success) return res.status(400).json({ error: 'invalid' })
  try { res.json(await deleteFolder(a, p.data.path)) } catch (e) { ierr(res, e) }
})
mailRouter.post('/:accountId/folder/seen-all', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  const p = folderSchema.safeParse({ path: req.body?.folder }); if (!p.success) return res.status(400).json({ error: 'invalid' })
  try { res.json(await markAllSeen(a, p.data.path)) } catch (e) { ierr(res, e) }
})
mailRouter.post('/:accountId/folder/empty', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  const p = folderSchema.safeParse({ path: req.body?.folder }); if (!p.success) return res.status(400).json({ error: 'invalid' })
  try { res.json(await emptyFolder(a, p.data.path)) } catch (e) { ierr(res, e) }
})
const bulkBase = z.object({ folder: z.string(), uids: z.array(z.number().int()).min(1) })
mailRouter.post('/:accountId/bulk/flag', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  const p = bulkBase.extend({ flag: z.string(), value: z.boolean() }).safeParse(req.body); if (!p.success) return res.status(400).json({ error: 'invalid' })
  try { res.json(await bulkFlag(a, p.data.folder, p.data.uids, p.data.flag, p.data.value)) } catch (e) { ierr(res, e) }
})
mailRouter.post('/:accountId/bulk/move', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  const p = bulkBase.extend({ dest: z.string() }).safeParse(req.body); if (!p.success) return res.status(400).json({ error: 'invalid' })
  try { res.json(await bulkMove(a, p.data.folder, p.data.uids, p.data.dest)) } catch (e) { ierr(res, e) }
})
mailRouter.post('/:accountId/bulk/delete', async (req: AuthedRequest, res) => {
  const a = need(req, res); if (!a) return
  const p = bulkBase.safeParse(req.body); if (!p.success) return res.status(400).json({ error: 'invalid' })
  try { res.json(await bulkDelete(a, p.data.folder, p.data.uids)) } catch (e) { ierr(res, e) }
})

mailRouter.get('/prefs', (req: AuthedRequest, res) => {
  const row = db.prepare('SELECT data FROM prefs WHERE user_id=?').get(req.userId) as any
  res.json(row ? JSON.parse(row.data) : {})
})
mailRouter.put('/prefs', (req: AuthedRequest, res) => {
  db.prepare('INSERT INTO prefs (user_id,data) VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data').run(req.userId, JSON.stringify(req.body || {}))
  res.json({ ok: true })
})

startScheduler()
