// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Przestrzeń serwerowa Danaco Hotmail — proxy do rejestru Stalwart 0.16.
// Frontend nigdy nie łączy się ze Stalwart bezpośrednio: wszystko przechodzi tędy,
// z autoryzacją operatora (HOTMAIL_OPERATORZY), walidacją i polskimi komunikatami błędów.
import { Router, type Response } from 'express'
import { z } from 'zod'
import { authMiddleware, type AuthedRequest } from '../auth/session'
import {
  BladHotmail, czyOperatorHotmail, operatorzySkonfigurowani, idKontaRejestru,
  rejestr, wynik, sprawdzSet, pobierzWszystkie, type WywolanieMetody,
} from './klient'

export const hotmailRouter = Router()
hotmailRouter.use(authMiddleware)

// --- dostęp: widoczność modułu w UI (bez bramki admina) ---
hotmailRouter.get('/dostep', (req: AuthedRequest, res) => {
  res.json({ dostep: czyOperatorHotmail(req.user?.email), skonfigurowano: operatorzySkonfigurowani() })
})

// --- bramka: tylko operator z listy HOTMAIL_OPERATORZY ---
hotmailRouter.use((req: AuthedRequest, res, next) => {
  if (!operatorzySkonfigurowani()) {
    return res.status(403).json({ error: 'hotmail_nieskonfigurowane', komunikat: 'Przestrzeń serwerowa nie jest skonfigurowana: ustaw HOTMAIL_OPERATORZY w pliku .env serwera.' })
  }
  if (!czyOperatorHotmail(req.user?.email)) {
    return res.status(403).json({ error: 'hotmail_brak_uprawnien', komunikat: 'Brak uprawnień administratora serwera pocztowego.' })
  }
  next()
})

function obsluzBlad(res: Response, e: unknown) {
  if (e instanceof BladHotmail) return res.status(e.status).json({ error: 'hotmail', komunikat: e.message, szczegoly: e.szczegoly })
  return res.status(500).json({ error: 'hotmail_wewnetrzny', komunikat: 'Nieoczekiwany błąd modułu serwerowego: ' + String((e as any)?.message || e) })
}
function zle(res: Response, p: z.ZodSafeParseError<unknown>) {
  return res.status(400).json({ error: 'invalid', komunikat: 'Nieprawidłowe dane formularza.', szczegoly: p.error.flatten() })
}
const ACC = () => idKontaRejestru()
const MB = 1024 * 1024

