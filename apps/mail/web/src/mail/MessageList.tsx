// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import type React from 'react'
import { useRef, useState, useCallback, useEffect, Fragment, memo } from 'react'
import type { MsgRow, ThreadRow } from '../types'
import { Ic } from './icons'
import { fmtShortDate } from './util'

const AV = ['#a3322d', '#0A6486', '#7A6000', '#3F6E55', '#5b3f99', '#22325C', '#964F12']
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
// Priorytetowe vs Inne (skrzynka wyróżniona) — konserwatywna heurystyka: automaty/newslettery → „Inne".
const BULK_RE = /no-?reply|noreply|newsletter|mailing|mailer|notyfik|notification|do-not-reply|donotreply|automat|bounce|mailchimp|sendgrid|marketing|@services\.|@notif|@news|@email\.|@mailer/i
const isBulk = (m: MsgRow) => BULK_RE.test((m.from?.[0]?.address || '') + ' ' + (m.fromText || ''))

const SWIPE_AT = 88          // px przesunięcia, od którego gest wykonuje czynność
const LONG_PRESS_MS = 480
const PULL_AT = 72

export type SwipeAct = 'delete' | 'read' | 'unread' | 'archive'

type Label = { id: string; name: string; color: string }
const NO_LABELS: Label[] = []
type RowH = {
  rowClick: (e: React.MouseEvent, m: MsgRow) => void; ctx: (e: React.MouseEvent, m: MsgRow) => void
  down: (e: React.PointerEvent, m: MsgRow) => void; move: (e: React.PointerEvent) => void; up: (e: React.PointerEvent) => void
  toggleCk: (e: React.MouseEvent, m: MsgRow) => void; toggleOne: (m: MsgRow) => void; star: (m: MsgRow) => void
  drag: (m: MsgRow) => void; expand: (key: string) => void
}
type RowProps = {
  m: MsgRow; sub: boolean; sel: boolean; active: boolean; cur: boolean; threadCount: number; unseenCount: number
  gkey: string; open: boolean; cat?: string; pinned: boolean; chip: string | null; recipientMode: boolean
  avatars: boolean; labels: Label[]; touchUi: boolean; draggable: boolean; fk: string; h: React.MutableRefObject<RowH>
}
/// Wiersz listy jako komponent z pamięcią podręczną: zmiana zaznaczenia czy odświeżenie listy przerysowuje tylko
/// wiersze, których dane się zmieniły (przy tysiącach wierszy pełne przerysowanie trwało sekundy).
const RowView = memo(function RowView(p: RowProps) {
  const { m, sub, sel, h } = p
  const nm = p.recipientMode ? (m.to?.[0] ? (m.to[0].name || m.to[0].address) : '(brak adresata)') : (m.fromText || m.from?.[0]?.address || '?')
  const chips = p.labels.filter(l => ((m as any).flags || []).includes('Danaco_' + l.id))
  return (
    <div className="dm-rowwrap">
      {p.touchUi && <div className="dm-swipebg" aria-hidden="true"><span className="l"><Ic id="ic-mailopen" />{m.seen ? 'Nieprzeczytana' : 'Przeczytana'}</span><span className="r"><Ic id="ic-trash" />Usuń</span></div>}
      <div role="row" aria-selected={sel} aria-label={`${m.seen ? '' : 'Nieprzeczytana. '}${nm}. ${m.subject}`}
        className={'dm-row' + (m.seen ? '' : ' unseen') + (sel ? ' sel' : '') + (p.active ? ' active' : '') + (p.cur ? ' cur' : '')} data-uid={m.uid} data-sub={sub ? '1' : undefined}
        style={sub ? { paddingLeft: 32, background: 'var(--surface-2)' } : undefined}
        onClick={e => h.current.rowClick(e, m)} onContextMenu={e => h.current.ctx(e, m)}
        onPointerDown={e => h.current.down(e, m)} onPointerMove={e => h.current.move(e)} onPointerUp={e => h.current.up(e)} onPointerCancel={e => h.current.up(e)}
        draggable={p.draggable}
        onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', String(m.uid)) } catch { /* */ } h.current.drag(m) }}>
        <span className="dm-ck" onClick={e => h.current.toggleCk(e, m)} aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5L20 6" /></svg></span>
        {p.avatars
          ? <div className="dm-rav2 av" aria-hidden="true" style={{ background: sel ? 'var(--cyan-d)' : avColor(nm) }} onClick={e => { if (p.touchUi) { e.stopPropagation(); h.current.toggleOne(m) } }}>{sel && p.touchUi ? '✓' : inits(nm)}</div>
          : <span style={{ width: 9, height: 9, borderRadius: '50%', background: m.seen ? 'var(--line-2)' : 'var(--cyan)', flex: 'none', marginTop: 12 }} />}
        <div className="dm-rmain" role="gridcell">
          <div className="dm-rtop"><span className="who">{p.recipientMode && <span className="dm-toprefix">Do: </span>}{nm}</span><span className="dt">{fmtShortDate(m.date)}</span></div>
          <div className="subj">{p.cat && <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: p.cat, marginRight: 6, verticalAlign: 'middle' }} />}{m.subject}</div>
          {(chips.length || p.chip) ? <div className="dm-rlabels">{p.chip && <span className="dm-lchip" title="Folder źródłowy" style={{ color: 'var(--tx3)', borderColor: 'var(--line-2)' }}><span className="d" style={{ background: 'var(--tx3)' }} />{p.chip}</span>}{chips.map(l => <span key={l.id} className="dm-lchip" style={{ color: l.color, borderColor: l.color }}><span className="d" style={{ background: l.color }} />{l.name}</span>)}</div> : null}
        </div>
        <div className="dm-rflags" role="gridcell">
          {p.threadCount > 1 && p.unseenCount > 0 && <span className="dm-thr un" title={'Nieprzeczytane w wątku: ' + p.unseenCount}>{p.unseenCount}</span>}
          {p.threadCount > 1 && <button type="button" className="dm-thr" tabIndex={-1} onClick={e => { e.stopPropagation(); h.current.expand(p.gkey) }} aria-expanded={p.open} title={'Wątek: ' + p.threadCount + ' wiadomości — rozwiń/zwiń'}>{p.threadCount}</button>}
          {p.pinned && <span style={{ color: 'var(--cyan-d)' }} title="Przypięta"><Ic id="ic-pin" cls="sm" /></span>}
          <button className={'dm-star' + (m.flagged ? ' on' : '')} tabIndex={-1} onClick={e => { e.stopPropagation(); h.current.star(m) }} title={m.flagged ? 'Usuń flagę' : 'Oflaguj'} aria-label={m.flagged ? 'Usuń flagę' : 'Oflaguj'} aria-pressed={m.flagged}><Ic id="ic-star" cls="sm" /></button>
          {m.hasAttachments && <span title="Załącznik"><Ic id="ic-clip" cls="sm" /></span>}
        </div>
      </div>
    </div>
  )
})

