// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Kalendarz i kontakty — klient CalDAV/CardDAV (RFC 4791 / RFC 6352) na wbudowanym fetch,
// bez zewnętrznych zależności. Rozmawiamy ze Stalwartem (danaco-hotmail) po WireGuard;
// do tego minimalny parser/serializer iCal (VEVENT) i vCard (v3/v4, tolerancyjnie). Fala D / M3.
import crypto from 'node:crypto'
import type { Account } from './imap'
import { accountPassword } from './imap'

const TIMEOUT_MS = 20_000

// ---------- modele ----------
export interface CalEvent {
  uid: string; href: string; etag: string | null
  summary: string
  start: string            // 'YYYY-MM-DD' (cały dzień) albo 'YYYY-MM-DDTHH:MM[:SS]' (czas „pływający", bez strefy)
  end: string | null
  allDay: boolean
  location: string; description: string
}
export interface CardContact {
  uid: string; href: string; etag: string | null
  fn: string; emails: string[]; tels: string[]; org: string; note: string
}

// ---------- adres serwera DAV ----------
// Stalwart (danaco-hotmail) słucha HTTP wyłącznie w sieci WireGuard (127.0.0.1:2580);
// nazwę publiczną mapujemy na WG jak w sieve.ts. Inne serwery (np. OVH / ssl0.ovh.net)
// nie udostępniają DAV w Danaco Mail — zwracamy czytelny komunikat zamiast prób łączenia.
// mail.danaco-core.pl to ten sam serwer Stalwart (ten sam adres i certyfikat) — DAV także przez 127.0.0.1:2580 (audyt 2026-10-07).
function davOrigin(a: Account): string {
  const h = (a.imap_host || '').toLowerCase()
  if (h === 'mail.danaco-group.pl' || h === 'mail.danaco-core.pl' || h === 'localhost' || h === '127.0.0.1') return 'http://127.0.0.1:2580'
  throw new Error(`Serwer poczty „${a.imap_host}" nie udostępnia kalendarza i kontaktów (CalDAV/CardDAV) w Danaco Mail. Funkcja jest dostępna dla kont na serwerze danaco-group.pl.`)
}

// ---------- niskopoziomowe żądanie WebDAV ----------
async function davReq(a: Account, method: string, path: string, opts: { depth?: string; body?: string; contentType?: string; ifMatch?: string } = {}): Promise<{ status: number; text: string; etag: string | null }> {
  const headers: Record<string, string> = {
    Authorization: 'Basic ' + Buffer.from(`${a.username}:${accountPassword(a)}`, 'utf8').toString('base64'),
  }
  if (opts.depth) headers.Depth = opts.depth
  if (opts.contentType) headers['Content-Type'] = opts.contentType
  if (opts.ifMatch) headers['If-Match'] = opts.ifMatch
  const r = await fetch(davOrigin(a) + path, { method, headers, body: opts.body, signal: AbortSignal.timeout(TIMEOUT_MS) })
  const text = await r.text()
  if (r.status === 401 || r.status === 403) throw new Error('DAV: odmowa dostępu — sprawdź hasło konta pocztowego')
  if (r.status === 412) throw new Error('DAV: obiekt został w międzyczasie zmieniony na serwerze (konflikt wersji)')
  if (r.status >= 400) throw new Error(`DAV ${method}: HTTP ${r.status}`)
  return { status: r.status, text, etag: r.headers.get('etag') }
}

