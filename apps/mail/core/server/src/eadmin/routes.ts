// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Wąskie proxy REST + SSE do rdzenia e-Administratora (danaco-eadmin-core).
// Bezpieczniejszy wariant niż bezpośrednie połączenie z przeglądarki: token rdzenia
// zostaje na serwerze, a dostęp mają wyłącznie operatorzy (EADMIN_OPERATORZY /
// HOTMAIL_OPERATORZY), tak jak w module Przestrzeni serwerowej (hotmail/).
import { Router } from 'express'
import { z } from 'zod'
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { authMiddleware, type AuthedRequest } from '../auth/session'
import { managerEadmin, czyOperatorEadmin, operatorzySkonfigurowani, tokenDostepny } from './klient'

export const eadminRouter = Router()
eadminRouter.use(authMiddleware)

// Widoczność modułu w UI (bez bramki — sam fakt bycia operatorem).
eadminRouter.get('/dostep', (req: AuthedRequest, res) => {
  res.json({
    dostep: czyOperatorEadmin(req.user?.email),
    skonfigurowano: operatorzySkonfigurowani(),
    tokenDostepny: tokenDostepny(),
  })
})

// Bramka: dalej wyłącznie operator.
eadminRouter.use((req: AuthedRequest, res, next) => {
  if (!operatorzySkonfigurowani()) {
    return res.status(403).json({ error: 'eadmin_nieskonfigurowane', komunikat: 'Panel e-Administratora nie jest skonfigurowany: ustaw EADMIN_OPERATORZY (lub HOTMAIL_OPERATORZY) w .env serwera.' })
  }
  if (!czyOperatorEadmin(req.user?.email)) {
    return res.status(403).json({ error: 'eadmin_brak_uprawnien', komunikat: 'Brak uprawnień operatora e-Administratora.' })
  }
  next()
})

eadminRouter.get('/stan', (_req, res) => {
  res.json(managerEadmin.migawkaStanu())
})

// Strumień zdarzeń rdzenia (delta/myslenie/narzedzie/wynik/blad + stan połączenia).
eadminRouter.get('/strumien', (req: AuthedRequest, res) => {
  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache, no-transform')
  res.setHeader('Connection', 'keep-alive')
  res.setHeader('X-Accel-Buffering', 'no')
  res.flushHeaders?.()

  const wyslij = (zd: unknown) => {
    try { res.write(`data: ${JSON.stringify(zd)}\n\n`) } catch { /* ignore */ }
  }

  // Bieżący stan + odtworzenie ostatnich zdarzeń dla dołączającego klienta.
  wyslij({ typ: 'stan_polaczenia', ...managerEadmin.migawkaStanu() })
  for (const zd of managerEadmin.historiaBufora()) wyslij(zd)

  const odepnij = managerEadmin.subskrybuj(wyslij)
  const utrzymanie = setInterval(() => { try { res.write(': ping\n\n') } catch { /* ignore */ } }, 25_000)

  req.on('close', () => { clearInterval(utrzymanie); odepnij() })
})

const polecenieSchema = z.object({
  tekst: z.string().min(1, 'Treść polecenia nie może być pusta.').max(20_000),
  katalog: z.string().max(500).optional(),
})
eadminRouter.post('/polecenie', (req, res) => {
  const p = polecenieSchema.safeParse(req.body)
  if (!p.success) return res.status(400).json({ error: 'invalid', komunikat: 'Nieprawidłowe polecenie.', szczegoly: p.error.flatten() })
  const wynik = managerEadmin.polecenie(p.data.tekst, p.data.katalog)
  res.json({ ok: true, ...wynik })
})

eadminRouter.post('/stop', (_req, res) => {
  managerEadmin.stop()
  res.json({ ok: true })
})

// ── Środowisko e-Administratora (rozbudowa F4/F5, tylko ODCZYT, za bramką operatora) ──

/** Odpowiedź przelotki WS (zapytaj) → HTTP: 503 gdy rdzeń offline, 504 gdy brak
 *  odpowiedzi w limicie, inaczej JSON zdarzenia rdzenia. */
function odpowiedzPrzelotki(res: any, zd: unknown) {
  if (zd) return res.json(zd)
  const stan = managerEadmin.migawkaStanu().stan
  if (stan !== 'online') return res.status(503).json({ error: 'rdzen_offline', komunikat: 'Rdzeń e-Administratora jest niedostępny (' + stan + ').' })
  return res.status(504).json({ error: 'rdzen_timeout', komunikat: 'Rdzeń e-Administratora nie odpowiedział w limicie czasu.' })
}

