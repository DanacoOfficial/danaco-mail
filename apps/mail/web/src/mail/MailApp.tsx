// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import type React from 'react'
import { lazy, Suspense, useState, useEffect, useCallback, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { User, Account, Folder, MsgRow, MsgFull, ThreadRow } from '../types'
import { api } from '../api'
import '../dm-shell.css'
import '../dm-ui.css'
import { IconDefs, Ic } from './icons'
import { FolderPane } from './FolderPane'
import { MessageList, type SwipeAct } from './MessageList'
import { ReadingPane } from './ReadingPane'
import { Compose, type ComposeInit } from './Compose'
import { AccountModal } from './AccountModal'
import { MyDay } from './MyDay'
import { ContextMenu, type Ctx } from './ContextMenu'
import { DialogHost, dialog } from './Dialog'
import { Splitter } from './Splitter'
import { useBackLayer, useMedia, useOnFocusBack } from './hooks'
import { folderLabel, buildQuote, escapeHtml, fmtFull, errText, playTone, setFmtCfg, onAccent } from './util'

// Moduły poza pocztą ładowane dopiero przy wejściu — mniejszy pakiet startowy. Po wdrożeniu nowej wersji
// stare pliki znikają z serwera; wtedy karta odświeża się raz sama, zamiast zostać z pustym oknem.
const lazyChunk = <T extends React.ComponentType<any>>(load: () => Promise<{ default: T }>) => lazy(() => load().catch(err => {
  if (!sessionStorage.getItem('danaco-chunk-reload')) { sessionStorage.setItem('danaco-chunk-reload', '1'); location.reload(); return new Promise<never>(() => {}) }
  throw err
}))
const SettingsView = lazyChunk(() => import('./SettingsView').then(m => ({ default: m.SettingsView })))
const Calendar = lazyChunk(() => import('./modules').then(m => ({ default: m.Calendar })))
const Contacts = lazyChunk(() => import('./modules').then(m => ({ default: m.Contacts })))
const Tasks = lazyChunk(() => import('./modules').then(m => ({ default: m.Tasks })))
const Pulpit = lazyChunk(() => import('./modules').then(m => ({ default: m.Pulpit })))
const Addons = lazyChunk(() => import('./modules').then(m => ({ default: m.Addons })))
const EAdmin = lazyChunk(() => import('./EAdmin').then(m => ({ default: m.EAdmin })))
const ServerSpace = lazyChunk(() => import('./PrzestrzenSerwerowa').then(m => ({ default: m.PrzestrzenSerwerowa })))

type Module = 'mail' | 'calendar' | 'contacts' | 'tasks' | 'pulpit' | 'serwer' | 'addons' | 'eadmin'
type Filt = 'all' | 'unread' | 'flagged' | 'attach' | 'snoozed'
type Row = MsgRow & { _acct?: string; _uid?: number; _folder?: string; _al?: string; _acol?: string }
const PALETTE = ['#1AB4EA', '#0A6486', '#E8B500', '#c0453f', '#7C4DFF', '#2E9E5B', '#E8730C', '#D6336C', '#5C6BC0']
const LS = 'danaco-mail-layout'
const DEFAULT_W = { f: 248, l: 380, m: 300 }
const NO_LABELS: { id: string; name: string; color: string }[] = []
const PAGE = 200            // serwer oddaje najwyżej 200 wiadomości na żądanie
const MOBILE_Q = '(max-width: 820px)'
const FILT_NAMES: Record<Filt, string> = { all: 'Wszystkie', unread: 'Nieprzeczytane', flagged: 'Oflagowane', attach: 'Z załącznikami', snoozed: 'Odłożone' }

const dedupe = (rows: Row[]) => { const seen = new Set<number>(); return rows.filter(m => seen.has(m.uid) ? false : (seen.add(m.uid), true)) }
/// Pobiera `count` najnowszych wiadomości folderu w porcjach po PAGE (serwer obcina większe żądania).
async function fetchMessages(id: string, folder: string, count: number, search?: string): Promise<{ total: number; messages: Row[] }> {
  const first = await api.messages(id, folder, Math.min(count, PAGE), 0, search)
  let msgs: Row[] = first.messages
  if (count > PAGE && first.total > PAGE) {
    const offs: number[] = []
    for (let o = PAGE; o < Math.min(count, first.total); o += PAGE) offs.push(o)
    const rest = await Promise.all(offs.map(o => api.messages(id, folder, Math.min(PAGE, count - o), o, search)))
    msgs = msgs.concat(...rest.map((r: any) => r.messages as Row[]))
  }
  return { total: first.total, messages: dedupe(msgs) }
}
const snoozeUntil = (label: string): string => {
  const d = new Date()
  if (label === 'Za godzinę') d.setHours(d.getHours() + 1)
  else if (label === 'Dziś wieczorem') { d.setHours(18, 0, 0, 0); if (d.getTime() < Date.now() + 36e5) d.setTime(Date.now() + 3 * 36e5) }
  else if (label === 'Jutro rano') { d.setDate(d.getDate() + 1); d.setHours(8, 0, 0, 0) }
  else { d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); d.setHours(8, 0, 0, 0) }
  return d.toISOString()
}

