// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Łącznik rdzenia e-Administratora (danaco-eadmin-core) dla Danaco Mail.
//
// Utrzymuje JEDNO trwałe połączenie WebSocket do rdzenia (model M1: wspólna,
// globalna sesja Claude współdzielona przez Lynx / Mail / mobilną). Backend Mail
// jest wąskim proxy: token rdzenia NIGDY nie trafia do przeglądarki, a front
// rozmawia wyłącznie z tym backendem (SSE + POST) po autoryzacji operatora.
//
// Protokół rdzenia: /opt/danaco/eadmin-core/README.md
//   → uwierzytelnij(token) → powitanie → subskrypcja strumienia delt.
// Rdzenia NIE modyfikujemy; token czytamy tylko do odczytu z pliku konfiguracji.
import fs from 'node:fs'
import { createRequire } from 'node:module'

const WS_URL = (process.env.EADMIN_WS_URL || 'ws://127.0.0.1:8790').replace(/\/+$/, '')
const WS_URL_ZAPAS = process.env.EADMIN_WS_URL_ZAPAS || '' // np. ws://10.66.0.1:8790 (WireGuard)
const TOKEN_ENV = process.env.EADMIN_TOKEN || ''
const TOKEN_PLIK = process.env.EADMIN_TOKEN_PLIK || '/opt/danaco/eadmin-core/konfiguracja/token'
const KATALOG_DOMYSLNY = process.env.EADMIN_KATALOG || '/opt/danaco'

// ── mTLS kanału rdzenia (obrona w głębi; DOMYŚLNIE WYŁĄCZONE — spójnie z rdzeniem) ──
// Aktywne WYŁĄCZNIE przy komplecie zmiennych: EADMIN_TLS_CA + EADMIN_TLS_CERT +
// EADMIN_TLS_KEY (opcjonalnie EADMIN_TLS_SERVERNAME — nazwa/SNI z SAN certu serwera).
// Bez tych zmiennych zachowanie bez zmian: natywny WebSocket, czysty ws://.
const TLS_CA = process.env.EADMIN_TLS_CA || ''
const TLS_CERT = process.env.EADMIN_TLS_CERT || ''
const TLS_KEY = process.env.EADMIN_TLS_KEY || ''
const TLS_SERVERNAME = process.env.EADMIN_TLS_SERVERNAME || ''
const TLS_AKTYWNE = !!(TLS_CA && TLS_CERT && TLS_KEY)
if ((TLS_CA || TLS_CERT || TLS_KEY) && !TLS_AKTYWNE) {
  console.error('[eadmin] mTLS: konfiguracja NIEPEŁNA — wymagane łącznie EADMIN_TLS_CA, '
    + 'EADMIN_TLS_CERT i EADMIN_TLS_KEY; kanał rdzenia pracuje BEZ certyfikatu klienta.')
}
const requireCjs = createRequire(import.meta.url)

/** Otwiera gniazdo WS do rdzenia.
 *  mTLS → biblioteka `ws` (opcje ca/cert/key/servername, TLS ≥ 1.2);
 *  bez mTLS → natywny WebSocket (zachowanie dotychczasowe). */
function otworzGniazdo(adres: string): WebSocket {
  if (TLS_AKTYWNE) {
    const WsKlient = requireCjs('ws').WebSocket
    const gniazdo = new WsKlient(adres, {
      ca: fs.readFileSync(TLS_CA),
      cert: fs.readFileSync(TLS_CERT),
      key: fs.readFileSync(TLS_KEY),
      servername: TLS_SERVERNAME || undefined,
      minVersion: 'TLSv1.2',
    })
    // Biblioteka `ws` udostępnia zgodne addEventListener/send/close/readyState.
    return gniazdo as unknown as WebSocket
  }
  return new WebSocket(adres)
}

// Operatorzy e-Administratora — domyślnie ci sami, co Przestrzeni serwerowej (HOTMAIL_OPERATORZY).
const OPERATORZY = (process.env.EADMIN_OPERATORZY || process.env.HOTMAIL_OPERATORZY || '')
  .split(',').map(s => s.trim().toLowerCase()).filter(Boolean)

export function czyOperatorEadmin(email?: string): boolean {
  if (!email) return false
  return OPERATORZY.includes(email.toLowerCase())
}
export function operatorzySkonfigurowani(): boolean { return OPERATORZY.length > 0 }

function czytajToken(): string | null {
  if (TOKEN_ENV) return TOKEN_ENV
  try { const t = fs.readFileSync(TOKEN_PLIK, 'utf8').trim(); return t || null } catch { return null }
}
export function tokenDostepny(): boolean { return !!czytajToken() }

export type StanPolaczenia = 'nieskonfigurowany' | 'laczenie' | 'online' | 'offline'
export interface ZdarzenieRdzenia { typ: string; [k: string]: unknown }
type Subskrybent = (zd: ZdarzenieRdzenia) => void

