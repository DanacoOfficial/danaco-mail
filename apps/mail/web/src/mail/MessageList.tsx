import type React from 'react'
import { useRef, useState, useCallback, useEffect, Fragment } from 'react'
import type { MsgRow, ThreadRow } from '../types'
import { Ic } from './icons'

const AV = ['#a3322d', '#0A6486', '#8A6E00', '#4A7A60', '#5b3f99', '#22325C', '#b5651d']
function avColor(s: string) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return AV[h % AV.length] }
function inits(s: string) { const p = (s || '?').trim().split(/[\s@.]+/).filter(Boolean); return ((p[0]?.[0] || '?') + (p[1]?.[0] || '')).toUpperCase() }
function bucket(d: string | null): string {
  if (!d) return 'Wcześniej'
  const x = new Date(d), now = new Date()
  const day = (t: Date) => Math.floor(new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime() / 864e5)
  const diff = day(now) - day(x)
  if (diff <= 0) return 'Dzisiaj'; if (diff === 1) return 'Wczoraj'; if (diff < 7) return 'W tym tygodniu'
  return x.toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' })
}
function shortDate(d: string | null): string {
  if (!d) return ''
  const x = new Date(d), now = new Date()
  if (x.toDateString() === now.toDateString()) return x.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })
  return x.toLocaleDateString('pl-PL', { day: '2-digit', month: 'short' })
}
// Priorytetowe vs Inne (skrzynka wyróżniona) — konserwatywna heurystyka: automaty/newslettery → „Inne".
const BULK_RE = /no-?reply|noreply|newsletter|mailing|mailer|notyfik|notification|do-not-reply|donotreply|automat|bounce|mailchimp|sendgrid|marketing|@services\.|@notif|@news|@email\.|@mailer/i
const isBulk = (m: MsgRow) => BULK_RE.test((m.from?.[0]?.address || '') + ' ' + (m.fromText || ''))

