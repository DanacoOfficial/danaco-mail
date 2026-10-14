export function fmtDate(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso), now = new Date()
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })
  const y = new Date(now); y.setDate(now.getDate() - 1)
  if (d.toDateString() === y.toDateString()) return 'wczoraj'
  if (d.getFullYear() === now.getFullYear()) return d.toLocaleDateString('pl-PL', { day: '2-digit', month: 'short' })
  return d.toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric' })
}
export function fmtFull(iso: string | null): string { return iso ? new Date(iso).toLocaleString('pl-PL', { dateStyle: 'long', timeStyle: 'short' }) : '' }
export function fmtSize(n: number): string { return n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(0) + ' KB' : (n / 1048576).toFixed(1) + ' MB' }
export function initials(s: string): string { const p = (s || '?').trim().split(/\s+/); return (((p[0]?.[0] || '') + (p[1]?.[0] || '')).toUpperCase() || (s || '?')[0]?.toUpperCase() || '?') }
export function ext(f: string): string { const m = /\.([a-z0-9]{1,5})$/i.exec(f); return m ? m[1].toUpperCase() : 'PLIK' }
export function escapeHtml(s: string): string { return s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!)) }

const SP_ICON: Record<string, string> = { '\\Inbox': '📥', '\\Sent': '📤', '\\Drafts': '📝', '\\Junk': '⚠️', '\\Trash': '🗑️', '\\Archive': '📦' }
const SP_NAME: Record<string, string> = { '\\Inbox': 'Odebrane', '\\Sent': 'Wysłane', '\\Drafts': 'Robocze', '\\Junk': 'Spam', '\\Trash': 'Kosz', '\\Archive': 'Archiwum' }
export function folderIcon(f: { specialUse: string | null }): string { return (f.specialUse && SP_ICON[f.specialUse]) || '📁' }
export function folderLabel(f: { specialUse: string | null; name: string }): string { return (f.specialUse && SP_NAME[f.specialUse]) || f.name }
export const FOLDER_ORDER = ['\\Inbox', '\\Drafts', '\\Sent', '\\Archive', '\\Junk', '\\Trash']

export function buildQuote(msg: { from: { name: string; address: string }[]; date: string | null; html: string | null; text: string | null }): string {
  const who = msg.from?.[0] ? (msg.from[0].name || msg.from[0].address) : ''
  const head = `<br><p>W dniu ${escapeHtml(fmtFull(msg.date))} ${escapeHtml(who)} napisał(a):</p>`
  const inner = msg.html || escapeHtml(msg.text || '').replace(/\n/g, '<br>')
  // Zwraca sam cytat (nagłówek + blockquote). Pusty akapit do pisania i podpis dokłada Compose,
  // zależnie od ustawienia pozycji podpisu (nad/pod cytatem).
  return `${head}<blockquote style="border-left:2px solid #ccc;margin:0;padding-left:12px;color:#555">${inner}</blockquote>`
}
