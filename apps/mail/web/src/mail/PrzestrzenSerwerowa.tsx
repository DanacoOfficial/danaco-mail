// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Przestrzeń serwerowa — panel administracyjny serwera pocztowego Danaco Hotmail (Stalwart 0.16).
// Widoczny wyłącznie dla operatorów z listy HOTMAIL_OPERATORZY (bramka /api/hotmail/dostep).
// Odtworzone 1:1 wg utraconych źródeł (referencja: bundle index-BMa0DpO5.js z 14:28)
// oraz realnego API serwera: server/src/hotmail/routes.ts.
import { useState, useEffect, useCallback } from 'react'
import { Ic } from './icons'

/* ===================== typy (wg routes.ts) ===================== */
interface Alias { nazwa: string; domenaId: string; aktywny: boolean }
interface Konto {
  id: string; typ: string; nazwa: string; email: string | null; opis: string
  domenaId: string | null; rola: string | null; utworzono: string | null
  zajeteMiejsceBajty: number; limitDyskuBajty: number | null
  aliasy: Alias[]; aktywne: boolean; grupyId: string[]
}
interface Grupa { id: string; nazwa: string; email: string | null; opis: string; domenaId: string | null; odbiorcy: string[] }
interface RekordDns { nazwa: string; typ: string; wartosc: string }
interface PodpisDkim { id: string; selektor: string; algorytm: string; etap: string; utworzono: string | null; kluczPubliczny: string | null }
interface Domena {
  id: string; nazwa: string; opis: string; aktywna: boolean; utworzono: string | null
  adresPulapki: string | null; zarzadzanieDkim: string | null; dkim: PodpisDkim[]; rekordyDns: RekordDns[]
}
interface OdbiorcaKolejki { adres: string; proby: number; nastepnaProba: string | null; status: string | null; kolejka: string | null }
interface WiadomoscKolejki {
  id: string; nadawca: string; odbiorcy: OdbiorcaKolejki[]
  przyjeto: string | null; nastepnaProba: string | null; rozmiarBajty: number; zrodloIp: string | null
}
interface Kolejka { wiadomosci: WiadomoscKolejki[]; razem: number }
interface Nasluch { id: string; nazwa: string; protokol: string; adresy: string[]; tls: boolean; tlsNiejawny: boolean }
interface Wezel { id: string; nazwaHosta: string; status: string; ostatnieOdnowienie: string | null }
interface StatusSerwera {
  nazwaHosta: string | null; maksPolaczen: number | null
  liczbaDomen: number; liczbaKont: number; liczbaAdministratorow: number
  zajeteMiejsceBajty: number; wKolejce: number; filtrSpamu: boolean | null
  nasluchy: Nasluch[]; wezly: Wezel[]
}
interface Antyspam {
  wlaczony: boolean; progSpam: number | null; progOdrzucenia: number | null; progUsuniecia: number | null
  zaufaneKontakty: boolean; zaufaneOdpowiedzi: boolean; szaraListaMs: number | null; adresRegulSpamu: string | null
  dnsbl: { limitIp: number | null; limitDomen: number | null; limitAdresow: number | null; limitUrl: number | null }
}

/* ===================== klient API /api/hotmail ===================== */
async function zad(path: string, opts: RequestInit = {}): Promise<any> {
  const r = await fetch(path, { credentials: 'same-origin', ...opts })
  const body = (r.headers.get('content-type') || '').includes('application/json') ? await r.json() : await r.text()
  if (!r.ok) {
    const kom = (body && (body.komunikat || body.error)) || r.statusText
    throw Object.assign(new Error(kom), { status: r.status, komunikat: kom })
  }
  return body
}
const JH = { 'Content-Type': 'application/json' }
const post = (p: string, d?: any) => zad(p, { method: 'POST', headers: JH, body: JSON.stringify(d ?? {}) })
const put = (p: string, d: any) => zad(p, { method: 'PUT', headers: JH, body: JSON.stringify(d) })
const del = (p: string) => zad(p, { method: 'DELETE' })
export const hot = {
  dostep: () => zad('/api/hotmail/dostep'),
  status: (): Promise<StatusSerwera> => zad('/api/hotmail/status'),
  konta: (): Promise<{ konta: Konto[] }> => zad('/api/hotmail/konta'),
  dodajKonto: (d: any) => post('/api/hotmail/konta', d),
  zmienKonto: (id: string, d: any) => put('/api/hotmail/konta/' + id, d),
  zmienHaslo: (id: string, haslo: string) => post(`/api/hotmail/konta/${id}/haslo`, { haslo }),
  ustawAktywnosc: (id: string, aktywne: boolean) => post(`/api/hotmail/konta/${id}/aktywnosc`, { aktywne }),
  zapiszAliasy: (id: string, aliasy: { nazwa: string; domenaId: string }[]) => put(`/api/hotmail/konta/${id}/aliasy`, { aliasy }),
  usunKonto: (id: string) => del('/api/hotmail/konta/' + id),
  grupy: (): Promise<{ grupy: Grupa[] }> => zad('/api/hotmail/grupy'),
  dodajGrupe: (d: any) => post('/api/hotmail/grupy', d),
  zmienGrupe: (id: string, d: any) => put('/api/hotmail/grupy/' + id, d),
  usunGrupe: (id: string) => del('/api/hotmail/grupy/' + id),
  domeny: (): Promise<{ domeny: Domena[] }> => zad('/api/hotmail/domeny'),
  dodajDomene: (d: any) => post('/api/hotmail/domeny', d),
  usunDomene: (id: string) => del('/api/hotmail/domeny/' + id),
  kolejka: (): Promise<Kolejka> => zad('/api/hotmail/kolejka'),
  ponowWiadomosc: (id: string) => post(`/api/hotmail/kolejka/${id}/ponow`),
  anulujWiadomosc: (id: string) => del('/api/hotmail/kolejka/' + id),
  ponowWszystkie: () => post('/api/hotmail/kolejka/ponow-wszystkie'),
  wstrzymajKolejke: () => post('/api/hotmail/kolejka/wstrzymaj'),
  wznowKolejke: () => post('/api/hotmail/kolejka/wznow'),
  antyspam: (): Promise<Antyspam> => zad('/api/hotmail/antyspam'),
  zapiszAntyspam: (d: any) => put('/api/hotmail/antyspam', d),
}