// ============================ PULPIT / STATUS ============================
hotmailRouter.get('/status', async (_req, res) => {
  try {
    const odp = await rejestr([
      ['x:SystemSettings/get', { accountId: ACC(), ids: ['singleton'] }, 'sys'],
      ['x:Domain/query', { accountId: ACC() }, 'dq'],
      ['x:Account/query', { accountId: ACC() }, 'aq'],
      ['x:Account/get', { accountId: ACC(), '#ids': { resultOf: 'aq', name: 'x:Account/query', path: '/ids' }, properties: ['name', 'usedDiskQuota', 'roles'] }, 'ag'],
      ['x:NetworkListener/query', { accountId: ACC() }, 'lq'],
      ['x:NetworkListener/get', { accountId: ACC(), '#ids': { resultOf: 'lq', name: 'x:NetworkListener/query', path: '/ids' }, properties: ['name', 'protocol', 'bind', 'useTls', 'tlsImplicit'] }, 'lg'],
      ['x:QueuedMessage/query', { accountId: ACC() }, 'qq'],
      ['x:SpamSettings/get', { accountId: ACC(), ids: ['singleton'] }, 'sp'],
      ['x:ClusterNode/query', { accountId: ACC() }, 'cq'],
      ['x:ClusterNode/get', { accountId: ACC(), '#ids': { resultOf: 'cq', name: 'x:ClusterNode/query', path: '/ids' } }, 'cg'],
    ])
    const sys = wynik(odp, 'sys').list?.[0] || {}
    const konta: any[] = wynik(odp, 'ag').list || []
    const nasluchy: any[] = (wynik(odp, 'lg').list || []).map((l: any) => ({
      id: l.id, nazwa: l.name, protokol: l.protocol,
      adresy: Object.keys(l.bind || {}), tls: !!l.useTls, tlsNiejawny: !!l.tlsImplicit,
    }))
    const wezly: any[] = (wynik(odp, 'cg').list || []).map((w: any) => ({
      id: w.id, nazwaHosta: w.hostname, status: w.status, ostatnieOdnowienie: w.lastRenewal,
    }))
    const spam = wynik(odp, 'sp').list?.[0]
    res.json({
      nazwaHosta: sys.defaultHostname || null,
      maksPolaczen: sys.maxConnections ?? null,
      liczbaDomen: (wynik(odp, 'dq').ids || []).length,
      liczbaKont: konta.length,
      liczbaAdministratorow: konta.filter(k => k.roles?.['@type'] === 'Admin').length,
      zajeteMiejsceBajty: konta.reduce((s, k) => s + (k.usedDiskQuota || 0), 0),
      wKolejce: (wynik(odp, 'qq').ids || []).length,
      filtrSpamu: spam ? !!spam.enable : null,
      nasluchy, wezly,
      // Uwaga: wersja binarki, uptime i metryki na żywo (x:Metric, x:Trace) nie są
      // dostępne w edycji Community Stalwart 0.16 — patrz dokumentacja modułu.
    })
  } catch (e) { obsluzBlad(res, e) }
})

// ============================ KONTA ============================
const CZAS_DEZAKTYWACJI = '2000-01-01T00:00:00Z'

function kontoPubliczne(a: any) {
  const cred = a.credentials?.['0']
  const wygasa = cred?.expiresAt ? Date.parse(cred.expiresAt) : null
  return {
    id: a.id,
    typ: a['@type'] || 'User',
    nazwa: a.name,
    email: a.emailAddress || null,
    opis: a.description || '',
    domenaId: a.domainId || null,
    rola: a.roles?.['@type'] || null,
    utworzono: a.createdAt || null,
    zajeteMiejsceBajty: a.usedDiskQuota ?? 0,
    limitDyskuBajty: a.quotas?.maxDiskQuota ?? null,
    aliasy: Object.values(a.aliases || {}).map((al: any) => ({ nazwa: al.name, domenaId: al.domainId, aktywny: al.enabled !== false })),
    aktywne: !(wygasa !== null && wygasa <= Date.now()),
    grupyId: Object.keys(a.memberGroupIds || {}),
  }
}
const WLASCIWOSCI_KONTA = ['name', 'emailAddress', 'description', 'domainId', 'roles', 'createdAt', 'usedDiskQuota', 'quotas', 'aliases', 'credentials', 'memberGroupIds']

hotmailRouter.get('/konta', async (_req, res) => {
  try {
    const lista = await pobierzWszystkie('x:Account', WLASCIWOSCI_KONTA)
    res.json({ konta: lista.map(kontoPubliczne) })
  } catch (e) { obsluzBlad(res, e) }
})

const nazwaLokalna = z.string().min(1).max(120).regex(/^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/i, 'Nazwa może zawierać litery, cyfry, kropki, myślniki i podkreślenia.')
const noweKontoSchema = z.object({
  nazwa: nazwaLokalna,
  domenaId: z.string().min(1),
  opis: z.string().max(300).optional(),
  haslo: z.string().min(10, 'Hasło musi mieć co najmniej 10 znaków.').max(200),
  rola: z.enum(['User', 'Admin']).default('User'),
  limitDyskuMB: z.number().int().positive().max(1024 * 1024).nullable().optional(),
})
hotmailRouter.post('/konta', async (req, res) => {
  const p = noweKontoSchema.safeParse(req.body)
  if (!p.success) return zle(res, p)
  const d = p.data
  try {
    const obiekt: Record<string, unknown> = {
      '@type': 'User',
      name: d.nazwa.toLowerCase(),
      domainId: d.domenaId,
      description: d.opis || null,
      roles: { '@type': d.rola },
      credentials: { '0': { '@type': 'Password', secret: d.haslo } },
    }
    if (d.limitDyskuMB) obiekt.quotas = { maxDiskQuota: d.limitDyskuMB * MB }
    const odp = await rejestr([['x:Account/set', { accountId: ACC(), create: { nowe: obiekt } }, '0']])
    const w = sprawdzSet(wynik(odp, '0'), 'nowe')
    res.json({ ok: true, id: w.created?.nowe?.id })
  } catch (e) { obsluzBlad(res, e) }
})

