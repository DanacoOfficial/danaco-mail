// Testy e2e API webmaila: uruchamiają prawdziwy serwer (z pustą bazą tymczasową) i wykonują scenariusz na dwóch
// skrzynkach testowych serwera poczty (IMAP/SMTP). Wymagają zmiennej E2E_ENV_FILE z plikiem:
//   MAILBOX1_ADDR, MAILBOX1_PASSWORD, MAILBOX2_ADDR, MAILBOX2_PASSWORD, opcjonalnie MAIL_HOST (domyślnie mail.danaco-group.pl).
// Bez E2E_ENV_FILE testy są pomijane. Uruchomienie: E2E_ENV_FILE=/ścieżka pnpm test:e2e
import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import net from 'node:net'
import { fileURLToPath } from 'node:url'

const envFile = process.env.E2E_ENV_FILE
const skip = !envFile
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const cfg: Record<string, string> = {}
if (envFile) for (const l of fs.readFileSync(envFile, 'utf8').split('\n')) { const i = l.indexOf('='); if (i > 0) cfg[l.slice(0, i).trim()] = l.slice(i + 1).trim() }
const MAIL_HOST = cfg.MAIL_HOST || 'mail.danaco-group.pl'

let proc: ChildProcess | null = null
let base = ''
let cookie = ''
let tmp = ''
const ids: { a1?: string; a2?: string } = {}
const stamp = 'e2e-' + Date.now()

async function freePort(): Promise<number> {
  return new Promise((res, rej) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => res(p)) }); s.on('error', rej) })
}
async function api(method: string, p: string, body?: unknown, opts: { raw?: boolean; noCookie?: boolean } = {}) {
  const headers: Record<string, string> = {}
  if (body !== undefined) headers['content-type'] = 'application/json'
  if (cookie && !opts.noCookie) headers.cookie = cookie
  const r = await fetch(base + p, { method, headers, body: body === undefined ? undefined : opts.raw ? (body as string) : JSON.stringify(body) })
  const sc = r.headers.get('set-cookie')
  if (sc && /dm_session=/.test(sc) && !/dm_session=;/.test(sc)) cookie = sc.split(';')[0]
  const ct = r.headers.get('content-type') || ''
  const data = ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer())
  return { status: r.status, data: data as any, headers: r.headers }
}
async function poll<T>(fn: () => Promise<T | null | false | undefined>, ms = 30000, every = 1000): Promise<T> {
  const t0 = Date.now()
  for (;;) {
    const v = await fn()
    if (v) return v
    if (Date.now() - t0 > ms) throw new Error('przekroczono czas oczekiwania')
    await new Promise(r => setTimeout(r, every))
  }
}
const acct = (n: 1 | 2, extra: object = {}) => ({
  label: 'E2E ' + n, email: cfg[`MAILBOX${n}_ADDR`], fromName: 'Test E2E ' + n,
  imapHost: MAIL_HOST, imapPort: 993, imapSecure: true, smtpHost: MAIL_HOST, smtpPort: 587, smtpSecure: false, smtpStarttls: true,
  username: cfg[`MAILBOX${n}_ADDR`], password: cfg[`MAILBOX${n}_PASSWORD`], ...extra,
})
const inbox = (id: string, q = '') => api('GET', `/api/mail/${id}/messages?folder=INBOX&limit=50${q}`)