/* ===================== pomocnicze ===================== */
const fmtB = (a: number | null | undefined) => {
  if (a == null) return '—'
  if (a < 1024) return a + ' B'
  const u = ['KB', 'MB', 'GB', 'TB']; let c = a, w = -1
  while (c >= 1024 && w < u.length - 1) { c /= 1024; w++ }
  return c.toFixed(c >= 100 ? 0 : 1) + ' ' + u[w]
}
const fmtDt = (a: string | null | undefined) => a ? new Date(a).toLocaleString('pl-PL', { dateStyle: 'medium', timeStyle: 'short' }) : '—'
const SEKCJE = [
  { id: 'pulpit', nazwa: 'Pulpit serwera' },
  { id: 'konta', nazwa: 'Konta' },
  { id: 'grupy', nazwa: 'Aliasy i grupy' },
  { id: 'domeny', nazwa: 'Domeny' },
  { id: 'kolejka', nazwa: 'Kolejka' },
  { id: 'antyspam', nazwa: 'Antyspam' },
] as const
type Sekcja = typeof SEKCJE[number]['id']
const tresc = (e: any) => e?.komunikat || e?.message || String(e)

function Wczytywanie() {
  return <div style={{ flex: 1, display: 'grid', placeItems: 'center', color: 'var(--tx3)', padding: 40 }}>
    <span><span className="spin" />&nbsp; Wczytywanie danych serwera…</span>
  </div>
}
function BladPobrania({ tekst, onPonow }: { tekst: string; onPonow: () => void }) {
  return <div className="dm-empty2" style={{ flex: 1, padding: 40 }}>
    <Ic id="ic-spam" />
    <div><b style={{ fontSize: 15 }}>Nie udało się pobrać danych</b><br /><span style={{ fontSize: 13 }}>{tekst}</span></div>
    <button className="dm-mbtn" onClick={onPonow}><Ic id="ic-refresh" /> Spróbuj ponownie</button>
  </div>
}
function Przelacznik({ on, onZmien }: { on: boolean; onZmien: (v: boolean) => void }) {
  return <span className={'dm-tgl' + (on ? ' on' : '')} role="switch" aria-checked={on} onClick={() => onZmien(!on)} />
}
function Pigulka({ tekst, kolor }: { tekst: string; kolor?: string }) {
  return <span className="dm-pill2" style={kolor ? { background: 'transparent', border: `1px solid ${kolor}`, color: kolor } : undefined}>{tekst}</span>
}

/* ===================== PANEL GŁÓWNY ===================== */
export function PrzestrzenSerwerowa({ flash }: { flash: (m: string) => void }) {
  const [sekcja, setSekcja] = useState<Sekcja>('pulpit')
  return (
    <div className="dm-mwrap">
      <div className="dm-mtop">
        <h2>Przestrzeń serwerowa</h2>
        <span className="dm-pill" style={{ marginLeft: 12 }}>
          {SEKCJE.map(s => <button key={s.id} className={sekcja === s.id ? 'on' : ''} onClick={() => setSekcja(s.id)}>{s.nazwa}</button>)}
        </span>
        <span className="sp" />
        <span style={{ fontSize: 11.5, color: 'var(--tx3)' }}>Danaco Hotmail · Stalwart 0.16</span>
      </div>
      {sekcja === 'pulpit' && <PulpitSerwera flash={flash} />}
      {sekcja === 'konta' && <KontaSekcja flash={flash} />}
      {sekcja === 'grupy' && <GrupySekcja flash={flash} />}
      {sekcja === 'domeny' && <DomenySekcja flash={flash} />}
      {sekcja === 'kolejka' && <KolejkaSekcja flash={flash} />}
      {sekcja === 'antyspam' && <AntyspamSekcja flash={flash} />}
    </div>
  )
}

/* ===================== PULPIT SERWERA ===================== */
function PulpitSerwera({ flash: _flash }: { flash: (m: string) => void }) {
  const [dane, setDane] = useState<StatusSerwera | null>(null)
  const [blad, setBlad] = useState('')
  const [laduje, setLaduje] = useState(true)
  const pobierz = useCallback(() => {
    setLaduje(true); setBlad('')
    hot.status().then(setDane).catch(e => setBlad(tresc(e))).finally(() => setLaduje(false))
  }, [])
  useEffect(() => { pobierz() }, [pobierz])
  if (laduje) return <Wczytywanie />
  if (blad || !dane) return <BladPobrania tekst={blad || 'Brak danych.'} onPonow={pobierz} />
  const wezel = dane.wezly[0]
  return (
    <div className="dm-dash">
      <div className="dm-card">
        <h3><Ic id="ic-shield" /> Stan serwera</h3>
        <div className="dm-stat"><span>Nazwa hosta</span><b>{dane.nazwaHosta || '—'}</b></div>
        <div className="dm-stat"><span>Węzeł</span><b>{wezel ? `${wezel.nazwaHosta} · ${wezel.status === 'active' ? 'aktywny' : wezel.status}` : '—'}</b></div>
        <div className="dm-stat"><span>Ostatnie odnowienie węzła</span><b>{fmtDt(wezel?.ostatnieOdnowienie)}</b></div>
        <div className="dm-stat"><span>Filtr antyspamowy</span><b style={{ color: dane.filtrSpamu ? 'var(--green)' : 'var(--red)' }}>{dane.filtrSpamu == null ? '—' : dane.filtrSpamu ? 'włączony' : 'wyłączony'}</b></div>
        <div className="dm-stat"><span>Maks. połączeń</span><b>{dane.maksPolaczen ?? '—'}</b></div>
        <button className="dm-mbtn" style={{ marginTop: 10 }} onClick={pobierz}><Ic id="ic-refresh" /> Odśwież</button>
      </div>
      <div className="dm-card">
        <h3><Ic id="ic-users" /> Konta pocztowe</h3>
        <div className="dm-kpi">{dane.liczbaKont}</div>
        <div className="dm-stat"><span>w tym administratorów</span><b>{dane.liczbaAdministratorow}</b></div>
        <div className="dm-stat"><span>Domeny</span><b>{dane.liczbaDomen}</b></div>
      </div>
      <div className="dm-card">
        <h3><Ic id="ic-archive" /> Magazyn</h3>
        <div className="dm-kpi">{fmtB(dane.zajeteMiejsceBajty)}</div>
        <div style={{ color: 'var(--tx3)', fontSize: 12 }}>łącznie zajęte przez skrzynki (suma kont)</div>
      </div>
      <div className="dm-card">
        <h3><Ic id="ic-clock" /> Kolejka pocztowa</h3>
        <div className="dm-kpi">{dane.wKolejce}</div>
        <div style={{ color: 'var(--tx3)', fontSize: 12 }}>wiadomości oczekujących na dostarczenie</div>
      </div>
      <div className="dm-card" style={{ gridColumn: '1 / -1' }}>
        <h3><Ic id="ic-link" /> Porty i nasłuchy</h3>
        {dane.nasluchy.map(n => (
          <div key={n.id} className="dm-stat">
            <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <b style={{ minWidth: 96 }}>{n.nazwa}</b>
              <Pigulka tekst={n.protokol.toUpperCase()} />
              {n.tls && <Pigulka tekst={n.tlsNiejawny ? 'TLS' : 'STARTTLS'} kolor="var(--green)" />}
            </span>
            <b style={{ fontFamily: 'monospace', fontWeight: 600 }}>{n.adresy.join(', ')}</b>
          </div>
        ))}
        <div style={{ color: 'var(--tx3)', fontSize: 12, marginTop: 10 }}>Uwaga: wersja binarki, czas działania (uptime) i metryki na żywo nie są udostępniane przez API w edycji Community Stalwart — pulpit pokazuje dane dostępne w rejestrze serwera.</div>
      </div>
    </div>
  )
}