// Typy odpowiedzi komend pomocniczych (request→response) — poza buforem czatu.
const POMOCNICZE_TYPY = new Set(['historia', 'pamiec', 'harmonogram_lista', 'zdrowie', 'stan'])

const BUFOR_MAX = 200          // ostatnie zdarzenia dla dołączających klientów
const KOLEJKA_MAX = 100        // limit kolejki offline poleceń
const PING_MS = 20_000
const REKON_MIN_MS = 2_000
const REKON_MAX_MS = 30_000

class ManagerEadmin {
  stan: StanPolaczenia = 'nieskonfigurowany'
  sesja: string | null = null
  silnik: string | null = null
  wersja: string | null = null
  ostatniBlad: string | null = null

  private ws: WebSocket | null = null
  private subskrybenci = new Set<Subskrybent>()
  private bufor: ZdarzenieRdzenia[] = []
  private kolejka: { tekst: string; katalog?: string }[] = []
  private ponowMs = REKON_MIN_MS
  private ponowTimer: ReturnType<typeof setTimeout> | null = null
  private pingTimer: ReturnType<typeof setInterval> | null = null
  private uzywajZapas = false
  private wystartowano = false

  /** Uruchamiane leniwie przy pierwszym dostępie operatora (nie na starcie serwera). */
  zapewnijStart() {
    if (this.wystartowano) return
    this.wystartowano = true
    this.polacz()
  }

  private ustawStan(s: StanPolaczenia, blad?: string) {
    if (blad) this.ostatniBlad = blad
    if (this.stan === s) return
    this.stan = s
    console.log('[eadmin] rdzeń: stan połączenia → ' + s
      + ' (adres: ' + this.adres() + (TLS_AKTYWNE ? ', mTLS' : '') + ')'
      + (s !== 'online' && this.ostatniBlad ? ' — ' + this.ostatniBlad : ''))
    this.rozglos({ typ: 'stan_polaczenia', stan: s, sesja: this.sesja, blad: this.ostatniBlad })
  }

  private adres(): string {
    return this.uzywajZapas && WS_URL_ZAPAS ? WS_URL_ZAPAS : WS_URL
  }

  private polacz() {
    const token = czytajToken()
    if (!token) { this.ustawStan('nieskonfigurowany', 'Brak tokenu rdzenia e-Administratora.'); return }
    if (this.ws) { try { this.ws.close() } catch { /* ignore */ } this.ws = null }
    this.ustawStan('laczenie')
    let ws: WebSocket
    try {
      ws = otworzGniazdo(this.adres())
    } catch (e) {
      this.zaplanujPonowienie(); this.ustawStan('offline', 'Nie można otworzyć gniazda: ' + String((e as any)?.message || e)); return
    }
    this.ws = ws
    ws.addEventListener('open', () => {
      try { ws.send(JSON.stringify({ typ: 'uwierzytelnij', token })) } catch { /* ignore */ }
    })
    ws.addEventListener('message', (ev: MessageEvent) => this.odbierz(ev))
    ws.addEventListener('close', () => { if (this.ws === ws) { this.ws = null; this.przyRozlaczeniu() } })
    ws.addEventListener('error', () => { this.ustawStan('offline', 'Błąd połączenia WebSocket z rdzeniem.') })
  }

