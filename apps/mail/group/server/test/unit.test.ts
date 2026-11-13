// Testy jednostkowe serwera webmaila (bez sieci i bez serwera poczty).
// Uruchomienie: pnpm test   (node --import tsx --test test/unit.test.ts)
import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'danaco-mail-unit-'))
process.env.DATA_DIR = tmp
process.env.NODE_ENV = 'test'

const { parseSearchQuery } = await import('../src/mail/search')
const { groupThreads } = await import('../src/mail/threads')
const { isPrivateIp, assertHostAllowed, HostNotAllowed } = await import('../src/mail/hostguard')
const { describeError } = await import('../src/mail/imap')
const { rulesToScript, scriptToRules, scriptToModel } = await import('../src/mail/sieve')
const { hashSecret, verifySecret, encryptSecret, decryptSecret } = await import('../src/crypto')
const { db, purgeExpired } = await import('../src/db')
const { toOutgoing, schedulerTick } = await import('../src/mail/scheduler')

after(() => { try { db.close() } catch { /* ignore */ } fs.rmSync(tmp, { recursive: true, force: true }) })

describe('parseSearchQuery', () => {
  it('wolny tekst trafia do TEXT, kolejne frazy do extraText', () => {
    const p = parseSearchQuery('umowa najem')
    assert.equal(p.criteria.text, 'umowa'); assert.deepEqual(p.extraText, ['najem'])
  })
  it('operatory from/temat/is/has', () => {
    const p = parseSearchQuery('from:jan temat:umowa is:unread has:attachment')
    assert.equal(p.criteria.from, 'jan'); assert.equal(p.criteria.subject, 'umowa'); assert.equal(p.criteria.seen, false); assert.equal(p.needsAttachment, true)
  })
  it('puste zapytanie oznacza wszystkie wiadomości', () => { assert.equal(parseSearchQuery('  ').criteria.all, true) })
})

describe('groupThreads', () => {
  it('łączy odpowiedź z wiadomością źródłową', () => {
    const g = groupThreads([
      { uid: 1, subject: 'A', date: '2026-01-01T10:00:00Z', messageId: 'a@x', inReplyTo: null, references: [] },
      { uid: 2, subject: 'Re: A', date: '2026-01-01T11:00:00Z', messageId: 'b@x', inReplyTo: 'a@x', references: ['a@x'] },
      { uid: 3, subject: 'Inny', date: '2026-01-01T12:00:00Z', messageId: 'c@x', inReplyTo: null, references: [] },
    ] as any)
    assert.equal(g.length, 2)
    assert.ok(g.some((x: any[]) => x.length === 2))
  })
})

describe('hostguard (ochrona przed SSRF)', () => {
  it('rozpoznaje adresy wewnętrzne IPv4 i IPv6', () => {
    for (const ip of ['127.0.0.1', '10.20.8.2', '172.16.0.1', '172.31.255.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1'])
      assert.equal(isPrivateIp(ip), true, ip)
    for (const ip of ['8.8.8.8', '51.83.8.234', '172.32.0.1', '2606:4700:4700::1111']) assert.equal(isPrivateIp(ip), false, ip)
  })
  it('odrzuca localhost i adresy wewnętrzne', async () => {
    for (const h of ['localhost', 'a.localhost', '127.0.0.1', '10.0.0.5', '169.254.169.254', 'srv.internal', '[::1]'.replace(/[[\]]/g, '')])
      await assert.rejects(() => assertHostAllowed(h), HostNotAllowed, h)
  })
  it('przepuszcza serwer Danaco po nazwie (w produkcji wskazuje na 127.0.0.1) i adresy publiczne', async () => {
    await assertHostAllowed('mail.danaco-group.pl')
    await assertHostAllowed('MAIL.danaco-core.pl')
    await assertHostAllowed('8.8.8.8')
    await assertHostAllowed('')
  })
})