// ---------- pomocnicze XML (tolerancyjne na prefiksy przestrzeni nazw) ----------
function unxml(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(parseInt(n, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
}
function xmlTag(src: string, local: string): string | null {
  const m = new RegExp(`<(?:[\\w-]+:)?${local}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${local}>`).exec(src)
  return m ? m[1] : null
}
function xmlResponses(src: string): string[] {
  return [...src.matchAll(/<(?:[\w-]+:)?response[\s>][\s\S]*?<\/(?:[\w-]+:)?response>/g)].map(m => m[0])
}
function msItems(xml: string): { href: string; etag: string | null; data: string | null }[] {
  const out: { href: string; etag: string | null; data: string | null }[] = []
  for (const resp of xmlResponses(xml)) {
    const href = xmlTag(resp, 'href'); if (!href) continue
    const etag = xmlTag(resp, 'getetag')
    const data = xmlTag(resp, 'calendar-data') ?? xmlTag(resp, 'address-data')
    out.push({ href: unxml(href.trim()), etag: etag ? unxml(etag.trim()) : null, data: data != null ? unxml(data) : null })
  }
  return out
}

// ---------- odnajdywanie kolekcji (kalendarz / książka adresowa) ----------
const colCache = new Map<string, string>()
async function collection(a: Account, kind: 'cal' | 'card'): Promise<string> {
  const key = `${(a.username || '').toLowerCase()}|${kind}`
  const hit = colCache.get(key); if (hit) return hit
  const home = `/dav/${kind}/${encodeURIComponent(a.username)}/`
  const body = '<?xml version="1.0"?><D:propfind xmlns:D="DAV:"><D:prop><D:resourcetype/></D:prop></D:propfind>'
  const r = await davReq(a, 'PROPFIND', home, { depth: '1', body, contentType: 'application/xml; charset=utf-8' })
  const want = kind === 'cal' ? 'calendar' : 'addressbook'
  for (const resp of xmlResponses(r.text)) {
    const href = xmlTag(resp, 'href'); if (!href) continue
    const rt = xmlTag(resp, 'resourcetype') || ''
    if (new RegExp(`<(?:[\\w-]+:)?${want}\\s*/>`).test(rt)) { const h = unxml(href.trim()); colCache.set(key, h); return h }
  }
  throw new Error(kind === 'cal' ? 'DAV: nie znaleziono kolekcji kalendarza na serwerze' : 'DAV: nie znaleziono książki adresowej na serwerze')
}
// href obiektu musi wskazywać do wnętrza kolekcji użytkownika (bez „../" i obcych ścieżek)
function objectHref(col: string, href: string): string {
  if (!href.startsWith(col) || href.includes('..') || href.slice(col.length).includes('/') || !href.slice(col.length)) throw new Error('DAV: nieprawidłowy adres obiektu')
  return href
}

// ---------- wspólny parser własności (iCal i vCard): NAZWA;PARAMY:WARTOŚĆ + unfolding ----------
function properties(text: string): { name: string; params: string; value: string }[] {
  const out: { name: string; params: string; value: string }[] = []
  for (const line of text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    if (!line.trim()) continue
    let inQ = false, idx = -1
    for (let i = 0; i < line.length; i++) { const c = line[i]; if (c === '"') inQ = !inQ; else if (c === ':' && !inQ) { idx = i; break } }
    if (idx < 0) continue
    const head = line.slice(0, idx), value = line.slice(idx + 1)
    const semi = head.indexOf(';')
    let name = (semi < 0 ? head : head.slice(0, semi)).toUpperCase().trim()
    const dot = name.lastIndexOf('.'); if (dot >= 0) name = name.slice(dot + 1)   // grupy vCard: item1.EMAIL
    out.push({ name, params: semi < 0 ? '' : head.slice(semi + 1).toUpperCase(), value })
  }
  return out
}
function unescapeText(v: string): string {
  let out = ''
  for (let i = 0; i < v.length; i++) {
    const c = v[i]
    if (c !== '\\') { out += c; continue }
    const n = v[++i]
    out += (n === 'n' || n === 'N') ? '\n' : (n ?? '')
  }
  return out
}
const escapeText = (v: string) => v.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;')
// składanie długich linii (RFC: ~75 oktetów); nie tniemy par zastępczych UTF-16
function foldLine(line: string): string {
  if (line.length <= 74) return line
  const parts: string[] = []
  let i = 0
  while (line.length - i > 73) {
    let cut = i + 73
    const c = line.charCodeAt(cut)
    if (c >= 0xdc00 && c <= 0xdfff) cut--
    parts.push(line.slice(i, cut)); i = cut
  }
  parts.push(line.slice(i))
  return parts.map((l, j) => (j ? ' ' : '') + l).join('\r\n')
}
const nowStamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')

// ---------- iCal: daty ----------
// iCal -> ISO: sama data = cały dzień; czas z 'Z' zostaje w UTC; czas bez strefy zostaje „pływający".
function icalToIso(value: string, params: string): { iso: string; allDay: boolean } {
  const v = value.trim()
  if (/^\d{8}$/.test(v) || params.includes('VALUE=DATE')) return { iso: `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`, allDay: true }
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(v)
  if (!m) return { iso: v, allDay: false }
  return { iso: `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${m[7]}`, allDay: false }
}
// ISO -> iCal: 'YYYY-MM-DD' jako DATE; 'YYYY-MM-DDTHH:MM[:SS][Z]' bez strefy zapisujemy jako czas
// „pływający" (ta sama godzina niezależnie od strefy klienta) — najprostsze i przewidywalne dla użytkownika.
function isoToIcal(s: string): { value: string; isDate: boolean } {
  const v = s.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return { value: v.replace(/-/g, ''), isDate: true }
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(Z?)$/.exec(v)
  if (!m) throw new Error('DAV: nieprawidłowa data: ' + s)
  return { value: `${m[1]}${m[2]}${m[3]}T${m[4]}${m[5]}${m[6] || '00'}${m[7]}`, isDate: false }
}

// ---------- iCal: VEVENT ----------
export function parseVevent(ics: string): Omit<CalEvent, 'href' | 'etag'> | null {
  const ev = { uid: '', summary: '', start: '', end: null as string | null, allDay: false, location: '', description: '' }
  let inEvent = false, seen = false
  for (const p of properties(ics)) {
    if (p.name === 'BEGIN' && p.value.trim().toUpperCase() === 'VEVENT') { inEvent = true; seen = true; continue }
    if (p.name === 'END' && p.value.trim().toUpperCase() === 'VEVENT') break   // tylko pierwszy VEVENT (bez wyjątków RRULE)
    if (!inEvent) continue
    if (p.name === 'UID') ev.uid = p.value.trim()
    else if (p.name === 'SUMMARY') ev.summary = unescapeText(p.value)
    else if (p.name === 'DTSTART') { const d = icalToIso(p.value, p.params); ev.start = d.iso; ev.allDay = d.allDay }
    else if (p.name === 'DTEND') ev.end = icalToIso(p.value, p.params).iso
    else if (p.name === 'LOCATION') ev.location = unescapeText(p.value)
    else if (p.name === 'DESCRIPTION') ev.description = unescapeText(p.value)
  }
  return seen && ev.uid && ev.start ? ev : null
}
export function serializeVevent(ev: { uid: string; summary: string; start: string; end?: string | null; location?: string; description?: string }): string {
  const s = isoToIcal(ev.start)
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Danaco Mail//M3//PL', 'BEGIN:VEVENT',
    'UID:' + ev.uid,
    'DTSTAMP:' + nowStamp(),
    (s.isDate ? 'DTSTART;VALUE=DATE:' : 'DTSTART:') + s.value,
  ]
  if (ev.end) { const e = isoToIcal(ev.end); lines.push((e.isDate ? 'DTEND;VALUE=DATE:' : 'DTEND:') + e.value) }
  lines.push('SUMMARY:' + escapeText(ev.summary))
  if (ev.location) lines.push('LOCATION:' + escapeText(ev.location))
  if (ev.description) lines.push('DESCRIPTION:' + escapeText(ev.description))
  lines.push('END:VEVENT', 'END:VCALENDAR', '')
  return lines.map(foldLine).join('\r\n')
}

// ---------- vCard (v3/v4, tolerancyjnie) ----------
export function parseVcard(vcf: string): Omit<CardContact, 'href' | 'etag'> | null {
  const c = { uid: '', fn: '', emails: [] as string[], tels: [] as string[], org: '', note: '' }
  let n = ''
  for (const p of properties(vcf)) {
    if (p.name === 'UID') c.uid = p.value.trim().replace(/^urn:uuid:/i, '')
    else if (p.name === 'FN') c.fn = unescapeText(p.value).trim()
    else if (p.name === 'N') n = p.value
    else if (p.name === 'EMAIL') { const v = unescapeText(p.value).trim().replace(/^mailto:/i, ''); if (v) c.emails.push(v) }
    else if (p.name === 'TEL') { const v = unescapeText(p.value).trim().replace(/^tel:/i, ''); if (v) c.tels.push(v) }
    else if (p.name === 'ORG') c.org = unescapeText((p.value.split(/(?<!\\);/)[0] ?? '')).trim()
    else if (p.name === 'NOTE') c.note = unescapeText(p.value)
  }
  if (!c.fn && n) { const parts = n.split(/(?<!\\);/).map(unescapeText); c.fn = [parts[1], parts[0]].filter(Boolean).join(' ').trim() }
  return (c.uid || c.fn) ? c : null
}
export function serializeVcard(c: { uid: string; fn: string; emails: string[]; tels: string[]; org?: string; note?: string }): string {
  const w = c.fn.trim().split(/\s+/)
  const family = w.length > 1 ? w[w.length - 1] : '', given = (w.length > 1 ? w.slice(0, -1).join(' ') : w[0]) || ''
  const lines = [
    'BEGIN:VCARD', 'VERSION:3.0',
    'UID:' + c.uid,
    'FN:' + escapeText(c.fn),
    `N:${escapeText(family)};${escapeText(given)};;;`,
  ]
  for (const e of c.emails) lines.push('EMAIL;TYPE=INTERNET:' + escapeText(e))
  for (const t of c.tels) lines.push('TEL;TYPE=VOICE:' + escapeText(t))
  if (c.org) lines.push('ORG:' + escapeText(c.org))
  if (c.note) lines.push('NOTE:' + escapeText(c.note))
  lines.push('REV:' + nowStamp(), 'END:VCARD', '')
  return lines.map(foldLine).join('\r\n')
}

// ---------- operacje wysokiego poziomu: kalendarz ----------
// Zakres zapytania poszerzamy o dobę z każdej strony — czasy „pływające" serwer porównuje
// we własnej strefie, a i tak filtrujemy jeszcze raz po stronie klienta widoku.
export async function listEvents(a: Account, from: string, to: string): Promise<CalEvent[]> {
  const col = await collection(a, 'cal')
  const rng = (d: string, off: number) => { const t = new Date(d.slice(0, 10) + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + off); return t.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z') }
  const body = '<?xml version="1.0"?><C:calendar-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">'
    + '<D:prop><D:getetag/><C:calendar-data/></D:prop>'
    + `<C:filter><C:comp-filter name="VCALENDAR"><C:comp-filter name="VEVENT"><C:time-range start="${rng(from, -1)}" end="${rng(to, 2)}"/></C:comp-filter></C:comp-filter></C:filter>`
    + '</C:calendar-query>'
  const r = await davReq(a, 'REPORT', col, { depth: '1', body, contentType: 'application/xml; charset=utf-8' })
  const out: CalEvent[] = []
  for (const it of msItems(r.text)) {
    if (!it.data) continue
    const ev = parseVevent(it.data)
    if (ev) out.push({ ...ev, href: it.href, etag: it.etag })
  }
  return out.sort((x, y) => x.start.localeCompare(y.start))
}
export async function saveEvent(a: Account, d: { href?: string; uid?: string; etag?: string; summary: string; start: string; end?: string | null; location?: string; description?: string }): Promise<CalEvent> {
  const col = await collection(a, 'cal')
  const uid = (d.uid || '').trim() || crypto.randomUUID()
  const href = d.href ? objectHref(col, d.href) : col + encodeURIComponent(uid) + '.ics'
  const r = await davReq(a, 'PUT', href, { body: serializeVevent({ uid, summary: d.summary, start: d.start, end: d.end, location: d.location, description: d.description }), contentType: 'text/calendar; charset=utf-8', ifMatch: d.etag })
  return { uid, href, etag: r.etag, summary: d.summary, start: d.start, end: d.end || null, allDay: /^\d{4}-\d{2}-\d{2}$/.test(d.start), location: d.location || '', description: d.description || '' }
}
export async function deleteEvent(a: Account, href: string): Promise<void> {
  const col = await collection(a, 'cal')
  await davReq(a, 'DELETE', objectHref(col, href))
}

// ---------- operacje wysokiego poziomu: kontakty ----------
export async function listContacts(a: Account): Promise<CardContact[]> {
  const col = await collection(a, 'card')
  const body = '<?xml version="1.0"?><C:addressbook-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:carddav">'
    + '<D:prop><D:getetag/><C:address-data/></D:prop></C:addressbook-query>'
  const r = await davReq(a, 'REPORT', col, { depth: '1', body, contentType: 'application/xml; charset=utf-8' })
  const out: CardContact[] = []
  for (const it of msItems(r.text)) {
    if (!it.data) continue
    const c = parseVcard(it.data)
    if (c) out.push({ ...c, href: it.href, etag: it.etag })
  }
  return out.sort((x, y) => x.fn.localeCompare(y.fn, 'pl'))
}
export async function saveContact(a: Account, d: { href?: string; uid?: string; etag?: string; fn: string; emails?: string[]; tels?: string[]; org?: string; note?: string }): Promise<CardContact> {
  const col = await collection(a, 'card')
  const uid = (d.uid || '').trim() || crypto.randomUUID()
  const href = d.href ? objectHref(col, d.href) : col + encodeURIComponent(uid) + '.vcf'
  const c = { uid, fn: d.fn, emails: d.emails || [], tels: d.tels || [], org: d.org || '', note: d.note || '' }
  const r = await davReq(a, 'PUT', href, { body: serializeVcard(c), contentType: 'text/vcard; charset=utf-8', ifMatch: d.etag })
  return { ...c, href, etag: r.etag }
}
export async function deleteContact(a: Account, href: string): Promise<void> {
  const col = await collection(a, 'card')
  await davReq(a, 'DELETE', objectHref(col, href))
}
