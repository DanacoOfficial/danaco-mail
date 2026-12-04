// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import { db } from '../db'
import { getAccount, describeError } from './imap'
import { sendMail, removeDraft } from './smtp'

export function toOutgoing(d: any) {
  return {
    to: d.to, cc: d.cc, bcc: d.bcc, subject: d.subject, html: d.html, text: d.text,
    inReplyTo: d.inReplyTo, references: d.references,
    priority: d.priority, sensitivity: d.sensitivity, readReceipt: d.readReceipt, replyTo: d.replyTo,
    attachments: d.attachments?.map((x: any) => ({ filename: x.filename, content: Buffer.from(x.contentBase64, 'base64'), contentType: x.contentType })),
  }
}

const TICK_MS = 15_000
const MAX_ATTEMPTS = 3
const STALE_SENDING_MS = 10 * 60 * 1000
const BACKOFF_MS = [2 * 60 * 1000, 10 * 60 * 1000]   // po 1. i 2. nieudanej próbie

let started = false
let running = false

/** Jeden obieg harmonogramu — wyeksportowany, by dało się go wywołać w testach. */
export async function schedulerTick(now = new Date()): Promise<number> {
  if (running) return 0          // poprzedni obieg jeszcze trwa (wolny SMTP) — nie dubluj wysyłek
  running = true
  let sent = 0
  try {
    const nowIso = now.toISOString()
    // Wiadomość „w trakcie wysyłki" od ponad 10 min to ślad po przerwanym procesie: wraca do kolejki
    // (jeśli ma jeszcze próby) albo kończy jako błąd.
    const stale = new Date(now.getTime() - STALE_SENDING_MS).toISOString()
    db.prepare(`UPDATE scheduled_messages SET status=CASE WHEN attempts+1>=? THEN 'error' ELSE 'pending' END, attempts=attempts+1,
      last_error='Wysyłka została przerwana (restart usługi)', updated_at=? WHERE status='sending' AND COALESCE(updated_at, created_at) < ?`).run(MAX_ATTEMPTS, nowIso, stale)

    const due = db.prepare(`SELECT * FROM scheduled_messages WHERE status='pending' AND COALESCE(retry_at, send_at) <= ? ORDER BY send_at LIMIT 10`).all(nowIso) as any[]
    for (const row of due) {
      const claimed = db.prepare("UPDATE scheduled_messages SET status='sending', updated_at=? WHERE id=? AND status='pending'").run(nowIso, row.id).changes
      if (!claimed) continue
      try {
        const a = getAccount(row.user_id, row.account_id)
        if (!a) {
          db.prepare("UPDATE scheduled_messages SET status='error', last_error=?, updated_at=? WHERE id=?").run('Konto pocztowe zostało usunięte.', new Date().toISOString(), row.id)
          continue
        }
        const payload = JSON.parse(row.payload)
        await sendMail(a, toOutgoing(payload))
        if (payload.draftUid) { try { await removeDraft(a, payload.draftUid) } catch { /* szkic mógł już zniknąć */ } }
        db.prepare("UPDATE scheduled_messages SET status='sent', last_error=NULL, updated_at=? WHERE id=?").run(new Date().toISOString(), row.id)
        sent++
      } catch (e: any) {
        const attempts = (row.attempts || 0) + 1
        const detail = describeError(e).detail
        if (attempts >= MAX_ATTEMPTS) {
          db.prepare("UPDATE scheduled_messages SET status='error', attempts=?, last_error=?, updated_at=? WHERE id=?").run(attempts, detail, new Date().toISOString(), row.id)
        } else {
          const retryAt = new Date(Date.now() + BACKOFF_MS[Math.min(attempts - 1, BACKOFF_MS.length - 1)]).toISOString()
          db.prepare("UPDATE scheduled_messages SET status='pending', attempts=?, retry_at=?, last_error=?, updated_at=? WHERE id=?").run(attempts, retryAt, detail, new Date().toISOString(), row.id)
        }
        console.warn('[scheduler] nieudana wysyłka zaplanowanej wiadomości', row.id, 'próba', attempts, detail)
      }
    }
  } catch (e: any) {
    console.error('[scheduler] błąd obiegu:', String(e?.message || e))
  } finally { running = false }
  return sent
}

export function startScheduler() {
  if (started) return; started = true
  const t = setInterval(() => { void schedulerTick() }, TICK_MS)
  t.unref()
}