const zmianaKontaSchema = z.object({
  opis: z.string().max(300).optional(),
  rola: z.enum(['User', 'Admin']).optional(),
  limitDyskuMB: z.number().int().positive().max(1024 * 1024).nullable().optional(),
})
hotmailRouter.put('/konta/:id', async (req, res) => {
  const p = zmianaKontaSchema.safeParse(req.body)
  if (!p.success) return zle(res, p)
  const d = p.data
  const zmiany: Record<string, unknown> = {}
  if (d.opis !== undefined) zmiany.description = d.opis || null
  if (d.rola !== undefined) zmiany.roles = { '@type': d.rola }
  if (d.limitDyskuMB !== undefined) zmiany['quotas/maxDiskQuota'] = d.limitDyskuMB === null ? null : d.limitDyskuMB * MB
  if (!Object.keys(zmiany).length) return res.status(400).json({ error: 'invalid', komunikat: 'Brak zmian do zapisania.' })
  try {
    const odp = await rejestr([['x:Account/set', { accountId: ACC(), update: { [req.params.id]: zmiany } }, '0']])
    sprawdzSet(wynik(odp, '0'), req.params.id)
    res.json({ ok: true })
  } catch (e) { obsluzBlad(res, e) }
})

const hasloSchema = z.object({ haslo: z.string().min(10, 'Hasło musi mieć co najmniej 10 znaków.').max(200) })
hotmailRouter.post('/konta/:id/haslo', async (req, res) => {
  const p = hasloSchema.safeParse(req.body)
  if (!p.success) return zle(res, p)
  try {
    // Serwer sam haszuje hasło podane otwartym tekstem (patch JSON-pointerem).
    const odp = await rejestr([['x:Account/set', { accountId: ACC(), update: { [req.params.id]: { 'credentials/0/secret': p.data.haslo } } }, '0']])
    sprawdzSet(wynik(odp, '0'), req.params.id)
    res.json({ ok: true })
  } catch (e) { obsluzBlad(res, e) }
})

const aktywnoscSchema = z.object({ aktywne: z.boolean() })
hotmailRouter.post('/konta/:id/aktywnosc', async (req, res) => {
  const p = aktywnoscSchema.safeParse(req.body)
  if (!p.success) return zle(res, p)
  try {
    // Stalwart 0.16 nie ma pola „wyłączone" na koncie — dezaktywacja przez wygaszenie
    // poświadczenia (expiresAt w przeszłości blokuje logowanie IMAP/SMTP/JMAP; potwierdzone testem).
    const odp = await rejestr([['x:Account/set', {
      accountId: ACC(),
      update: { [req.params.id]: { 'credentials/0/expiresAt': p.data.aktywne ? null : CZAS_DEZAKTYWACJI } },
    }, '0']])
    sprawdzSet(wynik(odp, '0'), req.params.id)
    res.json({ ok: true })
  } catch (e) { obsluzBlad(res, e) }
})