/* ===================== KONTA ===================== */
type KontoModalStan = { tryb: 'nowe' } | { tryb: 'edycja' | 'haslo' | 'aliasy'; konto: Konto }

function KontaSekcja({ flash }: { flash: (m: string) => void }) {
  const [konta, setKonta] = useState<Konto[]>([])
  const [domeny, setDomeny] = useState<Domena[]>([])
  const [blad, setBlad] = useState('')
  const [laduje, setLaduje] = useState(true)
  const [modal, setModal] = useState<KontoModalStan | null>(null)
  const pobierz = useCallback(() => {
    setLaduje(true); setBlad('')
    Promise.all([hot.konta(), hot.domeny()])
      .then(([k, d]) => { setKonta(k.konta); setDomeny(d.domeny) })
      .catch(e => setBlad(tresc(e))).finally(() => setLaduje(false))
  }, [])
  useEffect(() => { pobierz() }, [pobierz])
  async function aktywnosc(k: Konto) {
    const pyt = k.aktywne ? `Dezaktywować konto ${k.email}? Logowanie zostanie zablokowane.` : `Aktywować ponownie konto ${k.email}?`
    if (!confirm(pyt)) return
    try { await hot.ustawAktywnosc(k.id, !k.aktywne); flash(k.aktywne ? 'Konto dezaktywowane.' : 'Konto aktywowane.'); pobierz() }
    catch (e) { flash('Błąd: ' + tresc(e)) }
  }
  async function usun(k: Konto) {
    if (!confirm(`USUNĄĆ konto ${k.email} wraz z całą skrzynką? Tej operacji nie można cofnąć.`)) return
    try { await hot.usunKonto(k.id); flash('Konto usunięte.'); pobierz() } catch (e) { flash('Błąd: ' + tresc(e)) }
  }
  if (laduje) return <Wczytywanie />
  if (blad) return <BladPobrania tekst={blad} onPonow={pobierz} />
  return (
    <div className="dm-mlist2">
      <div style={{ display: 'flex', gap: 8, padding: '12px 18px', borderBottom: '1px solid var(--hair)', alignItems: 'center' }}>
        <span style={{ color: 'var(--tx3)', fontSize: 13 }}>{konta.length} kont · {konta.filter(k => !k.aktywne).length} nieaktywnych</span>
        <span style={{ flex: 1 }} />
        <button className="dm-mbtn" onClick={pobierz}><Ic id="ic-refresh" /> Odśwież</button>
        <button className="dm-mbtn p" onClick={() => setModal({ tryb: 'nowe' })}><Ic id="ic-plus" /> Nowe konto</button>
      </div>
      {konta.map(k => (
        <div key={k.id} className="dm-titem" style={{ cursor: 'default', opacity: k.aktywne ? 1 : 0.55 }}>
          <span className="dm-pri" style={{ background: k.aktywne ? 'var(--green)' : 'var(--red)' }} title={k.aktywne ? 'Aktywne' : 'Nieaktywne'} />
          <span className="tt" style={{ flex: 'none', minWidth: 240 }}>
            <b>{k.email || k.nazwa}</b>
            {k.rola === 'Admin' && <> <Pigulka tekst="ADMIN" kolor="var(--gold-d)" /></>}
            {!k.aktywne && <> <Pigulka tekst="NIEAKTYWNE" kolor="var(--red)" /></>}
          </span>
          <span className="meta" style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{k.opis || '—'}</span>
          <span className="meta" title="Zajęte / limit">{fmtB(k.zajeteMiejsceBajty)} / {k.limitDyskuBajty ? fmtB(k.limitDyskuBajty) : 'bez limitu'}</span>
          <span className="meta" title="Aliasy">{k.aliasy.length ? `${k.aliasy.length} alias(y)` : ''}</span>
          <button className="dm-lhi" title="Edytuj (opis, rola, limit)" onClick={() => setModal({ tryb: 'edycja', konto: k })}><Ic id="ic-edit" cls="sm" /></button>
          <button className="dm-lhi" title="Zmień hasło" onClick={() => setModal({ tryb: 'haslo', konto: k })}><Ic id="ic-shield" cls="sm" /></button>
          <button className="dm-lhi" title="Aliasy" onClick={() => setModal({ tryb: 'aliasy', konto: k })}><Ic id="ic-tag" cls="sm" /></button>
          <button className="dm-lhi" title={k.aktywne ? 'Dezaktywuj' : 'Aktywuj'} onClick={() => aktywnosc(k)}><Ic id={k.aktywne ? 'ic-x' : 'ic-check'} cls="sm" /></button>
          <button className="dm-lhi" title="Usuń konto" style={{ color: 'var(--red)' }} onClick={() => usun(k)}><Ic id="ic-trash" cls="sm" /></button>
        </div>
      ))}
      {!konta.length && <div style={{ padding: 24, color: 'var(--tx3)' }}>Brak kont pocztowych.</div>}
      {modal && <KontoModal modal={modal} domeny={domeny} onZamknij={() => setModal(null)} onZapisano={m => { setModal(null); flash(m); pobierz() }} />}
    </div>
  )
}

