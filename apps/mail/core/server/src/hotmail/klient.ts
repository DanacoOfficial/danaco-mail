// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Klient rejestru Stalwart 0.16 (Danaco Hotmail) — API JMAP registry na HOTMAIL_API_URL.
// Cała konfiguracja przez zmienne środowiskowe; hasło admina czytane z pliku (nigdy w kodzie).
import fs from 'node:fs'
import path from 'node:path'
import { config } from '../config'

const API_URL = (process.env.HOTMAIL_API_URL || 'http://127.0.0.1:2580').replace(/\/+$/, '')
const ADMIN_USER = process.env.HOTMAIL_ADMIN_USER || 'danaco-official'
// Plik hasła: jawny HOTMAIL_ADMIN_HASLO_PLIK, a bez niego pierwszy istniejący z listy (katalog danych webmaila,
// położenie na serwerze poczty, sekrety danaco-nexus).
const HASLO_PLIKI_DOMYSLNE = [
  path.join(config.dataDir, 'admin.haslo'),
  '/danaco-server/danaco-mail/server/app/konfiguracja/admin.haslo',
  '/etc/danaco/secrets/danaco-mail/hotmail/danaco-official.password',
]
const HASLO_PLIK = process.env.HOTMAIL_ADMIN_HASLO_PLIK
  || HASLO_PLIKI_DOMYSLNE.find(p => { try { fs.accessSync(p, fs.constants.R_OK); return true } catch { return false } })
  || HASLO_PLIKI_DOMYSLNE[0]
// Rejestr Stalwart używa specjalnego accountId (por. /jmap/session, dokumentacja bootstrap 0.16)
const REJESTR_KONTO = process.env.HOTMAIL_REGISTRY_ACCOUNT || 'd333333'
// Operatorzy Danaco Mail z dostępem do Przestrzeni serwerowej (lista e-maili po przecinku)
const OPERATORZY = (process.env.HOTMAIL_OPERATORZY || '')
  .split(',').map(s => s.trim().toLowerCase()).filter(Boolean)

export function czyOperatorHotmail(email?: string): boolean {
  if (!email) return false
  return OPERATORZY.includes(email.toLowerCase())
}
export function operatorzySkonfigurowani(): boolean { return OPERATORZY.length > 0 }
export function idKontaRejestru(): string { return REJESTR_KONTO }

export class BladHotmail extends Error {
  status: number
  szczegoly?: unknown
  constructor(komunikat: string, status = 502, szczegoly?: unknown) {
    super(komunikat)
    this.status = status
    this.szczegoly = szczegoly
  }
}

let cacheHasla: { wartosc: string; mtime: number } | null = null
function hasloAdmina(): string {
  const zEnv = process.env.HOTMAIL_ADMIN_HASLO
  if (zEnv) return zEnv
  try {
    const st = fs.statSync(HASLO_PLIK)
    if (!cacheHasla || cacheHasla.mtime !== st.mtimeMs) {
      cacheHasla = { wartosc: fs.readFileSync(HASLO_PLIK, 'utf8').trim(), mtime: st.mtimeMs }
    }
    return cacheHasla.wartosc
  } catch (e: any) {
    throw new BladHotmail(
      `Nie można odczytać hasła administratora serwera pocztowego (${HASLO_PLIK}). ` +
      'Ustaw HOTMAIL_ADMIN_HASLO_PLIK lub HOTMAIL_ADMIN_HASLO w środowisku.', 500, String(e?.message || e))
  }
}

export type WywolanieMetody = [string, Record<string, unknown>, string]

