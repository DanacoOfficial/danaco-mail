import nodemailer from 'nodemailer'
import { type Account, accountPassword, withImap } from './imap'

export interface OutgoingMessage {
  to: string[]; cc?: string[]; bcc?: string[]; subject: string
  html?: string; text?: string; inReplyTo?: string; references?: string[]
  attachments?: { filename: string; content: Buffer; contentType?: string }[]
  priority?: 'high' | 'normal' | 'low'; sensitivity?: string; readReceipt?: boolean; replyTo?: string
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
  const transport = nodemailer.createTransport({
    host: a.smtp_host, port: a.smtp_port, secure: !!a.smtp_secure,
    requireTLS: !a.smtp_secure && !!a.smtp_starttls,
    auth: { user: a.username, pass },
  })
  const common = buildCommon(a, msg)
  const info = await transport.sendMail(common)
  try {
    const builder = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: '\r\n' })
    const built: any = await builder.sendMail({ ...common, messageId: info.messageId })
    await appendToSent(a, built.message as Buffer)
  } catch { /* non-fatal */ }
  return { messageId: info.messageId, accepted: info.accepted, rejected: info.rejected }
}

export async function saveDraft(a: Account, msg: OutgoingMessage) {
  const builder = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: '\r\n' })
  const built: any = await builder.sendMail(buildCommon(a, msg) as any)
  await withImap(a, async (c) => {
    const list = await c.list()
    const drafts = list.find(f => f.specialUse === '\\Drafts')?.path || list.find(f => /draft|robocz/i.test(f.name))?.path
    if (drafts) await c.append(drafts, built.message as Buffer, ['\\Draft'])
  })
  return { ok: true }
}

async function appendToSent(a: Account, raw: Buffer) {
  await withImap(a, async (c) => {
    const list = await c.list()
    const sent = list.find(f => f.specialUse === '\\Sent')?.path || list.find(f => /sent|wys[lł]/i.test(f.name))?.path
    if (sent) await c.append(sent, raw, ['\\Seen'])
  })
}

export async function verifySmtp(cfg: { smtp_host: string; smtp_port: number; smtp_secure: number; smtp_starttls: number; username: string }, pass: string) {
  const transport = nodemailer.createTransport({
    host: cfg.smtp_host, port: cfg.smtp_port, secure: !!cfg.smtp_secure,
    requireTLS: !cfg.smtp_secure && !!cfg.smtp_starttls,
    auth: { user: cfg.username, pass },
  })
  await transport.verify()
  return { ok: true }
}