function KontoModal({ modal, domeny, onZamknij, onZapisano }: { modal: KontoModalStan; domeny: Domena[]; onZamknij: () => void; onZapisano: (m: string) => void }) {
  const konto = 'konto' in modal ? modal.konto : null
  const [nazwa, setNazwa] = useState(konto?.nazwa || '')
  const [domenaId, setDomenaId] = useState(konto?.domenaId || domeny[0]?.id || '')
  const [opis, setOpis] = useState(konto?.opis || '')
  const [rola, setRola] = useState(konto?.rola || 'User')
  const [haslo, setHaslo] = useState('')
  const [limitMB, setLimitMB] = useState(konto?.limitDyskuBajty ? String(Math.round(konto.limitDyskuBajty / 1048576)) : '')
  const [aliasy, setAliasy] = useState<{ nazwa: string; domenaId: string }[]>(konto?.aliasy.map(a => ({ nazwa: a.nazwa, domenaId: a.domenaId })) || [])
  const [zapis, setZapis] = useState(false)
  const [blad, setBlad] = useState('')
  const naglowek = modal.tryb === 'nowe' ? 'Nowe konto pocztowe'
    : modal.tryb === 'edycja' ? `Edycja konta ${konto?.email}`
    : modal.tryb === 'haslo' ? `Zmiana hasła — ${konto?.email}`
    : `Aliasy konta ${konto?.email}`
  async function zapisz() {
    setBlad(''); setZapis(true)
    try {
      const limit = limitMB.trim() === '' ? null : parseInt(limitMB, 10)
      if (limit !== null && (!Number.isFinite(limit) || limit <= 0)) throw new Error('Limit dysku musi być dodatnią liczbą MB (albo pusty = bez limitu).')
      if (modal.tryb === 'nowe') {
        if (!nazwa.trim()) throw new Error('Podaj nazwę konta (część przed @).')
        if (haslo.length < 10) throw new Error('Hasło musi mieć co najmniej 10 znaków.')
        await hot.dodajKonto({ nazwa: nazwa.trim(), domenaId, opis: opis.trim() || undefined, haslo, rola, limitDyskuMB: limit })
        onZapisano(`Utworzono konto ${nazwa.trim()}@${domeny.find(d => d.id === domenaId)?.nazwa || ''}.`)
      } else if (modal.tryb === 'edycja' && konto) {
        await hot.zmienKonto(konto.id, { opis: opis.trim(), rola, limitDyskuMB: limit })
        onZapisano('Zapisano zmiany konta.')
      } else if (modal.tryb === 'haslo' && konto) {
        if (haslo.length < 10) throw new Error('Hasło musi mieć co najmniej 10 znaków.')
        await hot.zmienHaslo(konto.id, haslo)
        onZapisano('Hasło zostało zmienione.')
      } else if (modal.tryb === 'aliasy' && konto) {
        for (const a of aliasy) if (!a.nazwa.trim()) throw new Error('Każdy alias musi mieć nazwę.')
        await hot.zapiszAliasy(konto.id, aliasy.map(a => ({ nazwa: a.nazwa.trim(), domenaId: a.domenaId })))
        onZapisano('Aliasy zapisane.')
      }
    } catch (e) { setBlad(tresc(e)) } finally { setZapis(false) }
  }
  return (
    <div className="dm-mback" onMouseDown={e => { if (e.target === e.currentTarget) onZamknij() }}>
      <div className="dm-mmodal">
        <div className="mh"><Ic id="ic-users" /> {naglowek}<span className="x" onClick={onZamknij}><Ic id="ic-x" /></span></div>
        <div className="mb">
          {modal.tryb === 'nowe' && <div style={{ display: 'flex', gap: 10 }}>
            <div className="dm-fld" style={{ flex: 1 }}><label>Nazwa (przed @)</label><input value={nazwa} autoFocus onChange={e => setNazwa(e.target.value)} placeholder="jan.kowalski" /></div>
            <div className="dm-fld" style={{ flex: 1 }}><label>Domena</label><select value={domenaId} onChange={e => setDomenaId(e.target.value)}>{domeny.map(d => <option key={d.id} value={d.id}>@{d.nazwa}</option>)}</select></div>
          </div>}
          {(modal.tryb === 'nowe' || modal.tryb === 'edycja') && <>
            <div className="dm-fld"><label>Opis (np. imię i nazwisko)</label><input value={opis} onChange={e => setOpis(e.target.value)} /></div>
            <div style={{ display: 'flex', gap: 10 }}>
              <div className="dm-fld" style={{ flex: 1 }}><label>Rola</label><select value={rola} onChange={e => setRola(e.target.value)}><option value="User">Użytkownik</option><option value="Admin">Administrator serwera</option></select></div>
              <div className="dm-fld" style={{ flex: 1 }}><label>Limit dysku (MB, puste = brak)</label><input type="number" min={1} value={limitMB} onChange={e => setLimitMB(e.target.value)} placeholder="np. 2048" /></div>
            </div>
          </>}
          {(modal.tryb === 'nowe' || modal.tryb === 'haslo') && <div className="dm-fld">
            <label>{modal.tryb === 'haslo' ? 'Nowe hasło (min. 10 znaków)' : 'Hasło (min. 10 znaków)'}</label>
            <input type="password" value={haslo} autoFocus={modal.tryb === 'haslo'} onChange={e => setHaslo(e.target.value)} autoComplete="new-password" />
          </div>}
          {modal.tryb === 'aliasy' && <>
            <div style={{ fontSize: 12.5, color: 'var(--tx3)', marginBottom: 10 }}>Aliasy to dodatkowe adresy dostarczane do tej skrzynki. Lista poniżej zastępuje w całości dotychczasowe aliasy.</div>
            {aliasy.map((a, i) => (
              <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 8, alignItems: 'center' }}>
                <input style={{ flex: 1, border: '1px solid var(--line-2)', borderRadius: 9, padding: '8px 10px', background: 'var(--surface)', color: 'var(--tx)' }} value={a.nazwa} placeholder="nazwa-aliasu"
                  onChange={e => setAliasy(al => al.map((x, j) => j === i ? { ...x, nazwa: e.target.value } : x))} />
                <select style={{ border: '1px solid var(--line-2)', borderRadius: 9, padding: '8px 6px', background: 'var(--surface)', color: 'var(--tx)' }} value={a.domenaId}
                  onChange={e => setAliasy(al => al.map((x, j) => j === i ? { ...x, domenaId: e.target.value } : x))}>
                  {domeny.map(d => <option key={d.id} value={d.id}>@{d.nazwa}</option>)}
                </select>
                <button className="dm-lhi" style={{ color: 'var(--red)' }} onClick={() => setAliasy(al => al.filter((_, j) => j !== i))}><Ic id="ic-trash" cls="sm" /></button>
              </div>
            ))}
            <button className="dm-mbtn" onClick={() => setAliasy(al => [...al, { nazwa: '', domenaId: domeny[0]?.id || '' }])}><Ic id="ic-plus" /> Dodaj alias</button>
          </>}
          {blad && <div style={{ color: 'var(--red)', fontSize: 12.5, marginTop: 8 }}>{blad}</div>}
        </div>
        <div className="mf">
          <button className="dm-mbtn p" disabled={zapis} onClick={zapisz}>{zapis ? <span className="spin" /> : 'Zapisz'}</button>
          <button className="dm-mbtn" onClick={onZamknij}>Anuluj</button>
        </div>
      </div>
    </div>
  )
}

