import { db } from '../db'
import { getAccount } from './imap'
import { sendMail } from './smtp'

function toOutgoing(d: any) {
  return {
    to: d.to, cc: d.cc, bcc: d.bcc, subject: d.subject, html: d.html, text: d.text,
    inReplyTo: d.inReplyTo, references: d.references,
    priority: d.priority, sensitivity: d.sensitivity, readReceipt: d.readReceipt, replyTo: d.replyTo,
    attachments: d.attachments?.map((x: any) => ({ filename: x.filename, content: Buffer.from(x.contentBase64, 'base64'), contentType: x.contentType })),
  }
}

let started = false
export function startScheduler() {
  if (started) return; started = true
  setInterval(async () => {
    const now = new Date().toISOString()
    let due: any[] = []
    try { due = db.prepare("SELECT * FROM scheduled_messages WHERE status='pending' AND send_at<=? ORDER BY send_at LIMIT 10").all(now) as any[] } catch { return }
    for (const row of due) {
      db.prepare("UPDATE scheduled_messages SET status='sending' WHERE id=?").run(row.id)
      try {
        const a = getAccount(row.user_id, row.account_id)
        if (!a) { db.prepare("UPDATE scheduled_messages SET status='error' WHERE id=?").run(row.id); continue }
        await sendMail(a, toOutgoing(JSON.parse(row.payload)))
        db.prepare("UPDATE scheduled_messages SET status='sent' WHERE id=?").run(row.id)
      } catch { db.prepare("UPDATE scheduled_messages SET status='error' WHERE id=?").run(row.id) }
    }
  }, 30000)
}
