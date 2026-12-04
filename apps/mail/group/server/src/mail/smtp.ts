// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import nodemailer from 'nodemailer'
import { type Account, accountPassword, withImap } from './imap'

export interface OutgoingMessage {
  to: string[]; cc?: string[]; bcc?: string[]; subject: string
  html?: string; text?: string; inReplyTo?: string; references?: string[]
  attachments?: { filename: string; content: Buffer; contentType?: string }[]
  priority?: 'high' | 'normal' | 'low'; sensitivity?: string; readReceipt?: boolean; replyTo?: string
}

// Limity czasu SMTP (ms). Wysyłka dużych załączników trwa, więc limit bezczynności gniazda jest szeroki,
// ale nieosiągalny serwer nie może wieszać żądania ani harmonogramu.
const SMTP_CONNECT_TIMEOUT_MS = 15_000
const SMTP_GREETING_TIMEOUT_MS = 15_000
const SMTP_SOCKET_TIMEOUT_MS = 120_000

function transportFor(cfg: { smtp_host: string; smtp_port: number; smtp_secure: number; smtp_starttls: number; username: string }, pass: string) {
  return nodemailer.createTransport({
    host: cfg.smtp_host, port: cfg.smtp_port, secure: !!cfg.smtp_secure,
    requireTLS: !cfg.smtp_secure && !!cfg.smtp_starttls,
    auth: { user: cfg.username, pass },
    connectionTimeout: SMTP_CONNECT_TIMEOUT_MS, greetingTimeout: SMTP_GREETING_TIMEOUT_MS, socketTimeout: SMTP_SOCKET_TIMEOUT_MS,
  })
}

function buildCommon(a: Account, msg: OutgoingMessage) {
  const headers: Record<string, string> = {}
  if (msg.sensitivity && msg.sensitivity !== 'normal') headers['Sensitivity'] = msg.sensitivity
  if (msg.readReceipt) { headers['Disposition-Notification-To'] = a.email; headers['Return-Receipt-To'] = a.email }
  return {
    from: a.from_name ? { name: a.from_name, address: a.email } : a.email,
    replyTo: msg.replyTo || a.reply_to || undefined,
    to: msg.to, cc: msg.cc, bcc: msg.bcc,
    subject: msg.subject, html: msg.html || undefined, text: msg.text || undefined,
    inReplyTo: msg.inReplyTo, references: msg.references,
    attachments: msg.attachments,
    priority: msg.priority && msg.priority !== 'normal' ? msg.priority : undefined,
    headers: Object.keys(headers).length ? headers : undefined,
  }
}

export async function sendMail(a: Account, msg: OutgoingMessage) {
  const pass = accountPassword(a)
  const transport = transportFor(a, pass)
  const common = buildCommon(a, msg)
  let info
  try { info = await transport.sendMail(common) } finally { transport.close() }
  // Kopia do „Wysłane" — wiadomość jest już wysłana, więc błąd zapisu kopii nie może zmienić wyniku wysyłki,
  // ale musi być widoczny (savedToSent=false), a nie połknięty po cichu.
  let savedToSent = false
  try {
    const builder = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: '\r\n', keepBcc: true } as any)
    const built: any = await builder.sendMail({ ...common, messageId: info.messageId })
    savedToSent = await appendToSent(a, built.message as Buffer)
  } catch (e: any) { console.warn('[smtp] nie zapisano kopii w Wysłanych:', String(e?.message || e)) }
  return { messageId: info.messageId, accepted: info.accepted, rejected: info.rejected, savedToSent }
}

export async function saveDraft(a: Account, msg: OutgoingMessage, replaceUid?: number) {
  const builder = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: '\r\n', keepBcc: true } as any)
  const built: any = await builder.sendMail(buildCommon(a, msg) as any)
  return withImap(a, async (c) => {
    const list = await c.list()
    const drafts = list.find(f => f.specialUse === '\\Drafts')?.path || list.find(f => /draft|robocz/i.test(f.name))?.path
    if (!drafts) throw new Error('Brak folderu szkiców na serwerze pocztowym.')
    const res: any = await c.append(drafts, built.message as Buffer, ['\\Draft', '\\Seen'])
    const uid: number | null = res && typeof res.uid === 'number' ? res.uid : null
    // Autozapis nadpisuje poprzednią wersję szkicu zamiast mnożyć kopie.
    if (replaceUid && Number.isInteger(replaceUid) && replaceUid > 0 && replaceUid !== uid) {
      let lock
      try { lock = await c.getMailboxLock(drafts); await c.messageDelete(String(replaceUid), { uid: true }) } catch { /* poprzednia wersja mogła już zniknąć */ } finally { lock?.release() }
    }
    return { ok: true, uid, folder: drafts }
  })
}

/** Usuwa szkic o danym UID z folderu szkiców (po wysłaniu wiadomości). Zwraca true, gdy folder istnieje. */
export async function removeDraft(a: Account, uid: number): Promise<boolean> {
  return withImap(a, async (c) => {
    const list = await c.list()
    const drafts = list.find(f => f.specialUse === '\\Drafts')?.path || list.find(f => /draft|robocz/i.test(f.name))?.path
    if (!drafts) return false
    const lock = await c.getMailboxLock(drafts)
    try { await c.messageDelete(String(uid), { uid: true }); return true } finally { lock.release() }
  })
}

async function appendToSent(a: Account, raw: Buffer): Promise<boolean> {
  return withImap(a, async (c) => {
    const list = await c.list()
    const sent = list.find(f => f.specialUse === '\\Sent')?.path || list.find(f => /sent|wys[lł]/i.test(f.name))?.path
    if (!sent) return false
    await c.append(sent, raw, ['\\Seen'])
    return true
  })
}

export async function verifySmtp(cfg: { smtp_host: string; smtp_port: number; smtp_secure: number; smtp_starttls: number; username: string }, pass: string) {
  const transport = transportFor(cfg, pass)
  try { await transport.verify() } finally { transport.close() }
  return { ok: true }
}