/* ===================== ALIASY I GRUPY ===================== */
function GrupySekcja({ flash }: { flash: (m: string) => void }) {
  const [grupy, setGrupy] = useState<Grupa[]>([])
  const [konta, setKonta] = useState<Konto[]>([])
  const [domeny, setDomeny] = useState<Domena[]>([])
  const [blad, setBlad] = useState('')
  const [laduje, setLaduje] = useState(true)
  const [modal, setModal] = useState<{ grupa?: Grupa } | null>(null)
  const pobierz = useCallback(() => {
    setLaduje(true); setBlad('')
    Promise.all([hot.grupy(), hot.konta(), hot.domeny()])
      .then(([g, k, d]) => { setGrupy(g.grupy); setKonta(k.konta); setDomeny(d.domeny) })
      .catch(e => setBlad(tresc(e))).finally(() => setLaduje(false))
  }, [])
  useEffect(() => { pobierz() }, [pobierz])
  const nazwaDomeny = (id: string) => domeny.find(d => d.id === id)?.nazwa || '?'
  async function usun(g: Grupa) {
    if (!confirm(`Usunąć grupę dystrybucyjną ${g.email || g.nazwa}?`)) return
    try { await hot.usunGrupe(g.id); flash('Grupa usunięta.'); pobierz() } catch (e) { flash('Błąd: ' + tresc(e)) }
  }
  if (laduje) return <Wczytywanie />
  if (blad) return <BladPobrania tekst={blad} onPonow={pobierz} />
  const aliasyKont = konta.flatMap(k => k.aliasy.map(a => ({ ...a, konto: k })))
  return (
    <div className="dm-mlist2">
      <div className="dm-grouphd" style={{ display: 'flex', alignItems: 'center' }}>
        Grupy dystrybucyjne · {grupy.length}
        <span style={{ flex: 1 }} />
        <button className="dm-mbtn p" style={{ textTransform: 'none', letterSpacing: 0 }} onClick={() => setModal({})}><Ic id="ic-plus" /> Nowa grupa</button>
      </div>
      {grupy.map(g => (
        <div key={g.id} className="dm-titem" style={{ cursor: 'default' }}>
          <Ic id="ic-users" cls="sm" />
          <span className="tt" style={{ flex: 'none', minWidth: 240 }}><b>{g.email || g.nazwa}</b></span>
          <span className="meta" style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.opis || '—'} · odbiorców: {g.odbiorcy.length}</span>
          <button className="dm-lhi" title="Edytuj" onClick={() => setModal({ grupa: g })}><Ic id="ic-edit" cls="sm" /></button>
          <button className="dm-lhi" title="Usuń" style={{ color: 'var(--red)' }} onClick={() => usun(g)}><Ic id="ic-trash" cls="sm" /></button>
        </div>
      ))}
      {!grupy.length && <div style={{ padding: '10px 18px', color: 'var(--tx3)', fontSize: 13 }}>Brak grup dystrybucyjnych. Wiadomość wysłana na adres grupy trafia do wszystkich odbiorców z listy.</div>}
      <div className="dm-grouphd">Aliasy kont · {aliasyKont.length}</div>
      {aliasyKont.map((a, i) => (
        <div key={i} className="dm-titem" style={{ cursor: 'default' }}>
          <Ic id="ic-tag" cls="sm" />
          <span className="tt" style={{ flex: 'none', minWidth: 240 }}><b>{a.nazwa}@{nazwaDomeny(a.domenaId)}</b></span>
          <span className="meta" style={{ flex: 1 }}>→ {a.konto.email}</span>
        </div>
      ))}
      {!aliasyKont.length && <div style={{ padding: '10px 18px', color: 'var(--tx3)', fontSize: 13 }}>Brak aliasów. Aliasy dodaje się przy koncie (sekcja Konta → ikona etykiety).</div>}
      {modal && <GrupaModal grupa={modal.grupa} domeny={domeny} onZamknij={() => setModal(null)} onZapisano={m => { setModal(null); flash(m); pobierz() }} />}
    </div>
  )
}

