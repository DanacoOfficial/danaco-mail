// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Ustawienia formatowania ustawiane z preferencji użytkownika (Ustawienia → Ogólne → Język i region).
export const fmtCfg: { tz?: string; h12: boolean; date: 'dmy' | 'ymd' | 'mdy' } = { h12: false, date: 'dmy' }
export function setFmtCfg(p: any) {
  fmtCfg.tz = p?.gen?.tz || undefined
  fmtCfg.h12 = p?.gen?.timeFmt === '12'
  fmtCfg.date = p?.gen?.dateFmt === 'ymd' || p?.gen?.dateFmt === 'mdy' ? p.gen.dateFmt : 'dmy'
}
const tzOpt = () => (fmtCfg.tz ? { timeZone: fmtCfg.tz } : {})
const hms = (d: Date) => d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit', hour12: fmtCfg.h12, ...tzOpt() })
const ymdParts = (d: Date) => {
  const f = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', ...tzOpt() }).formatToParts(d)
  const g = (t: string) => f.find(x => x.type === t)?.value || ''
  return { y: g('year'), m: g('month'), d: g('day') }
}
const dayKey = (d: Date) => { const p = ymdParts(d); return p.y + '-' + p.m + '-' + p.d }

export function fmtDate(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso), now = new Date()
  if (dayKey(d) === dayKey(now)) return hms(d)
  const y = new Date(now.getTime() - 864e5)
  if (dayKey(d) === dayKey(y)) return 'wczoraj'
  return fmtShortDate(iso)
}
/// Skrócona data wiersza listy: dziś — godzina, wcześniej — dzień i miesiąc (wg formatu daty).
export function fmtShortDate(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso), now = new Date()
  if (dayKey(d) === dayKey(now)) return hms(d)
  const p = ymdParts(d), same = p.y === ymdParts(now).y
  if (fmtCfg.date === 'ymd') return same ? `${p.m}-${p.d}` : `${p.y}-${p.m}-${p.d}`
  if (fmtCfg.date === 'mdy') return same ? `${p.m}/${p.d}` : `${p.m}/${p.d}/${p.y}`
  return d.toLocaleDateString('pl-PL', { day: '2-digit', month: 'short', ...(same ? {} : { year: 'numeric' }), ...tzOpt() })
}
export function fmtFull(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (fmtCfg.date === 'dmy') return d.toLocaleString('pl-PL', { dateStyle: 'long', timeStyle: 'short', hour12: fmtCfg.h12, ...tzOpt() })
  const p = ymdParts(d)
  return (fmtCfg.date === 'ymd' ? `${p.y}-${p.m}-${p.d}` : `${p.m}/${p.d}/${p.y}`) + ' ' + hms(d)
}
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

const CODE_TEXT: Record<string, string> = {
  auth_failed: 'serwer poczty odrzucił logowanie do konta — sprawdź hasło konta w ustawieniach',
  timeout: 'serwer poczty nie odpowiedział na czas',
  connect_failed: 'nie można połączyć się z serwerem poczty',
  tls_failed: 'nie udało się nawiązać bezpiecznego połączenia z serwerem poczty',
  rate_limited: 'serwer poczty ogranicza liczbę wiadomości — spróbuj ponownie za jakiś czas',
  message_too_large: 'wiadomość jest zbyt duża dla serwera poczty',
  recipient_rejected: 'serwer poczty odrzucił adresata',
  not_found: 'nie znaleziono wiadomości — mogła zostać przeniesiona lub usunięta',
  host_not_allowed: 'ten adres serwera nie jest dozwolony',
  too_many_accounts: 'osiągnięto limit kont pocztowych',
  registration_closed: 'rejestracja jest zamknięta',
}
/// Czytelny komunikat z błędu API: kod błędu serwera poczty, a w razie jego braku `detail` (tekst albo obiekt walidacji).
export function errText(e: any, fallback = 'błąd połączenia'): string {
  const b = e?.body
  const d = b?.detail
  const known = CODE_TEXT[b?.code] || CODE_TEXT[b?.error]
  if (known) return known + (typeof d === 'string' && d && d.length < 120 && b?.code === 'recipient_rejected' ? ` (${d})` : '')
  if (typeof d === 'string' && d) return d
  if (d && typeof d === 'object') {
    const fe = d.fieldErrors || {}
    if (fe.to || fe.cc || fe.bcc) return 'nieprawidłowy adres odbiorcy'
    const first = Object.values(fe).flat()[0]
    if (first) return String(first)
  }
  if (typeof b?.komunikat === 'string') return b.komunikat
  if (typeof b?.error === 'string' && b.error !== 'imap') return b.error
  return e?.message || fallback
}

export const EMAIL_RE = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/
/// Wyciąga sam adres z zapisu „Imię Nazwisko <adres@domena>” albo „adres@domena”.
export function addrOnly(s: string): string {
  const t = s.trim()
  const m = /<([^<>]+)>\s*$/.exec(t)
  return (m ? m[1] : t).trim().replace(/^"|"$/g, '')
}
/// Rozdziela pole adresów (przecinek, średnik, nowa linia) na poprawne adresy i odrzucone fragmenty.
export function parseAddrs(s: string): { ok: string[]; bad: string[] } {
  const ok: string[] = [], bad: string[] = []
  for (const part of s.split(/[,;\n]/)) {
    const a = addrOnly(part); if (!a) continue
    if (EMAIL_RE.test(a)) { if (!ok.some(x => x.toLowerCase() === a.toLowerCase())) ok.push(a) } else bad.push(a)
  }
  return { ok, bad }
}

let audio: AudioContext | null = null
/// Krótki dźwięk powiadomienia generowany lokalnie (bez plików). Wolumen wg ustawienia.
export function playTone(kind: 'mail' | 'sent', volume: string | undefined) {
  try {
    const AC = window.AudioContext || (window as any).webkitAudioContext; if (!AC) return
    audio = audio || new AC()
    if (audio.state === 'suspended') void audio.resume()
    const gain = audio.createGain(); gain.connect(audio.destination)
    const v = volume === 'low' ? 0.04 : volume === 'high' ? 0.25 : 0.12
    const notes = kind === 'mail' ? [880, 1175] : [660, 990]
    notes.forEach((f, i) => {
      const o = audio!.createOscillator(); o.type = 'sine'; o.frequency.value = f; o.connect(gain)
      const t = audio!.currentTime + i * 0.12
      gain.gain.setValueAtTime(v, t); gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.11)
      o.start(t); o.stop(t + 0.12)
    })
  } catch { /* brak dźwięku nie jest błędem */ }
}

/// Kolor tekstu czytelny na tle akcentu (ciemny na jasnych akcentach, biały na ciemnych).
export function onAccent(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim()); if (!m) return '#ffffff'
  const c = [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  const L = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
  return L > 0.3 ? '#04121b' : '#ffffff'
}