export function MessageList({ title, total, rows, loading, odswieza, activeUid, selected, onSelect, onToggleStar, onSelChange, onBulk, onRefresh, onRowCtx, onRowDrag, hasMore, onMore, loadingMore, conversation, threadGroups, viewMode, onViewMode, folderChip, focusedTabs = false, avatars = true, catOf, isPinned, labels = NO_LABELS, newestTop = true, onSwipe, emptyHint, onFilter, filterLabel, recipientMode = false, fmtKey = '' }: {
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
  newestTop?: boolean
  onSwipe?: (act: SwipeAct, m: MsgRow) => void
  emptyHint?: string
  onFilter?: (e: React.MouseEvent) => void; filterLabel?: string   // wskaźnik aktywnego filtru (np. „Nieprzeczytane”)
  recipientMode?: boolean   // Wysłane / Robocze: zamiast nadawcy pokazuj adresata
  fmtKey?: string           // zmienia się z formatem dat/godzin — wiersze w pamięci podręcznej muszą się wtedy przerysować
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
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
  const edgeScroll = useRef<number | null>(null)
  /// Znacznik końca listy. Gdy wjedzie w pole widzenia, doczytuje się kolejna
  /// partia — Operator przewija i wiadomości po prostu są, zamiast naciskać
  /// „Pokaż starsze" raz po raz przy każdej setce.
  const sentinel = useRef<HTMLDivElement>(null)
  const [tab, setTab] = useState<'pri' | 'other'>('pri')
  const [sortNewest, setSortNewest] = useState(newestTop)
  useEffect(() => setSortNewest(newestTop), [newestTop])
  /// Kolejność wierszy TAK, JAK JE WIDAĆ — po odsianiu zakładek, po sortowaniu,
  /// z przypiętymi na górze i z rozwiniętymi wątkami. Zakres z klawiszem Shift
  /// liczy się po tej tablicy, nie po surowym `rows`: inaczej zaznacza się coś
  /// innego, niż widać, a przy pustym trafieniu sięga poza tablicę.
  const visibleRows = useRef<MsgRow[]>([])
  /// Kotwica zakresu: wiersz ostatnio kliknięty (nie: ostatnio OTWARTY) wraz ze
  /// stanem zaznaczenia sprzed gestu. Dzięki temu kolejne Shift+kliknięcia
  /// poszerzają i ZWĘŻAJĄ ten sam zakres, zamiast dokładać warstwy.
  const anchor = useRef<{ uid: number; base: Set<number> } | null>(null)
  /// Wiersz z kursorem klawiatury (może nie być otwarty w panelu czytania).
  const [cursor, setCursor] = useState<number | null>(null)
  const [focused, setFocused] = useState(false)
  /// Najświeższa funkcja doczytywania. Trzymana w referencji, żeby obserwator
  /// przecięcia nie był budowany od nowa przy każdym renderze nadrzędnym —
  /// budowany od nowa zgłaszał przecięcie natychmiast i doczytywał w kółko.
  const loadMoreRef = useRef<(() => void) | undefined>(undefined)
  loadMoreRef.current = onMore
  /// Rodzaj ostatniego wskaźnika: dotyk ma własne gesty (długie przytrzymanie, przesunięcie),
  /// więc emulowane zdarzenia myszy po dotknięciu nie mogą uruchamiać gumki ani kliknięć.
  const ptype = useRef<string>('mouse')
  const touchAt = useRef(0)
  const hRef = useRef<RowH>(null as unknown as RowH)
  const touchUi = useRef(typeof window !== 'undefined' && window.matchMedia('(hover: none)').matches).current
  /// Jeden pływający pasek szybkich czynności zamiast trzech przycisków w każdym z tysięcy wierszy.
  const hovRef = useRef<HTMLDivElement>(null)
  const hovUid = useRef<number | null>(null)
  const hideHov = () => { hovUid.current = null; if (hovRef.current) hovRef.current.style.display = 'none' }
  const onOver = (e: React.MouseEvent) => {
    const bar = hovRef.current; if (!bar || ptype.current === 'touch') return
    const t = e.target as HTMLElement
    if (t.closest('.dm-hov')) return
    const row = t.closest<HTMLElement>('.dm-row')
    if (!row || row.dataset.sub === '1') { hideHov(); return }
    const uid = Number(row.dataset.uid); if (hovUid.current === uid) return
    const wrap = row.parentElement as HTMLElement
    hovUid.current = uid; bar.style.top = (wrap.offsetTop + wrap.offsetHeight - 40) + 'px'; bar.style.display = 'flex'
  }
  const hovAct = (kind: 'toggle' | 'archive' | 'delete') => {
    const m = visibleRows.current.find(r => r.uid === hovUid.current); if (!m) return
    hideHov(); onSwipe?.(kind === 'toggle' ? (m.seen ? 'unread' : 'read') : kind, m)
  }
  /// Po długim przytrzymaniu i przesunięciu przeglądarka potrafi zgłosić jeszcze „kliknięcie” — to jedno jest pomijane.
  const suppressClick = useRef(false)

  /// Przelicza położenie kursora na układ treści: początek listy plus przewinięcie.
  /// Dzięki temu jedno i drugie krańcowe położenie gumki mierzy się w tej samej
  /// skali, niezależnie od tego, ile razy lista przewinęła się w trakcie gestu.
  const toContentY = useCallback((clientY: number) => {
    const cont = scrollRef.current; if (!cont) return 0
    return clientY - cont.getBoundingClientRect().top + cont.scrollTop
  }, [])

  /// Wiersze przecięte prostokątem, oba krańce podane w układzie treści.
  const hitTest = useCallback((yTresc0: number, yTresc1: number) => {
    const cont = scrollRef.current; if (!cont) return new Set<number>()
    const topY = Math.min(yTresc0, yTresc1), bottomY = Math.max(yTresc0, yTresc1)
    const originY = cont.getBoundingClientRect().top - cont.scrollTop
    const out = new Set<number>()
    cont.querySelectorAll<HTMLElement>('[data-uid]').forEach(el => {
      const r = el.getBoundingClientRect()
      const t = r.top - originY, b = r.bottom - originY
      if (!(b < topY || t > bottomY)) out.add(Number(el.dataset.uid))
    })
    return out
  }, [])

  /// Zatrzymuje samoprzewijanie krawędzią. Wołane przy każdym końcu gestu —
  /// także przerwanym — bo pętla zostawiona po sobie przewijałaby listę bez końca.
  const stopEdgeScroll = useCallback(() => {
    if (edgeScroll.current !== null) {
      cancelAnimationFrame(edgeScroll.current)
      edgeScroll.current = null
    }
  }, [])

  function onDown(e: React.MouseEvent) {
    if (e.button !== 0 || ptype.current === 'touch') return
    const t = e.target as HTMLElement
    // Pole wyboru i gwiazdka mają własne czynności; przeciąganie zaczęte na nich
    // odbierałoby im kliknięcie.
    if (t.closest('.dm-ck') || t.closest('.dm-star') || t.closest('.dm-bulk') || t.closest('.dm-more')) return
    // Wiersz ZAZNACZONY zostaje uchwytem natywnego przeciągania (przeniesienie do
    // folderu). Wiersz niezaznaczony i puste miejsce zaczynają gumkę. Bez tego
    // rozdziału oba gesty biły się o to samo naciśnięcie i wygrywało natywne
    // przeciąganie — czyli zaznaczyć hurtem nie dawało się w ogóle.
    const rowEl = t.closest<HTMLElement>('[data-uid]')
    if (rowEl && selected.has(Number(rowEl.dataset.uid))) return
    // Prostokąt zaczęty BEZ klawisza pomocniczego zaznacza od zera — inaczej
    // cofnięcie kursora nie zdejmuje pozycji zaznaczonych przed gestem i wykaz
    // zostaje z resztkami, których Operator nie zaznaczał tym pociągnięciem.
    // Z Ctrl / Shift prostokąt DOKŁADA do tego, co już jest.
    const additive = e.ctrlKey || e.metaKey || e.shiftKey
    drag.current = { xTresc: e.clientX, yTresc: toContentY(e.clientY), moved: false, add: additive ? new Set(selected) : new Set<number>() }
  }

  /// Przelicza zaznaczenie dla bieżącego położenia kursora. Osobno od obsługi
  /// zdarzenia, bo woła to również pętla samoprzewijania — tam kursor stoi,
  /// a lista jedzie pod nim i zaznaczenie musi za tym nadążać.
  const recalc = useCallback((clientX: number, clientY: number) => {
    const d = drag.current; if (!d) return
    const cont = scrollRef.current; if (!cont) return
    const yNow = toContentY(clientY)
    const cr = cont.getBoundingClientRect()
    setRubber({
      l: Math.min(d.xTresc, clientX) - cr.left,
      t: Math.min(d.yTresc, yNow),
      w: Math.abs(clientX - d.xTresc),
      h: Math.abs(yNow - d.yTresc),
    })
    const hit = hitTest(d.yTresc, yNow)
    const merged = new Set(d.add); hit.forEach(u => merged.add(u))
    onSelChange(merged)
  }, [hitTest, onSelChange, toContentY])

  /// Samoprzewijanie przy krawędzi. Bez niego zaznaczyć dawało się najwyżej tyle
  /// wiadomości, ile mieści ekran — a hurtem zaznacza się właśnie więcej.
  const edgeScrollStep = useCallback((clientX: number, clientY: number) => {
    const cont = scrollRef.current; if (!cont) return
    const r = cont.getBoundingClientRect()
    const PAS = 48        // szerokość pasa czułego przy krawędzi
    const MAX_STEP = 24 // pikseli na klatkę przy samej krawędzi
    let step = 0
    if (clientY < r.top + PAS) step = -Math.ceil(((r.top + PAS - clientY) / PAS) * MAX_STEP)
    else if (clientY > r.bottom - PAS) step = Math.ceil(((clientY - (r.bottom - PAS)) / PAS) * MAX_STEP)
    stopEdgeScroll()
    if (step === 0) return
    const frame = () => {
      if (!drag.current) { stopEdgeScroll(); return }
      cont.scrollTop += step
      recalc(clientX, clientY)
      edgeScroll.current = requestAnimationFrame(frame)
    }
    edgeScroll.current = requestAnimationFrame(frame)
  }, [recalc, stopEdgeScroll])

  // Gest trzyma się OKNA, nie samego wykazu. Poprzednio `onMouseLeave` przerywał
  // przeciąganie, gdy tylko kursor wyszedł poza listę — a przy zaznaczaniu hurtem
  // wychodzi się poza nią zawsze, bo tam się jedzie po przewinięcie.
  useEffect(() => {
    if (!ciagnie) return
    const onMove = (e: MouseEvent) => {
      const d = drag.current; if (!d) return
      if (!d.moved && Math.abs(e.clientX - d.xTresc) + Math.abs(toContentY(e.clientY) - d.yTresc) < 6) return
      d.moved = true
      recalc(e.clientX, e.clientY)
      edgeScrollStep(e.clientX, e.clientY)
    }
    const onEnd = (e: MouseEvent) => {
      stopEdgeScroll()
      const dragged = !!drag.current?.moved
      if (dragged) setTimeout(() => setRubber(null), 0)
      drag.current = null
      setCiagnie(false)
      // Naciśnięcie bez ruchu to zwykłe kliknięcie, a zwykłe kliknięcie ZDEJMUJE
      // zaznaczenie — tak zachowuje się każdy wykaz, w którym da się zaznaczać
      // prostokątem. Bez tego zaznaczenie zostawało na ekranie i jedyną drogą
      // wyjścia był krzyżyk na pasku czynności.
      // Wyjątki: klawisz pomocniczy (Operator dobiera pozycje), pole wyboru
      // i gwiazdka (mają własne czynności), oraz pasek czynności zaznaczenia,
      // którego kliknięcie ma tego zaznaczenia dotyczyć.
      if (dragged || e.ctrlKey || e.metaKey || e.shiftKey) return
      const targetEl = e.target as HTMLElement | null
      if (targetEl?.closest('.dm-ck') || targetEl?.closest('.dm-star') || targetEl?.closest('.dm-bulk')) return
      if (selected.size > 0) onSelChange(new Set())
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onEnd)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onEnd)
      stopEdgeScroll()
    }
  }, [ciagnie, recalc, edgeScrollStep, stopEdgeScroll, toContentY, selected, onSelChange])

  // Doczytywanie samoczynne. Warunek `!loadingMore` jest konieczny, nie ozdobny:
  // bez niego obserwator wołałby `onMore` raz za razem, zanim wróci pierwsza
  // partia, i lista pobrałaby całą skrzynkę naraz.
  useEffect(() => {
    const targetEl = sentinel.current
    const rootEl = scrollRef.current
    if (!targetEl || !rootEl || !hasMore) return
    if (typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      wpisy => {
        if (!wpisy.some(w => w.isIntersecting) || loadingMore) return
        // Doczytuj sam z siebie TYLKO wtedy, gdy wykaz w ogóle się przewija.
        // Przy odsianiu (np. „tylko nieprzeczytane") widocznych wierszy bywa
        // kilka, znacznik końca nie schodzi z ekranu i partie leciałyby jedna
        // za drugą aż po całą skrzynkę. Wtedy zostaje jawny przycisk.
        if (rootEl.scrollHeight <= rootEl.clientHeight + 40) return
        loadMoreRef.current?.()
      },
      // Zapas: partia rusza, zanim Operator dojedzie na sam dół, więc
      // przewijanie nie zacina się na pustce.
      { root: rootEl, rootMargin: '400px 0px' },
    )
    observer.observe(targetEl)
    return () => observer.disconnect()
  }, [hasMore, loadingMore, rows.length])

  /// Zapamiętuje kotwicę zakresu razem ze stanem zaznaczenia sprzed gestu.
  const setAnchor = (uid: number, base: Set<number>) => { anchor.current = { uid, base: new Set(base) } }

  const toggleOne = (m: MsgRow) => {
    const s = new Set(selected); s.has(m.uid) ? s.delete(m.uid) : s.add(m.uid)
    onSelChange(s); setAnchor(m.uid, s); setCursor(m.uid)
  }
  /// Zakres od kotwicy do wiersza `m` po kolejności ekranowej.
  const selectRange = (m: MsgRow, activeAnchor: number | null) => {
    const order = visibleRows.current.map(x => x.uid)
    const i = order.indexOf(m.uid)
    if (i < 0) return                                   // wiersz spoza widoku — nic nie rób
    // Kotwicą jest ostatnie kliknięcie, a dopiero w jego braku wiadomość
    // otwarta. Gdy kotwica wypadła z wykazu (wyszukanie, odsianie, inny
    // folder) — przyjmij bieżący wiersz i zacznij zakres od nowa. Wcześniej
    // szukano po surowym `rows` i przy braku trafienia sięgano po `rows[-1]`,
    // co kończyło się błędem „Cannot read properties of undefined".
    let j = anchor.current ? order.indexOf(anchor.current.uid) : (activeAnchor != null ? order.indexOf(activeAnchor) : -1)
    if (j < 0) { j = i; setAnchor(m.uid, selected) }
    const base = anchor.current?.base ?? new Set<number>()
    const [a, b] = [Math.min(i, j), Math.max(i, j)]
    const s = new Set(base)
    for (let k = a; k <= b; k++) s.add(order[k])
    onSelChange(s); setCursor(m.uid)
  }

  function rowClick(e: React.MouseEvent, m: MsgRow) {
    if (suppressClick.current) { suppressClick.current = false; return }
    if (drag.current?.moved || ciagnie) return
    if (ptype.current === 'touch' && Date.now() - touchAt.current < 1500 && selected.size > 0) { toggleOne(m); return }   // w trybie zaznaczania dotyk przełącza wiersz
    if (e.ctrlKey || e.metaKey) { toggleOne(m); return }
    if (e.shiftKey) { selectRange(m, activeUid); return }
    // Otwarcie wiadomości zamyka wybór hurtowy: Operator przeszedł do czytania
    // jednej rzeczy, więc zaznaczenie poprzednie przestało go dotyczyć.
    if (selected.size > 0) onSelChange(new Set())
    setAnchor(m.uid, new Set()); setCursor(m.uid)
    onSelect(m)
  }
  function toggleCk(e: React.MouseEvent, m: MsgRow) { e.stopPropagation(); toggleOne(m) }

  const selMode = selected.size > 0
  const selectAll = () => {
    const uids = visibleRows.current.map(m => m.uid)
    if (uids.length) { onSelChange(new Set(uids)); setAnchor(uids[0], new Set(uids)) }
  }

  // Klawiatura w wykazie: strzałki, Home/End, PageUp/PageDown, Shift = zakres, Spacja = przełącz,
  // Enter = otwórz, Ctrl+A = zaznacz wszystko, Esc = zdejmij zaznaczenie.
  function onKey(e: React.KeyboardEvent) {
    const order = visibleRows.current
    if (!order.length) return
    const curUid = cursor ?? activeUid
    const i = Math.max(0, order.findIndex(m => m.uid === curUid))
    const go = (n: number, extend: boolean) => {
      const t = order[Math.max(0, Math.min(order.length - 1, n))]; if (!t) return
      e.preventDefault()
      if (extend) selectRange(t, curUid)
      else { if (selected.size) onSelChange(new Set()); setAnchor(t.uid, new Set()); setCursor(t.uid); onSelect(t) }
      requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-uid="${t.uid}"]`)?.scrollIntoView({ block: 'nearest' }))
    }
    const page = Math.max(1, Math.floor((scrollRef.current?.clientHeight || 400) / 64) - 1)
    if (e.ctrlKey || e.metaKey) {
      if (e.key.toLowerCase() === 'a') { e.preventDefault(); selectAll() }
      return
    }
    if (e.altKey) return
    if (e.key === 'ArrowDown') go(curUid == null ? 0 : i + 1, e.shiftKey)
    else if (e.key === 'ArrowUp') go(curUid == null ? 0 : i - 1, e.shiftKey)
    else if (e.key === 'Home') go(0, e.shiftKey)
    else if (e.key === 'End') go(order.length - 1, e.shiftKey)
    else if (e.key === 'PageDown') go(i + page, e.shiftKey)
    else if (e.key === 'PageUp') go(i - page, e.shiftKey)
    else if (e.key === ' ' && curUid != null) { e.preventDefault(); toggleOne(order[i]) }
    else if (e.key === 'Enter' && curUid != null) { e.preventDefault(); onSelect(order[i]) }
    else if (e.key === 'Escape' && selected.size) { e.preventDefault(); onSelChange(new Set()) }
  }

  // ---- dotyk: długie przytrzymanie zaznacza, przesunięcie w bok wykonuje czynność ----
  const press = useRef<{ x: number; y: number; uid: number; t: any; swiping: boolean; fired: boolean; el: HTMLElement | null; m: MsgRow } | null>(null)
  function pdown(e: React.PointerEvent, m: MsgRow) {
    suppressClick.current = false
    ptype.current = e.pointerType
    if (e.pointerType !== 'touch') return
    touchAt.current = Date.now()
    const t = e.target as HTMLElement
    const onControl = !!(t.closest('.dm-star') || t.closest('.dm-more') || t.closest('.dm-thr'))   // przy przyciskach: bez długiego przytrzymania, ale przesunięcie działa
    const el = e.currentTarget as HTMLElement
    const st = { x: e.clientX, y: e.clientY, uid: m.uid, swiping: false, fired: false, el, m, t: null as any }
    st.t = onControl ? null : setTimeout(() => { if (press.current === st && !st.swiping) { st.fired = true; suppressClick.current = true; try { navigator.vibrate?.(12) } catch { /* brak wibracji */ } toggleOne(m) } }, LONG_PRESS_MS)
    press.current = st
  }
  function pmove(e: React.PointerEvent) {
    const st = press.current; if (!st || e.pointerType !== 'touch') return
    const dx = e.clientX - st.x, dy = e.clientY - st.y
    if (!st.swiping && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) clearTimeout(st.t)
    if (!st.swiping && Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.6 && onSwipe && !selMode) { st.swiping = true; suppressClick.current = true; try { st.el?.setPointerCapture?.(e.pointerId) } catch { /* wskaźnik już zwolniony */ } st.el?.parentElement?.classList.add('swiping') }
    if (st.swiping && st.el) {
      st.el.style.transform = `translateX(${Math.max(-160, Math.min(160, dx))}px)`; st.el.style.transition = 'none'
      st.el.parentElement?.setAttribute('data-dir', dx > 0 ? 'r' : 'l'); st.el.parentElement?.classList.toggle('armed', Math.abs(dx) >= SWIPE_AT)
    }
  }
  function pend(e: React.PointerEvent) {
    const st = press.current; if (!st) return
    clearTimeout(st.t); press.current = null
    if (st.swiping && st.el) {
      const dx = e.clientX - st.x
      st.el.style.transition = 'transform .18s'; st.el.style.transform = ''
      st.el.parentElement?.classList.remove('swiping', 'armed')
      if (Math.abs(dx) >= SWIPE_AT && e.type !== 'pointercancel') onSwipe?.(dx > 0 ? (st.m.seen ? 'unread' : 'read') : 'delete', st.m)
    }
    if (st.fired || st.swiping) touchAt.current = Date.now() + 600   // zjedz „kliknięcie” po gestach
  }

  // Przeciągnięcie listy w dół od samej góry odświeża skrzynkę (telefon).
  const [pull, setPull] = useState(0)
  const pullStart = useRef<number | null>(null)
  const onTS = (e: React.TouchEvent) => { pullStart.current = (scrollRef.current?.scrollTop ?? 1) <= 0 ? e.touches[0].clientY : null }
  const onTM = (e: React.TouchEvent) => { if (pullStart.current == null) return; const dy = e.touches[0].clientY - pullStart.current; setPull(dy > 8 ? Math.min(dy, PULL_AT * 1.6) : 0) }
  const onTE = () => { if (pull >= PULL_AT) onRefresh(); pullStart.current = null; setPull(0) }

  useEffect(() => { hideHov() }, [rows]) // eslint-disable-line react-hooks/exhaustive-deps
  hRef.current = {
    rowClick, down: pdown, move: pmove, up: pend, toggleCk, toggleOne, star: onToggleStar,
    ctx: (e, m) => { if (Date.now() - touchAt.current < 1500) { e.preventDefault(); return } onRowCtx(e, m) },
    drag: m => onRowDrag?.(m),
    expand: k => setExpanded(s => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n }),
  }
  const renderRow = (m: MsgRow, threadCount = 0, sub = false, groupKey?: string, unseenCount = 0) => {
    visibleRows.current.push(m)   // kolejność ekranowa dla zakresu z klawiszem Shift
    const gkey = groupKey ?? normSubj(m.subject)
    return <RowView key={m.uid} m={m} sub={sub} sel={selected.has(m.uid)} active={activeUid === m.uid} cur={focused && cursor === m.uid}
      threadCount={threadCount} unseenCount={unseenCount} gkey={gkey} open={expanded.has(gkey)} cat={catOf?.(m.uid)} pinned={!!isPinned?.(m.uid)} chip={folderChip?.(m) ?? null}
      recipientMode={recipientMode} avatars={avatars} labels={labels} touchUi={touchUi} fk={fmtKey} draggable={!!onRowDrag && !ciagnie && selected.has(m.uid) && !touchUi} h={hRef} />
  }

  // Treść listy budowana przed zwróceniem JSX, bo `visibleRows` (kolejność ekranowa) napełnia się przy renderze wierszy.
  visibleRows.current = []
  let lastBucket = ''
  let body: React.ReactNode = null
  if (rows.length > 0) {
    const shown = focusedTabs ? rows.filter(m => tab === 'pri' ? !isBulk(m) : isBulk(m)) : rows
    const sorted = !sortNewest ? [...shown].sort((a, b) => (a.date || '').localeCompare(b.date || '')) : shown
    if (threadGroups) {   // widok wątków (/threads): nagłówek = najnowsza wiadomość, rozwinięcie = starsze
      body = <>{threadGroups.map(g => {
        const head = g.messages[0]; if (!head) return null
        const open = expanded.has(g.id)
        return <Fragment key={g.id}>{renderRow(head, g.count, false, g.id, g.unseen)}{open && g.messages.slice(1).map(m => renderRow(m, 0, true, g.id))}</Fragment>
      })}</>
    } else if (conversation) {   // widok konwersacji: grupuj po temacie, najnowsza reprezentuje wątek
      const threads = new Map<string, MsgRow[]>()
      for (const m of sorted) { const k = normSubj(m.subject); const g = threads.get(k) || []; g.push(m); threads.set(k, g) }
      const tlist = [...threads.values()].sort((a, b) => (b[0].date || '').localeCompare(a[0].date || ''))
      body = <>{tlist.map(g => { const head = g[0]; const open = expanded.has(normSubj(head.subject)); return <Fragment key={head.uid}>{renderRow(head, g.length)}{open && g.slice(1).map(m => renderRow(m, 0, true))}</Fragment> })}</>
    } else {
      const pin = isPinned ? sorted.filter(m => isPinned(m.uid)) : []
      const rest = isPinned ? sorted.filter(m => !isPinned(m.uid)) : sorted
      body = <>
        {pin.length > 0 && <><div className="dm-dgrp" aria-hidden="true">Przypięte</div>{pin.map(m => renderRow(m))}</>}
        {rest.map(m => { const b = bucket(m.date); const grp = b !== lastBucket ? (lastBucket = b) : null; return <Fragment key={m.uid}>{grp && <div className="dm-dgrp" aria-hidden="true">{grp}</div>}{renderRow(m)}</Fragment> })}
      </>
    }
  }
  const nAll = visibleRows.current.length, nSel = selected.size
  const allSel = nAll > 0 && visibleRows.current.every(m => selected.has(m.uid))

  return (
    <>
      <div className="dm-lhead">
        <button type="button" role="checkbox" aria-checked={allSel ? true : nSel > 0 ? 'mixed' : false} className={'dm-selall' + (nSel ? ' on' : '')} title={allSel ? 'Odznacz wszystko' : 'Zaznacz wszystko (Ctrl+A)'} aria-label="Zaznacz wszystkie wiadomości"
          onClick={() => allSel ? onSelChange(new Set()) : selectAll()}>
          <span className={'box' + (allSel ? ' all' : nSel > 0 ? ' some' : '')}>{allSel ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5L20 6" /></svg> : nSel > 0 ? <i /> : null}</span>
        </button>
        <h3>{title}</h3>
        <span className="cnt" style={{ color: 'var(--tx3)', fontSize: 12, fontWeight: 700 }}>{total}</span>
        <span className="sp" />
        {onViewMode && <div className="dm-pill" role="group" aria-label="Widok listy" title="Widok listy: płasko / wątki (konwersacje)">
          <button className={viewMode !== 'threads' ? 'on' : ''} aria-pressed={viewMode !== 'threads'} onClick={() => onViewMode('flat')}>Płasko</button>
          <button className={viewMode === 'threads' ? 'on' : ''} aria-pressed={viewMode === 'threads'} onClick={() => onViewMode('threads')}>Wątki</button>
        </div>}
        {onFilter && <button className={'dm-lhi' + (filterLabel ? ' on' : '')} title={filterLabel ? 'Filtr: ' + filterLabel : 'Filtruj listę'} aria-label={filterLabel ? 'Filtr: ' + filterLabel : 'Filtruj listę'} onClick={onFilter}><Ic id="ic-filter" cls="sm" /></button>}
        <button className="dm-lhi" title="Odśwież" aria-label="Odśwież listę" onClick={onRefresh}><Ic id="ic-refresh" cls="sm" /></button>
        <button className="dm-lhi" title={'Sortowanie: ' + (sortNewest ? 'najnowsze u góry (kliknij, aby odwrócić)' : 'najstarsze u góry (kliknij, aby odwrócić)')} aria-label={'Sortowanie: ' + (sortNewest ? 'najnowsze u góry' : 'najstarsze u góry')} onClick={() => setSortNewest(x => !x)}><Ic id="ic-sort" cls={'sm' + (sortNewest ? '' : ' flip')} /></button>
      </div>
      {focusedTabs && !threadGroups && <div className="dm-lhead dm-tabsrow">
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
        <div className="dm-bulk" role="toolbar" aria-label="Czynności na zaznaczonych wiadomościach">
          <span className="n">{nSel} zazn.</span>
          {!allSel && nAll > nSel && <button className="bb all" onClick={selectAll}>Zaznacz wszystkie ({nAll})</button>}
          <span className="sp" style={{ flex: 1 }} />
          <button className="bb" onClick={() => onBulk('read')} title="Oznacz jako przeczytane" aria-label="Oznacz jako przeczytane"><Ic id="ic-mailopen" cls="sm" /> <span>Przeczyt.</span></button>
          <button className="bb" onClick={() => onBulk('unread')} title="Oznacz jako nieprzeczytane" aria-label="Oznacz jako nieprzeczytane"><Ic id="ic-mail" cls="sm" /> <span>Nieprzecz.</span></button>
          <button className="bb" onClick={() => onBulk('flag')} title="Oflaguj / usuń flagę" aria-label="Oflaguj lub usuń flagę"><Ic id="ic-flag" cls="sm" /> <span>Oflaguj</span></button>
          <button className="bb" onClick={() => onBulk('archive')} title="Archiwizuj" aria-label="Archiwizuj"><Ic id="ic-archive" cls="sm" /> <span>Archiwizuj</span></button>
          <button className="bb" onClick={() => onBulk('spam')} title="Przenieś do spamu" aria-label="Przenieś do spamu"><Ic id="ic-spam" cls="sm" /> <span>Spam</span></button>
          <button className="bb" onClick={e => { const r = e.currentTarget.getBoundingClientRect(); onBulk('moveMenu:' + Math.round(r.left) + ':' + Math.round(r.top)) }} title="Przenieś do folderu" aria-label="Przenieś do folderu"><Ic id="ic-move" cls="sm" /> <span>Przenieś</span></button>
          <button className="bb" onClick={() => onBulk('pdf')} title="Drukuj / zapisz jako PDF" aria-label="Drukuj lub zapisz jako PDF"><Ic id="ic-pdf" cls="sm" /> <span>PDF</span></button>
          <button className="bb danger" onClick={() => onBulk('delete')} title="Usuń (do kosza)" aria-label="Usuń zaznaczone"><Ic id="ic-trash" cls="sm" /> <span>Usuń</span></button>
          <button className="bb" onClick={() => onSelChange(new Set())} title="Zdejmij zaznaczenie (Esc)" aria-label="Zdejmij zaznaczenie"><Ic id="ic-x" cls="sm" /></button>
        </div>
      )}
      <div
        ref={scrollRef}
        className={'dm-scroll' + (selMode ? ' selmode' : '') + (ciagnie ? ' ciagnie' : '')}
        onMouseDown={e => { onDown(e); if (drag.current) setCiagnie(true) }} onMouseOver={onOver} onMouseLeave={hideHov}
        onTouchStart={onTS} onTouchMove={onTM} onTouchEnd={onTE} onTouchCancel={onTE}
      >
        {pull > 0 && <div className={'dm-pull' + (pull >= PULL_AT ? ' ready' : '')} style={{ height: Math.min(pull, PULL_AT) * 0.6 }} aria-hidden="true"><Ic id="ic-refresh" cls="sm" /></div>}
        {loading && rows.length === 0 && <div className="dm-lempty" role="status">Wczytywanie…</div>}
        {!loading && rows.length === 0 && <div className="dm-lempty">{emptyHint || 'Brak wiadomości.'}</div>}
        {rows.length > 0 && (
          <div ref={listRef} role="grid" aria-multiselectable="true" aria-label={title} tabIndex={0} className="dm-listbox"
            onKeyDown={onKey} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}>
            {body}
          </div>
        )}
        {rows.length > 0 && hasMore && <div ref={sentinel} style={{ padding: '10px 14px 16px', textAlign: 'center' }}>
          {/* Przycisk zostaje jako droga jawna — dla klawiatury i na wypadek, gdyby
              przeglądarka nie znała obserwatora przecięcia. Przy zwykłym przewijaniu
              nikt go nie naciska: partia doczytuje się sama, zanim dojedzie na dół. */}
          <button className="bb dm-more" onClick={onMore} disabled={loadingMore} style={{ width: '100%', justifyContent: 'center' }}>{loadingMore ? 'Wczytywanie…' : 'Pokaż starsze'}</button>
        </div>}
        {onSwipe && !touchUi && <div ref={hovRef} className="dm-hov" role="group" aria-label="Szybkie czynności" style={{ display: 'none' }}>
          <button type="button" tabIndex={-1} title="Przeczytana / nieprzeczytana" aria-label="Zmień stan przeczytania" onClick={() => hovAct('toggle')}><Ic id="ic-mailopen" cls="sm" /></button>
          <button type="button" tabIndex={-1} title="Archiwizuj" aria-label="Archiwizuj" onClick={() => hovAct('archive')}><Ic id="ic-archive" cls="sm" /></button>
          <button type="button" tabIndex={-1} className="danger" title="Usuń" aria-label="Usuń" onClick={() => hovAct('delete')}><Ic id="ic-trash" cls="sm" /></button>
        </div>}
        {rubber && <div className="dm-rubber" style={{ left: rubber.l, top: rubber.t, width: rubber.w, height: rubber.h }} />}
      </div>
    </>
  )
}