function GrupaModal({ grupa, domeny, onZamknij, onZapisano }: { grupa?: Grupa; domeny: Domena[]; onZamknij: () => void; onZapisano: (m: string) => void }) {
  const [nazwa, setNazwa] = useState(grupa?.nazwa || '')
  const [domenaId, setDomenaId] = useState(grupa?.domenaId || domeny[0]?.id || '')
  const [opis, setOpis] = useState(grupa?.opis || '')
  const [odbiorcy, setOdbiorcy] = useState((grupa?.odbiorcy || []).join('\n'))
  const [zapis, setZapis] = useState(false)
  const [blad, setBlad] = useState('')
  async function zapisz() {
    setBlad(''); setZapis(true)
    try {
      const lista = odbiorcy.split(/[\n,;]+/).map(x => x.trim()).filter(Boolean)
      if (!lista.length) throw new Error('Podaj co najmniej jednego odbiorcę.')
      if (grupa) { await hot.zmienGrupe(grupa.id, { opis: opis.trim(), odbiorcy: lista }); onZapisano('Zapisano grupę.') }
      else {
        if (!nazwa.trim()) throw new Error('Podaj nazwę grupy (część przed @).')
        await hot.dodajGrupe({ nazwa: nazwa.trim(), domenaId, opis: opis.trim() || undefined, odbiorcy: lista })
        onZapisano('Utworzono grupę dystrybucyjną.')
      }
    } catch (e) { setBlad(tresc(e)) } finally { setZapis(false) }
  }
  return (
    <div className="dm-mback" onMouseDown={e => { if (e.target === e.currentTarget) onZamknij() }}>
      <div className="dm-mmodal">
        <div className="mh"><Ic id="ic-users" /> {grupa ? `Edycja grupy ${grupa.email || grupa.nazwa}` : 'Nowa grupa dystrybucyjna'}<span className="x" onClick={onZamknij}><Ic id="ic-x" /></span></div>
        <div className="mb">
          {!grupa && <div style={{ display: 'flex', gap: 10 }}>
            <div className="dm-fld" style={{ flex: 1 }}><label>Nazwa (przed @)</label><input value={nazwa} autoFocus onChange={e => setNazwa(e.target.value)} placeholder="zespol" /></div>
            <div className="dm-fld" style={{ flex: 1 }}><label>Domena</label><select value={domenaId} onChange={e => setDomenaId(e.target.value)}>{domeny.map(d => <option key={d.id} value={d.id}>@{d.nazwa}</option>)}</select></div>
          </div>}
          <div className="dm-fld"><label>Opis</label><input value={opis} onChange={e => setOpis(e.target.value)} /></div>
          <div className="dm-fld"><label>Odbiorcy (adresy e-mail, po jednym w wierszu)</label>
            <textarea value={odbiorcy} onChange={e => setOdbiorcy(e.target.value)} placeholder={'jan@danaco-group.pl\nanna@danaco-group.pl'} style={{ minHeight: 110 }} />
          </div>
          {blad && <div style={{ color: 'var(--red)', fontSize: 12.5 }}>{blad}</div>}
        </div>
        <div className="mf">
          <button className="dm-mbtn p" disabled={zapis} onClick={zapisz}>{zapis ? <span className="spin" /> : 'Zapisz'}</button>
          <button className="dm-mbtn" onClick={onZamknij}>Anuluj</button>
        </div>
      </div>
    </div>
  )
}

/* ===================== DOMENY ===================== */
function DomenySekcja({ flash }: { flash: (m: string) => void }) {
  const [domeny, setDomeny] = useState<Domena[]>([])
  const [blad, setBlad] = useState('')
  const [laduje, setLaduje] = useState(true)
  const [dns, setDns] = useState<Domena | null>(null)
  const [nowa, setNowa] = useState(false)
  const pobierz = useCallback(() => {
    setLaduje(true); setBlad('')
    hot.domeny().then(r => setDomeny(r.domeny)).catch(e => setBlad(tresc(e))).finally(() => setLaduje(false))
  }, [])
  useEffect(() => { pobierz() }, [pobierz])
  async function usun(d: Domena) {
    if (!confirm(`USUNĄĆ domenę ${d.nazwa} z serwera pocztowego? Konta w tej domenie przestaną odbierać pocztę.`)) return
    try { await hot.usunDomene(d.id); flash('Domena usunięta.'); pobierz() } catch (e) { flash('Błąd: ' + tresc(e)) }
  }
  if (laduje) return <Wczytywanie />
  if (blad) return <BladPobrania tekst={blad} onPonow={pobierz} />
  return (
    <div className="dm-dash" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(380px,1fr))' }}>
      {domeny.map(d => (
        <div key={d.id} className="dm-card">
          <h3><Ic id="ic-lang" /> {d.nazwa} {!d.aktywna && <Pigulka tekst="WYŁĄCZONA" kolor="var(--red)" />}</h3>
          <div className="dm-stat"><span>Utworzona</span><b>{fmtDt(d.utworzono)}</b></div>
          <div className="dm-stat"><span>Catch-all</span><b>{d.adresPulapki || 'brak'}</b></div>
          <div className="dm-stat"><span>Zarządzanie DKIM</span><b>{d.zarzadzanieDkim === 'Automatic' ? 'automatyczne' : d.zarzadzanieDkim === 'Manual' ? 'ręczne' : '—'}</b></div>
          <div className="dm-stat"><span>Podpisy DKIM</span>
            <b style={{ textAlign: 'right' }}>{d.dkim.length ? d.dkim.map(s => (
              <span key={s.id} style={{ display: 'block' }}>
                {s.selektor} <Pigulka tekst={s.algorytm.includes('Rsa') ? 'RSA' : 'Ed25519'} /> <Pigulka tekst={s.etap === 'active' ? 'aktywny' : s.etap} kolor={s.etap === 'active' ? 'var(--green)' : 'var(--gold-d)'} />
              </span>
            )) : 'brak'}</b>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
            <button className="dm-mbtn" onClick={() => setDns(d)}><Ic id="ic-link" /> Rekordy DNS ({d.rekordyDns.length})</button>
            <button className="dm-mbtn" style={{ color: 'var(--red)' }} onClick={() => usun(d)}><Ic id="ic-trash" /> Usuń</button>
          </div>
        </div>
      ))}
      <div className="dm-card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', gap: 10, minHeight: 180 }}>
        <Ic id="ic-plus" />
        <button className="dm-mbtn p" onClick={() => setNowa(true)}>Dodaj domenę</button>
        <div style={{ fontSize: 12, color: 'var(--tx3)', textAlign: 'center' }}>Po dodaniu domeny serwer wygeneruje klucze DKIM i komplet rekordów DNS do publikacji.</div>
      </div>
      {dns && <RekordyDnsModal domena={dns} onZamknij={() => setDns(null)} flash={flash} />}
      {nowa && <DomenaModal onZamknij={() => setNowa(false)} onZapisano={m => { setNowa(false); flash(m); pobierz() }} />}
    </div>
  )
}

