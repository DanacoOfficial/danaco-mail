// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Panel „e-Administrator" — czat operatorski ze wspólną sesją rdzenia
// danaco-eadmin-core (model M1: jedna sesja dla Lynx / Mail / mobilnej).
// Rozmowa idzie przez backend Mail (wąskie proxy, token rdzenia nie opuszcza
// serwera): POST /api/eadmin/polecenie + SSE GET /api/eadmin/strumien.
// Panel jest montowany WYŁĄCZNIE dla operatorów (bramka /api/eadmin/dostep
// w MailApp); backend i tak egzekwuje uprawnienia na każdej trasie (403).
import { useState, useEffect, useRef, useCallback } from 'react'
import { api } from '../api'
import { Ic } from './icons'

// Migawka stanu połączenia backendu Mail z rdzeniem (GET /api/eadmin/stan).
interface StanRdzenia {
  stan: 'nieskonfigurowany' | 'laczenie' | 'online' | 'offline'
  sesja: string | null
  silnik: string | null
  wersja: string | null
  wKolejce: number
  blad?: string | null
}
// Wpis w karcie rozmowy. Odpowiedzi asystenta rosną przyrostowo (delta),
// wpisy pomocnicze (start biegu, narzędzie, wynik, błąd) są jednorazowe.
interface Wpis {
  id: string
  rola: 'operator' | 'asystent' | 'myslenie' | 'info' | 'narzedzie' | 'blad'
  tekst: string
  idBiegu?: string
}

const STAN_OPIS: Record<StanRdzenia['stan'], string> = {
  online: 'Rdzeń: online',
  laczenie: 'Rdzeń: łączenie…',
  offline: 'Rdzeń: offline',
  nieskonfigurowany: 'Rdzeń: nieskonfigurowany',
}

let licznik = 0
const nowyId = () => 'w' + (++licznik) + '-' + Math.random().toString(36).slice(2, 7)

// Wpis historii biegów rdzenia (przelotka GET /api/eadmin/historia → WS `historia`).
interface WpisBiegu { id?: string; polecenie?: string; ok?: boolean; komunikat?: string; czas?: number; czas_s?: number; koszt_usd?: number; [k: string]: unknown }
// Notatka wspólnej pamięci (pamiec-eadmin, tylko odczyt).
interface Notatka { nazwa: string; rozmiar_b?: number; zmieniony?: number }

const fmtCzas = (ts?: number) => (typeof ts === 'number' && ts > 0) ? new Date(ts * 1000).toLocaleString('pl-PL') : ''