// Tłumaczenie typów błędów JMAP/rejestru na komunikaty polskie
const OPISY_BLEDOW: Record<string, string> = {
  forbidden: 'Operacja zabroniona przez serwer pocztowy (funkcja płatnej edycji Enterprise lub brak uprawnień).',
  unknownMethod: 'Serwer pocztowy nie obsługuje tej metody (inna wersja Stalwart?).',
  invalidArguments: 'Nieprawidłowe argumenty żądania do serwera pocztowego.',
  invalidProperties: 'Nieprawidłowe wartości pól.',
  notFound: 'Nie znaleziono obiektu na serwerze pocztowym.',
  serverFail: 'Wewnętrzny błąd serwera pocztowego.',
  overQuota: 'Przekroczono limit (quota).',
  alreadyExists: 'Obiekt o tej nazwie już istnieje.',
  primaryKeyViolation: 'Obiekt o tej nazwie lub adresie już istnieje na serwerze pocztowym.',
  serverUnavailable: 'Serwer pocztowy jest chwilowo niedostępny.',
}
export function opiszBlad(typ?: string, opis?: string): string {
  const znany = typ ? OPISY_BLEDOW[typ] : undefined
  const bazowy = znany || 'Serwer pocztowy odrzucił operację' + (typ ? ` (${typ})` : '') + '.'
  return opis ? `${bazowy} Szczegóły: ${opis}` : bazowy
}

/** Wysyła zestaw wywołań metod rejestru (x:Obiekt/get|set|query) do Stalwart. */
export async function rejestr(wywolania: WywolanieMetody[]): Promise<any[]> {
  const auth = 'Basic ' + Buffer.from(`${ADMIN_USER}:${hasloAdmina()}`).toString('base64')
  let odp: Response
  try {
    odp = await fetch(API_URL + '/jmap/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: auth },
      body: JSON.stringify({ using: ['urn:ietf:params:jmap:core'], methodCalls: wywolania }),
      signal: AbortSignal.timeout(20000),
    })
  } catch (e: any) {
    throw new BladHotmail(
      `Brak połączenia z serwerem pocztowym Danaco Hotmail (${API_URL}). Sprawdź, czy usługa Stalwart działa.`,
      502, String(e?.message || e))
  }
  if (odp.status === 401) throw new BladHotmail('Serwer pocztowy odrzucił dane logowania administratora (401). Sprawdź plik hasła.', 502)
  if (!odp.ok) throw new BladHotmail(`Serwer pocztowy zwrócił błąd HTTP ${odp.status}.`, 502, await odp.text().catch(() => ''))
  const dane: any = await odp.json().catch(() => { throw new BladHotmail('Nieczytelna odpowiedź serwera pocztowego.') })
  const odpowiedzi: any[] = dane?.methodResponses
  if (!Array.isArray(odpowiedzi)) throw new BladHotmail('Nieoczekiwany format odpowiedzi serwera pocztowego.')
  return odpowiedzi
}

/** Zwraca argumenty odpowiedzi o danym callId; rzuca BladHotmail, gdy serwer zwrócił błąd metody. */
export function wynik(odpowiedzi: any[], callId: string): any {
  const wpis = odpowiedzi.find(o => o[2] === callId)
  if (!wpis) throw new BladHotmail(`Brak odpowiedzi serwera pocztowego dla wywołania „${callId}".`)
  if (wpis[0] === 'error') {
    const typ = wpis[1]?.type
    const status = typ === 'notFound' ? 404 : typ === 'forbidden' ? 502 : 502
    throw new BladHotmail(opiszBlad(typ, wpis[1]?.description), status, wpis[1])
  }
  return wpis[1]
}

/** Kontrola rezultatu metody set — wykrywa notCreated / notUpdated / notDestroyed. */
export function sprawdzSet(argumenty: any, klucz?: string) {
  for (const sekcja of ['notCreated', 'notUpdated', 'notDestroyed'] as const) {
    const zbior = argumenty?.[sekcja]
    if (zbior && Object.keys(zbior).length) {
      const pierwszy: any = klucz && zbior[klucz] ? zbior[klucz] : Object.values(zbior)[0]
      throw new BladHotmail(opiszBlad(pierwszy?.type, pierwszy?.description), 400, zbior)
    }
  }
  return argumenty
}

/** Skrót: pojedyncze query + get obiektów danego typu. */
export async function pobierzWszystkie(obiekt: string, wlasciwosci?: string[]): Promise<any[]> {
  const acc = idKontaRejestru()
  const odp = await rejestr([
    [`${obiekt}/query`, { accountId: acc }, '0'],
    [`${obiekt}/get`, {
      accountId: acc,
      '#ids': { resultOf: '0', name: `${obiekt}/query`, path: '/ids' },
      ...(wlasciwosci ? { properties: wlasciwosci } : {}),
    }, '1'],
  ])
  return wynik(odp, '1')?.list || []
}