function RekordyDnsModal({ domena, onZamknij, flash }: { domena: Domena; onZamknij: () => void; flash: (m: string) => void }) {
  const kopiuj = (t: string) => { navigator.clipboard?.writeText(t).then(() => flash('Skopiowano do schowka.')).catch(() => flash('Nie udało się skopiować.')) }
  const calosc = domena.rekordyDns.map(r => `${r.nazwa} IN ${r.typ} ${JSON.stringify(r.wartosc)}`).join('\n')
  const kluczowy = (r: RekordDns) => r.typ === 'MX' || (r.typ === 'TXT' && (/^v=(spf1|DKIM1|DMARC1)/i.test(r.wartosc) || r.nazwa.startsWith('_dmarc')))
  return (
    <div className="dm-mback" onMouseDown={e => { if (e.target === e.currentTarget) onZamknij() }}>
      <div className="dm-mmodal" style={{ width: 'min(860px,96vw)' }}>
        <div className="mh"><Ic id="ic-link" /> Rekordy DNS — {domena.nazwa}<span className="x" onClick={onZamknij}><Ic id="ic-x" /></span></div>
        <div className="mb" style={{ maxHeight: '62vh', overflow: 'auto' }}>
          <div style={{ fontSize: 12.5, color: 'var(--tx3)', marginBottom: 10 }}>Rekordy wygenerowane przez serwer (MX, SPF, DKIM, DMARC, MTA-STS, autokonfiguracja). Rekordy kluczowe dla dostarczalności oznaczono na złoto.</div>
          {domena.rekordyDns.map((r, i) => (
            <div key={i} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '8px 0', borderBottom: '1px solid var(--hair)' }}>
              <Pigulka tekst={r.typ} kolor={kluczowy(r) ? 'var(--gold-d)' : undefined} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 12.5, fontFamily: 'monospace' }}>{r.nazwa}</div>
                <div style={{ fontSize: 12, fontFamily: 'monospace', color: 'var(--tx2)', wordBreak: 'break-all' }}>{r.wartosc}</div>
              </div>
              <button className="dm-lhi" title="Kopiuj wartość" onClick={() => kopiuj(r.wartosc)}><Ic id="ic-note" cls="sm" /></button>
            </div>
          ))}
        </div>
        <div className="mf">
          <button className="dm-mbtn p" onClick={() => kopiuj(calosc)}><Ic id="ic-note" /> Kopiuj wszystko</button>
          <button className="dm-mbtn" onClick={onZamknij}>Zamknij</button>
        </div>
      </div>
    </div>
  )
}

function DomenaModal({ onZamknij, onZapisano }: { onZamknij: () => void; onZapisano: (m: string) => void }) {
  const [nazwa, setNazwa] = useState('')
  const [opis, setOpis] = useState('')
  const [zapis, setZapis] = useState(false)
  const [blad, setBlad] = useState('')
  async function zapisz() {
    setBlad(''); setZapis(true)
    try {
      if (!/^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(nazwa.trim())) throw new Error('Podaj poprawną nazwę domeny, np. przyklad.pl.')
      await hot.dodajDomene({ nazwa: nazwa.trim(), opis: opis.trim() || undefined })
      onZapisano(`Dodano domenę ${nazwa.trim()}. Sprawdź rekordy DNS do publikacji.`)
    } catch (e) { setBlad(tresc(e)) } finally { setZapis(false) }
  }
  return (
    <div className="dm-mback" onMouseDown={e => { if (e.target === e.currentTarget) onZamknij() }}>
      <div className="dm-mmodal">
        <div className="mh"><Ic id="ic-lang" /> Nowa domena<span className="x" onClick={onZamknij}><Ic id="ic-x" /></span></div>
        <div className="mb">
          <div className="dm-fld"><label>Nazwa domeny</label><input value={nazwa} autoFocus onChange={e => setNazwa(e.target.value)} placeholder="przyklad.pl" /></div>
          <div className="dm-fld"><label>Opis (opcjonalny)</label><input value={opis} onChange={e => setOpis(e.target.value)} /></div>
          {blad && <div style={{ color: 'var(--red)', fontSize: 12.5 }}>{blad}</div>}
        </div>
        <div className="mf">
          <button className="dm-mbtn p" disabled={zapis} onClick={zapisz}>{zapis ? <span className="spin" /> : 'Dodaj domenę'}</button>
          <button className="dm-mbtn" onClick={onZamknij}>Anuluj</button>
        </div>
      </div>
    </div>
  )
}

/* ===================== KOLEJKA WIADOMOŚCI ===================== */
function KolejkaSekcja({ flash }: { flash: (m: string) => void }) {
  const [dane, setDane] = useState<Kolejka | null>(null)
  const [blad, setBlad] = useState('')
  const [laduje, setLaduje] = useState(true)
  const pobierz = useCallback(() => {
    setLaduje(true); setBlad('')
    hot.kolejka().then(setDane).catch(e => setBlad(tresc(e))).finally(() => setLaduje(false))
  }, [])
  useEffect(() => { pobierz() }, [pobierz])
  const akcja = async (fn: () => Promise<any>, kom: string) => {
    try { await fn(); flash(kom); pobierz() } catch (e) { flash('Błąd: ' + tresc(e)) }
  }
  if (laduje) return <Wczytywanie />
  if (blad || !dane) return <BladPobrania tekst={blad || 'Brak danych.'} onPonow={pobierz} />
  return (
    <div className="dm-mlist2">
      <div style={{ display: 'flex', gap: 8, padding: '12px 18px', borderBottom: '1px solid var(--hair)', alignItems: 'center', flexWrap: 'wrap' }}>
        <span style={{ color: 'var(--tx3)', fontSize: 13 }}>W kolejce: {dane.razem}</span>
        <span style={{ flex: 1 }} />
        <button className="dm-mbtn" onClick={() => akcja(hot.wstrzymajKolejke, 'Przetwarzanie kolejki wstrzymane.')}>Wstrzymaj kolejkę</button>
        <button className="dm-mbtn" onClick={() => akcja(hot.wznowKolejke, 'Przetwarzanie kolejki wznowione.')}>Wznów kolejkę</button>
        <button className="dm-mbtn" disabled={!dane.razem} onClick={() => akcja(hot.ponowWszystkie, 'Zlecono ponowienie wszystkich dostaw.')}><Ic id="ic-refresh" /> Ponów wszystkie</button>
        <button className="dm-mbtn" onClick={pobierz}><Ic id="ic-refresh" /> Odśwież</button>
      </div>
      {dane.wiadomosci.map(w => (
        <div key={w.id} className="dm-titem" style={{ cursor: 'default', alignItems: 'flex-start' }}>
          <Ic id="ic-send" cls="sm" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 600, fontSize: 13 }}>{w.nadawca} <span style={{ color: 'var(--tx3)', fontWeight: 400 }}>→ {w.odbiorcy.map(o => o.adres).join(', ')}</span></div>
            <div style={{ fontSize: 12, color: 'var(--tx3)' }}>
              przyjęto: {fmtDt(w.przyjeto)} · następna próba: {fmtDt(w.nastepnaProba)} · {fmtB(w.rozmiarBajty)}
              {w.odbiorcy.some(o => o.proby > 0) && <> · prób: {Math.max(...w.odbiorcy.map(o => o.proby))}</>}
            </div>
          </div>
          <button className="dm-lhi" title="Ponów dostarczenie teraz" onClick={() => akcja(() => hot.ponowWiadomosc(w.id), 'Zlecono ponowienie dostarczenia.')}><Ic id="ic-refresh" cls="sm" /></button>
          <button className="dm-lhi" title="Anuluj dostarczenie" style={{ color: 'var(--red)' }} onClick={() => { if (confirm('Anulować dostarczenie tej wiadomości? Zostanie usunięta z kolejki.')) akcja(() => hot.anulujWiadomosc(w.id), 'Dostarczenie anulowane.') }}><Ic id="ic-trash" cls="sm" /></button>
        </div>
      ))}
      {!dane.wiadomosci.length && <div className="dm-empty2" style={{ padding: 50 }}>
        <Ic id="ic-check" />
        <div><b>Kolejka jest pusta</b><br />Wszystkie wiadomości zostały dostarczone.</div>
      </div>}
    </div>
  )
}