export function EAdmin({ flash, prefill, onPrefill }: { flash: (m: string) => void; prefill?: string | null; onPrefill?: () => void }) {
  const [stan, setStan] = useState<StanRdzenia | null>(null)
  const [sse, setSse] = useState<'laczenie' | 'otwarte' | 'zerwane'>('laczenie')
  const [wpisy, setWpisy] = useState<Wpis[]>([])
  const [tekst, setTekst] = useState('')
  const [biegnie, setBiegnie] = useState(false)
  const [wysylanie, setWysylanie] = useState(false)
  const chatRef = useRef<HTMLDivElement>(null)
  const kotwicaRef = useRef(true)   // trzymaj widok przy dole, dopóki użytkownik nie przewinie w górę
  // Zakładki panelu: rozmowa / historia biegów rdzenia / wspólna pamięć (tylko odczyt).
  const [zakladka, setZakladka] = useState<'czat' | 'historia' | 'pamiec'>('czat')
  const [biegi, setBiegi] = useState<WpisBiegu[] | null>(null)
  const [biegiBlad, setBiegiBlad] = useState('')
  const [notatki, setNotatki] = useState<Notatka[] | null>(null)
  const [notatkiBlad, setNotatkiBlad] = useState('')
  const [notatka, setNotatka] = useState<{ nazwa: string; tresc: string } | null>(null)
  // Głos (F2): Web Speech API — wynik trafia do pola polecenia; graceful gdy brak API.
  const [nagrywa, setNagrywa] = useState(false)
  const rozpoznawanieRef = useRef<any>(null)

  // --- Pomocnicze operacje na liście wpisów ---
  const dopisz = useCallback((w: Omit<Wpis, 'id'>) => setWpisy(l => [...l, { ...w, id: nowyId() }]), [])
  // Przyrostowy tekst (delta/myslenie): doklej do OSTATNIEGO wpisu tej roli i biegu,
  // ale tylko jeśli nic go nie przedziela — inaczej zacznij nowy dymek (naturalny podział
  // odpowiedzi wokół wywołań narzędzi).
  const doklej = useCallback((rola: 'asystent' | 'myslenie', idBiegu: string | undefined, frag: string) => {
    setWpisy(l => {
      const ost = l[l.length - 1]
      if (ost && ost.rola === rola && ost.idBiegu === idBiegu) {
        return [...l.slice(0, -1), { ...ost, tekst: ost.tekst + frag }]
      }
      return [...l, { id: nowyId(), rola, idBiegu, tekst: frag }]
    })
  }, [])

  // Obsługa zdarzeń SSE — kształty wg /opt/danaco/mail/server/src/eadmin/klient.ts
  // i protokołu rdzenia (README eadmin-core): delta/myslenie/narzedzie/wynik/blad
  // + stan_polaczenia i kolejka z managera po stronie backendu Mail.
  const obsluzZdarzenie = useCallback((zd: any) => {
    switch (zd.typ) {
      case 'stan_polaczenia':
        setStan(s => ({
          stan: zd.stan ?? s?.stan ?? 'offline',
          sesja: zd.sesja !== undefined ? zd.sesja : s?.sesja ?? null,
          silnik: zd.silnik !== undefined ? zd.silnik : s?.silnik ?? null,
          wersja: zd.wersja !== undefined ? zd.wersja : s?.wersja ?? null,
          wKolejce: zd.wKolejce !== undefined ? zd.wKolejce : s?.wKolejce ?? 0,
          blad: zd.blad !== undefined ? zd.blad : s?.blad ?? null,
        }))
        break
      case 'kolejka':
        setStan(s => (s ? { ...s, wKolejce: zd.rozmiar ?? 0 } : s))
        break
      case 'przyjeto':
        if ((zd.pozycja_w_kolejce ?? 0) > 0) dopisz({ rola: 'info', tekst: `Polecenie przyjęte — pozycja w kolejce: ${zd.pozycja_w_kolejce}.`, idBiegu: zd.id_biegu })
        break
      case 'start':
        setBiegnie(true)
        dopisz({ rola: 'info', tekst: `Bieg ${zd.id_biegu || ''}${zd.katalog ? ' · katalog: ' + zd.katalog : ''}${zd.klient ? ' · klient: ' + zd.klient : ''}`.trim(), idBiegu: zd.id_biegu })
        break
      case 'delta':
        setBiegnie(true)
        if (zd.tekst) doklej('asystent', zd.id_biegu, String(zd.tekst))
        break
      case 'myslenie':
        setBiegnie(true)
        if (zd.tekst) doklej('myslenie', zd.id_biegu, String(zd.tekst))
        break
      case 'narzedzie':
        dopisz({ rola: 'narzedzie', tekst: String(zd.nazwa || 'narzędzie'), idBiegu: zd.id_biegu })
        break
      case 'wynik': {
        setBiegnie(false)
        // Jeśli delty nie dotarły (np. dołączenie w trakcie), pokaż pełny tekst wyniku.
        if (zd.tekst) {
          setWpisy(l => (l.some(w => w.rola === 'asystent' && w.idBiegu === zd.id_biegu && w.tekst.trim())
            ? l
            : [...l, { id: nowyId(), rola: 'asystent', idBiegu: zd.id_biegu, tekst: String(zd.tekst) }]))
        }
        const czesci = [zd.ok === false ? 'Bieg zakończony z błędem' : 'Bieg zakończony']
        if (typeof zd.czas_s === 'number') czesci.push(`czas: ${Math.round(zd.czas_s)} s`)
        if (typeof zd.tury === 'number') czesci.push(`tury: ${zd.tury}`)
        if (typeof zd.koszt_usd === 'number') czesci.push(`koszt: ${zd.koszt_usd.toFixed(4)} USD`)
        dopisz({ rola: 'info', tekst: czesci.join(' · '), idBiegu: zd.id_biegu })
        break
      }
      case 'blad':
        setBiegnie(false)
        dopisz({ rola: 'blad', tekst: `Błąd${zd.kod ? ' (' + zd.kod + ')' : ''}: ${zd.komunikat || 'nieznany'}`, idBiegu: zd.id_biegu })
        break
      default:
        break   // pong / odpowiedzi komend pomocniczych — panel ich nie prezentuje
    }
  }, [dopisz, doklej])
  const obsluzRef = useRef(obsluzZdarzenie); obsluzRef.current = obsluzZdarzenie

  // Strumień SSE: przy każdym otwarciu backend odtwarza bufor ostatnich zdarzeń
  // rdzenia, więc kartę czyścimy i budujemy od nowa (wspólna historia sesji).
  useEffect(() => {
    let zamkniete = false
    const es = new EventSource('/api/eadmin/strumien')
    es.onopen = () => { if (zamkniete) return; setSse('otwarte'); setWpisy([]); setBiegnie(false) }
    es.onmessage = ev => { if (zamkniete) return; try { obsluzRef.current(JSON.parse(ev.data)) } catch { /* ignoruj */ } }
    es.onerror = () => { if (!zamkniete) setSse('zerwane') }   // EventSource sam wznawia połączenie
    return () => { zamkniete = true; es.close() }
  }, [])

  // Wskaźnik stanu rdzenia — odśwież okresowo (niezależnie od zdarzeń SSE).
  useEffect(() => {
    let aktywny = true
    const pobierz = () => api.eadminStan().then(r => { if (aktywny) setStan(r) }).catch(() => { /* ignoruj */ })
    pobierz()
    const t = setInterval(pobierz, 15000)
    return () => { aktywny = false; clearInterval(t) }
  }, [])

  // Prefill polecenia (Dodatki „Uruchom w e-Adminie" / akcje pocztowe): tekst trafia
  // do pola, operator dopisuje szczegóły i sam wysyła.
  useEffect(() => {
    if (!prefill) return
    setZakladka('czat')
    setTekst(prefill)
    onPrefill?.()
  }, [prefill]) // eslint-disable-line

  // Historia biegów i pamięć — doczytywane przy wejściu w zakładkę (tylko odczyt).
  useEffect(() => {
    if (zakladka === 'historia') {
      setBiegiBlad('')
      api.eadminHistoria()
        .then(r => setBiegi(Array.isArray(r?.wpisy) ? [...r.wpisy].reverse() : []))
        .catch((e: any) => { setBiegi(null); setBiegiBlad(e?.body?.komunikat || e.message || 'Historia niedostępna.') })
    } else if (zakladka === 'pamiec') {
      setNotatkiBlad('')
      api.eadminPamiec()
        .then(r => setNotatki(Array.isArray(r?.dane?.notatki) ? r.dane.notatki : []))
        .catch((e: any) => { setNotatki(null); setNotatkiBlad(e?.body?.komunikat || e.message || 'Pamięć niedostępna.') })
    }
  }, [zakladka])

  async function otworzNotatke(n: Notatka) {
    try {
      const r = await api.eadminPamiecCzytaj(n.nazwa)
      if (r?.dane?.ok === false) { flash('Nie udało się odczytać notatki.'); return }
      setNotatka({ nazwa: r?.dane?.nazwa || n.nazwa, tresc: String(r?.dane?.tresc ?? '') + (r?.dane?.obciete ? '\n\n[… treść obcięta]' : '') })
    } catch (e: any) { flash('Nie udało się odczytać notatki: ' + (e?.body?.komunikat || e.message)) }
  }

  // Głos (F2): mikrofon → Web Speech API (pl-PL) → pole polecenia.
  function przelaczMikrofon() {
    const Rozpoznawanie = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if (!Rozpoznawanie) { flash('Rozpoznawanie mowy (Web Speech API) jest niedostępne w tej przeglądarce.'); return }
    if (nagrywa) { try { rozpoznawanieRef.current?.stop() } catch { /* ignoruj */ } setNagrywa(false); return }
    try {
      const r = new Rozpoznawanie()
      r.lang = 'pl-PL'
      r.interimResults = false
      r.continuous = false
      r.onresult = (zd: any) => {
        const t = Array.from(zd?.results || []).map((w: any) => w?.[0]?.transcript || '').join(' ').trim()
        if (t) setTekst(s => (s ? s.replace(/\s+$/, '') + ' ' : '') + t)
      }
      r.onend = () => setNagrywa(false)
      r.onerror = () => { setNagrywa(false); flash('Rozpoznawanie mowy nie powiodło się — spróbuj ponownie.') }
      rozpoznawanieRef.current = r
      r.start()
      setNagrywa(true)
    } catch { setNagrywa(false); flash('Nie udało się uruchomić mikrofonu.') }
  }

  // Autoprzewijanie do najnowszego wpisu (dopóki użytkownik nie przewinął w górę).
  useEffect(() => {
    const el = chatRef.current
    if (el && kotwicaRef.current) el.scrollTop = el.scrollHeight
  }, [wpisy])
  const onScroll = () => {
    const el = chatRef.current
    if (el) kotwicaRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
  }

  async function wyslij() {
    const t = tekst.trim()
    if (!t || wysylanie) return
    setWysylanie(true)
    try {
      dopisz({ rola: 'operator', tekst: t })
      const r = await api.eadminPolecenie(t)
      setTekst('')
      if (r.status === 'w-kolejce') dopisz({ rola: 'info', tekst: `Rdzeń offline — polecenie w kolejce (${r.wKolejce}). Ruszy po odzyskaniu łączności.` })
    } catch (e: any) {
      dopisz({ rola: 'blad', tekst: 'Nie wysłano: ' + (e?.body?.komunikat || e?.body?.detail || e.message) })
    } finally { setWysylanie(false) }
  }
  async function stop() {
    try { await api.eadminStop(); flash('Wysłano żądanie zatrzymania biegu.') }
    catch (e: any) { flash('Stop nie powiódł się: ' + (e?.body?.komunikat || e.message)) }
  }

  const s = stan?.stan || 'laczenie'
  const kropka = s === 'online' ? 'var(--dn-sukces, #2E9E6A)' : s === 'laczenie' ? 'var(--dn-ostrz, #C68A1E)' : s === 'offline' ? 'var(--dn-blad, #C0453F)' : 'var(--tx3)'
  const ROLA_ETYKIETA: Record<Wpis['rola'], string> = { operator: 'Operator', asystent: 'e-Administrator', myslenie: 'Namysł', info: '', narzedzie: 'Narzędzie', blad: 'Błąd' }

  return (
    <div className="dm-mwrap dm-ea">
      <div className="dm-mtop">
        <h2>e-Administrator</h2>
        <span className="dm-eastan" title={stan?.blad ? 'Ostatni błąd: ' + stan.blad : STAN_OPIS[s]}>
          <span className="dot" style={{ background: kropka }} />
          {STAN_OPIS[s]}
          {stan?.silnik && <span className="det">silnik: {stan.silnik}</span>}
          {stan?.sesja && <span className="det" title={stan.sesja}>sesja: {stan.sesja.slice(0, 8)}…</span>}
          {!!stan?.wKolejce && <span className="det">w kolejce: {stan.wKolejce}</span>}
        </span>
        {sse === 'zerwane' && <span className="dm-eastan" style={{ color: 'var(--dn-blad-txt, #B23A34)' }}>strumień zerwany — wznawiam…</span>}
        <div className="dm-eataby">
          {([['czat', 'Czat'], ['historia', 'Historia'], ['pamiec', 'Pamięć']] as const).map(([id, etykieta]) => (
            <button key={id} className={'dm-mbtn' + (zakladka === id ? ' p' : '')} onClick={() => { setZakladka(id); setNotatka(null) }}>{etykieta}</button>
          ))}
        </div>
        <span className="sp" />
        {biegnie && <span className="dm-eabieg">bieg w toku…</span>}
        <button className="dm-mbtn" onClick={stop} title="Przerwij bieżący bieg rdzenia (POST /stop)"><Ic id="ic-x" /> Stop</button>
      </div>

      {zakladka === 'historia' && <div className="dm-mlist2 dm-eahist">
        {biegiBlad && <div className="dm-empty2" style={{ flex: 1, minHeight: 180 }}><Ic id="ic-clock" /><div><b style={{ fontSize: 15 }}>Historia niedostępna</b><br />{biegiBlad}</div></div>}
        {!biegiBlad && biegi && biegi.length === 0 && <div style={{ padding: 24, color: 'var(--tx3)' }}>Brak zarejestrowanych biegów rdzenia.</div>}
        {!biegiBlad && !biegi && <div style={{ padding: 24, color: 'var(--tx3)' }}>Wczytywanie historii…</div>}
        {!biegiBlad && (biegi || []).map((b, i) => (
          <div key={(b.id as string) || i} className="dm-titem" title={b.komunikat ? String(b.komunikat) : undefined}>
            <span className="dm-pri" style={{ background: b.ok === false ? 'var(--dn-blad, #C0453F)' : 'var(--dn-sukces, #2E9E6A)' }} />
            <span className="meta" style={{ width: 76, flex: 'none', fontFamily: 'var(--dn-ff-mono, monospace)' }}>{String(b.id || '—')}</span>
            <span className="tt" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{String(b.polecenie || '(bez treści)')}</span>
            <span className="meta">{b.ok === false ? 'błąd' : 'OK'}{typeof b.czas_s === 'number' ? ` · ${Math.round(b.czas_s)} s` : ''}</span>
            {!!fmtCzas(b.czas) && <span className="meta">{fmtCzas(b.czas)}</span>}
          </div>
        ))}
      </div>}

      {zakladka === 'pamiec' && (notatka
        ? <div className="dm-eanot">
            <div className="dm-eanothd">
              <button className="dm-mbtn" onClick={() => setNotatka(null)}><Ic id="ic-chev" cls="sm" /> Wróć do listy</button>
              <b>{notatka.nazwa}</b>
            </div>
            <pre className="dm-eanottresc">{notatka.tresc || '(pusta notatka)'}</pre>
          </div>
        : <div className="dm-mlist2 dm-eahist">
            {notatkiBlad && <div className="dm-empty2" style={{ flex: 1, minHeight: 180 }}><Ic id="ic-note" /><div><b style={{ fontSize: 15 }}>Pamięć niedostępna</b><br />{notatkiBlad}</div></div>}
            {!notatkiBlad && notatki && notatki.length === 0 && <div style={{ padding: 24, color: 'var(--tx3)' }}>Wspólna pamięć (pamiec-eadmin) nie zawiera notatek.</div>}
            {!notatkiBlad && !notatki && <div style={{ padding: 24, color: 'var(--tx3)' }}>Wczytywanie pamięci…</div>}
            {!notatkiBlad && (notatki || []).map(n => (
              <div key={n.nazwa} className="dm-titem" style={{ cursor: 'pointer' }} onClick={() => otworzNotatke(n)}>
                <Ic id="ic-note" cls="sm" />
                <span className="tt">{n.nazwa}</span>
                {typeof n.rozmiar_b === 'number' && <span className="meta">{n.rozmiar_b} B</span>}
                {!!fmtCzas(n.zmieniony) && <span className="meta">{fmtCzas(n.zmieniony)}</span>}
              </div>
            ))}
          </div>)}

      {zakladka === 'czat' && <div className="dm-eachat" ref={chatRef} onScroll={onScroll}>
        {wpisy.length === 0 && <div className="dm-empty2" style={{ flex: 1, minHeight: 220 }}>
          <Ic id="ic-shield" />
          <div><b style={{ fontSize: 16 }}>Wspólna sesja e-Administratora</b><br />
            Napisz polecenie poniżej — odpowiedź spływa na żywo. Historia karty odtwarza się z bufora rdzenia
            (ta sama sesja co w Danaco Lynx i aplikacji mobilnej).</div>
        </div>}
        {wpisy.map(w => w.rola === 'info'
          ? <div key={w.id} className="dm-eainfo">{w.tekst}</div>
          : w.rola === 'narzedzie'
            ? <div key={w.id} className="dm-eainfo narz"><Ic id="ic-gear" cls="sm" /> {w.tekst}</div>
            : <div key={w.id} className={'dm-eamsg ' + w.rola}>
                <div className="kto">{ROLA_ETYKIETA[w.rola]}</div>
                <div className="tresc">{w.tekst}</div>
              </div>)}
      </div>}

      {zakladka === 'czat' && <div className="dm-eain">
        <textarea
          value={tekst}
          onChange={e => setTekst(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); wyslij() } }}
          placeholder="Polecenie dla e-Administratora… (Enter — wyślij, Shift+Enter — nowa linia)"
          rows={2}
        />
        <button className={'dm-mbtn' + (nagrywa ? ' p' : '')} onClick={przelaczMikrofon}
          title={nagrywa ? 'Zatrzymaj nasłuch mikrofonu' : 'Podyktuj polecenie (rozpoznawanie mowy pl-PL)'}>
          <Ic id="ic-mic" /> {nagrywa ? 'Słucham…' : 'Głos'}
        </button>
        <button className="dm-mbtn p" onClick={wyslij} disabled={wysylanie || !tekst.trim()} title="Wyślij polecenie do rdzenia">
          <Ic id="ic-send" /> {wysylanie ? 'Wysyłanie…' : 'Wyślij'}
        </button>
      </div>}
    </div>
  )
}