const aliasySchema = z.object({
  aliasy: z.array(z.object({ nazwa: nazwaLokalna, domenaId: z.string().min(1) })).max(50),
})
hotmailRouter.put('/konta/:id/aliasy', async (req, res) => {
  const p = aliasySchema.safeParse(req.body)
  if (!p.success) return zle(res, p)
  try {
    const aliases: Record<string, unknown> = {}
    p.data.aliasy.forEach((a, i) => { aliases[String(i)] = { name: a.nazwa.toLowerCase(), domainId: a.domenaId } })
    const odp = await rejestr([['x:Account/set', { accountId: ACC(), update: { [req.params.id]: { aliases } } }, '0']])
    sprawdzSet(wynik(odp, '0'), req.params.id)
    res.json({ ok: true })
  } catch (e) { obsluzBlad(res, e) }
})

hotmailRouter.delete('/konta/:id', async (req: AuthedRequest, res) => {
  try {
    const odp = await rejestr([['x:Account/set', { accountId: ACC(), destroy: [req.params.id] }, '0']])
    sprawdzSet(wynik(odp, '0'), req.params.id)
    res.json({ ok: true })
  } catch (e) { obsluzBlad(res, e) }
})

// ============================ GRUPY DYSTRYBUCYJNE (listy) ============================
function grupaPubliczna(g: any) {
  return {
    id: g.id, nazwa: g.name, email: g.emailAddress || null, opis: g.description || '',
    domenaId: g.domainId || null, odbiorcy: Object.keys(g.recipients || {}),
  }
}
hotmailRouter.get('/grupy', async (_req, res) => {
  try {
    const lista = await pobierzWszystkie('x:MailingList', ['name', 'emailAddress', 'description', 'domainId', 'recipients'])
    res.json({ grupy: lista.map(grupaPubliczna) })
  } catch (e) { obsluzBlad(res, e) }
})
const odbiorcySchema = z.array(z.string().email('Każdy odbiorca musi być poprawnym adresem e-mail.')).min(1).max(500)
const nowaGrupaSchema = z.object({
  nazwa: nazwaLokalna, domenaId: z.string().min(1), opis: z.string().max(300).optional(), odbiorcy: odbiorcySchema,
})
hotmailRouter.post('/grupy', async (req, res) => {
  const p = nowaGrupaSchema.safeParse(req.body)
  if (!p.success) return zle(res, p)
  const d = p.data
  try {
    const recipients: Record<string, boolean> = {}
    for (const r of d.odbiorcy) recipients[r.toLowerCase()] = true
    const odp = await rejestr([['x:MailingList/set', { accountId: ACC(), create: { nowa: {
      name: d.nazwa.toLowerCase(), domainId: d.domenaId, description: d.opis || null, recipients,
    } } }, '0']])
    const w = sprawdzSet(wynik(odp, '0'), 'nowa')
    res.json({ ok: true, id: w.created?.nowa?.id })
  } catch (e) { obsluzBlad(res, e) }
})
const zmianaGrupySchema = z.object({ opis: z.string().max(300).optional(), odbiorcy: odbiorcySchema.optional() })
hotmailRouter.put('/grupy/:id', async (req, res) => {
  const p = zmianaGrupySchema.safeParse(req.body)
  if (!p.success) return zle(res, p)
  const zmiany: Record<string, unknown> = {}
  if (p.data.opis !== undefined) zmiany.description = p.data.opis || null
  if (p.data.odbiorcy) {
    const recipients: Record<string, boolean> = {}
    for (const r of p.data.odbiorcy) recipients[r.toLowerCase()] = true
    zmiany.recipients = recipients
  }
  if (!Object.keys(zmiany).length) return res.status(400).json({ error: 'invalid', komunikat: 'Brak zmian do zapisania.' })
  try {
    const odp = await rejestr([['x:MailingList/set', { accountId: ACC(), update: { [req.params.id]: zmiany } }, '0']])
    sprawdzSet(wynik(odp, '0'), req.params.id)
    res.json({ ok: true })
  } catch (e) { obsluzBlad(res, e) }
})
hotmailRouter.delete('/grupy/:id', async (req, res) => {
  try {
    const odp = await rejestr([['x:MailingList/set', { accountId: ACC(), destroy: [req.params.id] }, '0']])
    sprawdzSet(wynik(odp, '0'), req.params.id)
    res.json({ ok: true })
  } catch (e) { obsluzBlad(res, e) }
})

