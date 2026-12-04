// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Testy jednostkowe Fala C — parser wyszukiwania + grupowanie wątków.
// Uruchomienie (bez restartu usługi): ./node_modules/.bin/tsx scripts/test-falaC2.ts
import assert from 'node:assert/strict'
import { parseSearchQuery } from '../src/mail/search'
import { groupThreads, normalizeSubject, type ThreadableMsg } from '../src/mail/threads'

let n = 0
const t = (name: string, fn: () => void) => { fn(); n++; console.log('  ok -', name) }

console.log('parseSearchQuery:')
t('wolny tekst -> TEXT', () => {
  const p = parseSearchQuery('umowa')
  assert.deepEqual(p.criteria, { text: 'umowa' }); assert.deepEqual(p.extraText, []); assert.equal(p.needsAttachment, false)
})
t('wiele fraz -> text + extraText (AND)', () => {
  const p = parseSearchQuery('umowa najem faktura')
  assert.equal(p.criteria.text, 'umowa'); assert.deepEqual(p.extraText, ['najem', 'faktura'])
})
t('operatory from/temat/is/has', () => {
  const p = parseSearchQuery('from:jan temat:umowa is:unread has:attachment')
  assert.equal(p.criteria.from, 'jan'); assert.equal(p.criteria.subject, 'umowa')
  assert.equal(p.criteria.seen, false); assert.equal(p.needsAttachment, true)
})
t('cudzysłowy', () => {
  const p = parseSearchQuery('from:"Jan Kowalski" "umowa najmu"')
  assert.equal(p.criteria.from, 'Jan Kowalski'); assert.equal(p.criteria.text, 'umowa najmu')
})
t('daty: after inkluzywne, before domknięte (+1 dzień)', () => {
  const p = parseSearchQuery('after:2026-01-01 before:2026-02-01')
  assert.equal((p.criteria.since as Date).toISOString().slice(0, 10), '2026-01-01')
  assert.equal((p.criteria.before as Date).toISOString().slice(0, 10), '2026-02-02')
})
t('label -> keyword, is:flagged', () => {
  const p = parseSearchQuery('label:Danaco_l1 is:flagged')
  assert.equal(p.criteria.keyword, 'Danaco_l1'); assert.equal(p.criteria.flagged, true)
})
t('larger/smaller z jednostkami', () => {
  const p = parseSearchQuery('larger:2m smaller:500k')
  assert.equal(p.criteria.larger, 2097152); assert.equal(p.criteria.smaller, 512000)
})
t('in:all ignorowane w kryteriach', () => {
  const p = parseSearchQuery('in:all umowa')
  assert.deepEqual(p.criteria, { text: 'umowa' })
})
t('puste zapytanie -> all', () => {
  assert.deepEqual(parseSearchQuery('').criteria, { all: true })
})
t('URL z dwukropkiem trafia do tekstu', () => {
  const p = parseSearchQuery('https://danaco.pl')
  assert.equal(p.criteria.text, 'https://danaco.pl')
})

console.log('normalizeSubject:')
t('zdejmuje prefiksy Re:/Odp:/Fwd: wielokrotnie', () => {
  assert.equal(normalizeSubject('Re: Odp: Fwd: Umowa  najmu'), 'umowa najmu')
  assert.equal(normalizeSubject('RE[2]: Umowa'), 'umowa')
  assert.equal(normalizeSubject(''), '(bez tematu)')
})

console.log('groupThreads:')
const M = (uid: number, subject: string, date: string, messageId: string | null, inReplyTo: string | null = null, references: string[] = []): ThreadableMsg =>
  ({ uid, subject, date, messageId, inReplyTo, references })

t('łańcuch In-Reply-To -> jeden wątek, najnowsza pierwsza', () => {
  const g = groupThreads([
    M(1, 'Umowa', '2026-07-01T10:00:00Z', 'a@x'),
    M(2, 'Re: Umowa', '2026-07-02T10:00:00Z', 'b@x', 'a@x'),
    M(3, 'Re: Umowa', '2026-07-03T10:00:00Z', 'c@x', 'b@x', ['a@x', 'b@x']),
  ])
  assert.equal(g.length, 1); assert.equal(g[0].length, 3); assert.equal(g[0][0].uid, 3); assert.equal(g[0][2].uid, 1)
})
t('rozłączne wątki nie łączą się mimo różnych tematów', () => {
  const g = groupThreads([
    M(1, 'Umowa', '2026-07-01T10:00:00Z', 'a@x'),
    M(2, 'Faktura', '2026-07-02T10:00:00Z', 'b@x'),
  ])
  assert.equal(g.length, 2); assert.equal(g[0][0].uid, 2)  // wątki od najnowszego
})
t('References łączy nawet bez In-Reply-To', () => {
  const g = groupThreads([
    M(1, 'Projekt', '2026-07-01T10:00:00Z', 'p1@x'),
    M(5, 'Re: Projekt', '2026-07-05T10:00:00Z', 'p5@x', null, ['p1@x']),
  ])
  assert.equal(g.length, 1); assert.equal(g[0].length, 2)
})
t('osierocona odpowiedź dokleja się po temacie bazowym', () => {
  const g = groupThreads([
    M(1, 'Oferta', '2026-07-01T10:00:00Z', 'o1@x'),
    M(9, 'Odp: Oferta', '2026-07-09T10:00:00Z', 'o9@x', 'poza-skanem@x'),  // rodzic poza zakresem skanu
  ])
  assert.equal(g.length, 1); assert.equal(g[0].length, 2); assert.equal(g[0][0].uid, 9)
})
t('dwa niezależne wątki o tym samym temacie bazowym (bez Re:) NIE są łączone', () => {
  const g = groupThreads([
    M(1, 'Faktura', '2026-07-01T10:00:00Z', 'f1@x'),
    M(2, 'Faktura', '2026-07-02T10:00:00Z', 'f2@x'),
  ])
  assert.equal(g.length, 2)
})
t('brak Message-ID nie wywraca grupowania', () => {
  const g = groupThreads([
    M(1, 'X', '2026-07-01T10:00:00Z', null),
    M(2, 'Y', '2026-07-02T10:00:00Z', null),
  ])
  assert.equal(g.length, 2)
})
t('duży wolumen — 1000 wiadomości w rozsądnym czasie', () => {
  const rows: ThreadableMsg[] = []
  for (let i = 1; i <= 1000; i++) rows.push(M(i, i % 3 ? 'Re: Wątek ' + (i % 50) : 'Wątek ' + (i % 50), new Date(1750000000000 + i * 60000).toISOString(), 'm' + i + '@x', i > 50 ? 'm' + (i - 50) + '@x' : null))
  const t0 = Date.now(); const g = groupThreads(rows); const dt = Date.now() - t0
  assert.ok(g.length > 0 && g.length < 1000); assert.ok(dt < 2000, 'za wolno: ' + dt + 'ms')
})

console.log('\nWSZYSTKIE TESTY OK (' + n + ')')