describe('describeError', () => {
  it('klasyfikuje błędy połączenia i logowania', () => {
    assert.equal(describeError({ authenticationFailed: true, message: 'Command failed' }).code, 'auth_failed')
    assert.equal(describeError({ code: 'ETIMEDOUT', message: 'x' }).code, 'timeout')
    assert.equal(describeError({ code: 'ECONNREFUSED', message: 'x' }).code, 'connect_failed')
    assert.equal(describeError({ responseCode: 452, message: '4.4.5 Rate limit exceeded' }).code, 'rate_limited')
    assert.equal(describeError({ responseCode: 552, message: 'Message too large' }).code, 'message_too_large')
    assert.equal(describeError({ code: 'EENVELOPE', message: 'No recipients defined' }).code, 'recipient_rejected')
    assert.equal(describeError({ code: 'EAUTH', responseCode: 535, message: 'Invalid login' }).code, 'auth_failed')
    assert.equal(describeError(new Error('not_found')).code, 'not_found')
    assert.equal(describeError(new Error('coś innego')).code, 'error')
  })
  it('nie ujawnia hasła ani danych uwierzytelniających w opisie', () => {
    assert.ok(!describeError({ authenticationFailed: true, message: 'AUTH PLAIN dGVzdA==' }).detail.includes('dGVzdA'))
  })
})

describe('sieve JSON <-> skrypt', () => {
  it('zachowuje reguły w obie strony', () => {
    const rules = [{ id: 'r1', name: 'Faktury', enabled: true, match: 'any' as const, conditions: [{ field: 'subject' as const, value: 'faktura' }, { field: 'from' as const, value: 'księgowość' }], action: { type: 'move' as const, folder: 'Faktury' } }]
    const script = rulesToScript(rules)
    assert.match(script, /require \["fileinto"\]/)
    assert.deepEqual(scriptToRules(script), rules)
  })
})

describe('sieve: autoresponder i przekazywanie', () => {
  const vacation = { enabled: true, subject: 'Poza biurem', body: 'Wrócę w poniedziałek.\nPozdrawiam', days: 3, addresses: ['alias@danaco-group.pl'] }
  it('generuje vacation i redirect :copy przed regułami oraz zachowuje je w JSON', () => {
    const rules = [{ id: 'r1', name: 'x', enabled: true, match: 'all' as const, conditions: [{ field: 'from' as const, value: 'a' }], action: { type: 'markread' as const } }]
    const s = rulesToScript(rules, { vacation, forward: { enabled: true, address: 'inny@example.pl', keepCopy: true } })
    assert.match(s, /require \[[^\]]*"copy"[^\]]*"vacation"[^\]]*\]/)
    assert.match(s, /redirect :copy "inny@example\.pl";/)
    assert.match(s, /vacation :days 3 :subject "Poza biurem" :addresses \["alias@danaco-group\.pl"\] "Wrócę w poniedziałek\.\r\nPozdrawiam";/)
    assert.ok(s.indexOf('\r\nredirect :copy') < s.indexOf('\r\nvacation :days') && s.indexOf('\r\nvacation :days') < s.indexOf('# Regula'))
    const m = scriptToModel(s)!; assert.deepEqual(m.rules, rules); assert.equal(m.vacation!.subject, 'Poza biurem'); assert.equal(m.forward!.address, 'inny@example.pl')
  })
  it('przekazywanie bez kopii kończy przetwarzanie, wyłączone funkcje nie trafiają do skryptu', () => {
    assert.match(rulesToScript([], { forward: { enabled: true, address: 'a@b.pl', keepCopy: false } }), /redirect "a@b\.pl";\r\nstop;/)
    const off = rulesToScript([], { vacation: { ...vacation, enabled: false }, forward: { enabled: false, address: 'a@b.pl', keepCopy: true } })
    assert.ok(!/redirect|vacation :days/.test(off)); assert.equal(scriptToModel(off)!.vacation!.enabled, false)
  })
  it('wyłuskuje cudzysłowy i znaki sterujące z tematu', () => {
    const s = rulesToScript([], { vacation: { ...vacation, subject: 'a "b"\r\nc', addresses: undefined } })
    assert.match(s, /:subject "a \\"b\\" c" "/)
  })
})