// ============================ DOMENY ============================
/** Parsuje plik strefy DNS Stalwart (dnsZoneFile) na rekordy; skleja rekordy wieloliniowe w nawiasach. */
export function parsujStrefeDns(strefa: string): { nazwa: string; typ: string; wartosc: string }[] {
  const rekordy: { nazwa: string; typ: string; wartosc: string }[] = []
  const linie = (strefa || '').split('\n')
  let bufor = ''
  let wNawiasie = false
  const domknij = (pelna: string) => {
    const m = pelna.match(/^(\S+)\s+IN\s+(\S+)\s+([\s\S]+)$/)
    if (!m) return
    // sklejenie łańcuchów TXT podzielonych na części ("..." "...")
    let wartosc = m[3].trim()
    if (m[2] === 'TXT') {
      const czesci = [...wartosc.matchAll(/"([^"]*)"/g)].map(x => x[1])
      if (czesci.length) wartosc = czesci.join('')
    }
    rekordy.push({ nazwa: m[1].replace(/\.$/, ''), typ: m[2], wartosc })
  }
  for (const linia of linie) {
    if (!linia.trim()) continue
    if (wNawiasie) {
      bufor += ' ' + linia.trim()
      if (linia.includes(')')) { wNawiasie = false; domknij(bufor.replace(/[()]/g, ' ')) }
      continue
    }
    if (linia.includes('(') && !linia.includes(')')) { wNawiasie = true; bufor = linia.trim(); continue }
    domknij(linia.trim().replace(/[()]/g, ' '))
  }
  return rekordy
}

function domenaPubliczna(d: any, podpisyDkim: any[]) {
  const rekordy = parsujStrefeDns(d.dnsZoneFile || '')
  return {
    id: d.id, nazwa: d.name, opis: d.description || '', aktywna: d.isEnabled !== false,
    utworzono: d.createdAt || null,
    adresPulapki: d.catchAllAddress || null,
    zarzadzanieDkim: d.dkimManagement?.['@type'] || null,
    dkim: podpisyDkim.filter(s => s.domainId === d.id).map(s => ({
      id: s.id, selektor: s.selector, algorytm: s['@type'], etap: s.stage,
      utworzono: s.createdAt || null, kluczPubliczny: s.publicKey || null,
    })),
    rekordyDns: rekordy,
  }
}
hotmailRouter.get('/domeny', async (_req, res) => {
  try {
    const acc = ACC()
    const odp = await rejestr([
      ['x:Domain/query', { accountId: acc }, 'dq'],
      ['x:Domain/get', { accountId: acc, '#ids': { resultOf: 'dq', name: 'x:Domain/query', path: '/ids' } }, 'dg'],
      ['x:DkimSignature/query', { accountId: acc }, 'kq'],
      ['x:DkimSignature/get', { accountId: acc, '#ids': { resultOf: 'kq', name: 'x:DkimSignature/query', path: '/ids' }, properties: ['selector', 'domainId', 'stage', 'createdAt', 'publicKey'] }, 'kg'],
    ])
    const dkim: any[] = wynik(odp, 'kg').list || []
    const domeny: any[] = (wynik(odp, 'dg').list || []).map((d: any) => domenaPubliczna(d, dkim))
    res.json({ domeny })
  } catch (e) { obsluzBlad(res, e) }
})
const nowaDomenaSchema = z.object({
  nazwa: z.string().min(3).max(255).regex(/^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/i, 'Podaj poprawną nazwę domeny, np. przyklad.pl.'),
  opis: z.string().max(300).optional(),
})
hotmailRouter.post('/domeny', async (req, res) => {
  const p = nowaDomenaSchema.safeParse(req.body)
  if (!p.success) return zle(res, p)
  try {
    // dkimManagement Automatic — Stalwart sam wygeneruje klucze DKIM dla nowej domeny.
    const odp = await rejestr([['x:Domain/set', { accountId: ACC(), create: { nowa: {
      name: p.data.nazwa.toLowerCase(), description: p.data.opis || null, isEnabled: true,
    } } }, '0']])
    const w = sprawdzSet(wynik(odp, '0'), 'nowa')
    res.json({ ok: true, id: w.created?.nowa?.id })
  } catch (e) { obsluzBlad(res, e) }
})
hotmailRouter.delete('/domeny/:id', async (req, res) => {
  try {
    const odp = await rejestr([['x:Domain/set', { accountId: ACC(), destroy: [req.params.id] }, '0']])
    sprawdzSet(wynik(odp, '0'), req.params.id)
    res.json({ ok: true })
  } catch (e) { obsluzBlad(res, e) }
})