export default function MailApp({ user, onLogout }: { user: User; onLogout: () => void }) {
  const isMobile = useMedia(MOBILE_Q)
  // Domyślnie jasny — bez pytania systemu o preferencję (decyzja z 05.09.2026).
  const [theme, setTheme] = useState<'light' | 'dark'>(() => (localStorage.getItem('danaco-theme') as any) || 'light')
  const [module, setModule] = useState<Module>('mail')
  const [tab, setTab] = useState<'home' | 'view' | 'help'>('home')
  const [accounts, setAccounts] = useState<Account[]>([])
  const [accountId, setAccountId] = useState('')
  const [foldersByAccount, setFoldersByAccount] = useState<Record<string, Folder[]>>({})
  const [folder, setFolder] = useState('INBOX')
  const pendingFolder = useRef('')
  const [list, setList] = useState<{ total: number; messages: Row[] }>({ total: 0, messages: [] })
  const [selUid, setSelUid] = useState<number | null>(null)
  const [message, setMessage] = useState<MsgFull | null>(null)
  const [loadingList, setLoadingList] = useState(false)
  const [loadingMsg, setLoadingMsg] = useState(false)
  const [search, setSearch] = useState(''); const [searchInput, setSearchInput] = useState('')
  const [showFilters, setShowFilters] = useState(false); const [showHelp, setShowHelp] = useState(false); const [showLabels, setShowLabels] = useState(false)
  const [mSearch, setMSearch] = useState(false)                           // telefon: pasek wyszukiwania rozwinięty
  const [drawer, setDrawer] = useState(false)                             // telefon: szuflada z modułami i folderami
  const [flt2, setFlt2] = useState({ from: '', to: '', subject: '', after: '', before: '', unread: false, attach: false, flagged: false })
  const dragRef = useRef<{ rows: Row[] } | null>(null)                    // przeciągane wiadomości → folder
  const [dropPath, setDropPath] = useState('')                            // podświetlany folder-cel
  const [filt, setFilt] = useState<Filt>('all')
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [unified, setUnified] = useState(false)                          // wspólna skrzynka Odebrane (wszystkie konta)
  const [viewMode, setViewMode] = useState<'flat' | 'threads'>(() => (localStorage.getItem('danaco-mail-widok') as any) || 'flat')   // lista: płasko / wątki
  const [threadList, setThreadList] = useState<{ totalThreads: number; threads: ThreadRow[] }>({ totalThreads: 0, threads: [] })
  const [openCtx, setOpenCtx] = useState<{ acct: string; folder: string } | null>(null) // konto+folder otwartej wiadomości
  const [loadingMore, setLoadingMore] = useState(false)                  // trwa doładowywanie starszych
  const [unifiedMore, setUnifiedMore] = useState(false)                  // czy we wspólnej skrzynce są starsze
  const [compose, setCompose] = useState<ComposeInit | null>(null)
  const [showAdd, setShowAdd] = useState(false); const [showSettings, setShowSettings] = useState(false)
  const [editAccount, setEditAccount] = useState<Account | null>(null)
  const [toast, setToast] = useState<{ text: string; action?: { label: string; run: () => void } } | null>(null)
  const toastT = useRef<any>(null)
  const [ctx, setCtx] = useState<Ctx>(null)
  const [prefs, setPrefs] = useState<any>({})
  const [prefsReady, setPrefsReady] = useState(false)
  const [prefsStatus, setPrefsStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  // Panel e-Administratora — widoczny WYŁĄCZNIE dla operatorów (EADMIN_OPERATORZY);
  // bramka sprawdzana po zalogowaniu, dla pozostałych moduł całkowicie ukryty.
  const [eadminDostep, setEadminDostep] = useState(false)
  // Prefill polecenia panelu e-Admin (biblioteka kompetencji w Dodatkach, akcje pocztowe).
  const [eadminPrefill, setEadminPrefill] = useState<string | null>(null)
  // Przestrzeń serwerowa (Danaco Hotmail) — widoczna WYŁĄCZNIE dla operatorów
  // z listy HOTMAIL_OPERATORZY (bramka /api/hotmail/dostep), jak w e-Adminie.
  const [serwerDostep, setSerwerDostep] = useState(false)
  const [fpaneHide, setFpaneHide] = useState(() => localStorage.getItem('danaco-mail-foldery') === 'hide')
  const [mydayHide, setMydayHide] = useState(() => { const v = localStorage.getItem('danaco-mail-mojdzien'); return v ? v === 'hide' : typeof window !== 'undefined' && window.innerWidth < 1500 })
  const [W, setW] = useState<{ f: number; l: number; m: number }>(() => { try { return { ...DEFAULT_W, ...JSON.parse(localStorage.getItem(LS) || '') } } catch { return DEFAULT_W } })
  const [snoozeTick, setSnoozeTick] = useState(0)
  const [notifPerm, setNotifPerm] = useState<string>(() => typeof Notification === 'undefined' ? 'unsupported' : Notification.permission)
  const acct = accounts.find(a => a.id === accountId)
  const folders = foldersByAccount[accountId] || []
  const readingPane: 'right' | 'bottom' | 'off' = isMobile ? 'right' : (prefs?.mail?.readingPane || 'right')
  const reading = selUid != null

  useEffect(() => { localStorage.setItem('danaco-theme', theme); document.documentElement.setAttribute('data-theme', theme) /* motyw globalny: tokeny --dn-* na <html> */ }, [theme])
  useEffect(() => { localStorage.setItem(LS, JSON.stringify(W)) }, [W])
  useEffect(() => { localStorage.setItem('danaco-mail-widok', viewMode) }, [viewMode])
  useEffect(() => { localStorage.setItem('danaco-mail-foldery', fpaneHide ? 'hide' : 'show') }, [fpaneHide])
  useEffect(() => { localStorage.setItem('danaco-mail-mojdzien', mydayHide ? 'hide' : 'show') }, [mydayHide])
  setFmtCfg(prefs)   // przed renderem wierszy, bo formatują daty z tej konfiguracji
  useEffect(() => { if (!isMobile) setDrawer(false) }, [isMobile])
  useEffect(() => { const t = setTimeout(() => sessionStorage.removeItem('danaco-chunk-reload'), 10000); return () => clearTimeout(t) }, [])

  const flash = useCallback((m: string, action?: { label: string; run: () => void }) => { setToast({ text: m, action }); clearTimeout(toastT.current); toastT.current = setTimeout(() => setToast(null), action ? 8000 : 2800) }, [])

  // ---- ustawienia: wczytanie z ponawianiem, zapis z odroczeniem i kolejkowaniem ----
  // Zapis przed wczytaniem ustawień nadpisałby je pustym obiektem (podpisy, etykiety, reguły),
  // dlatego do czasu wczytania `savePrefs` niczego nie wysyła.
  const prefsRef = useRef<any>({}); const readyRef = useRef(false)
  useEffect(() => {
    let alive = true, tries = 0
    const load = () => api.prefs().then(p => { if (!alive) return; prefsRef.current = p || {}; readyRef.current = true; setPrefs(p || {}); setPrefsReady(true) })
      .catch(() => { if (!alive) return; if (++tries === 3) flash('Nie udało się wczytać ustawień — ponawiam próbę.'); setTimeout(() => { if (alive) load() }, Math.min(2000 * tries, 10000)) })
    load()
    return () => { alive = false }
  }, [flash])
  const saveTimer = useRef<any>(null); const saving = useRef(false); const dirty = useRef(false)
  const flushPrefs = useCallback(async () => {
    if (saving.current) { dirty.current = true; return }
    saving.current = true; setPrefsStatus('saving')
    try { do { dirty.current = false; await api.savePrefs(prefsRef.current) } while (dirty.current); setPrefsStatus('saved') }
    catch (e: any) { setPrefsStatus('error'); flash('Nie udało się zapisać ustawień na serwerze: ' + errText(e)) }
    finally { saving.current = false }
  }, [flash])
  const savePrefs = useCallback((next: any) => {
    if (!readyRef.current) { flash('Ustawienia jeszcze się wczytują — spróbuj za chwilę.'); return }
    prefsRef.current = next; setPrefs(next); setPrefsStatus('saving')   // do czasu zapisu wskaźnik nie może pokazywać „Zapisano”
    clearTimeout(saveTimer.current); saveTimer.current = setTimeout(flushPrefs, 350)
  }, [flash, flushPrefs])
  useEffect(() => {
    const h = () => { if (document.visibilityState === 'hidden' && saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null; flushPrefs() } }
    // Odświeżenie lub zamknięcie karty w ciągu 350 ms od zmiany: zapis czeka w liczniku, więc wysyłamy go przy opuszczaniu strony.
    const leave = () => { if (saveTimer.current && readyRef.current) { clearTimeout(saveTimer.current); saveTimer.current = null; api.savePrefsOnExit(prefsRef.current) } }
    document.addEventListener('visibilitychange', h); window.addEventListener('pagehide', leave)
    return () => { document.removeEventListener('visibilitychange', h); window.removeEventListener('pagehide', leave) }
  }, [flushPrefs])

  useEffect(() => { api.eadminDostep().then(r => setEadminDostep(r?.dostep === true)).catch(() => setEadminDostep(false)) }, [user.email])
  useEffect(() => { api.hotmailDostep().then(r => setSerwerDostep(r?.dostep === true)).catch(() => setSerwerDostep(false)) }, [user.email])
  useEffect(() => { if (prefs?.accent) document.querySelectorAll<HTMLElement>('.dm').forEach(el => { el.style.setProperty('--cyan', prefs.accent); el.style.setProperty('--on-accent', onAccent(prefs.accent)) }) }, [prefs])
  // Ustawienia ogólne działające po wczytaniu: domyślny widok wątków, moduł startowy, konto domyślne.
  const started = useRef(false)
  useEffect(() => {
    if (!prefsReady || started.current) return
    started.current = true
    if (typeof prefs?.mail?.conversation === 'boolean') setViewMode(prefs.mail.conversation ? 'threads' : 'flat')
    const sm = prefs?.start?.module
    if (sm === 'pulpit' || sm === 'calendar') setModule(m => (m === 'mail' ? sm : m))
  }, [prefsReady, prefs])
  // Zmiana widoku płasko/wątki zapisuje się też w ustawieniach, żeby była taka sama na każdym urządzeniu.
  const changeViewMode = (v: 'flat' | 'threads') => { setViewMode(v); if (readyRef.current && prefsRef.current?.mail?.conversation !== (v === 'threads')) savePrefs({ ...prefsRef.current, mail: { ...(prefsRef.current.mail || {}), conversation: v === 'threads' } }) }

  const labelOf = useCallback((a: Account) => (prefs?.acctNames?.[a.id]) || a.label || a.email, [prefs?.acctNames])
  // Etykiety (IMAP keywords) — trwałe po stronie serwera, widoczne w innych klientach.
  const LABELS: { id: string; name: string; color: string }[] = prefs?.labels || NO_LABELS
  const KW = (id: string) => 'Danaco_' + id
  const loadFoldersFor = useCallback((id: string) => { if (id) api.folders(id).then(r => setFoldersByAccount(m => ({ ...m, [id]: r.folders }))).catch(() => {}) }, [])
  const labelToggle = useCallback((m: any, lab: { id: string; name: string; color: string }) => {
    const accId = m._acct || accountId, fld = m._folder || (m._acct ? 'INBOX' : folder), realUid = m._uid ?? m.uid
    const kw = KW(lab.id), has = (m.flags || []).includes(kw)
    api.flag(accId, { folder: fld, uid: realUid, flag: kw, value: !has })
      .then(() => {
        setList(l => ({ ...l, messages: l.messages.map((x: any) => x.uid === m.uid ? { ...x, flags: has ? (x.flags || []).filter((f: string) => f !== kw) : [...(x.flags || []), kw] } : x) }))
        setMessage(mm => (mm && selUid === m.uid) ? { ...mm, flags: has ? mm.flags.filter((f: string) => f !== kw) : [...mm.flags, kw] } : mm)
        loadFoldersFor(accId)
        flash(has ? 'Usunięto etykietę „' + lab.name + '"' : 'Etykieta „' + lab.name + '"')
      })
      .catch(() => flash('Nie udało się zmienić etykiety'))
  }, [accountId, folder, selUid, flash, loadFoldersFor])
  const harvestContacts = useCallback((emails: string[]) => {
    const cur: string[] = prefsRef.current?.contacts || []
    const set = new Set(cur.map(x => x.toLowerCase()))
    const add = emails.map(e => e.trim()).filter(e => e && /@/.test(e) && !set.has(e.toLowerCase()))
    if (add.length) savePrefs({ ...prefsRef.current, contacts: [...cur, ...add].slice(-500) })
  }, [savePrefs])

  const refreshFolders = useCallback(() => { loadFoldersFor(accountId) }, [accountId, loadFoldersFor])
  const loadAccounts = useCallback(async () => {
    const r = await api.accounts(); setAccounts(r.accounts)
    if (r.accounts.length === 0) { setShowAdd(true); setAccountId('') }
    else if (!r.accounts.find((a: Account) => a.id === accountId)) setAccountId((r.accounts.find((a: Account) => a.id === prefsRef.current?.defaultAccount) || r.accounts[0]).id)
    return r.accounts as Account[]
  }, [accountId])
  useEffect(() => { loadAccounts() }, []) // eslint-disable-line
  // Konto domyślne z ustawień, o ile użytkownik jeszcze samodzielnie nie wybrał innego.
  const picked = useRef(false)
  useEffect(() => {
    const d = prefs?.defaultAccount
    if (prefsReady && d && !picked.current && accounts.some(a => a.id === d) && d !== accountId) setAccountId(d)
  }, [prefsReady]) // eslint-disable-line

  useEffect(() => {
    if (!accountId) return
    setMessage(null); setSelUid(null); setSelected(new Set())
    setFolder(pendingFolder.current || 'INBOX'); pendingFolder.current = ''
    loadFoldersFor(accountId)
  }, [accountId, loadFoldersFor])
  // Załaduj drzewa folderów WSZYSTKICH kont, aby pasek boczny mógł je rozwinąć jednocześnie.
  const acctIds = accounts.map(a => a.id).join(',')
  useEffect(() => { accounts.forEach(a => loadFoldersFor(a.id)) }, [acctIds, loadFoldersFor]) // eslint-disable-line

  // Wybór folderu z paska bocznego — także z konta nieaktywnego (przełącza konto + folder).
  const selectFolder = useCallback((accId: string, path: string) => {
    setUnified(false); setSelUid(null); setMessage(null); setOpenCtx(null); setSearch(''); setSearchInput(''); setFilt('all')
    if (accId !== accountId) { picked.current = true; pendingFolder.current = path; setAccountId(accId) }
    else setFolder(path)
    setDrawer(false)
  }, [accountId])
  // Wspólna skrzynka Odebrane — scalony widok wszystkich kont.
  const enterUnified = useCallback(() => { setUnified(true); setSelUid(null); setMessage(null); setOpenCtx(null); setSelected(new Set()); setSearch(''); setSearchInput(''); setDrawer(false) }, [])

  // Ile wiadomości wisi już na ekranie — do cichego odświeżania. Referencja, a nie
  // zależność, żeby nie przebudowywać `loadList` po każdej zmianie wykazu.
  const listRef = useRef(list); listRef.current = list
  const threadRef = useRef(threadList); threadRef.current = threadList
  const [odswieza, setOdswieza] = useState(false)
  const loadSeq = useRef(0)
  // Wyszukiwanie w obrębie bieżącego folderu (ustawienie) idzie zwykłą listą z parametrem `search`.
  const folderScope = prefs?.search?.scope === 'folder' && !unified
  const globalSearch = !!search && !folderScope
  /// `cicho` = odświeżenie TEGO SAMEGO widoku (zegar synchronizacji, „Odśwież",
  /// „Synchronizuj"). Wtedy wykaz zostaje na ekranie, zaznaczenie zostaje, a
  /// pobiera się tyle wiadomości, ile już wczytano — inaczej doczytane partie
  /// przepadały, wiersze odmontowywały się i przewinięcie skakało na sam
  /// początek (zmierzone: 900 px → 0) co pięć minut.
  const loadList = useCallback(async (cicho = false) => {
    const seq = ++loadSeq.current
    const live = () => seq === loadSeq.current            // odpowiedź spóźniona względem nowszego żądania jest porzucana
    const startLoad = () => { if (cicho) setOdswieza(true); else { setLoadingList(true); setSelected(new Set()); setList({ total: 0, messages: [] }) } }
    const endLoad = () => { if (live()) { setLoadingList(false); setOdswieza(false) } }
    const pageCount = cicho ? Math.min(Math.max(150, listRef.current.messages.length), 600) : 150
    // Wyszukiwanie — endpoint /search: wszystkie foldery konta, operatory parsuje backend.
    // Wiersz niesie folder źródłowy (_folder); UID syntetyczny (unikalny między folderami/kontami).
    if (globalSearch) {
      const many = unified || (prefs?.search?.scope === 'all' && accounts.length > 1)
      const targets = many ? accounts : accounts.filter(a => a.id === accountId)
      if (!targets.length) return
      startLoad()
      try {
        const per = await Promise.all(targets.map((a, ai) => api.searchAll(a.id, search, 100)
          .then(r => ({ rows: r.messages.map((m: any, i: number) => ({ ...m, _acct: a.id, _uid: m.uid, _folder: m.folder, _al: labelOf(a), _acol: a.color || '#0A6486', uid: (ai + 1) * 100000000 + i })), total: r.total }))
          .catch(() => ({ rows: [] as any[], total: 0 }))))
        if (!live()) return
        const all = per.flatMap(p => p.rows).sort((x: any, y: any) => (y.date || '').localeCompare(x.date || ''))
        setList({ total: per.reduce((s, p) => s + p.total, 0), messages: all as any })
      } finally { endLoad() }
      return
    }
    if (unified) {                                     // wspólna skrzynka: scal INBOX ze wszystkich kont
      startLoad()
      try {
        const per = await Promise.all(accounts.map((a, ai) => fetchMessages(a.id, 'INBOX', pageCount, search || undefined)
          .then(r => ({ rows: r.messages.map((m: any) => ({ ...m, _acct: a.id, _uid: m.uid, _al: labelOf(a), _acol: a.color || '#0A6486', uid: ai * 100000000 + m.uid })), total: r.total }))
          .catch(() => ({ rows: [] as any[], total: 0 }))))
        if (!live()) return
        const all = per.flatMap(p => p.rows).sort((x: any, y: any) => (y.date || '').localeCompare(x.date || ''))
        setUnifiedMore(per.some(p => p.total > p.rows.length))
        setList({ total: per.reduce((s, p) => s + p.total, 0), messages: all as any })
      } finally { endLoad() }
      return
    }
    if (!accountId) return
    // Widok wątków — endpoint /threads (grupowanie po Message-ID / References po stronie serwera)
    if (viewMode === 'threads' && !search) {
      startLoad()
      try {
        const threadCount = cicho ? Math.min(Math.max(50, threadRef.current.threads.length), 300) : 50
        const r = await api.threads(accountId, folder, threadCount, 0)
        if (!live()) return
        setThreadList({ totalThreads: r.totalThreads, threads: r.threads })
        setList({ total: r.totalMessages, messages: r.threads.flatMap((t: ThreadRow) => t.messages) })
      } catch (e: any) { if (live()) { flash('Błąd wątków: ' + errText(e)); setThreadList({ totalThreads: 0, threads: [] }); setList({ total: 0, messages: [] }) } }
      finally { endLoad() }
      return
    }
    startLoad()
    try { const r = await fetchMessages(accountId, folder, pageCount, search || undefined); if (live()) setList({ total: r.total, messages: r.messages }) }
    catch (e: any) { if (live()) { flash('Błąd listy: ' + errText(e)); setList({ total: 0, messages: [] }) } }
    finally { endLoad() }
  }, [unified, accounts, accountId, folder, search, viewMode, flash, labelOf, prefs?.search?.scope]) // eslint-disable-line
  useEffect(() => { loadList() }, [loadList])
  const threadsActive = viewMode === 'threads' && !unified && !search   // wątki działają w widoku folderu
  const hasMore = unified ? unifiedMore : globalSearch ? false : threadsActive ? (threadList.threads.length < threadList.totalThreads) : (list.messages.length < list.total)
  // Doładuj starsze wiadomości (bez czyszczenia listy) — paginacja przez offset.
  async function loadMore() {
    if (loadingMore) return
    setLoadingMore(true)
    try {
      if (unified) {
        const cnt = new Map<string, number>()
        for (const m of list.messages as any[]) cnt.set(m._acct, (cnt.get(m._acct) || 0) + 1)
        const per = await Promise.all(accounts.map((a, ai) => api.messages(a.id, 'INBOX', 150, cnt.get(a.id) || 0, search || undefined)
          .then(r => ({ rows: r.messages.map((m: any) => ({ ...m, _acct: a.id, _uid: m.uid, _al: labelOf(a), _acol: a.color || '#0A6486', uid: ai * 100000000 + m.uid })), total: r.total, had: cnt.get(a.id) || 0 }))
          .catch(() => ({ rows: [] as any[], total: 0, had: 0 }))))
        setUnifiedMore(per.some(p => p.had + p.rows.length < p.total))
        setList(l => ({ total: l.total, messages: dedupe([...l.messages, ...per.flatMap(p => p.rows)].sort((x: any, y: any) => (y.date || '').localeCompare(x.date || ''))) as any }))
      } else if (threadsActive) {                      // doładuj starsze wątki (paginacja po wątkach)
        const r = await api.threads(accountId, folder, 50, threadList.threads.length)
        setThreadList(t => ({ totalThreads: r.totalThreads, threads: [...t.threads, ...r.threads.filter((g: ThreadRow) => !t.threads.some(x => x.id === g.id))] }))
        setList(l => ({ total: r.totalMessages, messages: dedupe([...l.messages, ...r.threads.flatMap((t: ThreadRow) => t.messages)]) }))
      } else {
        const r = await api.messages(accountId, folder, 150, list.messages.length, search || undefined)
        setList(l => ({ total: r.total, messages: dedupe([...l.messages, ...r.messages]) }))
      }
    } catch (e: any) { flash('Błąd: ' + errText(e)) }
    finally { setLoadingMore(false) }
  }
  // Auto-odświeżanie poczty wg ustawienia sync.interval (bez klikania „Odśwież").
  const tickRef = useRef<() => void>(() => {})
  // Odświeżanie w tle NIE gasi wykazu: `loadList(true)` zostawia wiersze i
  // przewinięcie tam, gdzie były, zaznaczenie też.
  tickRef.current = () => { loadList(true); accounts.forEach(a => loadFoldersFor(a.id)) }
  useEffect(() => {
    const iv = String(prefs?.sync?.interval ?? '5')
    if (iv === 'manual') return
    const ms = (parseInt(iv, 10) || 5) * 60000
    const t = setInterval(() => tickRef.current(), ms)
    return () => clearInterval(t)
  }, [prefs?.sync?.interval])
  // Powrót do karty albo do sieci — jedno odświeżenie, jeśli minęła ponad minuta od poprzedniego.
  useOnFocusBack(() => { if (prefsRef.current?.sync?.interval !== 'manual') tickRef.current() })
  useEffect(() => { const t = setInterval(() => setSnoozeTick(x => x + 1), 30000); return () => clearInterval(t) }, [])

  const openSeq = useRef(0)
  async function openMsg(m: any) {
    const accId = m._acct || accountId
    const fld = m._folder || (m._acct ? 'INBOX' : folder)
    const realUid = m._uid ?? m.uid
    const seq = ++openSeq.current
    setSelUid(m.uid); setLoadingMsg(true); setOpenCtx({ acct: accId, folder: fld })
    try {
      const full = await api.message(accId, fld, realUid, true)
      if (seq !== openSeq.current) return                  // w międzyczasie otwarto inną wiadomość
      setMessage(full)
      if (!m.seen) { patchLocal(new Set([m.uid]), { seen: true }); loadFoldersFor(accId) }
    } catch (e: any) { if (seq === openSeq.current) { flash('Nie udało się otworzyć: ' + errText(e)); setMessage(null); setSelUid(null) } }
    finally { if (seq === openSeq.current) setLoadingMsg(false) }
  }
  async function toggleStar(m: any) {
    const v = !m.flagged
    const accId = m._acct || accountId, fld = m._folder || (m._acct ? 'INBOX' : folder), realUid = m._uid ?? m.uid
    patchLocal(new Set([m.uid]), { flagged: v })
    try { await api.flag(accId, { folder: fld, uid: realUid, flag: '\\Flagged', value: v }) } catch { patchLocal(new Set([m.uid]), { flagged: !v }); flash('Nie udało się zmienić flagi') }
  }
  const useFolder = (use: string, accId = accountId) => (foldersByAccount[accId] || []).find(f => f.specialUse === use)?.path

  function openCompose(mode: 'new' | 'reply' | 'replyAll' | 'forward') {
    if (mode === 'new' || !message) { setCompose({ fromId: accountId || undefined }); return }
    const from = message.from?.[0]?.address || ''
    const base = message.subject.replace(/^(Re|Odp|Fwd|PD|FW):\s*/i, '')
    const refs = [...(message.references || []), ...(message.messageId ? [message.messageId] : [])]
    const fromId = openCtx?.acct || accountId   // odpowiadaj z konta, na które przyszła wiadomość
    const q = prefs?.compose?.quote === false ? '' : buildQuote(message)   // cytuj oryginał (wg ustawienia)
    if (mode === 'reply') setCompose({ fromId, to: from, subject: 'Re: ' + base, html: q, inReplyTo: message.messageId || undefined, references: refs })
    else if (mode === 'replyAll') {
      const macc = accounts.find(x => x.id === fromId)
      const others = [...message.to, ...message.cc].map(a => a.address).filter(a => a && a !== macc?.email && a !== from)
      const to = [from, ...others].filter((v, i, s) => s.indexOf(v) === i).join(', ')
      setCompose({ fromId, to, subject: 'Re: ' + base, html: q, inReplyTo: message.messageId || undefined, references: refs })
    } else setCompose({ fromId, subject: 'Fwd: ' + base, html: q })
  }

  function printMessage(msg: MsgFull | null = message) {
    if (!msg) return
    const from = msg.from?.[0]
    const body = msg.html || `<pre style="white-space:pre-wrap;font-family:inherit">${escapeHtml(msg.text || '')}</pre>`
    const ifr = document.createElement('iframe')
    ifr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
    document.body.appendChild(ifr)
    const doc = ifr.contentWindow!.document
    doc.open()
    doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(msg.subject || '')}</title><style>body{font-family:'Segoe UI',Arial,sans-serif;margin:20px;color:#111;font-size:13px;line-height:1.55}img{max-width:100%}.dh{border-bottom:2px solid #333;padding-bottom:10px;margin-bottom:16px}.dh b{font-size:17px}.dh span{color:#555}</style></head><body><div class="dh"><b>${escapeHtml(msg.subject || '(bez tematu)')}</b><br><span>Od: ${escapeHtml(from?.name || from?.address || '')} &lt;${escapeHtml(from?.address || '')}&gt;<br>Do: ${escapeHtml(msg.to.map(t => t.address).join(', '))}<br>${escapeHtml(fmtFull(msg.date))}</span></div>${body}</body></html>`)
    doc.close()
    setTimeout(() => { try { ifr.contentWindow!.focus(); ifr.contentWindow!.print() } catch { /* */ } setTimeout(() => ifr.remove(), 1500) }, 400)
  }
  // Wstaw gotowe polecenie do pola panelu e-Admin i przełącz na moduł (operator wysyła sam).
  const runInEAdmin = useCallback((polecenie: string) => { setEadminPrefill(polecenie); setModule('eadmin') }, [])

  // Akcje pocztowe e-Administratora (filar F4): kontekst otwartej wiadomości + polecenie
  // → POST /api/eadmin/polecenie; wynik spływa strumieniem w panelu e-Admin (przełączamy widok).
  const EA_COMMANDS: Record<string, string> = {
    'ea-stresc': 'Streść poniższą wiadomość e-mail po polsku: 3–5 punktów, wnioski i zalecane działania.',
    'ea-tlumacz': 'Przetłumacz poniższą wiadomość e-mail na język polski (a jeśli jest po polsku — na angielski), zachowując ton i strukturę.',
    'ea-odpowiedz': 'Zredaguj uprzejmą, rzeczową odpowiedź po polsku na poniższą wiadomość e-mail — podaj gotowy tekst do wysłania.',
    'ea-segreguj': 'Zaproponuj segregację poniższej wiadomości e-mail: kategoria, priorytet, sugerowany folder i ewentualna reguła automatyczna.',
  }
  async function eadminMailAction(act: string) {
    if (!message) { flash('Najpierw wybierz wiadomość'); return }
    const from = message.from?.[0]
    const mailText = (message.text || (message.html || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 6000)
    const mailContext = `Wiadomość e-mail:\nOd: ${from?.name || ''} <${from?.address || ''}>\nData: ${message.date}\nTemat: ${message.subject}\nTreść:\n${mailText}`
    try {
      await api.eadminPolecenie(EA_COMMANDS[act] + '\n\n' + mailContext)
      setModule('eadmin')
      flash('Polecenie wysłane do e-Administratora — wynik spływa w panelu e-Admin.')
    } catch (e: any) { flash('e-Admin: nie wysłano — ' + errText(e)) }
  }

  // ---- stan lokalny: ten sam skutek na liście płaskiej i na drzewie wątków ----
  /// Widok „Wątki” rysuje wiersze z `threadList`, nie z `list` — bez nanoszenia zmian na oba
  /// usunięte hurtem wiadomości zostawały na ekranie aż do ręcznego odświeżenia.
  function patchLocal(uids: Set<number>, patch: { seen?: boolean; flagged?: boolean } | 'remove') {
    const apply = (m: any) => patch === 'remove' ? m : { ...m, ...patch }
    setList(l => patch === 'remove'
      ? { total: Math.max(0, l.total - [...uids].filter(u => l.messages.some(x => x.uid === u)).length), messages: l.messages.filter(x => !uids.has(x.uid)) }
      : { ...l, messages: l.messages.map(x => uids.has(x.uid) ? apply(x) : x) })
    setThreadList(t => {
      if (!t.threads.length) return t
      const groups = t.threads.map(g => {
        const msgs = patch === 'remove' ? g.messages.filter((m: any) => !uids.has(m.uid)) : g.messages.map((m: any) => uids.has(m.uid) ? apply(m) : m)
        return { ...g, messages: msgs, count: Math.max(0, (g.count ?? g.messages.length) - (g.messages.length - msgs.length)), unseen: msgs.filter((m: any) => !m.seen).length }
      }).filter(g => g.messages.length > 0)
      return { totalThreads: Math.max(0, t.totalThreads - (t.threads.length - groups.length)), threads: groups }
    })
  }
  const closeOpen = () => { openSeq.current++; setLoadingMsg(false); setMessage(null); setSelUid(null); setOpenCtx(null) }

  /// Czynność hurtowa na wskazanych wierszach (zaznaczenie, pojedynczy wiersz z menu, gest, przeciągnięcie).
  /// Wiersze grupuje po koncie i folderze źródłowym — wyniki wyszukiwania i wspólnej skrzynki pochodzą z wielu.
  async function runBulk(act: string, rows: Row[], dest?: string) {
    if (!rows.length) return
    if (act === 'pdf') {
      if (rows.length !== 1) { flash('Aby wydrukować, zaznacz jedną wiadomość.'); return }
      const m = rows[0]
      try { printMessage(await api.message(m._acct || accountId, m._folder || (m._acct ? 'INBOX' : folder), m._uid ?? m.uid, false)) } catch (e: any) { flash('Nie udało się wydrukować: ' + errText(e)) }
      return
    }
    const groups = new Map<string, { aid: string; fld: string; uids: number[]; rows: Row[] }>()
    for (const m of rows) {
      const aid = m._acct || accountId, fld = m._folder || (m._acct ? 'INBOX' : folder)
      const k = aid + '|' + fld; const g = groups.get(k) || { aid, fld, uids: [], rows: [] }
      g.uids.push(m._uid ?? m.uid); g.rows.push(m); groups.set(k, g)
    }
    const inTrash = [...groups.values()].some(g => (foldersByAccount[g.aid] || []).find(f => f.path === g.fld)?.specialUse === '\\Trash')
    if (act === 'delete') {
      // Usuwanie hurtem bywa uruchamiane po zaznaczeniu, którego nie chciano, a w Koszu jest nieodwracalne.
      if (inTrash && !(await dialog.confirm(rows.length > 1 ? `Usunąć trwale ${rows.length} wiadomości? Tej operacji nie można cofnąć.` : 'Usunąć trwale tę wiadomość? Tej operacji nie można cofnąć.', { ok: 'Usuń trwale', danger: true }))) return
      if (!inTrash && rows.length > 1 && !(await dialog.confirm(`Przenieść ${rows.length} wiadomości do kosza?`, { ok: 'Przenieś do kosza', danger: true }))) return
    }
    const flagValue = act === 'flag' ? !rows.every(r => r.flagged) : true
    const done = new Set<number>(); let skipped = 0
    const undo: { aid: string; from: string; to: string; uids: number[] }[] = []
    const keepUndo = (r: any, aid: string, from: string, to: string) => { const u = Object.values(r?.uidMap || {}).map(Number).filter(Boolean); if (from && u.length) undo.push({ aid, from, to, uids: u }) }
    try {
      for (const g of groups.values()) {
        const to = act === 'spam' ? useFolder('\\Junk', g.aid) : act === 'archive' ? useFolder('\\Archive', g.aid) : act === 'moveTo' ? dest : undefined
        if ((act === 'spam' || act === 'archive' || act === 'moveTo') && (!to || to === g.fld)) { skipped += g.rows.length; continue }
        if (act === 'moveTo' && g.aid !== accountId) { skipped += g.rows.length; continue }
        if (act === 'read' || act === 'unread') await api.bulkFlag(g.aid, { folder: g.fld, uids: g.uids, flag: '\\Seen', value: act === 'read' })
        else if (act === 'flag') await api.bulkFlag(g.aid, { folder: g.fld, uids: g.uids, flag: '\\Flagged', value: flagValue })
        else if (act === 'delete') { const r = await api.bulkDelete(g.aid, { folder: g.fld, uids: g.uids }); keepUndo(r, g.aid, r?.to || '', g.fld) }
        else { const r = await api.bulkMove(g.aid, { folder: g.fld, uids: g.uids, dest: to! }); keepUndo(r, g.aid, to!, g.fld) }
        g.rows.forEach(r => done.add(r.uid))
      }
    } catch (e: any) { flash('Błąd: ' + errText(e)) }
    if (done.size) {
      const removes = act === 'delete' || act === 'spam' || act === 'archive' || act === 'moveTo'
      patchLocal(done, removes ? 'remove' : act === 'flag' ? { flagged: flagValue } : { seen: act === 'read' })
      if (removes) { setSelected(s => new Set([...s].filter(u => !done.has(u)))); if (selUid != null && done.has(selUid)) closeOpen() }
      else if (act === 'read' || act === 'unread') { if (act === 'unread' && selUid != null && done.has(selUid)) closeOpen() }
      accounts.forEach(a => loadFoldersFor(a.id))
      const n = done.size
      const msg = act === 'delete' ? (n === 1 ? 'Przeniesiono do kosza' : `Usunięto ${n}`) : act === 'archive' ? (n === 1 ? 'Zarchiwizowano' : `Zarchiwizowano ${n}`) : act === 'spam' ? 'Przeniesiono do spamu' : act === 'moveTo' ? (n === 1 ? 'Przeniesiono' : `Przeniesiono ${n}`) : act === 'flag' ? (flagValue ? 'Oflagowano' : 'Usunięto flagę') : act === 'read' ? 'Oznaczono jako przeczytane' : 'Oznaczono jako nieprzeczytane'
      flash(msg, undo.length ? { label: 'Cofnij', run: () => undoMoves(undo) } : undefined)
    }
    if (skipped) flash(act === 'moveTo' ? 'Pominięto wiadomości z innych kont' : act === 'archive' ? 'Pominięto wiadomości bez folderu Archiwum lub już w nim' : 'Pominięto wiadomości bez folderu docelowego lub już w nim')
  }
  /// Cofnięcie przeniesienia: wiadomości wracają z folderu docelowego (nowe UID z mapy serwera) do folderu źródłowego.
  async function undoMoves(list: { aid: string; from: string; to: string; uids: number[] }[]) {
    try { for (const u of list) await api.bulkMove(u.aid, { folder: u.from, uids: u.uids, dest: u.to }); flash('Przywrócono wiadomości'); loadList(true); accounts.forEach(a => loadFoldersFor(a.id)) }
    catch (e: any) { flash('Nie udało się cofnąć: ' + errText(e)) }
  }
  const selectedRows = () => (list.messages as Row[]).filter(m => selected.has(m.uid))
  const onBulk = (act: string) => {
    if (act.startsWith('moveMenu:')) { const [, x, y] = act.split(':'); moveMenuAt(+x, +y, selectedRows()); return }
    return runBulk(act, selectedRows())
  }
  const moveMenuAt = (x: number, y: number, rows: Row[]) => {
    const own = folders.filter(f => !rows.length || !rows.every(r => (r._folder || folder) === f.path))
    setCtx({ x, y, items: own.slice(0, 30).map(f => ({ label: folderLabel(f), icon: 'ic-folder', on: () => runBulk('moveTo', rows, f.path) })) })
  }

  async function action(act: string, arg?: any) {
    if (act === 'reply' || act === 'replyAll' || act === 'forward') return openCompose(act as any)
    if (act in EA_COMMANDS) return eadminMailAction(act)
    if (act === 'back') { if (selected.size) { setSelected(new Set()); return } closeOpen(); return }
    if (act === 'print') { if (message) printMessage(); else flash('Najpierw wybierz wiadomość'); return }
    if (act === 'settings' || act === 'rules') { setShowSettings(true); return }
    if (act === 'translate') { setModule('addons'); flash('Tłumacz — moduł Dodatki'); return }
    if (act === 'speak') { if (!message) { flash('Najpierw wybierz wiadomość'); return } const spokenText = (message.text || (message.html || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').slice(0, 4000); try { window.speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(spokenText); u.lang = 'pl-PL'; window.speechSynthesis.speak(u); flash('Czytanie na głos…') } catch { flash('Brak syntezatora mowy') } return }
    // Zaznaczenie checkboxami ZAWSZE ma pierwszeństwo (nawet gdy jakaś wiadomość jest otwarta) —
    // akcja dotyczy zaznaczonych, nie otwartej. Inaczej „Usuń" kasowałby otwartą, ignorując zaznaczone.
    const sel = selectedRows()
    if (sel.length > 0) {
      if (act === 'move') return runBulk('moveTo', sel, arg)
      if (act === 'toggleSeen') return runBulk(sel.every(m => m.seen) ? 'unread' : 'read', sel)
      return runBulk(act, sel)
    }
    const row = (list.messages as Row[]).find(x => x.uid === selUid)
    if (!row) { flash(message ? 'Wiadomość nie znajduje się już na liście' : 'Najpierw wybierz wiadomość'); return }
    if (act === 'toggleSeen') return runBulk('unread', [row])
    return runBulk(act === 'move' ? 'moveTo' : act, [row], arg)
  }

  // ---- operacje na folderach i kontach ----
  async function addFolder() {
    const name = await dialog.prompt('Nazwa nowego folderu:', '', 'Utwórz'); if (!name?.trim()) return
    try { await api.createFolder(accountId, name.trim()); flash('Utworzono folder'); refreshFolders() } catch (e: any) { flash('Błąd: ' + errText(e)) }
  }
  function folderCtx(e: React.MouseEvent, f: Folder) {
    e.preventDefault(); e.stopPropagation()
    const fail = (er: any) => flash('Błąd: ' + errText(er))
    setCtx({ x: e.clientX, y: e.clientY, items: [
      { label: 'Nowy podfolder', icon: 'ic-plus', on: async () => { const n = await dialog.prompt('Nazwa podfolderu:', '', 'Utwórz'); if (n?.trim()) { try { await api.createFolder(accountId, f.path + (f.delimiter || '/') + n.trim()); refreshFolders(); flash('Utworzono') } catch (er: any) { fail(er) } } } },
      { label: 'Zmień nazwę', icon: 'ic-edit', on: async () => { const n = await dialog.prompt('Nowa nazwa:', f.name); if (n && n !== f.name) { const parent = f.path.includes(f.delimiter || '/') ? f.path.slice(0, f.path.lastIndexOf(f.delimiter || '/') + 1) : ''; try { await api.renameFolder(accountId, f.path, parent + n.trim()); refreshFolders(); flash('Zmieniono nazwę') } catch (er: any) { fail(er) } } } },
      { label: 'Oznacz wszystko jako przeczytane', icon: 'ic-mailopen', on: async () => { try { await api.markFolderSeen(accountId, f.path); refreshFolders(); if (folder === f.path) loadList(true); flash('Oznaczono') } catch (er: any) { fail(er) } } },
      { label: 'Opróżnij folder', icon: 'ic-archive', on: async () => { if (await dialog.confirm(`Opróżnić „${f.name}"? Wiadomości zostaną usunięte.`, { ok: 'Opróżnij', danger: true })) { try { await api.emptyFolder(accountId, f.path); refreshFolders(); if (folder === f.path) loadList(); flash('Opróżniono') } catch (er: any) { fail(er) } } } },
      { label: 'Usuń folder', icon: 'ic-trash', danger: true, on: async () => { if (await dialog.confirm(`Usunąć folder „${f.name}"?`, { ok: 'Usuń', danger: true })) { try { await api.deleteFolder(accountId, f.path); refreshFolders(); flash('Usunięto') } catch (er: any) { fail(er) } } } },
    ] })
  }
  function accountCtx(e: React.MouseEvent, a: Account) {
    e.preventDefault(); e.stopPropagation()
    setCtx({ x: e.clientX, y: e.clientY, items: [
      { label: 'Zmień wyświetlaną nazwę', icon: 'ic-edit', on: async () => { const n = await dialog.prompt('Nazwa konta:', labelOf(a)); if (n != null) savePrefs({ ...prefsRef.current, acctNames: { ...(prefsRef.current.acctNames || {}), [a.id]: n.trim() } }) } },
      { label: 'Ustawienia konta (edytuj, hasło)', icon: 'ic-gear', on: () => setEditAccount(a) },
      { label: 'Usuń konto', icon: 'ic-trash', danger: true, on: async () => { if (await dialog.confirm(`Usunąć konto ${a.email}? Wiadomości na serwerze pozostaną nienaruszone.`, { ok: 'Usuń konto', danger: true })) { try { await api.deleteAccount(a.id); flash('Usunięto konto'); loadAccounts() } catch (er: any) { flash('Błąd: ' + errText(er)) } } } },
    ] })
  }
  function rowCtx(e: React.MouseEvent, m: any) {
    e.preventDefault(); e.stopPropagation()
    // Prawy przycisk na zaznaczonym wierszu działa na całe zaznaczenie; na innym — tylko na ten wiersz.
    const multi = selected.has(m.uid) && selected.size > 1
    const rows: Row[] = multi ? selectedRows() : [m]
    const n = rows.length, tail = multi ? ` (${n})` : ''
    const allSeen = rows.every(r => r.seen), allFlag = rows.every(r => r.flagged)
    const labelItems = multi ? [] : LABELS.map(lab => ({ label: ((m.flags || []).includes(KW(lab.id)) ? '✓ ' : '') + lab.name, icon: 'ic-tag', dot: lab.color, on: () => labelToggle(m, lab) }))
    setCtx({ x: e.clientX, y: e.clientY, items: [
      ...(multi ? [] : [{ label: 'Otwórz', icon: 'ic-mailopen', on: () => openMsg(m) }]),
      { label: (allSeen ? 'Oznacz jako nieprzeczytane' : 'Oznacz jako przeczytane') + tail, icon: 'ic-mail', on: () => runBulk(allSeen ? 'unread' : 'read', rows) },
      { label: (allFlag ? 'Usuń flagę' : 'Oflaguj') + tail, icon: 'ic-flag', on: () => runBulk('flag', rows) },
      ...labelItems,
      ...(multi ? [] : [{ label: LABELS.length ? 'Zarządzaj etykietami…' : 'Utwórz etykietę…', icon: 'ic-tag', on: () => setShowLabels(true) }]),
      { label: '', icon: '', sep: true, on: () => {} },
      { label: 'Przenieś do…' + tail, icon: 'ic-move', on: () => moveMenuAt(e.clientX, e.clientY, rows) },
      { label: 'Archiwizuj' + tail, icon: 'ic-archive', on: () => runBulk('archive', rows) },
      { label: 'Zgłoś jako spam' + tail, icon: 'ic-spam', on: () => runBulk('spam', rows) },
      { label: 'Usuń' + tail, icon: 'ic-trash', danger: true, on: () => runBulk('delete', rows) },
    ] })
  }

  const doLogout = async () => { if (await dialog.confirm('Wylogować się z Danaco Mail?', { ok: 'Wyloguj' })) api.logout().finally(() => onLogout()) }
  function fileMenu(e: React.MouseEvent) {
    e.stopPropagation(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    setCtx({ x: r.left, y: r.bottom + 4, items: [
      { label: 'Nowa wiadomość', icon: 'ic-edit', on: () => openCompose('new') },
      { label: 'Dodaj konto', icon: 'ic-plus', on: () => setShowAdd(true) },
      { label: 'Ustawienia', icon: 'ic-gear', on: () => setShowSettings(true) },
      { label: 'Wyloguj się', icon: 'ic-x', danger: true, on: doLogout },
    ] })
  }
  function userMenu(e: React.MouseEvent) {
    e.stopPropagation(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    setCtx({ x: r.right - 210, y: r.bottom + 6, items: [
      { label: user.displayName || user.email, icon: 'ic-users', disabled: true, on: () => {} },
      { label: 'Ustawienia', icon: 'ic-gear', on: () => setShowSettings(true) },
      { label: 'Wyloguj się', icon: 'ic-x', danger: true, on: doLogout },
    ] })
  }
  const hasTarget = selected.size > 0 || !!message
  function moveMenu(e: React.MouseEvent) {
    e.stopPropagation(); if (!hasTarget) return
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const rows = selected.size ? selectedRows() : (list.messages as Row[]).filter(x => x.uid === selUid)
    moveMenuAt(r.left, r.bottom + 4, rows)
  }
  function newMenu(e: React.MouseEvent) { e.stopPropagation(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setCtx({ x: r.left, y: r.bottom + 4, items: [
    { label: 'Nowa wiadomość', icon: 'ic-edit', on: () => openCompose('new') },
    { label: 'Nowe wydarzenie', icon: 'ic-cal', on: () => setModule('calendar') },
    { label: 'Nowe zadanie', icon: 'ic-task', on: () => setModule('tasks') },
    { label: 'Nowy kontakt', icon: 'ic-users', on: () => setModule('contacts') },
  ] }) }
  function categorizeMenu(e: React.MouseEvent) { e.stopPropagation(); if (!message) return; const cats = (prefs?.categories || [{ id: 'c1', name: 'Sprawy bieżące', color: '#1AB4EA' }, { id: 'c2', name: 'Ważne / pilne', color: '#E8B500' }, { id: 'c3', name: 'Faktury', color: '#c0453f' }]); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setCtx({ x: r.left, y: r.bottom + 4, items: [...cats.map((c: any) => ({ label: c.name, icon: 'ic-tag', dot: c.color, on: () => { savePrefs({ ...prefs, msgCat: { ...(prefs.msgCat || {}), [folder + ':' + message.uid]: c.id } }); flash('Kategoria: ' + c.name) } })), { label: 'Zarządzaj kategoriami…', icon: 'ic-gear', on: () => setShowSettings(true) }] }) }
  function snoozeMenu(e: React.MouseEvent) {
    e.stopPropagation(); if (!message) return
    const opts = ['Za godzinę', 'Dziś wieczorem', 'Jutro rano', 'Przyszły tydzień']; const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const key = folder + ':' + message.uid
    setCtx({ x: r.left, y: r.bottom + 4, items: [...opts.map(label => ({ label, icon: 'ic-clock', on: () => { savePrefs({ ...prefs, snoozed: { ...(prefs.snoozed || {}), [key]: { label, until: snoozeUntil(label) } } }); closeOpen(); flash('Odłożono do: ' + label.toLowerCase()) } })),
      ...(prefs?.snoozed?.[key]?.until ? [{ label: 'Anuluj odłożenie', icon: 'ic-x', on: () => { const s = { ...(prefs.snoozed || {}) }; delete s[key]; savePrefs({ ...prefs, snoozed: s }) } }] : [])] })
  }
  function pinMsg() { if (!message) return; const p = prefs?.pinned || {}; const key = folder + ':' + message.uid; const next = { ...p }; if (next[key]) delete next[key]; else next[key] = true; savePrefs({ ...prefs, pinned: next }); flash(next[key] ? 'Przypięto' : 'Odpięto') }
  function filterMenu(e: React.MouseEvent) { e.stopPropagation(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setCtx({ x: r.left, y: r.bottom + 4, items: (['all', 'unread', 'flagged', 'attach', 'snoozed'] as const).map(v => ({ label: (filt === v ? '✓ ' : '') + FILT_NAMES[v], icon: 'ic-filter', on: () => setFilt(v) })) }) }
  const onSearchKey = (e: ReactKeyboardEvent) => {
    if (e.key === 'Enter') { setSearch(searchInput.trim()); setModule('mail'); setMSearch(!!searchInput.trim() && isMobile); if (isMobile) (e.target as HTMLElement).blur() }
    else if (e.key === 'Escape') { e.preventDefault(); clearFilters(); (e.target as HTMLElement).blur() }
  }
  // Wyszukiwanie zaawansowane — złóż zapytanie z operatorów (backend je parsuje)
  const runFilters = () => {
    const q = (s: string) => (/\s/.test(s) ? `"${s}"` : s)
    const p: string[] = []
    if (flt2.from.trim()) p.push('from:' + q(flt2.from.trim()))
    if (flt2.to.trim()) p.push('to:' + q(flt2.to.trim()))
    if (flt2.subject.trim()) p.push('subject:' + q(flt2.subject.trim()))
    if (flt2.after) p.push('after:' + flt2.after)
    if (flt2.before) p.push('before:' + flt2.before)
    if (flt2.unread) p.push('is:unread')
    if (flt2.attach) p.push('has:attachment')
    if (flt2.flagged) p.push('is:flagged')
    const query = p.join(' ')
    setSearchInput(query); setSearch(query); setModule('mail'); setShowFilters(false)
  }
  const clearFilters = () => { setFlt2({ from: '', to: '', subject: '', after: '', before: '', unread: false, attach: false, flagged: false }); setSearch(''); setSearchInput('') }
  // Przeciąganie wiadomości (także zaznaczonych) na folder w pasku bocznym — tylko w obrębie tego samego konta.
  const onDropFolder = (accId: string, path: string) => {
    const d = dragRef.current; dragRef.current = null; setDropPath('')
    if (!d || !d.rows.length) return
    if (d.rows.some(r => (r._acct || accountId) !== accId)) return flash('Nie można przenosić między różnymi kontami')
    runBulk('moveTo', d.rows.filter(r => (r._folder || folder) !== path), path)
  }
  const filterByLabel = (lab: { id: string; name: string }) => { const q = 'label:Danaco_' + lab.id; setUnified(false); setSearchInput(q); setSearch(q); setModule('mail'); setDrawer(false) }
  const cur = folders.find(f => f.path === folder)
  const labelSearch = /^label:Danaco_(\w+)$/.exec(search)
  const title = unified ? 'Wszystkie odebrane' : (labelSearch ? `Etykieta: ${LABELS.find(l => l.id === labelSearch[1])?.name || '…'}` : (search ? `Wyniki: „${search}"` : (cur ? folderLabel(cur) : folder)))
  const inboxUnseen = accounts.reduce((s, a) => s + ((foldersByAccount[a.id] || []).find(f => f.path.toUpperCase() === 'INBOX')?.unseen || 0), 0)

  // Odłożone wiadomości znikają z listy do wskazanej chwili; filtr „Odłożone” pokazuje tylko je.
  const now = Date.now(); void snoozeTick
  const snoozeOf = (m: Row) => { const s = prefs?.snoozed?.[folder + ':' + m.uid]; return s?.until && new Date(s.until).getTime() > now ? s : null }
  const hasSnoozed = !unified && !search && Object.keys(prefs?.snoozed || {}).length > 0
  const baseRows = hasSnoozed ? (filt === 'snoozed' ? list.messages.filter(m => snoozeOf(m)) : list.messages.filter(m => !snoozeOf(m))) : (filt === 'snoozed' ? [] : list.messages)
  const filteredRows = filt === 'all' || filt === 'snoozed' ? baseRows : baseRows.filter(m => filt === 'unread' ? !m.seen : filt === 'flagged' ? m.flagged : m.hasAttachments)
  const snoozedCount = hasSnoozed ? list.messages.filter(m => snoozeOf(m)).length : 0

  // Tytuł karty z liczbą nieprzeczytanych, powiadomienia i dźwięk o nowej poczcie.
  useEffect(() => { document.title = (inboxUnseen > 0 ? `(${inboxUnseen}) ` : '') + 'Danaco Mail' }, [inboxUnseen])
  const prevUnseen = useRef(0)
  useEffect(() => {
    if (inboxUnseen > prevUnseen.current && prevUnseen.current > 0 && prefs?.notify?.mail !== false) {
      const h = new Date().getHours(), wd = new Date().getDay()
      const ws = Number(prefs?.cal?.workStart ?? 8), we = Number(prefs?.cal?.workEnd ?? 17)
      const dnd = prefs?.notify?.dnd === 'always' || (prefs?.notify?.dnd === 'work' && (wd === 0 || wd === 6 || h < ws || h >= we))
      const newest = list.messages.find(m => !m.seen)
      const onlyPriority = prefs?.notify?.priorityOnly === true && newest && /no-?reply|newsletter|notification|mailer/i.test((newest.from?.[0]?.address || ''))
      if (!dnd && !onlyPriority) {
        if (prefs?.sound?.enabled && prefs?.sound?.newMail) playTone('mail', prefs?.sound?.volume)
        if (prefs?.notify?.desktop !== false && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
          const body = prefs?.notify?.preview !== false && newest ? `${newest.fromText || newest.from?.[0]?.address || ''}: ${newest.subject}` : 'Nowe wiadomości — nieprzeczytane: ' + inboxUnseen
          try { new Notification('Danaco Mail', { body }) } catch { /* */ }
        }
      }
    }
    prevUnseen.current = inboxUnseen
  }, [inboxUnseen]) // eslint-disable-line
  async function bellClick() {
    if (typeof Notification === 'undefined') { flash('Ta przeglądarka nie obsługuje powiadomień.'); return }
    if (Notification.permission === 'default') { const p = await Notification.requestPermission(); setNotifPerm(p); flash(p === 'granted' ? 'Powiadomienia włączone.' : 'Powiadomienia nie zostały włączone.'); return }
    if (Notification.permission === 'denied') { flash('Powiadomienia są zablokowane w ustawieniach przeglądarki dla tej strony.'); return }
    const on = prefs?.notify?.desktop === false
    savePrefs({ ...prefs, notify: { ...(prefs.notify || {}), desktop: on } }); flash(on ? 'Powiadomienia na pulpicie włączone.' : 'Powiadomienia na pulpicie wyłączone.')
  }
  const notifOn = notifPerm === 'granted' && prefs?.notify?.desktop !== false

  // Auto-wylogowanie po bezczynności — TYLKO gdy jawnie włączone (domyślnie: stale zalogowany)
  useEffect(() => {
    if (prefs?.sec?.autologout !== true) return
    const mins = parseInt(prefs?.sec?.idleMin || '15', 10) || 15
    let t: any
    const reset = () => { clearTimeout(t); t = setTimeout(() => { api.logout().finally(() => onLogout()) }, mins * 60000) }
    const evs = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart']
    evs.forEach(e => window.addEventListener(e, reset, { passive: true }))
    reset()
    return () => { clearTimeout(t); evs.forEach(e => window.removeEventListener(e, reset)) }
  }, [prefs?.sec?.autologout, prefs?.sec?.idleMin, onLogout])

  // Przypomnienia kalendarza — powiadomienia o zbliżających się wydarzeniach
  const remindedRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    const check = () => {
      if (prefs?.notify?.calendar === false || typeof Notification === 'undefined' || Notification.permission !== 'granted') return
      const nowMs = Date.now()
      for (const e of (prefs?.calendar || []) as any[]) {
        if (!e.time || e.done || e.remind === '0') continue
        const start = new Date(`${e.date}T${e.time}`).getTime(); if (isNaN(start)) continue
        const fireAt = start - (parseInt(e.remind || '15', 10) || 15) * 60000
        const key = `${e.id}:${e.date}:${e.time}`
        if (!remindedRef.current.has(key) && nowMs >= fireAt && nowMs <= start + 60000) {
          try { new Notification('⏰ ' + e.title, { body: `${e.time}${e.place ? ' · ' + e.place : ''}` }) } catch { /* */ }
          remindedRef.current.add(key)
        }
      }
    }
    const t = setInterval(check, 30000); check()
    return () => clearInterval(t)
  }, [prefs?.calendar, prefs?.notify?.calendar])

  // Reguły/filtry — automatyczne akcje na wiadomościach w INBOX (przenieś / oflaguj / oznacz przeczytane / spam)
  const ruledRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    const rules = (prefs?.rules || []) as any[]
    if (!rules.length || unified || !!search || folder.toUpperCase() !== 'INBOX' || !accountId) return
    const moves = new Map<string, number[]>(); const flagU: number[] = []; const readU: number[] = []; let any = false
    for (const m of list.messages as any[]) {
      const key = accountId + ':' + m.uid
      if (ruledRef.current.has(key)) continue
      const hay: any = { from: (m.from?.[0]?.address || '') + ' ' + (m.fromText || ''), subject: m.subject || '', to: (m.to || []).map((t: any) => t.address).join(' ') }
      for (const r of rules) {
        const needle = String(r.contains ?? r.from ?? '').toLowerCase(); if (!needle) continue
        if (!String(hay[r.field || 'from'] || '').toLowerCase().includes(needle)) continue
        ruledRef.current.add(key); any = true
        const action = r.action || 'move'
        if (action === 'read') readU.push(m.uid)
        else if (action === 'flag') flagU.push(m.uid)
        else { const dest = action === 'spam' ? useFolder('\\Junk') : (r.dest || r.folder); if (dest) { const g = moves.get(dest) || []; g.push(m.uid); moves.set(dest, g) } }
        break
      }
    }
    if (!any) return
    ;(async () => {
      try {
        for (const [dest, uids] of moves) await api.bulkMove(accountId, { folder: 'INBOX', uids, dest })
        if (flagU.length) await api.bulkFlag(accountId, { folder: 'INBOX', uids: flagU, flag: '\\Flagged', value: true })
        if (readU.length) await api.bulkFlag(accountId, { folder: 'INBOX', uids: readU, flag: '\\Seen', value: true })
        if (moves.size) { loadList(true); refreshFolders() }
        else if (flagU.length || readU.length) { setList(l => ({ ...l, messages: l.messages.map(x => flagU.includes(x.uid) ? { ...x, flagged: true } : readU.includes(x.uid) ? { ...x, seen: true } : x) })); refreshFolders() }
      } catch { /* */ }
    })()
  }, [list.messages, prefs?.rules]) // eslint-disable-line

  // ---- skróty klawiszowe (poza polami tekstowymi i oknami dialogowymi) ----
  const anyModal = !!(compose || showSettings || showHelp || showLabels || showAdd || editAccount || ctx)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || anyModal || prefs?.a11y?.shortcuts === 'off') return
      const t = e.target as HTMLElement
      if (t.closest?.('input,textarea,select,[contenteditable],[role=dialog],[role=alertdialog],[role=menu],[role=combobox]')) return
      if (e.ctrlKey || e.metaKey || e.altKey || module !== 'mail') return
      const fr = filteredRows
      const idx = fr.findIndex(r => r.uid === selUid)
      const k = e.key
      if (k === 'j' || k === 'ArrowDown') { e.preventDefault(); const n = fr[Math.min(idx + 1, fr.length - 1)]; if (n) openMsg(n) }
      else if (k === 'k' || k === 'ArrowUp') { e.preventDefault(); const n = fr[Math.max(idx - 1, 0)]; if (n) openMsg(n) }
      else if (k === 'c') { e.preventDefault(); openCompose('new') }
      else if (k === 'r') { e.preventDefault(); action(prefs?.compose?.replyStyle === 'replyAll' ? 'replyAll' : 'reply') }
      else if (k === 'a') { e.preventDefault(); action('replyAll') }
      else if (k === 'f') { e.preventDefault(); action('forward') }
      else if (k === 'e') { e.preventDefault(); action('archive') }
      else if (k === 'u') { e.preventDefault(); action('toggleSeen') }
      else if (k === 's') { e.preventDefault(); action('flag') }
      else if (k === 'Delete' || k === '#') { e.preventDefault(); action('delete') }
      else if (k === '/') { e.preventDefault(); if (isMobile) setMSearch(true); setTimeout(() => (document.querySelector('.dm-search input') as HTMLElement)?.focus(), 0) }
      else if (k === 'Escape') { if (selected.size) { e.preventDefault(); setSelected(new Set()) } else if (message) { e.preventDefault(); action('back') } }
      else if (k === '?') { e.preventDefault(); setShowHelp(true) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // ---- układ, warstwy i przycisk „wstecz” ----
  const overlayReader = isMobile || readingPane === 'off'
  useBackLayer('reading', reading && overlayReader, () => closeOpen(), overlayReader)
  useBackLayer('drawer', drawer, () => setDrawer(false), isMobile)
  useBackLayer('compose', !!compose, () => window.dispatchEvent(new Event('dm-compose-back')), isMobile)
  useBackLayer('settings', showSettings, () => setShowSettings(false), isMobile)
  useBackLayer('module', module !== 'mail', () => setModule('mail'), isMobile)

  const RAIL: { id: Module; ic: string; label: string; badge?: number }[] = [
    { id: 'mail', ic: 'ic-mail', label: 'Poczta', badge: inboxUnseen },
    { id: 'calendar', ic: 'ic-cal', label: 'Kalend.' },
    { id: 'contacts', ic: 'ic-users', label: 'Kontakty' },
    { id: 'tasks', ic: 'ic-task', label: 'Zadania' },
    { id: 'pulpit', ic: 'ic-grid', label: 'Pulpit' },
    // Przestrzeń serwerowa: pozycja istnieje tylko dla operatora (bramka /api/hotmail/dostep)
    ...(serwerDostep ? [{ id: 'serwer' as Module, ic: 'ic-server', label: 'Serwer' }] : []),
    { id: 'addons', ic: 'ic-ai', label: 'Dodatki' },
    // e-Administrator: pozycja istnieje tylko dla operatora (bramka /api/eadmin/dostep)
    ...(eadminDostep ? [{ id: 'eadmin' as Module, ic: 'ic-shield', label: 'e-Admin' }] : []),
  ]
  const railItems = RAIL.filter(r => (prefs?.mod?.[r.id] ?? true) !== false)
  const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
  const onSwipe = (act: SwipeAct, m: MsgRow) => runBulk(act, [m as Row])
  const textScale = Number(prefs?.a11y?.textScale) || 100
  const fpaneBody = accountId
    ? <FolderPane accounts={accounts} accountId={accountId} onAccount={id => { picked.current = true; setAccountId(id) }} foldersByAccount={foldersByAccount} folder={folder}
      unified={unified} onUnified={enterUnified}
      onFolder={selectFolder} onCompose={() => openCompose('new')} onAddAccount={() => { setDrawer(false); setShowAdd(true) }}
      onAddFolder={addFolder} onFolderCtx={folderCtx} onAccountCtx={accountCtx} labelOf={labelOf}
      onDropFolder={onDropFolder} dropPath={dropPath} setDropPath={setDropPath}
      labels={LABELS} activeLabel={labelSearch?.[1]} onLabel={filterByLabel} onManageLabels={() => { setDrawer(false); setShowLabels(true) }} />
    : <div style={{ padding: 16, color: 'var(--tx3)' }}>Dodaj konto…</div>

  return (
    <div className="dm" data-theme={theme} data-density={prefs?.mail?.density || 'comfortable'} data-motion={prefs?.a11y?.reduceMotion ? 'reduce' : undefined} data-contrast={prefs?.a11y?.highContrast ? 'high' : undefined}
      data-reading={reading ? '1' : undefined} data-rp={readingPane} data-mobile={isMobile ? '1' : undefined} style={textScale !== 100 ? { zoom: textScale / 100 } as React.CSSProperties : undefined}>
      <IconDefs />
      {/* RAIL */}
      <nav className="dm-rail" aria-label="Moduły">
        <button className="dm-rham" title="Zwiń/rozwiń panel folderów" aria-label="Zwiń lub rozwiń panel folderów" aria-expanded={!fpaneHide} onClick={() => setFpaneHide(h => !h)}><Ic id="ic-menu" /></button>
        {railItems.map(r => (
          <button key={r.id} className={'dm-rb' + (module === r.id ? ' on' : '')} aria-current={module === r.id ? 'page' : undefined} onClick={() => setModule(r.id)}>
            <Ic id={r.ic} />{r.label}{!!r.badge && <span className="bd" aria-label={`Nieprzeczytane: ${r.badge}`} />}
          </button>
        ))}
        <div className="dm-rsp" />
        <button className="dm-rb" onClick={() => setShowSettings(true)}><Ic id="ic-gear" />Ustaw.</button>
        <button className="dm-rav av" title={user.email + ' — menu / wyloguj'} aria-label={'Menu konta ' + user.email} onClick={userMenu}>{(user.displayName || user.email)[0]?.toUpperCase()}</button>
      </nav>

      {/* RIGHT COLUMN */}
      <div className="dm-rcol">
        {/* pasek tytułu — wyszukiwanie z prawej */}
        <header className="dm-title">
          <button className="dm-ti dm-mmenu" aria-label="Menu i foldery" aria-expanded={drawer} onClick={() => setDrawer(d => !d)}><Ic id="ic-menu" />{inboxUnseen > 0 && <span className="bd" />}</button>
          <div className="dm-brand">Danaco <b>Mail</b></div>
          <div className="dm-mtitle">{module === 'mail' ? title : (railItems.find(r => r.id === module)?.label || '')}</div>
          <div className="dm-tsp" />
          <button className="dm-ti dm-msearchbtn" aria-label="Szukaj" aria-expanded={mSearch} onClick={() => { setMSearch(s => !s); setModule('mail') }}><Ic id="ic-search" /></button>
          <div className={'dm-search' + (mSearch ? ' open' : '')} role="search"><Ic id="ic-search" /><input aria-label="Szukaj w poczcie" type="search" enterKeyHint="search" value={searchInput} onChange={e => { setSearchInput(e.target.value); if (!e.target.value && search) setSearch('') }} onKeyDown={onSearchKey} placeholder="Szukaj — np. from:jan temat:umowa is:unread has:attachment after:2026-01-01" autoFocus={mSearch} />
            {(search || searchInput) && <button className="clr" title="Wyczyść" aria-label="Wyczyść wyszukiwanie" onClick={() => { clearFilters(); setMSearch(false) }}><Ic id="ic-x" /></button>}
          </div>
          <div className="dm-fltwrap">
            <button className={'dm-ti' + (showFilters ? ' on' : '')} title="Wyszukiwanie zaawansowane" aria-label="Wyszukiwanie zaawansowane" aria-expanded={showFilters} onClick={() => setShowFilters(s => !s)}><Ic id="ic-sliders" /></button>
            {showFilters && <>
              <div className="dm-popbd" onClick={() => setShowFilters(false)} />
              <div className="dm-fltpop" role="dialog" aria-label="Wyszukiwanie zaawansowane" onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setShowFilters(false) } }}>
                <div className="h">Wyszukiwanie zaawansowane</div>
                <label>Nadawca (od)<input value={flt2.from} onChange={e => setFlt2({ ...flt2, from: e.target.value })} placeholder="np. jan@firma.pl" autoFocus /></label>
                <label>Odbiorca (do)<input value={flt2.to} onChange={e => setFlt2({ ...flt2, to: e.target.value })} /></label>
                <label>Temat zawiera<input value={flt2.subject} onChange={e => setFlt2({ ...flt2, subject: e.target.value })} /></label>
                <div className="row">
                  <label>Od daty<input type="date" value={flt2.after} onChange={e => setFlt2({ ...flt2, after: e.target.value })} /></label>
                  <label>Do daty<input type="date" value={flt2.before} onChange={e => setFlt2({ ...flt2, before: e.target.value })} /></label>
                </div>
                <label className="ck"><input type="checkbox" checked={flt2.unread} onChange={e => setFlt2({ ...flt2, unread: e.target.checked })} /> Tylko nieprzeczytane</label>
                <label className="ck"><input type="checkbox" checked={flt2.attach} onChange={e => setFlt2({ ...flt2, attach: e.target.checked })} /> Z załącznikiem</label>
                <label className="ck"><input type="checkbox" checked={flt2.flagged} onChange={e => setFlt2({ ...flt2, flagged: e.target.checked })} /> Oznaczone gwiazdką</label>
                <div className="btns"><button className="dm-rb2" onClick={clearFilters}>Wyczyść</button><button className="dm-rb2 p" onClick={runFilters}><Ic id="ic-search" /> Szukaj</button></div>
              </div>
            </>}
          </div>
          <button className={'dm-ti dm-hide-m' + (!mydayHide ? ' on' : '')} title="Mój dzień" aria-label="Pokaż lub ukryj panel Mój dzień" aria-pressed={!mydayHide} onClick={() => setMydayHide(h => !h)}><Ic id="ic-cal" /></button>
          <button className="dm-ti dm-hide-m" title={notifOn ? 'Powiadomienia włączone — kliknij, aby wyłączyć' : 'Powiadomienia wyłączone — kliknij, aby włączyć'} aria-label="Powiadomienia" aria-pressed={notifOn} onClick={bellClick}><Ic id="ic-bell" />{inboxUnseen > 0 && <span className="bd" aria-hidden="true" />}</button>
          <button className="dm-ti dm-hide-m" title="Ustawienia" aria-label="Ustawienia" onClick={() => setShowSettings(true)}><Ic id="ic-gear" /></button>
          <button className="dm-tav av dm-hide-m" title={user.email + ' — menu konta'} aria-label={'Menu konta ' + user.email} onClick={userMenu}>{(user.displayName || user.email)[0]?.toUpperCase()}</button>
        </header>

        {/* wstążka */}
        <div className="dm-tabs">
          <button className="dm-tab file" onClick={fileMenu}>Plik</button>
          <div role="tablist" aria-label="Wstążka" style={{ display: 'contents' }}>
            <button role="tab" aria-selected={tab === 'home'} className={'dm-tab' + (tab === 'home' ? ' on' : '')} onClick={() => setTab('home')}>Strona główna</button>
            <button role="tab" aria-selected={tab === 'view'} className={'dm-tab' + (tab === 'view' ? ' on' : '')} onClick={() => setTab('view')}>Widok</button>
            <button role="tab" aria-selected={tab === 'help'} className={'dm-tab' + (tab === 'help' ? ' on' : '')} onClick={() => setTab('help')}>Pomoc</button>
          </div>
        </div>
        {module === 'mail' && <div className="dm-tool" role="toolbar" aria-label="Polecenia poczty">
          {tab === 'home' && <>
            <div className="dm-grp"><button className="dm-tb pri" onClick={() => openCompose('new')}><Ic id="ic-edit" /> Nowa wiadomość</button><button className="dm-tb ico" title="Nowy element" aria-label="Nowy element" onClick={newMenu}><Ic id="ic-chev" cls="cv" /></button></div>
            <div className="dm-grp">
              <button className="dm-tb" disabled={!hasTarget} onClick={() => action('delete')}><Ic id="ic-trash" /> Usuń</button>
              <button className="dm-tb" disabled={!hasTarget} onClick={() => action('archive')}><Ic id="ic-archive" /> Archiwizuj</button>
              <button className="dm-tb" disabled={!hasTarget} onClick={() => action('spam')}><Ic id="ic-spam" /> Zgłoś</button>
              <button className="dm-tb" disabled={!hasTarget} onClick={moveMenu}><Ic id="ic-move" /> Przenieś do <Ic id="ic-chev" cls="cv" /></button>
            </div>
            <div className="dm-grp">
              <button className="dm-tb" disabled={!message} onClick={() => action('reply')}><Ic id="ic-reply" /> Odpowiedz</button>
              <button className="dm-tb" disabled={!message} onClick={() => action('replyAll')}><Ic id="ic-replyall" /> Wszystkim</button>
              <button className="dm-tb" disabled={!message} onClick={() => action('forward')}><Ic id="ic-forward" /> Prześlij</button>
            </div>
            <div className="dm-grp">
              <button className="dm-tb" disabled={!message} onClick={categorizeMenu}><Ic id="ic-tag" /> Kategoryzuj <Ic id="ic-chev" cls="cv" /></button>
              <button className="dm-tb" disabled={!hasTarget} onClick={() => action('flag')}><Ic id="ic-flag" /> Oflaguj</button>
              <button className="dm-tb" disabled={!hasTarget} onClick={() => action('toggleSeen')}><Ic id="ic-mailopen" /> {selected.size ? (selectedRows().every(m => m.seen) ? 'Nieprzeczytane' : 'Przeczytane') : 'Nieprzeczytane'}</button>
              <button className="dm-tb" disabled={!message} onClick={snoozeMenu}><Ic id="ic-clock" /> Odłóż <Ic id="ic-chev" cls="cv" /></button>
              <button className="dm-tb" disabled={!message} onClick={pinMsg}><Ic id="ic-pin" /> Przypnij</button>
            </div>
            <div className="dm-grp">
              <button className="dm-tb" onClick={() => setShowSettings(true)}><Ic id="ic-rules" /> Reguły</button>
              <button className="dm-tb" onClick={() => setModule('contacts')}><Ic id="ic-users" /> Kontakty</button>
            </div>
            <div className="dm-grp">
              <button className="dm-tb" disabled={!message} onClick={() => action('speak')}><Ic id="ic-bell" /> Czytaj na głos</button>
              <button className="dm-tb" onClick={() => setModule('addons')}><Ic id="ic-ai" /> Asystent AI</button>
            </div>
            <div className="dm-grp">
              <button className="dm-tb gold" disabled={!message} onClick={() => action('print')}><Ic id="ic-pdf" /> Eksport PDF</button>
              <button className="dm-tb" disabled={!message} onClick={() => action('print')}><Ic id="ic-print" /> Drukuj</button>
              <button className="dm-tb" onClick={() => action('translate')}><Ic id="ic-translate" /> Przetłumacz</button>
            </div>
            <div className="dm-grp" style={{ marginLeft: 'auto', borderRight: 'none' }}>
              <button className={'dm-tb' + (filt !== 'all' ? ' on' : '')} onClick={filterMenu}><Ic id="ic-filter" /> {filt === 'all' ? 'Filtruj' : FILT_NAMES[filt]} <Ic id="ic-chev" cls="cv" /></button>
              <button className="dm-tb" onClick={() => { loadList(true); refreshFolders(); flash('Odświeżono') }}><Ic id="ic-refresh" /> Odśwież</button>
            </div>
          </>}
          {tab === 'view' && <>
            <div className="dm-grp">
              <button className="dm-tb" onClick={() => setFpaneHide(h => !h)}><Ic id="ic-inbox" /> Panel folderów</button>
              <button className="dm-tb" onClick={() => setMydayHide(h => !h)}><Ic id="ic-cal" /> Mój dzień</button>
            </div>
            <div className="dm-grp">
              <button className="dm-tb" title="Przełącz listę: płasko / wątki (konwersacje)" onClick={() => changeViewMode(viewMode === 'threads' ? 'flat' : 'threads')}><Ic id="ic-sort" /> Lista: {viewMode === 'threads' ? 'wątki' : 'płasko'}</button>
            </div>
            <div className="dm-grp">
              <button className="dm-tb" onClick={() => setTheme(t => t === 'dark' ? 'light' : 'dark')}><Ic id="ic-density" /> Motyw: {theme === 'dark' ? 'ciemny' : 'jasny'}</button>
              <button className="dm-tb" onClick={() => { loadList(true); refreshFolders(); flash('Zsynchronizowano') }}><Ic id="ic-refresh" /> Synchronizuj</button>
            </div>
          </>}
          {tab === 'help' && <div className="dm-grp" style={{ borderRight: 'none' }}>
            <button className="dm-tb" onClick={() => setShowHelp(true)}><Ic id="ic-rules" /> Skróty klawiszowe</button>
            <button className="dm-tb" onClick={() => setShowSettings(true)}><Ic id="ic-gear" /> Ustawienia</button>
            <button className="dm-tb" onClick={() => flash('Danaco Mail 1.0 · ' + window.location.host)}><Ic id="ic-shield" /> O aplikacji</button>
          </div>}
        </div>}

        {/* treść */}
        <div className="dm-body">
          {module === 'mail' ? <>
            {!isMobile && !fpaneHide && <>
              <aside className="dm-fpane" style={{ width: W.f }} aria-label="Foldery">{fpaneBody}</aside>
              <Splitter label="Szerokość panelu folderów" value={W.f} min={200} max={380} on={dx => setW(w => ({ ...w, f: clamp(w.f + dx, 200, 380) }))} onReset={() => setW(w => ({ ...w, f: DEFAULT_W.f }))} />
            </>}
            {(() => {
              const listInner = accountId ? <MessageList title={title} total={list.total} rows={filteredRows} loading={loadingList} odswieza={odswieza} activeUid={selUid} selected={selected}
                onSelect={openMsg} onToggleStar={toggleStar} onSelChange={setSelected} onBulk={onBulk} onRefresh={() => { loadList(true); refreshFolders() }} onRowCtx={rowCtx}
                onRowDrag={(m: any) => { dragRef.current = { rows: selected.has(m.uid) ? selectedRows() : [m] } }}
                labels={LABELS}
                hasMore={hasMore} onMore={loadMore} loadingMore={loadingMore}
                threadGroups={threadsActive ? threadList.threads : undefined} viewMode={viewMode} onViewMode={changeViewMode}
                folderChip={(m: any) => { if (!m._folder) return null; const f = (foldersByAccount[m._acct || accountId] || []).find(x => x.path === m._folder); return f ? folderLabel(f) : m._folder }}
                focusedTabs={prefs?.mail?.focused === true} avatars={prefs?.mail?.senderImages !== false} newestTop={prefs?.conv?.newestTop !== false}
                fmtKey={[prefs?.gen?.tz, prefs?.gen?.timeFmt, prefs?.gen?.dateFmt].join('|')} onSwipe={onSwipe} onFilter={filterMenu} filterLabel={filt !== 'all' ? FILT_NAMES[filt] : undefined} recipientMode={!unified && !globalSearch && (cur?.specialUse === '\\Sent' || cur?.specialUse === '\\Drafts')}
                emptyHint={filt !== 'all' ? `Brak wiadomości w filtrze „${FILT_NAMES[filt]}”.` : search ? 'Brak wyników wyszukiwania.' : snoozedCount ? `Brak wiadomości (odłożone: ${snoozedCount}).` : undefined}
                catOf={(uid: number) => { const id = prefs?.msgCat?.[folder + ':' + uid]; return (prefs?.categories || []).find((c: any) => c.id === id)?.color }}
                isPinned={(uid: number) => !!prefs?.pinned?.[folder + ':' + uid]} />
                : <div style={{ padding: 24, color: 'var(--tx3)' }}>Dodaj konto pocztowe, aby rozpocząć.</div>
              const readerInner = <ReadingPane accountId={openCtx?.acct || accountId} folder={openCtx?.folder || folder} folders={folders} message={message} loading={loadingMsg} onAction={action} show={!!message} blockImages={prefs?.priv?.remoteImages !== false} eadmin={eadminDostep} />
              if (readingPane === 'bottom') return <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                <div className="dm-list" style={{ flex: '0 0 46%', minHeight: 0 }}>{listInner}</div>
                <div className="dm-readerwrap" style={{ flex: 1, minHeight: 0, marginTop: 8 }}>{readerInner}</div>
              </div>
              if (readingPane === 'off') return <>
                <div className="dm-list" style={{ flex: 1, minWidth: 0 }}>{listInner}</div>
                <div className="dm-readerwrap">{readerInner}</div>
              </>
              return <>
                <div className="dm-list" style={isMobile ? undefined : { width: W.l, flex: 'none' }}>{listInner}</div>
                {!isMobile && <Splitter label="Szerokość listy wiadomości" value={W.l} min={300} max={620} on={dx => setW(w => ({ ...w, l: clamp(w.l + dx, 300, 620) }))} onReset={() => setW(w => ({ ...w, l: DEFAULT_W.l }))} />}
                <div className="dm-readerwrap">{readerInner}</div>
              </>
            })()}
            {!isMobile && !mydayHide && <>
              <Splitter label="Szerokość panelu Mój dzień" value={W.m} min={240} max={420} on={dx => setW(w => ({ ...w, m: clamp(w.m - dx, 240, 420) }))} onReset={() => setW(w => ({ ...w, m: DEFAULT_W.m }))} />
              <aside className="dm-myday" style={{ width: W.m }} aria-label="Mój dzień"><MyDay prefs={prefs} savePrefs={savePrefs} flash={flash} /></aside>
            </>}
          </> : <div className="dm-mod"><Suspense fallback={<div className="dm-empty2" style={{ flex: 1 }}><span className="spin" /></div>}>{
            module === 'calendar' ? <Calendar flash={flash} accounts={accounts} accountId={accountId} firstDay={Number(prefs?.gen?.firstDay ?? 1)} />
              : module === 'contacts' ? <Contacts prefs={prefs} flash={flash} accounts={accounts} accountId={accountId} />
              : module === 'tasks' ? <Tasks prefs={prefs} savePrefs={savePrefs} flash={flash} />
              : module === 'pulpit' ? <Pulpit prefs={prefs} savePrefs={savePrefs} accounts={accounts} setModule={setModule} openCompose={() => openCompose('new')} eadmin={eadminDostep} />
              : module === 'serwer' && serwerDostep ? <ServerSpace flash={flash} />
              : module === 'addons' ? <Addons prefs={prefs} savePrefs={savePrefs} flash={flash} eadmin={eadminDostep} uruchomWEAdminie={runInEAdmin} />
              : module === 'eadmin' && eadminDostep ? <EAdmin flash={flash} prefill={eadminPrefill} onPrefill={() => setEadminPrefill(null)} />
              : <ModulePlaceholder module={module} />
          }</Suspense></div>}
        </div>

        {/* pasek stanu */}
        <footer className="dm-bottom">
          <span className="b"><span className="dot" /> Połączono</span>
          <span className="b">{acct ? acct.email : 'brak konta'}</span>
          <span className="b">{title}: {list.total}</span>
          {!!inboxUnseen && <span className="b">Nieprzeczytane: {inboxUnseen}</span>}
          <span className="bsp" />
          <span className="b">{accounts.length === 1 ? '1 konto' : accounts.length + ' kont(a)'}</span>
          <button className="b" onClick={() => { loadList(true); refreshFolders(); flash('Zsynchronizowano') }}><Ic id="ic-refresh" cls="sm" /> Synchronizuj</button>
          <button className="b" onClick={() => setTheme(t => t === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? 'Jasny' : 'Ciemny'}</button>
        </footer>
      </div>

      {/* telefon: szuflada z modułami i folderami */}
      {isMobile && drawer && <>
        <div className="dm-drawerbd" onClick={() => setDrawer(false)} />
        <aside className="dm-fpane open" role="dialog" aria-modal="true" aria-label="Menu i foldery">
          <div className="dm-mnav">
            <div className="who"><span className="av">{(user.displayName || user.email)[0]?.toUpperCase()}</span><div><b>{user.displayName || user.email}</b><span>{user.email}</span></div></div>
            {railItems.map(r => <button key={r.id} className={module === r.id ? 'on' : ''} onClick={() => { setModule(r.id); setDrawer(false) }}><Ic id={r.ic} />{r.id === 'calendar' ? 'Kalendarz' : r.label}{!!r.badge && <span className="cnt">{r.badge}</span>}</button>)}
            <button onClick={() => { setDrawer(false); setShowSettings(true) }}><Ic id="ic-gear" />Ustawienia</button>
            <button onClick={() => { setDrawer(false); doLogout() }}><Ic id="ic-x" />Wyloguj się</button>
          </div>
          {module === 'mail' && fpaneBody}
        </aside>
      </>}

      {/* telefon: przycisk nowej wiadomości */}
      {isMobile && module === 'mail' && !reading && !compose && selected.size === 0 && !drawer && <button className="dm-fab" aria-label="Nowa wiadomość" onClick={() => openCompose('new')}><Ic id="ic-edit" /></button>}

      <ContextMenu ctx={ctx} sheet={isMobile} onClose={() => setCtx(null)} />

      {compose && acct && <Compose accountId={accountId} accounts={accounts} init={compose} prefs={prefs} onContacts={harvestContacts} eadmin={eadminDostep} onClose={() => setCompose(null)} onSent={m => { setCompose(null); flash(m); refreshFolders() }} />}
      {showAdd && <AccountModal onClose={() => setShowAdd(false)} onSaved={async m => { setShowAdd(false); flash(m); const accs = await loadAccounts(); if (accs.length) { picked.current = true; setAccountId(accs[accs.length - 1].id) } }} />}
      {editAccount && <AccountModal account={editAccount} onClose={() => setEditAccount(null)} onSaved={async m => { setEditAccount(null); flash(m); await loadAccounts(); loadFoldersFor(editAccount.id); loadList() }} />}
      {showSettings && <Suspense fallback={null}><SettingsView user={user} accounts={accounts} folders={folders} prefs={prefs} savePrefs={savePrefs} prefsStatus={prefsStatus} theme={theme} setTheme={setTheme} onClose={() => setShowSettings(false)} onLogout={onLogout} onAccountsChanged={loadAccounts} onEditAccount={a => { setShowSettings(false); setEditAccount(a) }} onAddAccount={() => { setShowSettings(false); setShowAdd(true) }} flash={flash} /></Suspense>}
      {showHelp && <div className="dm-popbd help" onClick={() => setShowHelp(false)} onKeyDown={e => { if (e.key === 'Escape') setShowHelp(false) }}>
        <div className="dm-help" role="dialog" aria-modal="true" aria-label="Skróty klawiszowe" onClick={e => e.stopPropagation()} ref={el => el?.querySelector('button')?.focus()}>
          <div className="hh">Skróty klawiszowe<button aria-label="Zamknij" onClick={() => setShowHelp(false)}><Ic id="ic-x" /></button></div>
          <ul>
            <li><span><kbd>↑</kbd> <kbd>↓</kbd></span> poprzednia / następna wiadomość</li>
            <li><span><kbd>J</kbd> <kbd>K</kbd></span> następna / poprzednia (bez fokusu na liście)</li>
            <li><span><kbd>Shift</kbd>+<kbd>↑</kbd><kbd>↓</kbd></span> rozszerz zaznaczenie</li>
            <li><span><kbd>Spacja</kbd></span> zaznacz / odznacz bieżącą</li>
            <li><span><kbd>Ctrl</kbd>+<kbd>A</kbd></span> zaznacz wszystkie na liście</li>
            <li><span><kbd>Enter</kbd></span> otwórz bieżącą</li>
            <li><span><kbd>Esc</kbd></span> zdejmij zaznaczenie / wróć do listy</li>
            <li><span><kbd>R</kbd></span> odpowiedz</li>
            <li><span><kbd>A</kbd></span> odpowiedz wszystkim</li>
            <li><span><kbd>F</kbd></span> prześlij dalej</li>
            <li><span><kbd>C</kbd></span> nowa wiadomość</li>
            <li><span><kbd>E</kbd></span> archiwizuj</li>
            <li><span><kbd>S</kbd></span> oflaguj / usuń flagę</li>
            <li><span><kbd>U</kbd></span> przeczytane / nieprzeczytane</li>
            <li><span><kbd>Del</kbd> <kbd>#</kbd></span> usuń (do kosza)</li>
            <li><span><kbd>/</kbd></span> szukaj</li>
            <li><span><kbd>Ctrl</kbd>+<kbd>Enter</kbd></span> wyślij (w oknie pisania)</li>
            <li><span><kbd>Ctrl</kbd>+<kbd>S</kbd></span> zapisz roboczą (w oknie pisania)</li>
            <li><span><kbd>?</kbd></span> ta pomoc</li>
          </ul>
          <div className="tip">Wskazówka: w wyszukiwarce działają operatory — <code>from:</code> <code>to:</code> <code>subject:</code> <code>is:unread</code> <code>has:attachment</code> <code>after:2026-01-01</code>. Wiadomości (także kilka zaznaczonych) można przeciągnąć na folder, aby je przenieść. Na telefonie: przytrzymaj wiadomość, aby zaznaczać; przesuń w lewo, aby usunąć, w prawo — aby zmienić stan przeczytania.</div>
        </div>
      </div>}
      {showLabels && <div className="dm-popbd help" onClick={() => setShowLabels(false)} onKeyDown={e => { if (e.key === 'Escape') setShowLabels(false) }}>
        <div className="dm-lblmgr" role="dialog" aria-modal="true" aria-label="Etykiety" onClick={e => e.stopPropagation()}>
          <div className="hh">Etykiety<button aria-label="Zamknij" onClick={() => setShowLabels(false)}><Ic id="ic-x" /></button></div>
          <div className="body">
            {LABELS.length === 0 && <div className="empty">Nie masz jeszcze etykiet. Utwórz pierwszą, aby kolorowo oznaczać wiadomości — zapisują się na serwerze i są widoczne także w innych programach pocztowych.</div>}
            {LABELS.map(lab => (
              <div key={lab.id} className="lrow">
                <span className="sw big" style={{ background: lab.color }} />
                <input aria-label="Nazwa etykiety" value={lab.name} maxLength={24} onChange={e => savePrefs({ ...prefs, labels: LABELS.map(x => x.id === lab.id ? { ...x, name: e.target.value } : x) })} />
                <div className="pal">{PALETTE.map(c => <button key={c} className={'sw' + (lab.color === c ? ' on' : '')} style={{ background: c }} title="Zmień kolor" aria-label={'Kolor ' + c} onClick={() => savePrefs({ ...prefs, labels: LABELS.map(x => x.id === lab.id ? { ...x, color: c } : x) })} />)}</div>
                <button className="del" title="Usuń etykietę" aria-label="Usuń etykietę" onClick={() => savePrefs({ ...prefs, labels: LABELS.filter(x => x.id !== lab.id) })}><Ic id="ic-trash" /></button>
              </div>
            ))}
          </div>
          <div className="foot">
            <button className="dm-rb2 p" onClick={() => { const id = 'l' + Math.random().toString(36).slice(2, 8); savePrefs({ ...prefs, labels: [...LABELS, { id, name: 'Nowa etykieta', color: PALETTE[LABELS.length % PALETTE.length] }] }) }}><Ic id="ic-plus" /> Dodaj etykietę</button>
          </div>
        </div>
      </div>}
      <div className="dm-toast" role="status" aria-live="polite" style={toast ? undefined : { display: 'none' }}>{toast?.text}{toast?.action && <button className="act" onClick={() => { const a = toast.action!; setToast(null); a.run() }}>{toast.action.label}</button>}</div>
      <DialogHost />
    </div>
  )
}

function ModulePlaceholder({ module }: { module: Module }) {
  const names: Record<Module, string> = { mail: 'Poczta', calendar: 'Kalendarz', contacts: 'Kontakty', tasks: 'Zadania', pulpit: 'Pulpit', serwer: 'Przestrzeń serwerowa', addons: 'Dodatki', eadmin: 'e-Administrator' }
  return (
    <div className="dm-mod">
      <div className="dm-modh"><h2>{names[module]}</h2></div>
      <div className="dm-empty2" style={{ flex: 1 }}>
        <Ic id={module === 'calendar' ? 'ic-cal' : module === 'contacts' ? 'ic-users' : module === 'tasks' ? 'ic-task' : module === 'pulpit' ? 'ic-grid' : 'ic-ai'} />
        <div><b style={{ fontSize: 16 }}>{names[module]}</b><br />Ten moduł nie jest dostępny.</div>
      </div>
    </div>
  )
}