  private przyRozlaczeniu() {
    if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null }
    this.sesja = null
    // Przy kolejnej próbie spróbuj adresu zapasowego (np. WireGuard), jeśli jest.
    if (WS_URL_ZAPAS) this.uzywajZapas = !this.uzywajZapas
    this.ustawStan('offline')
    this.zaplanujPonowienie()
  }

  private zaplanujPonowienie() {
    if (this.ponowTimer) return
    this.ponowTimer = setTimeout(() => { this.ponowTimer = null; this.polacz() }, this.ponowMs)
    this.ponowMs = Math.min(this.ponowMs * 2, REKON_MAX_MS)
  }

  private odbierz(ev: MessageEvent) {
    let zd: ZdarzenieRdzenia
    try { zd = JSON.parse(String(ev.data)) } catch { return }
    if (zd.typ === 'powitanie') {
      if (zd.ok === false) { this.ustawStan('offline', 'Rdzeń odrzucił autoryzację (token).'); return }
      this.ponowMs = REKON_MIN_MS
      this.sesja = (zd.sesja as string) ?? null
      this.silnik = (zd.silnik as string) ?? null
      this.wersja = (zd.wersja as string) ?? null
      this.ostatniBlad = null
      this.ustawStan('online')
      this.uruchomPing()
      this.oproznijKolejke()
      return
    }
    if (zd.typ === 'pong') return
    if (zd.typ === 'blad' && zd.kod === 'autoryzacja') { this.ustawStan('offline', 'Autoryzacja rdzenia nieudana.'); return }
    // Strumień biegu → do bufora i subskrybentów. Odpowiedzi komend pomocniczych
    // (historia/pamięć/harmonogram/zdrowie/stan — obsługiwane przez zapytaj())
    // nie zaśmiecają bufora odtwarzanego w karcie czatu, ale idą do subskrybentów.
    if (!POMOCNICZE_TYPY.has(String(zd.typ))) this.doBufora(zd)
    this.rozglos(zd)
  }

  private uruchomPing() {
    if (this.pingTimer) clearInterval(this.pingTimer)
    this.pingTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        try { this.ws.send(JSON.stringify({ typ: 'ping' })) } catch { /* ignore */ }
      }
    }, PING_MS)
  }

  private doBufora(zd: ZdarzenieRdzenia) {
    this.bufor.push(zd)
    if (this.bufor.length > BUFOR_MAX) this.bufor.splice(0, this.bufor.length - BUFOR_MAX)
  }

  private rozglos(zd: ZdarzenieRdzenia) {
    for (const s of this.subskrybenci) { try { s(zd) } catch { /* ignore */ } }
  }

  private oproznijKolejke() {
    if (!this.kolejka.length) return
    const doWyslania = this.kolejka.splice(0, this.kolejka.length)
    for (const p of doWyslania) this.wyslijSurowo(p)
    this.rozglos({ typ: 'kolejka', rozmiar: this.kolejka.length })
  }

  private wyslijSurowo(p: { tekst: string; katalog?: string }): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false
    try {
      this.ws.send(JSON.stringify({ typ: 'polecenie', tekst: p.tekst, katalog: p.katalog || KATALOG_DOMYSLNY }))
      return true
    } catch { return false }
  }

  // --- API dla warstwy tras ---
  subskrybuj(cb: Subskrybent): () => void {
    this.zapewnijStart()
    this.subskrybenci.add(cb)
    return () => this.subskrybenci.delete(cb)
  }

  historiaBufora(): ZdarzenieRdzenia[] { return this.bufor.slice(-BUFOR_MAX) }

  /** Zleca polecenie do rdzenia. Gdy offline — trafia do kolejki i rusza po odzyskaniu łączności. */
  polecenie(tekst: string, katalog?: string): { status: 'wyslano' | 'w-kolejce'; wKolejce: number } {
    this.zapewnijStart()
    const p = { tekst, katalog }
    if (this.stan === 'online' && this.wyslijSurowo(p)) return { status: 'wyslano', wKolejce: this.kolejka.length }
    if (this.kolejka.length >= KOLEJKA_MAX) this.kolejka.shift()
    this.kolejka.push(p)
    this.rozglos({ typ: 'kolejka', rozmiar: this.kolejka.length })
    return { status: 'w-kolejce', wKolejce: this.kolejka.length }
  }

  stop() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try { this.ws.send(JSON.stringify({ typ: 'stop' })) } catch { /* ignore */ }
    }
  }

  zapytajStan() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try { this.ws.send(JSON.stringify({ typ: 'stan' })) } catch { /* ignore */ }
    }
  }

  /** Komenda pomocnicza rdzenia (request→response po jednym WS): wysyła wiadomość
   *  i czeka na pierwsze zdarzenie spełniające `pasuje` (odpowiedzi rdzeń kieruje
   *  do zlecającego połączenia, czyli do tego managera). Wyłącznie ODCZYT —
   *  używane przez przelotki tras: /historia, /pamiec, /harmonogram.
   *  Zwraca null, gdy rdzeń jest offline albo odpowiedź nie nadeszła w limicie. */
  zapytaj(wiadomosc: Record<string, unknown>, pasuje: (zd: ZdarzenieRdzenia) => boolean, limitMs = 8000): Promise<ZdarzenieRdzenia | null> {
    this.zapewnijStart()
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return Promise.resolve(null)
    return new Promise(resolve => {
      let zakonczone = false
      const zakoncz = (wynik: ZdarzenieRdzenia | null) => {
        if (zakonczone) return
        zakonczone = true
        clearTimeout(zegar)
        this.subskrybenci.delete(cb)
        resolve(wynik)
      }
      const cb: Subskrybent = zd => { if (pasuje(zd)) zakoncz(zd) }
      const zegar = setTimeout(() => zakoncz(null), limitMs)
      this.subskrybenci.add(cb)
      try { this.ws!.send(JSON.stringify(wiadomosc)) } catch { zakoncz(null) }
    })
  }

  migawkaStanu() {
    return {
      stan: this.stan,
      sesja: this.sesja,
      silnik: this.silnik,
      wersja: this.wersja,
      wKolejce: this.kolejka.length,
      subskrybenci: this.subskrybenci.size,
      adres: this.adres(),
      blad: this.ostatniBlad,
    }
  }
}

export const managerEadmin = new ManagerEadmin()