export function MessageList({ title, total, rows, loading, odswieza, activeUid, selected, onSelect, onToggleStar, onSelChange, onBulk, onRefresh, onRowCtx, onRowDrag, hasMore, onMore, loadingMore, conversation, threadGroups, viewMode, onViewMode, folderChip, focusedTabs = true, avatars = true, catOf, isPinned, labels = [] }: {
  title: string; total: number; rows: MsgRow[]; loading: boolean
  /// Odświeżanie w tle (samoczynne co kilka minut, „Synchronizuj"): lista zostaje
  /// na ekranie, zmienia się tylko cienki pasek postępu pod nagłówkiem.
  odswieza?: boolean
  activeUid: number | null; selected: Set<number>
  onSelect: (m: MsgRow) => void; onToggleStar: (m: MsgRow) => void
  onSelChange: (s: Set<number>) => void
  onBulk: (act: string) => void
  onRefresh: () => void
  onRowCtx: (e: React.MouseEvent, m: MsgRow) => void
  onRowDrag?: (m: MsgRow) => void
  hasMore?: boolean; onMore?: () => void; loadingMore?: boolean; conversation?: boolean
  threadGroups?: ThreadRow[]                                    // widok wątków z endpointu /threads
  viewMode?: 'flat' | 'threads'; onViewMode?: (v: 'flat' | 'threads') => void
  folderChip?: (m: MsgRow) => string | null                     // etykieta folderu źródłowego (wyniki wyszukiwania)
  focusedTabs?: boolean; avatars?: boolean; catOf?: (uid: number) => string | undefined; isPinned?: (uid: number) => boolean
  labels?: { id: string; name: string; color: string }[]
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const normSubj = (s: string) => (s || '').replace(/^((re|odp|fwd|fw|pd)\s*:\s*)+/i, '').trim().toLowerCase() || '(bez tematu)'
  // Kotwica gumki trzymana w układzie TREŚCI (z doliczonym przewinięciem), a nie
  // okna. Poprzednio siedziała w układzie okna, więc każde przewinięcie w trakcie
  // przeciągania przesuwało prostokąt względem wierszy — a przewijać trzeba
  // zawsze, gdy zaznacza się więcej niż jeden ekran wiadomości.
  const drag = useRef<{ xTresc: number; yTresc: number; moved: boolean; add: Set<number> } | null>(null)
  const [rubber, setRubber] = useState<{ l: number; t: number; w: number; h: number } | null>(null)
  /// Prawda przez cały czas przeciągania — wyłącza natywne przeciąganie wierszy
  /// i zaznaczanie tekstu, które inaczej przechwytują ten sam gest.
  const [ciagnie, setCiagnie] = useState(false)
  const przewijanieBrzegiem = useRef<number | null>(null)
  /// Znacznik końca listy. Gdy wjedzie w pole widzenia, doczytuje się kolejna
  /// partia — Operator przewija i wiadomości po prostu są, zamiast naciskać
  /// „Pokaż starsze" raz po raz przy każdej setce.
  const wartownik = useRef<HTMLDivElement>(null)
  const [tab, setTab] = useState<'pri' | 'other'>('pri')
  const [sortBy, setSortBy] = useState<'date' | 'dateAsc'>('date')
  /// Kolejność wierszy TAK, JAK JE WIDAĆ — po odsianiu zakładek, po sortowaniu,
  /// z przypiętymi na górze i z rozwiniętymi wątkami. Zakres z klawiszem Shift
  /// liczy się po tej tablicy, nie po surowym `rows`: inaczej zaznacza się coś
  /// innego, niż widać, a przy pustym trafieniu sięga poza tablicę.
  const widoczne = useRef<number[]>([])
  /// Kotwica zakresu: wiersz ostatnio kliknięty (nie: ostatnio OTWARTY) wraz ze
  /// stanem zaznaczenia sprzed gestu. Dzięki temu kolejne Shift+kliknięcia
  /// poszerzają i ZWĘŻAJĄ ten sam zakres, zamiast dokładać warstwy.
  const kotwica = useRef<{ uid: number; baza: Set<number> } | null>(null)
  /// Najświeższa funkcja doczytywania. Trzymana w referencji, żeby obserwator
  /// przecięcia nie był budowany od nowa przy każdym renderze nadrzędnym —
  /// budowany od nowa zgłaszał przecięcie natychmiast i doczytywał w kółko.
  const doczytajRef = useRef<(() => void) | undefined>(undefined)
  doczytajRef.current = onMore

  /// Przelicza położenie kursora na układ treści: początek listy plus przewinięcie.
  /// Dzięki temu jedno i drugie krańcowe położenie gumki mierzy się w tej samej
  /// skali, niezależnie od tego, ile razy lista przewinęła się w trakcie gestu.
  const wTresci = useCallback((clientY: number) => {
    const cont = scrollRef.current; if (!cont) return 0
    return clientY - cont.getBoundingClientRect().top + cont.scrollTop
  }, [])

  /// Wiersze przecięte prostokątem, oba krańce podane w układzie treści.
  const hitTest = useCallback((yTresc0: number, yTresc1: number) => {
    const cont = scrollRef.current; if (!cont) return new Set<number>()
    const gora = Math.min(yTresc0, yTresc1), dol = Math.max(yTresc0, yTresc1)
    const poczatek = cont.getBoundingClientRect().top - cont.scrollTop
    const out = new Set<number>()
    cont.querySelectorAll<HTMLElement>('[data-uid]').forEach(el => {
      const r = el.getBoundingClientRect()
      const t = r.top - poczatek, b = r.bottom - poczatek
      if (!(b < gora || t > dol)) out.add(Number(el.dataset.uid))
    })
    return out
  }, [])

  /// Zatrzymuje samoprzewijanie krawędzią. Wołane przy każdym końcu gestu —
  /// także przerwanym — bo pętla zostawiona po sobie przewijałaby listę bez końca.
  const stopPrzewijania = useCallback(() => {
    if (przewijanieBrzegiem.current !== null) {
      cancelAnimationFrame(przewijanieBrzegiem.current)
      przewijanieBrzegiem.current = null
    }
  }, [])

  function onDown(e: React.MouseEvent) {
    if (e.button !== 0) return
    const t = e.target as HTMLElement
    // Pole wyboru i gwiazdka mają własne czynności; przeciąganie zaczęte na nich
    // odbierałoby im kliknięcie.
    if (t.closest('.dm-ck') || t.closest('.dm-star')) return
    // Wiersz ZAZNACZONY zostaje uchwytem natywnego przeciągania (przeniesienie do
    // folderu). Wiersz niezaznaczony i puste miejsce zaczynają gumkę. Bez tego
    // rozdziału oba gesty biły się o to samo naciśnięcie i wygrywało natywne
    // przeciąganie — czyli zaznaczyć hurtem nie dawało się w ogóle.
    const wiersz = t.closest<HTMLElement>('[data-uid]')
    if (wiersz && selected.has(Number(wiersz.dataset.uid))) return
    // Prostokąt zaczęty BEZ klawisza pomocniczego zaznacza od zera — inaczej
    // cofnięcie kursora nie zdejmuje pozycji zaznaczonych przed gestem i wykaz
    // zostaje z resztkami, których Operator nie zaznaczał tym pociągnięciem.
    // Z Ctrl / Shift prostokąt DOKŁADA do tego, co już jest.
    const dokladaj = e.ctrlKey || e.metaKey || e.shiftKey
    drag.current = { xTresc: e.clientX, yTresc: wTresci(e.clientY), moved: false, add: dokladaj ? new Set(selected) : new Set<number>() }
  }

  /// Przelicza zaznaczenie dla bieżącego położenia kursora. Osobno od obsługi
  /// zdarzenia, bo woła to również pętla samoprzewijania — tam kursor stoi,
  /// a lista jedzie pod nim i zaznaczenie musi za tym nadążać.
  const przelicz = useCallback((clientX: number, clientY: number) => {
    const d = drag.current; if (!d) return
    const cont = scrollRef.current; if (!cont) return
    const yTeraz = wTresci(clientY)
    const cr = cont.getBoundingClientRect()
    setRubber({
      l: Math.min(d.xTresc, clientX) - cr.left,
      t: Math.min(d.yTresc, yTeraz),
      w: Math.abs(clientX - d.xTresc),
      h: Math.abs(yTeraz - d.yTresc),
    })
    const hit = hitTest(d.yTresc, yTeraz)
    const merged = new Set(d.add); hit.forEach(u => merged.add(u))
    onSelChange(merged)
  }, [hitTest, onSelChange, wTresci])

  /// Samoprzewijanie przy krawędzi. Bez niego zaznaczyć dawało się najwyżej tyle
  /// wiadomości, ile mieści ekran — a hurtem zaznacza się właśnie więcej.
  const przewijajBrzegiem = useCallback((clientX: number, clientY: number) => {
    const cont = scrollRef.current; if (!cont) return
    const r = cont.getBoundingClientRect()
    const PAS = 48        // szerokość pasa czułego przy krawędzi
    const NAJSZYBCIEJ = 24 // pikseli na klatkę przy samej krawędzi
    let krok = 0
    if (clientY < r.top + PAS) krok = -Math.ceil(((r.top + PAS - clientY) / PAS) * NAJSZYBCIEJ)
    else if (clientY > r.bottom - PAS) krok = Math.ceil(((clientY - (r.bottom - PAS)) / PAS) * NAJSZYBCIEJ)
    stopPrzewijania()
    if (krok === 0) return
    const klatka = () => {
      if (!drag.current) { stopPrzewijania(); return }
      cont.scrollTop += krok
      przelicz(clientX, clientY)
      przewijanieBrzegiem.current = requestAnimationFrame(klatka)
    }
    przewijanieBrzegiem.current = requestAnimationFrame(klatka)
  }, [przelicz, stopPrzewijania])

  // Gest trzyma się OKNA, nie samego wykazu. Poprzednio `onMouseLeave` przerywał
  // przeciąganie, gdy tylko kursor wyszedł poza listę — a przy zaznaczaniu hurtem
  // wychodzi się poza nią zawsze, bo tam się jedzie po przewinięcie.
  useEffect(() => {
    if (!ciagnie) return
    const ruch = (e: MouseEvent) => {
      const d = drag.current; if (!d) return
      if (!d.moved && Math.abs(e.clientX - d.xTresc) + Math.abs(wTresci(e.clientY) - d.yTresc) < 6) return
      d.moved = true
      przelicz(e.clientX, e.clientY)
      przewijajBrzegiem(e.clientX, e.clientY)
    }
    const koniec = (e: MouseEvent) => {
      stopPrzewijania()
      const przeciagniete = !!drag.current?.moved
      if (przeciagniete) setTimeout(() => setRubber(null), 0)
      drag.current = null
      setCiagnie(false)
      // Naciśnięcie bez ruchu to zwykłe kliknięcie, a zwykłe kliknięcie ZDEJMUJE
      // zaznaczenie — tak zachowuje się każdy wykaz, w którym da się zaznaczać
      // prostokątem. Bez tego zaznaczenie zostawało na ekranie i jedyną drogą
      // wyjścia był krzyżyk na pasku czynności.
      // Wyjątki: klawisz pomocniczy (Operator dobiera pozycje), pole wyboru
      // i gwiazdka (mają własne czynności), oraz pasek czynności zaznaczenia,
      // którego kliknięcie ma tego zaznaczenia dotyczyć.
      if (przeciagniete || e.ctrlKey || e.metaKey || e.shiftKey) return
      const cel = e.target as HTMLElement | null
      if (cel?.closest('.dm-ck') || cel?.closest('.dm-star') || cel?.closest('.dm-bulk')) return
      if (selected.size > 0) onSelChange(new Set())
    }
    window.addEventListener('mousemove', ruch)
    window.addEventListener('mouseup', koniec)
    return () => {
      window.removeEventListener('mousemove', ruch)
      window.removeEventListener('mouseup', koniec)
      stopPrzewijania()
    }
  }, [ciagnie, przelicz, przewijajBrzegiem, stopPrzewijania, wTresci, selected, onSelChange])

  // Doczytywanie samoczynne. Warunek `!loadingMore` jest konieczny, nie ozdobny:
  // bez niego obserwator wołałby `onMore` raz za razem, zanim wróci pierwsza
  // partia, i lista pobrałaby całą skrzynkę naraz.
  useEffect(() => {
    const cel = wartownik.current
    const korzen = scrollRef.current
    if (!cel || !korzen || !hasMore) return
    if (typeof IntersectionObserver === 'undefined') return
    const obserwator = new IntersectionObserver(
      wpisy => {
        if (!wpisy.some(w => w.isIntersecting) || loadingMore) return
        // Doczytuj sam z siebie TYLKO wtedy, gdy wykaz w ogóle się przewija.
        // Przy odsianiu (np. „tylko nieprzeczytane") widocznych wierszy bywa
        // kilka, znacznik końca nie schodzi z ekranu i partie leciałyby jedna
        // za drugą aż po całą skrzynkę. Wtedy zostaje jawny przycisk.
        if (korzen.scrollHeight <= korzen.clientHeight + 40) return
        doczytajRef.current?.()
      },
      // Zapas: partia rusza, zanim Operator dojedzie na sam dół, więc
      // przewijanie nie zacina się na pustce.
      { root: korzen, rootMargin: '400px 0px' },
    )
    obserwator.observe(cel)
    return () => obserwator.disconnect()
  }, [hasMore, loadingMore, rows.length])

  /// Zapamiętuje kotwicę zakresu razem ze stanem zaznaczenia sprzed gestu.
  const ustawKotwice = (uid: number, baza: Set<number>) => { kotwica.current = { uid, baza: new Set(baza) } }

  function rowClick(e: React.MouseEvent, m: MsgRow) {
    if (drag.current?.moved || ciagnie) return
    if (e.ctrlKey || e.metaKey) {
      const s = new Set(selected); s.has(m.uid) ? s.delete(m.uid) : s.add(m.uid)
      onSelChange(s); ustawKotwice(m.uid, s); return
    }
    if (e.shiftKey) {
      const lista = widoczne.current
      const i = lista.indexOf(m.uid)
      if (i < 0) return                                   // wiersz spoza widoku — nic nie rób
      // Kotwicą jest ostatnie kliknięcie, a dopiero w jego braku wiadomość
      // otwarta. Gdy kotwica wypadła z wykazu (wyszukanie, odsianie, inny
      // folder) — przyjmij bieżący wiersz i zacznij zakres od nowa. Wcześniej
      // szukano po surowym `rows` i przy braku trafienia sięgano po `rows[-1]`,
      // co kończyło się błędem „Cannot read properties of undefined".
      let j = kotwica.current ? lista.indexOf(kotwica.current.uid) : (activeUid != null ? lista.indexOf(activeUid) : -1)
      if (j < 0) { j = i; ustawKotwice(m.uid, selected) }
      const baza = kotwica.current?.baza ?? new Set<number>()
      const [a, b] = [Math.min(i, j), Math.max(i, j)]
      const s = new Set(baza)
      for (let k = a; k <= b; k++) s.add(lista[k])
      onSelChange(s); return
    }
    // Otwarcie wiadomości zamyka wybór hurtowy: Operator przeszedł do czytania
    // jednej rzeczy, więc zaznaczenie poprzednie przestało go dotyczyć.
    if (selected.size > 0) onSelChange(new Set())
    ustawKotwice(m.uid, new Set())
    onSelect(m)
  }
  function toggleCk(e: React.MouseEvent, m: MsgRow) {
    e.stopPropagation()
    const s = new Set(selected); s.has(m.uid) ? s.delete(m.uid) : s.add(m.uid)
    onSelChange(s); ustawKotwice(m.uid, s)
  }

  let lastBucket = ''
  const selMode = selected.size > 0
  const renderRow = (m: MsgRow, threadCount = 0, sub = false, groupKey?: string, unseenCount = 0) => {
    const nm = m.fromText || m.from?.[0]?.address || '?'
    const cat = catOf?.(m.uid)
    widoczne.current.push(m.uid)   // kolejność ekranowa dla zakresu z klawiszem Shift
    return (
      <div key={m.uid} className={'dm-row' + (m.seen ? '' : ' unseen') + (selected.has(m.uid) ? ' sel' : '') + (activeUid === m.uid ? ' active' : '')} data-uid={m.uid} style={sub ? { paddingLeft: 32, background: 'var(--surface-2)' } : undefined} onClick={e => rowClick(e, m)} onContextMenu={e => onRowCtx(e, m)}
        draggable={!!onRowDrag && !ciagnie && selected.has(m.uid)} onDragStart={e => { if (!onRowDrag) return; e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', String(m.uid)) } catch { /* */ } onRowDrag(m) }}>
        <span className="dm-ck" onClick={e => toggleCk(e, m)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5L20 6" /></svg></span>
        {avatars ? <div className="dm-rav2 av" style={{ background: avColor(nm) }}>{inits(nm)}</div> : <span style={{ width: 9, height: 9, borderRadius: '50%', background: m.seen ? 'var(--line-2)' : 'var(--cyan)', flex: 'none', marginTop: 12 }} />}
        <div className="dm-rmain">
          <div className="dm-rtop"><span className="who">{nm}</span><span className="dt">{shortDate(m.date)}</span></div>
          <div className="subj">{cat && <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: cat, marginRight: 6, verticalAlign: 'middle' }} />}{m.subject}</div>
          {(() => { const chips = labels.filter(l => ((m as any).flags || []).includes('Danaco_' + l.id)); const fc = folderChip?.(m); return (chips.length || fc) ? <div className="dm-rlabels">{fc && <span className="dm-lchip" title="Folder źródłowy" style={{ color: 'var(--tx3)', borderColor: 'var(--line-2)' }}><span className="d" style={{ background: 'var(--tx3)' }} />{fc}</span>}{chips.map(l => <span key={l.id} className="dm-lchip" style={{ color: l.color, borderColor: l.color }}><span className="d" style={{ background: l.color }} />{l.name}</span>)}</div> : null })()}
        </div>
        <div className="dm-rflags">
          {threadCount > 1 && unseenCount > 0 && <span title={'Nieprzeczytane w wątku: ' + unseenCount} style={{ fontSize: 11, fontWeight: 700, color: 'var(--cyan-d)', border: '1px solid var(--cyan-d)', borderRadius: 999, padding: '0 6px' }}>{unseenCount}</span>}
          {threadCount > 1 && <span onClick={e => { e.stopPropagation(); setExpanded(s => { const n = new Set(s); const k = groupKey ?? normSubj(m.subject); n.has(k) ? n.delete(k) : n.add(k); return n }) }} title={'Wątek: ' + threadCount + ' wiadomości — rozwiń/zwiń'} style={{ fontSize: 11, fontWeight: 700, background: 'var(--cyan)', color: '#fff', borderRadius: 999, padding: '1px 6px', cursor: 'pointer' }}>{threadCount}</span>}
          {isPinned?.(m.uid) && <span style={{ color: 'var(--cyan-d)' }}><Ic id="ic-pin" cls="sm" /></span>}
          <button className={'dm-star' + (m.flagged ? ' on' : '')} onClick={e => { e.stopPropagation(); onToggleStar(m) }} title="Oflaguj"><Ic id="ic-star" cls="sm" /></button>
          {m.hasAttachments && <Ic id="ic-clip" cls="sm" />}
        </div>
      </div>
    )
  }

  return (
    <>
      <div className="dm-lhead">
        <h3>{title}</h3>
        <span className="cnt" style={{ color: 'var(--tx3)', fontSize: 12, fontWeight: 700 }}>{total}</span>
        <span className="sp" />
        {onViewMode && <div className="dm-pill" title="Widok listy: płasko / wątki (konwersacje)">
          <button className={viewMode !== 'threads' ? 'on' : ''} onClick={() => onViewMode('flat')}>Płasko</button>
          <button className={viewMode === 'threads' ? 'on' : ''} onClick={() => onViewMode('threads')}>Wątki</button>
        </div>}
        <button className="dm-lhi" title="Odśwież" onClick={onRefresh}><Ic id="ic-refresh" cls="sm" /></button>
        <button className="dm-lhi" title={'Sortuj: ' + (sortBy === 'date' ? 'najnowsze u góry' : 'najstarsze u góry')} onClick={() => setSortBy(x => x === 'date' ? 'dateAsc' : 'date')}><Ic id="ic-sort" cls="sm" /></button>
      </div>
      {focusedTabs && !threadGroups && <div className="dm-lhead" style={{ borderBottom: '1px solid var(--line)', paddingTop: 8, paddingBottom: 8 }}>
        <div className="dm-pill">{(() => {
          const nPri = rows.filter(m => !isBulk(m) && !m.seen).length
          const nOther = rows.filter(m => isBulk(m) && !m.seen).length
          const dot = () => <span style={{ display: 'inline-block', width: 7, height: 7, borderRadius: '50%', background: 'var(--cyan)', marginRight: 6, verticalAlign: 'middle' }} />
          const hl = (active: boolean, n: number) => (!active && n > 0) ? { fontWeight: 700, color: 'var(--cyan-d)' } : undefined
          return <>
            <button className={tab === 'pri' ? 'on' : ''} style={hl(tab === 'pri', nPri)} onClick={() => setTab('pri')}>{nPri > 0 && tab !== 'pri' ? dot() : null}Priorytetowe{nPri ? ` · ${nPri}` : ''}</button>
            <button className={tab === 'other' ? 'on' : ''} style={hl(tab === 'other', nOther)} onClick={() => setTab('other')}>{nOther > 0 && tab !== 'other' ? dot() : null}Inne{nOther ? ` · ${nOther}` : ''}</button>
          </>
        })()}</div>
      </div>}
      {odswieza && !loading && <div className="dm-lprog" aria-hidden="true"><i /></div>}
      {/* Pasek czynności hurtowych UNOSI SIĘ nad wykazem (nie wchodzi w układ).
          Wstawiany w układ przesuwał całą listę o kilkadziesiąt pikseli w dół
          dokładnie w chwili pierwszego zaznaczenia — a więc w połowie
          przeciągania: wiersze uciekały spod kursora i zaznaczało się nie to,
          w co Operator celował. */}
      {selMode && (
        <div className="dm-bulk">
          <span>{selected.size} zazn.</span>
          <span className="sp" style={{ flex: 1 }} />
          <button className="bb" onClick={() => onBulk('read')}><Ic id="ic-mailopen" cls="sm" /> Przeczyt.</button>
          <button className="bb" onClick={() => onBulk('unread')}><Ic id="ic-mail" cls="sm" /> Nieprzecz.</button>
          <button className="bb" onClick={() => onBulk('flag')}><Ic id="ic-flag" cls="sm" /> Oflaguj</button>
          <button className="bb" onClick={() => onBulk('archive')}><Ic id="ic-archive" cls="sm" /> Archiwizuj</button>
          <button className="bb" onClick={() => onBulk('spam')}><Ic id="ic-spam" cls="sm" /> Spam</button>
          <button className="bb" onClick={() => onBulk('pdf')}><Ic id="ic-pdf" cls="sm" /> PDF</button>
          <button className="bb danger" onClick={() => onBulk('delete')}><Ic id="ic-trash" cls="sm" /> Usuń</button>
          <button className="bb" onClick={() => onSelChange(new Set())}><Ic id="ic-x" cls="sm" /></button>
        </div>
      )}
      <div
        ref={scrollRef}
        className={'dm-scroll' + (selMode ? ' selmode' : '') + (ciagnie ? ' ciagnie' : '')}
        onMouseDown={e => { onDown(e); if (drag.current) setCiagnie(true) }}
      >
        {loading && rows.length === 0 && <div style={{ padding: 24, color: 'var(--tx3)' }}>Wczytywanie…</div>}
        {!loading && rows.length === 0 && <div style={{ padding: 24, color: 'var(--tx3)' }}>Brak wiadomości.</div>}
        {rows.length > 0 && (() => {
          lastBucket = ''
          widoczne.current = []
          const shown = focusedTabs ? rows.filter(m => tab === 'pri' ? !isBulk(m) : isBulk(m)) : rows
          const sorted = sortBy === 'dateAsc' ? [...shown].sort((a, b) => (a.date || '').localeCompare(b.date || '')) : shown
          if (threadGroups) {   // widok wątków (/threads): nagłówek = najnowsza wiadomość, rozwinięcie = starsze
            return <>{threadGroups.map(g => {
              const head = g.messages[0]; if (!head) return null
              const open = expanded.has(g.id)
              return <Fragment key={g.id}>{renderRow(head, g.count, false, g.id, g.unseen)}{open && g.messages.slice(1).map(m => renderRow(m, 0, true, g.id))}</Fragment>
            })}</>
          }
          if (conversation) {   // widok konwersacji: grupuj po temacie, najnowsza reprezentuje wątek
            const threads = new Map<string, MsgRow[]>()
            for (const m of sorted) { const k = normSubj(m.subject); const g = threads.get(k) || []; g.push(m); threads.set(k, g) }
            const tlist = [...threads.values()].sort((a, b) => (b[0].date || '').localeCompare(a[0].date || ''))
            return <>{tlist.map(g => { const head = g[0]; const open = expanded.has(normSubj(head.subject)); return <Fragment key={head.uid}>{renderRow(head, g.length)}{open && g.slice(1).map(m => renderRow(m, 0, true))}</Fragment> })}</>
          }
          const pin = isPinned ? sorted.filter(m => isPinned(m.uid)) : []
          const rest = isPinned ? sorted.filter(m => !isPinned(m.uid)) : sorted
          return <>
            {pin.length > 0 && <><div className="dm-dgrp">Przypięte</div>{pin.map(m => renderRow(m))}</>}
            {rest.map(m => { const b = bucket(m.date); const grp = b !== lastBucket ? (lastBucket = b) : null; return <Fragment key={m.uid}>{grp && <div className="dm-dgrp">{grp}</div>}{renderRow(m)}</Fragment> })}
          </>
        })()}
        {rows.length > 0 && hasMore && <div ref={wartownik} style={{ padding: '10px 14px 16px', textAlign: 'center' }}>
          {/* Przycisk zostaje jako droga jawna — dla klawiatury i na wypadek, gdyby
              przeglądarka nie znała obserwatora przecięcia. Przy zwykłym przewijaniu
              nikt go nie naciska: partia doczytuje się sama, zanim dojedzie na dół. */}
          <button className="bb" onClick={onMore} disabled={loadingMore} style={{ width: '100%', justifyContent: 'center' }}>{loadingMore ? 'Wczytywanie…' : 'Pokaż starsze'}</button>
        </div>}
        {rubber && <div className="dm-rubber" style={{ left: rubber.l, top: rubber.t, width: rubber.w, height: rubber.h }} />}
      </div>
    </>
  )
}