// ============================ KOLEJKA POCZTOWA ============================
const RETRY_NATYCHMIAST = '2000-01-01T00:00:00Z' // wzorzec z WebUI Stalwart („Retry Now")

function wiadomoscKolejki(m: any) {
  return {
    id: m.id,
    nadawca: m.returnPath || '(pusty MAIL FROM)',
    odbiorcy: Object.entries(m.recipients || {}).map(([adres, r]: [string, any]) => ({
      adres,
      proby: r?.retryCount ?? 0,
      nastepnaProba: r?.retryDue || null,
      status: r?.status?.['@type'] || null,
      kolejka: r?.queueName || null,
    })),
    przyjeto: m.createdAt || null,
    nastepnaProba: m.nextRetry || null,
    rozmiarBajty: m.size ?? 0,
    zrodloIp: m.receivedFromIp || null,
  }
}
hotmailRouter.get('/kolejka', async (req, res) => {
  const limit = Math.min(parseInt(String(req.query.limit || '100'), 10) || 100, 500)
  try {
    const acc = ACC()
    const odp = await rejestr([
      ['x:QueuedMessage/query', { accountId: acc, limit }, 'q'],
      ['x:QueuedMessage/get', { accountId: acc, '#ids': { resultOf: 'q', name: 'x:QueuedMessage/query', path: '/ids' } }, 'g'],
    ])
    const lista: any[] = wynik(odp, 'g').list || []
    res.json({ wiadomosci: lista.map(wiadomoscKolejki), razem: (wynik(odp, 'q').ids || []).length })
  } catch (e) { obsluzBlad(res, e) }
})
hotmailRouter.post('/kolejka/:id/ponow', async (req, res) => {
  try {
    const odp = await rejestr([['x:QueuedMessage/set', { accountId: ACC(), update: { [req.params.id]: { nextRetry: RETRY_NATYCHMIAST } } }, '0']])
    sprawdzSet(wynik(odp, '0'), req.params.id)
    res.json({ ok: true })
  } catch (e) { obsluzBlad(res, e) }
})
hotmailRouter.delete('/kolejka/:id', async (req, res) => {
  try {
    const odp = await rejestr([['x:QueuedMessage/set', { accountId: ACC(), destroy: [req.params.id] }, '0']])
    sprawdzSet(wynik(odp, '0'), req.params.id)
    res.json({ ok: true })
  } catch (e) { obsluzBlad(res, e) }
})
hotmailRouter.post('/kolejka/ponow-wszystkie', async (_req, res) => {
  try {
    const acc = ACC()
    const q = await rejestr([['x:QueuedMessage/query', { accountId: acc }, 'q']])
    const ids: string[] = wynik(q, 'q').ids || []
    if (!ids.length) return res.json({ ok: true, ponowiono: 0 })
    const update: Record<string, unknown> = {}
    for (const id of ids) update[id] = { nextRetry: RETRY_NATYCHMIAST }
    const odp = await rejestr([['x:QueuedMessage/set', { accountId: acc, update }, '0']])
    sprawdzSet(wynik(odp, '0'))
    res.json({ ok: true, ponowiono: ids.length })
  } catch (e) { obsluzBlad(res, e) }
})
async function akcjaSerwera(typ: string) {
  const odp = await rejestr([['x:Action/set', { accountId: ACC(), create: { a: { '@type': typ } } }, '0']])
  sprawdzSet(wynik(odp, '0'), 'a')
}
hotmailRouter.post('/kolejka/wstrzymaj', async (_req, res) => {
  try { await akcjaSerwera('PauseMtaQueue'); res.json({ ok: true }) } catch (e) { obsluzBlad(res, e) }
})
hotmailRouter.post('/kolejka/wznow', async (_req, res) => {
  try { await akcjaSerwera('ResumeMtaQueue'); res.json({ ok: true }) } catch (e) { obsluzBlad(res, e) }
})