describe('API webmaila e2e', { skip }, () => {
  before(async () => {
    // E2E_BASE_URL: test istniejącej instancji (np. produkcji) zamiast uruchamiania własnej; wtedy użytkownik webmaila
    // to E2E_WEBMAIL_EMAIL / E2E_WEBMAIL_PASSWORD (tworzony przy pierwszym uruchomieniu).
    if (process.env.E2E_BASE_URL) { base = process.env.E2E_BASE_URL.replace(/\/+$/, ''); return }
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'danaco-mail-e2e-'))
    const port = await freePort()
    base = `http://127.0.0.1:${port}`
    proc = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
      cwd: root, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: tmp, NODE_ENV: 'development', APP_ORIGIN: base, RP_ID: 'localhost' },
    })
    let log = ''
    proc.stdout!.on('data', d => { log += d }); proc.stderr!.on('data', d => { log += d })
    try { await poll(async () => { try { return (await fetch(base + '/health')).ok } catch { return false } }, 20000, 300) }
    catch { throw new Error('serwer nie wystartował:\n' + log) }
  })
  after(() => { proc?.kill('SIGTERM'); if (tmp) fs.rmSync(tmp, { recursive: true, force: true }) })

  it('health zwraca ok, a odpowiedź API ma Cache-Control: no-store', async () => {
    const r = await api('GET', '/health'); assert.equal(r.status, 200); assert.equal(r.data.ok, true)
    const m = await api('GET', '/api/auth/me', undefined, { noCookie: true }); assert.equal(m.status, 401); assert.equal(m.headers.get('cache-control'), 'no-store')
  })
  it('trasy poczty wymagają sesji; nieprawidłowy JSON daje 400 w JSON', async () => {
    assert.equal((await api('GET', '/api/mail/accounts', undefined, { noCookie: true })).status, 401)
    const r = await api('POST', '/api/auth/login', '{zepsuty', { raw: true }); assert.equal(r.status, 400); assert.equal(r.data.error, 'invalid_json')
  })
  it('rejestracja, błędne i poprawne logowanie, /me', async () => {
    const email = process.env.E2E_WEBMAIL_EMAIL || `e2e-webmail-${Date.now()}@example.pl`
    const password = process.env.E2E_WEBMAIL_PASSWORD || 'Hasło-testowe-123'
    const reg = await api('POST', '/api/auth/register', { email, password, displayName: 'E2E' }); assert.ok(reg.status === 200 || (reg.status === 409 && process.env.E2E_BASE_URL), 'rejestracja: ' + reg.status)
    await api('POST', '/api/auth/logout', {}); cookie = ''
    assert.equal((await api('POST', '/api/auth/login', { email, password: 'złe-hasło' })).status, 401)
    assert.equal((await api('POST', '/api/auth/login', { email, password })).status, 200)
    for (const a of (await api('GET', '/api/mail/accounts')).data.accounts || []) await api('DELETE', `/api/mail/accounts/${a.id}`)   // czysty start także na istniejącym użytkowniku
    const me = await api('GET', '/api/auth/me'); assert.equal(me.status, 200); assert.equal(me.data.user.email, email)
  })
  it('blokuje serwery z sieci wewnętrznej (SSRF) przy dodawaniu i teście konta', async () => {
    for (const host of ['127.0.0.1', '10.20.8.2', 'localhost', '169.254.169.254']) {
      const r = await api('POST', '/api/mail/accounts', acct(1, { imapHost: host })); assert.equal(r.status, 400, host); assert.equal(r.data.code, 'host_not_allowed')
      const t = await api('POST', '/api/mail/accounts-test', { imapHost: host, imapPort: 993, username: 'x', password: 'y' }); assert.equal(t.status, 400, host)
    }
  })
  it('dodaje dwa konta; lista nie zawiera haseł', async () => {
    const a1 = await api('POST', '/api/mail/accounts', acct(1)); assert.equal(a1.status, 200); ids.a1 = a1.data.account.id
    const a2 = await api('POST', '/api/mail/accounts', acct(2)); assert.equal(a2.status, 200); ids.a2 = a2.data.account.id
    const l = await api('GET', '/api/mail/accounts'); assert.equal(l.data.accounts.length, 2)
    assert.ok(!JSON.stringify(l.data).includes(cfg.MAILBOX1_PASSWORD)); assert.ok(!/secret|password"/i.test(JSON.stringify(l.data)))
  })
  it('test połączenia: poprawne dane OK, błędne hasło daje kod auth_failed', async () => {
    const ok = await api('POST', `/api/mail/accounts/${ids.a1}/test`); assert.equal(ok.data.imap.ok, true); assert.equal(ok.data.smtp.ok, true)
    const bad = await api('POST', '/api/mail/accounts-test', { imapHost: MAIL_HOST, imapPort: 993, imapSecure: true, smtpHost: MAIL_HOST, smtpPort: 587, smtpStarttls: true, username: cfg.MAILBOX1_ADDR, password: 'złe-hasło-123' })
    assert.equal(bad.data.imap.ok, false); assert.equal(bad.data.imap.code, 'auth_failed'); assert.equal(bad.data.smtp.code, 'auth_failed')
  })
  it('lista folderów z licznikami', async () => {
    const f = await api('GET', `/api/mail/${ids.a1}/folders`); assert.equal(f.status, 200)
    const names = f.data.folders.map((x: any) => x.path); for (const n of ['INBOX', 'Sent Items', 'Drafts']) assert.ok(names.includes(n), n)
    assert.equal(typeof f.data.folders.find((x: any) => x.path === 'INBOX').messages, 'number')
  })
  it('wysyłka z załącznikiem i polskimi znakami: dochodzi, kopia w Wysłanych, załącznik bez zmian', async () => {
    const payload = Buffer.from('Treść załącznika ąęśćżźńół ' + stamp)
    const s = await api('POST', `/api/mail/${ids.a1}/send`, {
      to: [cfg.MAILBOX2_ADDR], subject: 'Zażółć gęślą jaźń ' + stamp, text: 'Treść tekstowa ' + stamp, html: `<p>Treść <b>HTML</b> ${stamp}</p>`,
      attachments: [{ filename: 'zażółć.txt', contentBase64: payload.toString('base64'), contentType: 'text/plain' }],
    })
    assert.equal(s.status, 200); assert.deepEqual(s.data.accepted, [cfg.MAILBOX2_ADDR]); assert.equal(s.data.savedToSent, true)
    const got = await poll(async () => (await inbox(ids.a2!)).data.messages.find((m: any) => m.subject.includes(stamp)))
    assert.equal(got.seen, false); assert.equal(got.hasAttachments, true)
    const msg = await api('GET', `/api/mail/${ids.a2}/message?folder=INBOX&uid=${got.uid}`)
    assert.equal(msg.data.subject, 'Zażółć gęślą jaźń ' + stamp); assert.match(msg.data.text, /Treść tekstowa/); assert.match(msg.data.html, /<b>HTML<\/b>/)
    assert.equal(msg.data.attachments.length, 1); assert.equal(msg.data.attachments[0].filename, 'zażółć.txt'); assert.ok(msg.data.flags.includes('\\Seen'))
    const att = await api('GET', `/api/mail/${ids.a2}/attachment?folder=INBOX&uid=${got.uid}&index=0`); assert.equal(att.status, 200); assert.deepEqual(att.data, payload)
    const sent = await api('GET', `/api/mail/${ids.a1}/messages?folder=${encodeURIComponent('Sent Items')}&limit=50`)
    assert.ok(sent.data.messages.some((m: any) => m.subject.includes(stamp)), 'brak kopii w Wysłanych')
  })
  it('odświeżanie: nowa wiadomość jest widoczna na liście bez ponownego logowania, rośnie total i uidNext', async () => {
    const before = (await inbox(ids.a2!)).data
    await api('POST', `/api/mail/${ids.a1}/send`, { to: [cfg.MAILBOX2_ADDR], subject: 'Odświeżanie ' + stamp, text: 'x' })
    const after = await poll(async () => { const r = (await inbox(ids.a2!)).data; return r.total > before.total ? r : null })
    assert.equal(after.total, before.total + 1); assert.ok(after.uidNext > before.uidNext); assert.equal(after.messages[0].subject, 'Odświeżanie ' + stamp)
  })
  it('flagi, przenoszenie i usuwanie (do Kosza)', async () => {
    const m = (await inbox(ids.a2!)).data.messages.find((x: any) => x.subject.startsWith('Odświeżanie'))
    assert.equal((await api('POST', `/api/mail/${ids.a2}/flag`, { folder: 'INBOX', uid: m.uid, flag: '\\Flagged', value: true })).status, 200)
    assert.ok((await inbox(ids.a2!)).data.messages.find((x: any) => x.uid === m.uid).flagged)
    const mv = await api('POST', `/api/mail/${ids.a2}/move`, { folder: 'INBOX', uid: m.uid, dest: 'Junk Mail' }); assert.equal(mv.data.moved, true)
    const junk = await api('GET', `/api/mail/${ids.a2}/messages?folder=${encodeURIComponent('Junk Mail')}`); const j = junk.data.messages.find((x: any) => x.subject.startsWith('Odświeżanie'))
    assert.ok(j)
    const del = await api('POST', `/api/mail/${ids.a2}/delete`, { folder: 'Junk Mail', uid: j.uid }); assert.equal(del.data.moved, true)
    const trash = await api('GET', `/api/mail/${ids.a2}/messages?folder=${encodeURIComponent('Deleted Items')}`)
    assert.ok(trash.data.messages.some((x: any) => x.subject.startsWith('Odświeżanie')))
  })
  it('nieistniejąca wiadomość daje 404', async () => {
    assert.equal((await api('GET', `/api/mail/${ids.a2}/message?folder=INBOX&uid=99999999`)).status, 404)
  })
  it('szkice: zapis, zastąpienie poprzedniej wersji (bez duplikatów)', async () => {
    const d1 = await api('POST', `/api/mail/${ids.a1}/draft`, { to: [cfg.MAILBOX2_ADDR], subject: 'Szkic ' + stamp, text: 'wersja 1' }); assert.equal(d1.status, 200); assert.ok(d1.data.uid)
    const d2 = await api('POST', `/api/mail/${ids.a1}/draft`, { to: [cfg.MAILBOX2_ADDR], subject: 'Szkic ' + stamp, text: 'wersja 2', replaceUid: d1.data.uid }); assert.equal(d2.status, 200); assert.notEqual(d2.data.uid, d1.data.uid)
    const l = await api('GET', `/api/mail/${ids.a1}/messages?folder=Drafts`)
    const mine = l.data.messages.filter((m: any) => m.subject === 'Szkic ' + stamp); assert.equal(mine.length, 1); assert.equal(mine[0].uid, d2.data.uid); assert.ok(mine[0].draft)
    const body = await api('GET', `/api/mail/${ids.a1}/message?folder=Drafts&uid=${d2.data.uid}&markSeen=0`); assert.match(body.data.text, /wersja 2/)
  })
  it('wysyłka zaplanowana: nieprawidłowa data odrzucona, poprawna dochodzi i znika z listy', async () => {
    assert.equal((await api('POST', `/api/mail/${ids.a1}/schedule`, { to: [cfg.MAILBOX2_ADDR], subject: 'x', text: 'x', sendAt: 'jutro' })).status, 400)
    const at = new Date(Date.now() + 5000)
    const r = await api('POST', `/api/mail/${ids.a1}/schedule`, { to: [cfg.MAILBOX2_ADDR], subject: 'Zaplanowana ' + stamp, text: 'harmonogram', sendAt: at.toISOString() })
    assert.equal(r.status, 200); assert.equal(r.data.sendAt, at.toISOString())
    assert.ok((await api('GET', '/api/mail/scheduled')).data.scheduled.some((x: any) => x.id === r.data.id))
    await poll(async () => (await inbox(ids.a2!)).data.messages.find((m: any) => m.subject === 'Zaplanowana ' + stamp), 70000, 2000)
    assert.ok(!(await api('GET', '/api/mail/scheduled')).data.scheduled.some((x: any) => x.id === r.data.id))
  })
  it('wyszukiwanie: w folderze i po wszystkich folderach; widok wątków', async () => {
    const q = encodeURIComponent('Zażółć')
    const f = await api('GET', `/api/mail/${ids.a2}/messages?folder=INBOX&search=${q}`); assert.ok(f.data.messages.some((m: any) => m.subject.includes(stamp)))
    const all = await api('GET', `/api/mail/${ids.a2}/search?q=${encodeURIComponent(stamp)}`); assert.ok(all.data.total >= 2); assert.ok(all.data.messages.every((m: any) => m.folder))
    const th = await api('GET', `/api/mail/${ids.a2}/threads?folder=INBOX`); assert.equal(th.status, 200); assert.ok(th.data.totalThreads >= 1)
  })
  it('walidacja wysyłki: zły adres odbiorcy i brak odbiorców → 400', async () => {
    assert.equal((await api('POST', `/api/mail/${ids.a1}/send`, { to: ['to-nie-adres'], subject: 'x' })).status, 400)
    assert.equal((await api('POST', `/api/mail/${ids.a1}/send`, { to: [], subject: 'x' })).status, 400)
  })
  it('zmiana hasła konta odświeża połączenie (błędne hasło → auth_failed, przywrócone → działa)', async () => {
    assert.equal((await api('PUT', `/api/mail/accounts/${ids.a2}`, { password: 'zle-haslo-xyz' })).status, 200)
    const bad = await api('GET', `/api/mail/${ids.a2}/folders`); assert.equal(bad.status, 502); assert.equal(bad.data.code, 'auth_failed')
    assert.equal((await api('PUT', `/api/mail/accounts/${ids.a2}`, { password: cfg.MAILBOX2_PASSWORD })).status, 200)
    assert.equal((await api('GET', `/api/mail/${ids.a2}/folders`)).status, 200)
  })
  // Filtry (ManageSieve) i kalendarz/kontakty (CalDAV/CardDAV) łączą się z serwerem poczty po 127.0.0.1 — działają tylko
  // w kontenerze produkcyjnym, więc testujemy je wyłącznie przy E2E_BASE_URL.
  it('filtry Sieve: zapis, odczyt i wyłączenie', { skip: !process.env.E2E_BASE_URL }, async () => {
    const rule = { id: 'e2e1', name: 'E2E', enabled: true, match: 'all', conditions: [{ field: 'subject', value: 'e2e-filtr-' + stamp }], action: { type: 'markread' } }
    const put = await api('PUT', `/api/mail/${ids.a1}/filters`, { enabled: true, rules: [rule] }); assert.equal(put.status, 200, JSON.stringify(put.data))
    const got = await api('GET', `/api/mail/${ids.a1}/filters`); assert.equal(got.data.enabled, true); assert.equal(got.data.rules.length, 1); assert.equal(got.data.rules[0].id, 'e2e1')
    const off = await api('PUT', `/api/mail/${ids.a1}/filters`, { enabled: false, rules: [] }); assert.equal(off.status, 200)
    assert.equal((await api('GET', `/api/mail/${ids.a1}/filters`)).data.enabled, false)
  })
  it('autoresponder (vacation) i przekazywanie (redirect): zapis, działanie na prawdziwej poczcie, wyłączenie', { skip: !process.env.E2E_BASE_URL }, async () => {
    const subj = 'Poza biurem e2e ' + stamp
    const on = await api('PUT', `/api/mail/${ids.a1}/filters`, { enabled: true, rules: [], vacation: { enabled: true, subject: subj, body: 'Wrócę jutro. Zażółć.', days: 1 }, forward: null })
    assert.equal(on.status, 200, JSON.stringify(on.data)); assert.equal(on.data.vacation.enabled, true)
    const got = await api('GET', `/api/mail/${ids.a1}/filters`); assert.equal(got.data.vacation.subject, subj); assert.equal(got.data.forward, null)
    // wiadomość od skrzynki 2 do 1 wywołuje autoodpowiedź, która wraca do skrzynki 2
    await api('POST', `/api/mail/${ids.a2}/send`, { to: [cfg.MAILBOX1_ADDR], subject: 'Pytanie ' + stamp, text: 'czy jesteś?' })
    const reply = await poll(async () => (await inbox(ids.a2!)).data.messages.find((m: any) => m.subject.includes(subj)), 40000, 2000)
    assert.ok(reply)
    // przekazywanie z kopią: skrzynka 1 przekazuje do 2; zapis vacation pozostaje (nie podano pola)
    const fw = await api('PUT', `/api/mail/${ids.a1}/filters`, { enabled: true, rules: [], vacation: { enabled: false, subject: subj, body: 'x', days: 1 }, forward: { enabled: true, address: cfg.MAILBOX2_ADDR, keepCopy: true } })
    assert.equal(fw.status, 200, JSON.stringify(fw.data))
    await api('POST', `/api/mail/${ids.a2}/send`, { to: [cfg.MAILBOX1_ADDR], subject: 'Do przekazania ' + stamp, text: 'treść' })
    await poll(async () => (await api('GET', `/api/mail/${ids.a1}/messages?folder=INBOX&limit=50`)).data.messages.find((m: any) => m.subject === 'Do przekazania ' + stamp), 30000)
    const fwd = await poll(async () => (await inbox(ids.a2!)).data.messages.filter((m: any) => m.subject === 'Do przekazania ' + stamp)[0], 40000, 2000)
    assert.ok(fwd, 'brak przekazanej kopii w skrzynce 2')
    assert.equal((await api('PUT', `/api/mail/${ids.a1}/filters`, { enabled: false, rules: [], vacation: null, forward: null })).status, 200)
    const off = await api('GET', `/api/mail/${ids.a1}/filters`); assert.equal(off.data.enabled, false); assert.equal(off.data.vacation, null); assert.equal(off.data.forward, null)
  })
  it('wysyłka z draftUid usuwa szkic; przenoszenie zwraca uidMap; podgląd załączników (inline) tylko dla typów bezpiecznych', async () => {
    const d = await api('POST', `/api/mail/${ids.a1}/draft`, { to: [cfg.MAILBOX2_ADDR], subject: 'Szkic do wysłania ' + stamp, text: 'x' }); assert.ok(d.data.uid)
    const att = (name: string, type: string, body: string) => ({ filename: name, contentBase64: Buffer.from(body).toString('base64'), contentType: type })
    const s = await api('POST', `/api/mail/${ids.a1}/send`, { to: [cfg.MAILBOX2_ADDR], subject: 'Podgląd ' + stamp, text: 'zał.', draftUid: d.data.uid,
      attachments: [att('a.txt', 'text/plain', 'zwykły tekst'), att('b.html', 'text/html', '<script>alert(1)</script>'), att('c.pdf', 'application/pdf', '%PDF-1.4 test')] })
    assert.equal(s.status, 200); assert.equal(s.data.draftDeleted, true)
    const drafts = await api('GET', `/api/mail/${ids.a1}/messages?folder=Drafts`); assert.ok(!drafts.data.messages.some((m: any) => m.uid === d.data.uid), 'szkic powinien zniknąć')
    const got = await poll(async () => (await inbox(ids.a2!)).data.messages.find((m: any) => m.subject === 'Podgląd ' + stamp))
    const dl = async (i: number, q: string) => api('GET', `/api/mail/${ids.a2}/attachment?folder=INBOX&uid=${got.uid}&index=${i}${q}`)
    assert.match((await dl(0, '&inline=1')).headers.get('content-disposition')!, /^inline/); assert.match((await dl(0, '')).headers.get('content-disposition')!, /^attachment/)
    assert.match((await dl(1, '&inline=1')).headers.get('content-disposition')!, /^attachment/, 'HTML nigdy inline')
    assert.match((await dl(2, '&inline=1')).headers.get('content-disposition')!, /^inline/)
    const mv = await api('POST', `/api/mail/${ids.a2}/move`, { folder: 'INBOX', uid: got.uid, dest: 'Junk Mail' })
    assert.equal(typeof mv.data.uidMap[String(got.uid)], 'number', JSON.stringify(mv.data))
    const back = await api('POST', `/api/mail/${ids.a2}/move`, { folder: 'Junk Mail', uid: mv.data.uidMap[String(got.uid)], dest: 'INBOX' }); assert.equal(back.data.moved, true)
    const bd = await api('POST', `/api/mail/${ids.a2}/bulk/move`, { folder: 'INBOX', uids: [back.data.uidMap[String(mv.data.uidMap[String(got.uid)])]].filter(Boolean), dest: 'Junk Mail' })
    assert.equal(bd.status, 200)
  })
  it('kalendarz i kontakty (DAV): dodanie, odczyt, usunięcie', { skip: !process.env.E2E_BASE_URL }, async () => {
    const day = new Date(Date.now() + 86400000).toISOString().slice(0, 10)
    const ev = await api('POST', `/api/mail/${ids.a1}/calendar`, { summary: 'Zażółć e2e ' + stamp, start: day + 'T10:00:00Z', end: day + 'T11:00:00Z', location: 'Biuro' }); assert.equal(ev.status, 200, JSON.stringify(ev.data))
    const list = await api('GET', `/api/mail/${ids.a1}/calendar?from=${day}&to=${day}`); assert.ok(list.data.events.some((e: any) => e.summary === 'Zażółć e2e ' + stamp))
    assert.equal((await api('DELETE', `/api/mail/${ids.a1}/calendar?href=${encodeURIComponent(ev.data.event.href)}`)).status, 200)
    const ct = await api('POST', `/api/mail/${ids.a1}/contacts`, { fn: 'Jan Żółć ' + stamp, emails: ['jan@example.pl'], tels: ['+48123456789'] }); assert.equal(ct.status, 200, JSON.stringify(ct.data))
    assert.ok((await api('GET', `/api/mail/${ids.a1}/contacts`)).data.contacts.some((c: any) => c.fn === 'Jan Żółć ' + stamp))
    assert.equal((await api('DELETE', `/api/mail/${ids.a1}/contacts?href=${encodeURIComponent(ct.data.contact.href)}`)).status, 200)
  })
  it('ustawienia użytkownika: zapis i odczyt', async () => {
    assert.equal((await api('PUT', '/api/mail/prefs', { theme: 'dark', signature: '<p>Zażółć</p>' })).status, 200)
    assert.deepEqual((await api('GET', '/api/mail/prefs')).data, { theme: 'dark', signature: '<p>Zażółć</p>' })
  })
  it('wylogowanie unieważnia sesję', async () => {
    await api('POST', '/api/auth/logout', {}); assert.equal((await api('GET', '/api/mail/accounts')).status, 401)
  })
})