describe('crypto', () => {
  it('haszuje i weryfikuje hasło, odrzuca błędne', () => {
    const h = hashSecret('tajne-hasło-123'); assert.ok(verifySecret('tajne-hasło-123', h)); assert.ok(!verifySecret('inne', h)); assert.ok(!verifySecret('x', 'śmieci'))
  })
  it('szyfruje i odszyfrowuje sekret (AES-GCM), każdy szyfrogram inny', () => {
    const a = encryptSecret('hasło-do-skrzynki'), b = encryptSecret('hasło-do-skrzynki')
    assert.notEqual(a, b); assert.equal(decryptSecret(a), 'hasło-do-skrzynki')
  })
})

describe('baza danych', () => {
  it('migracja dodaje kolumny harmonogramu', () => {
    const cols = (db.prepare('PRAGMA table_info(scheduled_messages)').all() as { name: string }[]).map(c => c.name)
    for (const c of ['attempts', 'last_error', 'retry_at', 'updated_at']) assert.ok(cols.includes(c), c)
  })
  it('purgeExpired usuwa tylko wygasłe sesje', () => {
    const now = Date.now()
    db.prepare("INSERT INTO users (id,email,display_name,created_at,updated_at) VALUES ('u1','u1@x.pl','u','t','t')").run()
    db.prepare("INSERT INTO sessions (id,user_id,created_at,expires_at) VALUES ('s-old','u1','t',?)").run(new Date(now - 1000).toISOString())
    db.prepare("INSERT INTO sessions (id,user_id,created_at,expires_at) VALUES ('s-new','u1','t',?)").run(new Date(now + 100000).toISOString())
    assert.equal(purgeExpired().sessions, 1)
    assert.ok(db.prepare("SELECT 1 FROM sessions WHERE id='s-new'").get()); assert.ok(!db.prepare("SELECT 1 FROM sessions WHERE id='s-old'").get())
  })
})

describe('toOutgoing', () => {
  it('dekoduje załączniki z base64', () => {
    const o = toOutgoing({ to: ['a@b.pl'], subject: 's', attachments: [{ filename: 'a.txt', contentBase64: Buffer.from('zażółć').toString('base64'), contentType: 'text/plain' }] })
    assert.equal(o.attachments![0].content.toString('utf8'), 'zażółć')
  })
})

describe('harmonogram wysyłki', () => {
  before(() => { db.prepare('DELETE FROM scheduled_messages').run() })
  it('wiadomość bez konta kończy jako błąd z opisem, nie blokuje kolejnych', async () => {
    const past = new Date(Date.now() - 60000).toISOString()
    db.prepare("INSERT INTO scheduled_messages (id,user_id,account_id,payload,send_at,status,created_at) VALUES ('m1','u1','brak','{\"to\":[\"a@b.pl\"],\"subject\":\"x\"}',?,'pending',?)").run(past, past)
    await schedulerTick()
    const r = db.prepare("SELECT status,last_error FROM scheduled_messages WHERE id='m1'").get() as any
    assert.equal(r.status, 'error'); assert.match(r.last_error, /usunięte/)
  })
  it('przerwana wysyłka („sending" starsza niż 10 min) wraca do kolejki albo kończy błędem po 3 próbach', async () => {
    const old = new Date(Date.now() - 3600_000).toISOString()
    db.prepare("INSERT INTO scheduled_messages (id,user_id,account_id,payload,send_at,status,created_at,attempts,updated_at) VALUES ('m2','u1','brak','{}',?,'sending',?,0,?)").run(new Date(Date.now() + 3600_000).toISOString(), old, old)
    await schedulerTick()
    assert.equal((db.prepare("SELECT status FROM scheduled_messages WHERE id='m2'").get() as any).status, 'pending')
    db.prepare("UPDATE scheduled_messages SET status='sending', attempts=2, updated_at=? WHERE id='m2'").run(old)
    await schedulerTick()
    assert.equal((db.prepare("SELECT status FROM scheduled_messages WHERE id='m2'").get() as any).status, 'error')
  })
  it('termin w przyszłości nie jest wysyłany', async () => {
    db.prepare("INSERT INTO scheduled_messages (id,user_id,account_id,payload,send_at,status,created_at) VALUES ('m3','u1','brak','{}',?,'pending','t')").run(new Date(Date.now() + 3600_000).toISOString())
    await schedulerTick()
    assert.equal((db.prepare("SELECT status FROM scheduled_messages WHERE id='m3'").get() as any).status, 'pending')
  })
})