// Stan usług i serwerów danaco-* — bezpośrednio w backendzie Mail, WYŁĄCZNIE odczyt:
// stała komenda `systemctl list-units danaco-*` bez danych od użytkownika.
const JEDNOSTKA_RE = /^(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s*(.*)$/
eadminRouter.get('/systemy', (_req, res) => {
  execFile('systemctl', ['list-units', 'danaco-*', '--all', '--plain', '--no-legend', '--no-pager'],
    { timeout: 5000, maxBuffer: 512 * 1024 }, (blad, stdout) => {
      if (blad && !stdout) return res.status(502).json({ error: 'systemctl', komunikat: 'Nie udało się odczytać stanu usług (systemctl).' })
      const systemy = String(stdout).split('\n')
        .map(l => l.replace(/^[●○×*]\s*/, '').trim()).filter(Boolean)
        .map(l => { const m = JEDNOSTKA_RE.exec(l); return m ? { jednostka: m[1], zaladowana: m[2], stan: m[3], podstan: m[4], opis: m[5] } : null })
        .filter((x): x is { jednostka: string; zaladowana: string; stan: string; podstan: string; opis: string } => !!x && x.jednostka.startsWith('danaco-'))
      res.json({ ok: true, zrodlo: 'systemctl list-units danaco-* (tylko odczyt)', liczba: systemy.length, systemy })
    })
})

// Harmonogram autonomii F6 rdzenia (przelotka WS `harmonogram_lista`, podgląd).
eadminRouter.get('/harmonogram', async (_req, res) => {
  const zd = await managerEadmin.zapytaj({ typ: 'harmonogram_lista' }, z2 => z2.typ === 'harmonogram_lista')
  odpowiedzPrzelotki(res, zd)
})

// Ostatnie biegi rdzenia (przelotka WS `historia`).
eadminRouter.get('/historia', async (_req, res) => {
  const zd = await managerEadmin.zapytaj({ typ: 'historia' }, z2 => z2.typ === 'historia')
  odpowiedzPrzelotki(res, zd)
})

// Wspólna pamięć (pamiec-eadmin) — WYŁĄCZNIE odczyt: lista i treść notatki.
eadminRouter.get('/pamiec', async (_req, res) => {
  const zd = await managerEadmin.zapytaj({ typ: 'pamiec', akcja: 'lista' }, z2 => z2.typ === 'pamiec' && z2.akcja === 'lista')
  odpowiedzPrzelotki(res, zd)
})
const nazwaNotatkiSchema = z.string().regex(/^[A-Za-z0-9._-]{1,160}$/, 'Nieprawidłowa nazwa notatki.')
eadminRouter.get('/pamiec/czytaj', async (req, res) => {
  const p = nazwaNotatkiSchema.safeParse(String(req.query.nazwa || ''))
  if (!p.success) return res.status(400).json({ error: 'invalid', komunikat: 'Nieprawidłowa nazwa notatki.' })
  const nazwa = p.data
  const zd = await managerEadmin.zapytaj({ typ: 'pamiec', akcja: 'czytaj', nazwa },
    z2 => z2.typ === 'pamiec' && z2.akcja === 'czytaj'
      && (!(z2 as any).dane?.nazwa || (z2 as any).dane.nazwa === nazwa || (z2 as any).dane.nazwa === nazwa + '.md'))
  odpowiedzPrzelotki(res, zd)
})

// Biblioteka kompetencji e-Administratora (F5) — odczyt indeksu katalogu skilli
// (katalog-kompetencji.json generowany przez ładowarkę rdzenia; tylko pola opisowe).
const SKILLE_KATALOG = process.env.EADMIN_SKILLE_KATALOG || '/opt/danaco/eadmin-skille'
eadminRouter.get('/skille', (_req, res) => {
  try {
    const surowe = fs.readFileSync(path.join(SKILLE_KATALOG, 'katalog-kompetencji.json'), 'utf8')
    const dane = JSON.parse(surowe)
    const kompetencje = (Array.isArray(dane?.kompetencje) ? dane.kompetencje : [])
      .map((k: any) => ({
        nazwa: String(k?.nazwa || ''),
        tytul: String(k?.tytul || k?.nazwa || ''),
        wersja: String(k?.wersja || ''),
        opis: String(k?.opis || ''),
        uprawnienia: {
          narzedzia: Array.isArray(k?.uprawnienia?.narzedzia) ? k.uprawnienia.narzedzia.map(String) : [],
          powloka: !!k?.uprawnienia?.powloka,
          zapis: !!k?.uprawnienia?.zapis,
          siec: !!k?.uprawnienia?.siec,
          uwaga: String(k?.uprawnienia?.uwaga || ''),
        },
      }))
      .filter((k: any) => k.nazwa)
    res.json({ ok: true, katalog: SKILLE_KATALOG, liczba: kompetencje.length, kompetencje })
  } catch {
    res.status(503).json({ error: 'skille_niedostepne', komunikat: 'Biblioteka kompetencji jest niedostępna (brak katalogu albo nieczytelny indeks).' })
  }
})