// ============================ ANTYSPAM ============================
hotmailRouter.get('/antyspam', async (_req, res) => {
  try {
    const odp = await rejestr([
      ['x:SpamSettings/get', { accountId: ACC(), ids: ['singleton'] }, 's'],
      ['x:SpamDnsblSettings/get', { accountId: ACC(), ids: ['singleton'] }, 'd'],
    ])
    const s = wynik(odp, 's').list?.[0] || {}
    const d = wynik(odp, 'd').list?.[0] || {}
    res.json({
      wlaczony: !!s.enable,
      progSpam: s.scoreSpam ?? null,
      progOdrzucenia: s.scoreReject ?? null,
      progUsuniecia: s.scoreDiscard ?? null,
      zaufaneKontakty: !!s.trustContacts,
      zaufaneOdpowiedzi: !!s.trustReplies,
      szaraListaMs: s.greylistFor ?? null,
      adresRegulSpamu: s.spamFilterRulesUrl || null,
      dnsbl: { limitIp: d.ipLimit ?? null, limitDomen: d.domainLimit ?? null, limitAdresow: d.emailLimit ?? null, limitUrl: d.urlLimit ?? null },
      // Statystyki antyspamu (x:Metric, x:Trace) są funkcją edycji Enterprise — niedostępne.
    })
  } catch (e) { obsluzBlad(res, e) }
})
const antyspamSchema = z.object({
  wlaczony: z.boolean().optional(),
  progSpam: z.number().min(0).max(100).optional(),
  progOdrzucenia: z.number().min(0).max(100).optional(),
  progUsuniecia: z.number().min(0).max(100).optional(),
  zaufaneKontakty: z.boolean().optional(),
  zaufaneOdpowiedzi: z.boolean().optional(),
})
hotmailRouter.put('/antyspam', async (req, res) => {
  const p = antyspamSchema.safeParse(req.body)
  if (!p.success) return zle(res, p)
  const d = p.data
  const zmiany: Record<string, unknown> = {}
  if (d.wlaczony !== undefined) zmiany.enable = d.wlaczony
  if (d.progSpam !== undefined) zmiany.scoreSpam = d.progSpam
  if (d.progOdrzucenia !== undefined) zmiany.scoreReject = d.progOdrzucenia
  if (d.progUsuniecia !== undefined) zmiany.scoreDiscard = d.progUsuniecia
  if (d.zaufaneKontakty !== undefined) zmiany.trustContacts = d.zaufaneKontakty
  if (d.zaufaneOdpowiedzi !== undefined) zmiany.trustReplies = d.zaufaneOdpowiedzi
  if (!Object.keys(zmiany).length) return res.status(400).json({ error: 'invalid', komunikat: 'Brak zmian do zapisania.' })
  try {
    const odp = await rejestr([['x:SpamSettings/set', { accountId: ACC(), update: { singleton: zmiany } }, '0']])
    sprawdzSet(wynik(odp, '0'), 'singleton')
    // przeładowanie ustawień, by filtr działał od razu (nie rebinduje gniazd — bezpieczne)
    await akcjaSerwera('ReloadSettings')
    res.json({ ok: true })
  } catch (e) { obsluzBlad(res, e) }
})