/* ===================== ANTYSPAM ===================== */
function AntyspamSekcja({ flash }: { flash: (m: string) => void }) {
  const [dane, setDane] = useState<Antyspam | null>(null)
  const [blad, setBlad] = useState('')
  const [laduje, setLaduje] = useState(true)
  const [zapis, setZapis] = useState(false)
  const pobierz = useCallback(() => {
    setLaduje(true); setBlad('')
    hot.antyspam().then(setDane).catch(e => setBlad(tresc(e))).finally(() => setLaduje(false))
  }, [])
  useEffect(() => { pobierz() }, [pobierz])
  if (laduje) return <Wczytywanie />
  if (blad || !dane) return <BladPobrania tekst={blad || 'Brak danych.'} onPonow={pobierz} />
  const f = dane
  const zmien = (cz: Partial<Antyspam>) => setDane({ ...f, ...cz })
  async function zapisz() {
    setZapis(true)
    try {
      await hot.zapiszAntyspam({
        wlaczony: f.wlaczony,
        progSpam: f.progSpam ?? undefined,
        progOdrzucenia: f.progOdrzucenia ?? undefined,
        progUsuniecia: f.progUsuniecia ?? undefined,
        zaufaneKontakty: f.zaufaneKontakty,
        zaufaneOdpowiedzi: f.zaufaneOdpowiedzi,
      })
      flash('Ustawienia antyspamu zapisane i przeładowane.')
    } catch (e) { flash('Błąd: ' + tresc(e)) } finally { setZapis(false) }
  }
  const Prog = ({ etykieta, pomoc, wartosc, onZmien }: { etykieta: string; pomoc: string; wartosc: number | null; onZmien: (v: number) => void }) => (
    <div className="dm-stat">
      <span>{etykieta}<br /><i style={{ fontSize: 11, color: 'var(--tx3)', fontStyle: 'normal' }}>{pomoc}</i></span>
      <input type="number" step="0.1" min={0} value={wartosc ?? 0} onChange={e => onZmien(parseFloat(e.target.value) || 0)}
        style={{ width: 90, border: '1px solid var(--line-2)', borderRadius: 8, padding: '6px 8px', background: 'var(--surface)', color: 'var(--tx)', textAlign: 'right' }} />
    </div>
  )
  return (
    <div className="dm-dash" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(360px,1fr))' }}>
      <div className="dm-card">
        <h3><Ic id="ic-shield" /> Filtr antyspamowy</h3>
        <div className="dm-stat"><span>Filtr włączony</span><Przelacznik on={f.wlaczony} onZmien={v => zmien({ wlaczony: v })} /></div>
        <div className="dm-stat">
          <span>Zaufani nadawcy z kontaktów<br /><i style={{ fontSize: 11, color: 'var(--tx3)', fontStyle: 'normal' }}>nigdy nie oznaczaj jako spam</i></span>
          <Przelacznik on={f.zaufaneKontakty} onZmien={v => zmien({ zaufaneKontakty: v })} />
        </div>
        <div className="dm-stat">
          <span>Zaufane odpowiedzi<br /><i style={{ fontSize: 11, color: 'var(--tx3)', fontStyle: 'normal' }}>odpowiedzi na nasze wiadomości nie są spamem</i></span>
          <Przelacznik on={f.zaufaneOdpowiedzi} onZmien={v => zmien({ zaufaneOdpowiedzi: v })} />
        </div>
        <button className="dm-mbtn p" style={{ marginTop: 12 }} disabled={zapis} onClick={zapisz}>{zapis ? <span className="spin" /> : 'Zapisz ustawienia'}</button>
      </div>
      <div className="dm-card">
        <h3><Ic id="ic-sort" /> Progi punktacji</h3>
        <Prog etykieta="Próg „Spam”" pomoc="powyżej tej punktacji wiadomość trafia do folderu Spam" wartosc={f.progSpam} onZmien={v => zmien({ progSpam: v })} />
        <Prog etykieta="Próg odrzucenia" pomoc="powyżej — odrzucenie na SMTP (0 = wyłączone)" wartosc={f.progOdrzucenia} onZmien={v => zmien({ progOdrzucenia: v })} />
        <Prog etykieta="Próg usunięcia" pomoc="powyżej — ciche odrzucenie (0 = wyłączone)" wartosc={f.progUsuniecia} onZmien={v => zmien({ progUsuniecia: v })} />
        <div style={{ fontSize: 12, color: 'var(--tx3)', marginTop: 10 }}>Zmiany progów zapisuje przycisk „Zapisz ustawienia”.</div>
      </div>
      <div className="dm-card">
        <h3><Ic id="ic-rules" /> Informacje</h3>
        <div className="dm-stat"><span>Szara lista (greylisting)</span><b>{f.szaraListaMs ? Math.round(f.szaraListaMs / 3600000) + ' godz.' : 'wyłączona'}</b></div>
        <div className="dm-stat"><span>Limity DNSBL (IP / domeny / adresy / URL)</span><b>{[f.dnsbl.limitIp, f.dnsbl.limitDomen, f.dnsbl.limitAdresow, f.dnsbl.limitUrl].map(x => x ?? '—').join(' / ')}</b></div>
        <div style={{ fontSize: 12, color: 'var(--tx3)', marginTop: 10, lineHeight: 1.5 }}>
          Reguły filtra pobierane są z oficjalnego zbioru Stalwart{f.adresRegulSpamu ? ' (adres skonfigurowany na serwerze)' : ''}. Statystyki skuteczności filtra (liczniki, wykresy) są funkcją płatnej edycji Enterprise i nie są dostępne przez API — sekcja pokazuje wyłącznie rzeczywiste ustawienia serwera.
        </div>
      </div>
    </div>
  )
}
