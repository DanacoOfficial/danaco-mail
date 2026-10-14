import type React from 'react'
import { useState, useEffect, useCallback, useRef, type KeyboardEvent } from 'react'
import type { User, Account, Folder, MsgRow, MsgFull, ThreadRow } from '../types'
import { api } from '../api'
import '../dm-shell.css'
import { IconDefs, Ic } from './icons'
import { FolderPane } from './FolderPane'
import { MessageList } from './MessageList'
import { ReadingPane } from './ReadingPane'
import { Compose, type ComposeInit } from './Compose'
import { NewWindow } from './NewWindow'
import { AccountModal } from './AccountModal'
import { SettingsView } from './SettingsView'
import { MyDay } from './MyDay'
import { Calendar, Contacts, Tasks, Pulpit, Addons } from './modules'
import { EAdmin } from './EAdmin'
import { PrzestrzenSerwerowa, hot } from './PrzestrzenSerwerowa'
import { folderLabel, buildQuote, escapeHtml, fmtFull } from './util'

type Module = 'mail' | 'calendar' | 'contacts' | 'tasks' | 'pulpit' | 'serwer' | 'addons' | 'eadmin'
type Ctx = { x: number; y: number; items: { label: string; icon: string; danger?: boolean; dot?: string; on: () => void }[] } | null
const PALETTE = ['#1AB4EA', '#0A6486', '#E8B500', '#c0453f', '#7C4DFF', '#2E9E5B', '#E8730C', '#D6336C', '#5C6BC0']
const LS = 'danaco-mail-layout'

export default function MailApp({ user, onLogout }: { user: User; onLogout: () => void }) {
  // Domyślnie jasny — bez pytania systemu o preferencję (decyzja z 05.09.2026).
  const [theme, setTheme] = useState<'light' | 'dark'>(() => (localStorage.getItem('danaco-theme') as any) || 'light')
  const [module, setModule] = useState<Module>('mail')
  const [tab, setTab] = useState<'home' | 'view' | 'help'>('home')
  const [accounts, setAccounts] = useState<Account[]>([])
  const [accountId, setAccountId] = useState('')
  const [foldersByAccount, setFoldersByAccount] = useState<Record<string, Folder[]>>({})
  const [folder, setFolder] = useState('INBOX')
  const pendingFolder = useRef('')
  const [list, setList] = useState<{ total: number; messages: MsgRow[] }>({ total: 0, messages: [] })
  const [selUid, setSelUid] = useState<number | null>(null)
  const [message, setMessage] = useState<MsgFull | null>(null)
  const [loadingList, setLoadingList] = useState(false)
  const [loadingMsg, setLoadingMsg] = useState(false)
  const [search, setSearch] = useState(''); const [searchInput, setSearchInput] = useState('')
  const [showFilters, setShowFilters] = useState(false); const [showHelp, setShowHelp] = useState(false); const [showLabels, setShowLabels] = useState(false)
  const [flt2, setFlt2] = useState({ from: '', to: '', subject: '', after: '', before: '', unread: false, attach: false, flagged: false })
  const dragRef = useRef<{ acct: string; folder: string; uid: number; rowUid: number } | null>(null)   // przeciągana wiadomość → folder
  const [dropPath, setDropPath] = useState('')                                          // podświetlany folder-cel
  const [filt, setFilt] = useState<'all' | 'unread' | 'flagged' | 'attach'>('all')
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
  const [toast, setToast] = useState('')
  const [ctx, setCtx] = useState<Ctx>(null)
  const [prefs, setPrefs] = useState<any>({})
  // Panel e-Administratora — widoczny WYŁĄCZNIE dla operatorów (EADMIN_OPERATORZY);
  // bramka sprawdzana po zalogowaniu, dla pozostałych moduł całkowicie ukryty.
  const [eadminDostep, setEadminDostep] = useState(false)
  // Prefill polecenia panelu e-Admin (biblioteka kompetencji w Dodatkach, akcje pocztowe).
  const [eadminPrefill, setEadminPrefill] = useState<string | null>(null)
  // Przestrzeń serwerowa (Danaco Hotmail) — widoczna WYŁĄCZNIE dla operatorów
  // z listy HOTMAIL_OPERATORZY (bramka /api/hotmail/dostep), jak w e-Adminie.
  const [serwerDostep, setSerwerDostep] = useState(false)
  const [fpaneHide, setFpaneHide] = useState(() => typeof window !== 'undefined' && window.innerWidth < 820)
  const [mydayHide, setMydayHide] = useState(() => typeof window !== 'undefined' && window.innerWidth < 820)
  const [W, setW] = useState<{ f: number; l: number; m: number }>(() => { try { return JSON.parse(localStorage.getItem(LS) || '') } catch { return { f: 248, l: 380, m: 300 } } })
  const acct = accounts.find(a => a.id === accountId)
  const folders = foldersByAccount[accountId] || []

  useEffect(() => { localStorage.setItem('danaco-theme', theme); document.documentElement.setAttribute('data-theme', theme) /* motyw globalny: tokeny --dn-* na <html> */ }, [theme])
  useEffect(() => { localStorage.setItem(LS, JSON.stringify(W)) }, [W])
  useEffect(() => { localStorage.setItem('danaco-mail-widok', viewMode) }, [viewMode])
  // menu zamyka backdrop poniżej (klik poza)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('input,textarea,select,[contenteditable]')) return
      if (e.ctrlKey || e.metaKey || e.altKey || module !== 'mail') return
      const fr = filt === 'all' ? list.messages : list.messages.filter(m => filt === 'unread' ? !m.seen : filt === 'flagged' ? m.flagged : m.hasAttachments)
      const idx = fr.findIndex(r => r.uid === selUid)
      const k = e.key
      if (k === 'j' || k === 'ArrowDown') { e.preventDefault(); const n = fr[Math.min(idx + 1, fr.length - 1)]; if (n) openMsg(n) }
      else if (k === 'k' || k === 'ArrowUp') { e.preventDefault(); const n = fr[Math.max(idx - 1, 0)]; if (n) openMsg(n) }
      else if (k === 'c') { e.preventDefault(); openCompose('new') }
      else if (k === 'r') { e.preventDefault(); action('reply') }
      else if (k === 'a') { e.preventDefault(); action('replyAll') }
      else if (k === 'f') { e.preventDefault(); action('forward') }
      else if (k === 'e') { e.preventDefault(); action('archive') }
      else if (k === 'u') { e.preventDefault(); action('unread') }
      else if (k === 's') { e.preventDefault(); action('flag') }
      else if (k === 'Delete' || k === '#') { e.preventDefault(); action('delete') }
      else if (k === '/') { e.preventDefault(); (document.querySelector('.dm-search input') as HTMLElement)?.focus() }
      else if (k === 'Escape') { if (message) { e.preventDefault(); action('back') } }
      else if (k === '?') { e.preventDefault(); setShowHelp(true) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }) // eslint-disable-line
  const flash = useCallback((m: string) => { setToast(m); setTimeout(() => setToast(''), 2800) }, [])

  useEffect(() => { api.prefs().then(setPrefs).catch(() => {}) }, [])
  useEffect(() => { api.eadminDostep().then(r => setEadminDostep(r?.dostep === true)).catch(() => setEadminDostep(false)) }, [user.email])
  useEffect(() => { hot.dostep().then(r => setSerwerDostep(r?.dostep === true)).catch(() => setSerwerDostep(false)) }, [user.email])
  useEffect(() => { if (prefs?.accent) document.querySelectorAll<HTMLElement>('.dm').forEach(el => el.style.setProperty('--cyan', prefs.accent)) }, [prefs])
  const savePrefs = useCallback((next: any) => { setPrefs(next); api.savePrefs(next).catch(() => {}) }, [])
  // Zależność zawężona z całego `prefs` do samych nazw kont. Wcześniej każdy zapis
  // ustawień (przypięcie, kategoria, odłożenie, etykieta, dowolna opcja) tworzył
  // nowe `labelOf`, przez to nowe `loadList` — i wykaz przeładowywał się od zera:
  // zaznaczenie znikało, a przewinięcie wracało na górę.
  const labelOf = useCallback((a: Account) => (prefs?.acctNames?.[a.id]) || a.label || a.email, [prefs?.acctNames])
  // Etykiety (IMAP keywords) — trwałe po stronie serwera, widoczne w innych klientach.
  const LABELS: { id: string; name: string; color: string }[] = prefs?.labels || []
  const KW = (id: string) => 'Danaco_' + id
  const rowLabels = (flags: string[] = []) => LABELS.filter(l => flags.includes(KW(l.id)))
  const loadFoldersFor = useCallback((id: string) => { if (id) api.folders(id).then(r => setFoldersByAccount(m => ({ ...m, [id]: r.folders }))).catch(() => {}) }, [])
  const labelToggle = useCallback((m: any, lab: { id: string; name: string; color: string }) => {
    const accId = m._acct || accountId, fld = m._folder || (m._acct ? 'INBOX' : folder), realUid = m._uid ?? m.uid
    const kw = 'Danaco_' + lab.id, has = (m.flags || []).includes(kw)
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
    const cur: string[] = prefs?.contacts || []
    const set = new Set(cur.map(x => x.toLowerCase()))
    const add = emails.map(e => e.trim()).filter(e => e && /@/.test(e) && !set.has(e.toLowerCase()))
    if (add.length) savePrefs({ ...prefs, contacts: [...cur, ...add].slice(-500) })
  }, [prefs, savePrefs])

  const refreshFolders = useCallback(() => { loadFoldersFor(accountId) }, [accountId, loadFoldersFor])
  const loadAccounts = useCallback(async () => {
    const r = await api.accounts(); setAccounts(r.accounts)
    if (r.accounts.length === 0) { setShowAdd(true); setAccountId('') }
    else if (!r.accounts.find((a: Account) => a.id === accountId)) setAccountId(r.accounts[0].id)
    return r.accounts as Account[]
  }, [accountId])
  useEffect(() => { loadAccounts() }, []) // eslint-disable-line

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
    setUnified(false); setSelUid(null); setMessage(null); setOpenCtx(null)
    if (accId !== accountId) { pendingFolder.current = path; setAccountId(accId) }
    else setFolder(path)
    if (typeof window !== 'undefined' && window.innerWidth < 820) setFpaneHide(true)   // na telefonie: zamknij szufladę folderów
  }, [accountId])
  // Wspólna skrzynka Odebrane — scalony widok wszystkich kont.
  const enterUnified = useCallback(() => { setUnified(true); setSelUid(null); setMessage(null); setOpenCtx(null); setSelected(new Set()); if (typeof window !== 'undefined' && window.innerWidth < 820) setFpaneHide(true) }, [])

  // Ile wiadomości wisi już na ekranie — do cichego odświeżania. Referencja, a nie
  // zależność, żeby nie przebudowywać `loadList` po każdej zmianie wykazu.
  const listRef = useRef(list); listRef.current = list
  const threadRef = useRef(threadList); threadRef.current = threadList
  const [odswieza, setOdswieza] = useState(false)
  /// `cicho` = odświeżenie TEGO SAMEGO widoku (zegar synchronizacji, „Odśwież",
  /// „Synchronizuj"). Wtedy wykaz zostaje na ekranie, zaznaczenie zostaje, a
  /// pobiera się tyle wiadomości, ile już wczytano — inaczej doczytane partie
  /// przepadały, wiersze odmontowywały się i przewinięcie skakało na sam
  /// początek (zmierzone: 900 px → 0) co pięć minut.
  const loadList = useCallback(async (cicho = false) => {
    const zacznij = () => { if (cicho) setOdswieza(true); else { setLoadingList(true); setSelected(new Set()); setList({ total: 0, messages: [] }) } }
    const skoncz = () => { setLoadingList(false); setOdswieza(false) }
    const ile = cicho ? Math.min(Math.max(150, listRef.current.messages.length), 600) : 150
    // Wyszukiwanie — endpoint /search: wszystkie foldery konta, operatory parsuje backend.
    // Wiersz niesie folder źródłowy (_folder); UID syntetyczny (unikalny między folderami/kontami).
    if (search) {
      const many = unified || (prefs?.search?.scope === 'all' && accounts.length > 1)
      const targets = many ? accounts : accounts.filter(a => a.id === accountId)
      if (!targets.length) return
      zacznij()
      try {
        const per = await Promise.all(targets.map((a, ai) => api.searchAll(a.id, search, 100)
          .then(r => ({ rows: r.messages.map((m: any, i: number) => ({ ...m, _acct: a.id, _uid: m.uid, _folder: m.folder, _al: labelOf(a), _acol: a.color || '#0A6486', uid: (ai + 1) * 100000000 + i })), total: r.total }))
          .catch(() => ({ rows: [] as any[], total: 0 }))))
        const all = per.flatMap(p => p.rows).sort((x: any, y: any) => (y.date || '').localeCompare(x.date || ''))
        setList({ total: per.reduce((s, p) => s + p.total, 0), messages: all as any })
      } finally { skoncz() }
      return
    }
    if (unified) {                                     // wspólna skrzynka: scal INBOX ze wszystkich kont
      zacznij()
      try {
        const per = await Promise.all(accounts.map((a, ai) => api.messages(a.id, 'INBOX', ile, 0)
          .then(r => ({ rows: r.messages.map((m: any) => ({ ...m, _acct: a.id, _uid: m.uid, _al: labelOf(a), _acol: a.color || '#0A6486', uid: ai * 100000000 + m.uid })), total: r.total }))
          .catch(() => ({ rows: [] as any[], total: 0 }))))
        const all = per.flatMap(p => p.rows).sort((x: any, y: any) => (y.date || '').localeCompare(x.date || ''))
        setUnifiedMore(per.some(p => p.total > p.rows.length))
        setList({ total: per.reduce((s, p) => s + p.total, 0), messages: all as any })
      } finally { skoncz() }
      return
    }
    if (!accountId) return
    // Widok wątków — endpoint /threads (grupowanie po Message-ID / References po stronie serwera)
    if (viewMode === 'threads') {
      zacznij()
      try {
        const ileW = cicho ? Math.min(Math.max(50, threadRef.current.threads.length), 300) : 50
        const r = await api.threads(accountId, folder, ileW, 0)
        setThreadList({ totalThreads: r.totalThreads, threads: r.threads })
        setList({ total: r.totalMessages, messages: r.threads.flatMap((t: ThreadRow) => t.messages) })
      } catch (e: any) { flash('Błąd wątków: ' + (e?.body?.detail || e.message)); setThreadList({ totalThreads: 0, threads: [] }); setList({ total: 0, messages: [] }) }
      finally { skoncz() }
      return
    }
    zacznij()
    try { const r = await api.messages(accountId, folder, ile, 0, search || undefined); setList({ total: r.total, messages: r.messages }) }
    catch (e: any) { flash('Błąd listy: ' + (e?.body?.detail || e.message)); setList({ total: 0, messages: [] }) }
    finally { skoncz() }
  }, [unified, accounts, accountId, folder, search, viewMode, flash, labelOf, prefs?.search?.scope])
  useEffect(() => { loadList() }, [loadList])
  const threadsActive = viewMode === 'threads' && !unified && !search   // wątki działają w widoku folderu
  const hasMore = unified ? unifiedMore : search ? false : threadsActive ? (threadList.threads.length < threadList.totalThreads) : (list.messages.length < list.total)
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
        setList(l => ({ total: l.total, messages: [...l.messages, ...per.flatMap(p => p.rows)].sort((x: any, y: any) => (y.date || '').localeCompare(x.date || '')) as any }))
      } else if (threadsActive) {                      // doładuj starsze wątki (paginacja po wątkach)
        const r = await api.threads(accountId, folder, 50, threadList.threads.length)
        setThreadList(t => ({ totalThreads: r.totalThreads, threads: [...t.threads, ...r.threads] }))
        setList(l => ({ total: r.totalMessages, messages: [...l.messages, ...r.threads.flatMap((t: ThreadRow) => t.messages)] }))
      } else {
        const r = await api.messages(accountId, folder, 150, list.messages.length, search || undefined)
        setList(l => ({ total: r.total, messages: [...l.messages, ...r.messages] }))
      }
    } catch (e: any) { flash('Błąd: ' + (e?.body?.detail || e.message)) }
    finally { setLoadingMore(false) }
  }
  // Auto-odświeżanie poczty wg ustawienia sync.interval (bez klikania „Odśwież").
  const tickRef = useRef<() => void>(() => {})
  // Odświeżanie w tle NIE gasi wykazu: `loadList(true)` zostawia wiersze i
  // przewinięcie tam, gdzie były. Zaznaczenia już nie trzeba pilnować (ciche
  // odświeżenie go nie rusza), ale w trakcie pisania nadal nie przeszkadzamy.
  tickRef.current = () => { if (!compose) { loadList(true); accounts.forEach(a => loadFoldersFor(a.id)) } }
  useEffect(() => {
    const iv = String(prefs?.sync?.interval ?? '5')
    if (iv === 'manual') return
    const ms = (parseInt(iv, 10) || 5) * 60000
    const t = setInterval(() => tickRef.current(), ms)
    return () => clearInterval(t)
  }, [prefs?.sync?.interval])

  async function openMsg(m: any) {
    const accId = m._acct || accountId
    const fld = m._folder || (m._acct ? 'INBOX' : folder)
    const realUid = m._uid ?? m.uid
    setSelUid(m.uid); setLoadingMsg(true); setOpenCtx({ acct: accId, folder: fld })
    try {
      const full = await api.message(accId, fld, realUid, true); setMessage(full)
      if (!m.seen) { setList(l => ({ ...l, messages: l.messages.map(x => x.uid === m.uid ? { ...x, seen: true } : x) })); loadFoldersFor(accId) }
    } catch (e: any) { flash('Nie udało się otworzyć: ' + (e?.body?.detail || e.message)); setMessage(null) }
    finally { setLoadingMsg(false) }
  }
  async function toggleStar(m: any) {
    const v = !m.flagged
    const accId = m._acct || accountId, fld = m._folder || (m._acct ? 'INBOX' : folder), realUid = m._uid ?? m.uid
    setList(l => ({ ...l, messages: l.messages.map(x => x.uid === m.uid ? { ...x, flagged: v } : x) }))
    try { await api.flag(accId, { folder: fld, uid: realUid, flag: '\\Flagged', value: v }) } catch { flash('Błąd flagi') }
  }
  const useFolder = (use: string) => folders.find(f => f.specialUse === use)?.path

  function openCompose(mode: 'new' | 'reply' | 'replyAll' | 'forward') {
    if (mode === 'new' || !message) { setCompose({}); return }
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

  function printMessage() {
    if (!message) return
    const from = message.from?.[0]
    const body = message.html || `<pre style="white-space:pre-wrap;font-family:inherit">${escapeHtml(message.text || '')}</pre>`
    const ifr = document.createElement('iframe')
    ifr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
    document.body.appendChild(ifr)
    const doc = ifr.contentWindow!.document
    doc.open()
    doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(message.subject || '')}</title><style>body{font-family:'Segoe UI',Arial,sans-serif;margin:20px;color:#111;font-size:13px;line-height:1.55}img{max-width:100%}.dh{border-bottom:2px solid #333;padding-bottom:10px;margin-bottom:16px}.dh b{font-size:17px}.dh span{color:#555}</style></head><body><div class="dh"><b>${escapeHtml(message.subject || '(bez tematu)')}</b><br><span>Od: ${escapeHtml(from?.name || from?.address || '')} &lt;${escapeHtml(from?.address || '')}&gt;<br>Do: ${escapeHtml(message.to.map(t => t.address).join(', '))}<br>${escapeHtml(fmtFull(message.date))}</span></div>${body}</body></html>`)
    doc.close()
    setTimeout(() => { try { ifr.contentWindow!.focus(); ifr.contentWindow!.print() } catch { /* */ } setTimeout(() => ifr.remove(), 1500) }, 400)
  }
  // Wstaw gotowe polecenie do pola panelu e-Admin i przełącz na moduł (operator wysyła sam).
  const uruchomWEAdminie = useCallback((polecenie: string) => { setEadminPrefill(polecenie); setModule('eadmin') }, [])

  // Akcje pocztowe e-Administratora (filar F4): kontekst otwartej wiadomości + polecenie
  // → POST /api/eadmin/polecenie; wynik spływa strumieniem w panelu e-Admin (przełączamy widok).
  const EA_POLECENIA: Record<string, string> = {
    'ea-stresc': 'Streść poniższą wiadomość e-mail po polsku: 3–5 punktów, wnioski i zalecane działania.',
    'ea-tlumacz': 'Przetłumacz poniższą wiadomość e-mail na język polski (a jeśli jest po polsku — na angielski), zachowując ton i strukturę.',
    'ea-odpowiedz': 'Zredaguj uprzejmą, rzeczową odpowiedź po polsku na poniższą wiadomość e-mail — podaj gotowy tekst do wysłania.',
    'ea-segreguj': 'Zaproponuj segregację poniższej wiadomości e-mail: kategoria, priorytet, sugerowany folder i ewentualna reguła automatyczna.',
  }
  async function eadminAkcjaPoczty(act: string) {
    if (!message) { flash('Najpierw wybierz wiadomość'); return }
    const from = message.from?.[0]
    const tresc = (message.text || (message.html || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 6000)
    const kontekst = `Wiadomość e-mail:\nOd: ${from?.name || ''} <${from?.address || ''}>\nData: ${message.date}\nTemat: ${message.subject}\nTreść:\n${tresc}`
    try {
      await api.eadminPolecenie(EA_POLECENIA[act] + '\n\n' + kontekst)
      setModule('eadmin')
      flash('Polecenie wysłane do e-Administratora — wynik spływa w panelu e-Admin.')
    } catch (e: any) { flash('e-Admin: nie wysłano — ' + (e?.body?.komunikat || e?.body?.detail || e.message)) }
  }

  async function action(act: string, arg?: any) {
    if (act === 'reply' || act === 'replyAll' || act === 'forward') return openCompose(act as any)
    if (act in EA_POLECENIA) return eadminAkcjaPoczty(act)
    if (act === 'back') { setMessage(null); setSelUid(null); return }
    if (act === 'print') { if (message) printMessage(); else window.print(); return }
    if (act === 'settings') { setShowSettings(true); return }
    if (act === 'rules') { setShowSettings(true); return }
    if (act === 'translate') { setModule('addons'); flash('Tłumacz — moduł Dodatki'); return }
    if (act === 'speak') { if (!message) { flash('Najpierw wybierz wiadomość'); return } const txt = (message.text || (message.html || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').slice(0, 4000); try { window.speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(txt); u.lang = 'pl-PL'; window.speechSynthesis.speak(u); flash('Czytanie na głos…') } catch { flash('Brak syntezatora mowy') } return }
    // Zaznaczenie checkboxami ZAWSZE ma pierwszeństwo (nawet gdy jakaś wiadomość jest otwarta) —
    // akcja dotyczy zaznaczonych, nie otwartej. Inaczej „Usuń" kasowałby otwartą, ignorując zaznaczone.
    if (selected.size > 0 && act !== 'move') return onBulk(act)
    if (!message) { flash('Najpierw wybierz wiadomość'); return }
    const uid = message.uid
    const A = openCtx?.acct || accountId          // konto otwartej wiadomości (wspólna skrzynka)
    const F = openCtx?.folder || folder           // folder otwartej wiadomości
    const uf = (use: string) => (foldersByAccount[A] || []).find(f => f.specialUse === use)?.path
    // Usuń otwarty wiersz z listy BEZ przeładowania — zachowuje pozycję przewijania.
    const removeOpen = () => { setMessage(null); setSelUid(null); setOpenCtx(null); setList(l => ({ total: Math.max(0, l.total - 1), messages: l.messages.filter(x => x.uid !== selUid) })); applyThreads('delete', uid => uid === selUid); loadFoldersFor(A) }
    try {
      if (act === 'flag') {
        const v = !message.flags.includes('\\Flagged'); await api.flag(A, { folder: F, uid, flag: '\\Flagged', value: v })
        setMessage({ ...message, flags: v ? [...message.flags, '\\Flagged'] : message.flags.filter(f => f !== '\\Flagged') })
        setList(l => ({ ...l, messages: l.messages.map(x => x.uid === selUid ? { ...x, flagged: v } : x) }))
      } else if (act === 'unread') { await api.flag(A, { folder: F, uid, flag: '\\Seen', value: false }); setList(l => ({ ...l, messages: l.messages.map(x => x.uid === selUid ? { ...x, seen: false } : x) })); setMessage(null); setSelUid(null); setOpenCtx(null); loadFoldersFor(A); flash('Oznaczono jako nieprzeczytane') }
      else if (act === 'archive') { const dest = uf('\\Archive'); if (!dest) return flash('Brak folderu Archiwum'); await api.move(A, { folder: F, uid, dest }); flash('Zarchiwizowano'); removeOpen() }
      else if (act === 'spam') { const dest = uf('\\Junk'); if (!dest) return flash('Brak folderu Spam'); await api.move(A, { folder: F, uid, dest }); flash('Przeniesiono do spamu'); removeOpen() }
      else if (act === 'delete') { await api.del(A, { folder: F, uid }); flash('Przeniesiono do kosza'); removeOpen() }
      else if (act === 'move') { await api.move(A, { folder: F, uid, dest: arg }); flash('Przeniesiono'); removeOpen() }
    } catch (e: any) { flash('Błąd: ' + (e?.body?.detail || e.message)) }
  }

  /// Ten sam skutek co na `list`, ale na drzewie wątków. Widok „Wątki" rysuje
  /// wiersze z `threadList`, nie z `list` — bez tego usunięte hurtem wiadomości
  /// zostawały na ekranie aż do ręcznego odświeżenia.
  const applyThreads = (act: string, dotyczy: (uid: number) => boolean) => setThreadList(t => {
    if (!t.threads.length) return t
    const znika = act === 'delete' || act === 'spam' || act === 'archive'
    const przerob = (m: any) => act === 'read' ? { ...m, seen: true } : act === 'unread' ? { ...m, seen: false } : act === 'flag' ? { ...m, flagged: true } : m
    const grupy = t.threads.map(g => {
      const msgs = znika ? g.messages.filter((m: any) => !dotyczy(m.uid)) : g.messages.map((m: any) => dotyczy(m.uid) ? przerob(m) : m)
      const ubylo = g.messages.length - msgs.length
      return { ...g, messages: msgs, count: Math.max(0, (g.count ?? g.messages.length) - ubylo), unseen: msgs.filter((m: any) => !m.seen).length }
    }).filter(g => g.messages.length > 0)
    return { totalThreads: Math.max(0, t.totalThreads - (t.threads.length - grupy.length)), threads: grupy }
  })

  async function onBulk(act: string) {
    const sel = [...selected]; if (!sel.length) return
    // Usuwanie hurtem jest nieodwracalne w skutkach dla wykazu (wiadomości lecą do
    // kosza) i bywa uruchamiane po zaznaczeniu, którego Operator nie chciał —
    // przy więcej niż jednej pozycji pytamy.
    if (act === 'delete' && sel.length > 1 && !confirm(`Przenieść ${sel.length} wiadomości do kosza?`)) return
    // Optymistyczna aktualizacja listy BEZ przeładowania — zachowuje pozycję przewijania.
    const applyLocal = () => {
      setList(l => {
        if (act === 'delete' || act === 'spam' || act === 'archive') return { total: Math.max(0, l.total - sel.length), messages: l.messages.filter(x => !selected.has(x.uid)) }
        if (act === 'read') return { ...l, messages: l.messages.map(x => selected.has(x.uid) ? { ...x, seen: true } : x) }
        if (act === 'unread') return { ...l, messages: l.messages.map(x => selected.has(x.uid) ? { ...x, seen: false } : x) }
        if (act === 'flag') return { ...l, messages: l.messages.map(x => selected.has(x.uid) ? { ...x, flagged: true } : x) }
        return l
      })
      applyThreads(act, uid => selected.has(uid))
    }
    try {
      if (act === 'pdf') { window.print(); return }
      if (unified || (list.messages as any[]).some(m => m._acct)) {   // scalone wyniki (wspólna skrzynka / szukanie po kontach): grupuj po koncie
        // grupuj po koncie i folderze źródłowym (wyniki /search pochodzą z różnych folderów)
        const byKey = new Map<string, { aid: string; fld: string; uids: number[] }>()
        for (const m of list.messages as any[]) if (selected.has(m.uid) && m._acct) { const fld = m._folder || 'INBOX'; const k = m._acct + '|' + fld; const g = byKey.get(k) || { aid: m._acct as string, fld, uids: [] as number[] }; g.uids.push(m._uid); byKey.set(k, g) }
        for (const { aid, fld, uids } of byKey.values()) {
          const jf = (foldersByAccount[aid] || [])
          if (act === 'read') await api.bulkFlag(aid, { folder: fld, uids, flag: '\\Seen', value: true })
          else if (act === 'unread') await api.bulkFlag(aid, { folder: fld, uids, flag: '\\Seen', value: false })
          else if (act === 'flag') await api.bulkFlag(aid, { folder: fld, uids, flag: '\\Flagged', value: true })
          else if (act === 'spam') { const d = jf.find(f => f.specialUse === '\\Junk')?.path; if (d && d !== fld) await api.bulkMove(aid, { folder: fld, uids, dest: d }) }
          else if (act === 'archive') { const d = jf.find(f => f.specialUse === '\\Archive')?.path; if (d && d !== fld) await api.bulkMove(aid, { folder: fld, uids, dest: d }) }
          else if (act === 'delete') await api.bulkDelete(aid, { folder: fld, uids })
        }
        flash(act === 'delete' ? `Usunięto ${sel.length}` : 'Gotowe')
        applyLocal(); setSelected(new Set()); accounts.forEach(a => loadFoldersFor(a.id)); return
      }
      const uids = sel
      if (act === 'read') { await api.bulkFlag(accountId, { folder, uids, flag: '\\Seen', value: true }); flash('Oznaczono przeczytane') }
      else if (act === 'unread') { await api.bulkFlag(accountId, { folder, uids, flag: '\\Seen', value: false }); flash('Oznaczono nieprzeczytane') }
      else if (act === 'spam') { const dest = useFolder('\\Junk'); if (!dest) return flash('Brak folderu Spam'); await api.bulkMove(accountId, { folder, uids, dest }); flash('Przeniesiono do spamu') }
      else if (act === 'flag') { await api.bulkFlag(accountId, { folder, uids, flag: '\\Flagged', value: true }); flash('Oflagowano') }
      else if (act === 'archive') { const dest = useFolder('\\Archive'); if (!dest) return flash('Brak Archiwum'); await api.bulkMove(accountId, { folder, uids, dest }); flash(`Zarchiwizowano ${uids.length}`) }
      else if (act === 'delete') { await api.bulkDelete(accountId, { folder, uids }); flash(`Usunięto ${uids.length}`) }
      applyLocal(); setSelected(new Set()); refreshFolders()
    } catch (e: any) { flash('Błąd: ' + (e?.body?.detail || e.message)) }
  }

  // ---- folder & account operations ----
  async function addFolder() {
    const name = prompt('Nazwa nowego folderu:'); if (!name) return
    try { await api.createFolder(accountId, name.trim()); flash('Utworzono folder'); refreshFolders() } catch (e: any) { flash('Błąd: ' + (e?.body?.detail || e.message)) }
  }
  function folderCtx(e: React.MouseEvent, f: Folder) {
    e.preventDefault(); e.stopPropagation()
    setCtx({ x: e.clientX, y: e.clientY, items: [
      { label: 'Nowy podfolder', icon: 'ic-plus', on: async () => { const n = prompt('Nazwa podfolderu:'); if (n) { try { await api.createFolder(accountId, f.path + (f.delimiter || '/') + n.trim()); refreshFolders(); flash('Utworzono') } catch (er: any) { flash('Błąd: ' + (er?.body?.detail || er.message)) } } } },
      { label: 'Zmień nazwę', icon: 'ic-edit', on: async () => { const n = prompt('Nowa nazwa:', f.name); if (n && n !== f.name) { const parent = f.path.includes(f.delimiter || '/') ? f.path.slice(0, f.path.lastIndexOf(f.delimiter || '/') + 1) : ''; try { await api.renameFolder(accountId, f.path, parent + n.trim()); refreshFolders(); flash('Zmieniono nazwę') } catch (er: any) { flash('Błąd: ' + (er?.body?.detail || er.message)) } } } },
      { label: 'Oznacz wszystko jako przeczytane', icon: 'ic-mailopen', on: async () => { try { await api.markFolderSeen(accountId, f.path); refreshFolders(); if (folder === f.path) loadList(); flash('Oznaczono') } catch (er: any) { flash('Błąd: ' + (er?.body?.detail || er.message)) } } },
      { label: 'Opróżnij folder', icon: 'ic-archive', on: async () => { if (confirm(`Opróżnić „${f.name}"?`)) { try { await api.emptyFolder(accountId, f.path); refreshFolders(); if (folder === f.path) loadList(); flash('Opróżniono') } catch (er: any) { flash('Błąd: ' + (er?.body?.detail || er.message)) } } } },
      { label: 'Usuń folder', icon: 'ic-trash', danger: true, on: async () => { if (confirm(`Usunąć folder „${f.name}"?`)) { try { await api.deleteFolder(accountId, f.path); refreshFolders(); flash('Usunięto') } catch (er: any) { flash('Błąd: ' + (er?.body?.detail || er.message)) } } } },
    ] })
  }
  function accountCtx(e: React.MouseEvent, a: Account) {
    e.preventDefault(); e.stopPropagation()
    setCtx({ x: e.clientX, y: e.clientY, items: [
      { label: 'Zmień wyświetlaną nazwę', icon: 'ic-edit', on: () => { const n = prompt('Nazwa konta:', labelOf(a)); if (n != null) savePrefs({ ...prefs, acctNames: { ...(prefs.acctNames || {}), [a.id]: n.trim() } }) } },
      { label: 'Ustawienia konta (edytuj, hasło)', icon: 'ic-gear', on: () => setEditAccount(a) },
      { label: 'Usuń konto', icon: 'ic-trash', danger: true, on: async () => { if (confirm(`Usunąć konto ${a.email}?`)) { try { await api.deleteAccount(a.id); flash('Usunięto konto'); loadAccounts() } catch (er: any) { flash('Błąd: ' + (er?.body?.detail || er.message)) } } } },
    ] })
  }
  function rowCtx(e: React.MouseEvent, m: any) {
    e.preventDefault(); e.stopPropagation()
    const accId = m._acct || accountId, fld = m._folder || (m._acct ? 'INBOX' : folder), realUid = m._uid ?? m.uid
    const jf = () => (foldersByAccount[accId] || [])
    const labelItems = LABELS.map(lab => ({ label: ((m.flags || []).includes('Danaco_' + lab.id) ? '✓ ' : '') + lab.name, icon: 'ic-tag', dot: lab.color, on: () => labelToggle(m, lab) }))
    setCtx({ x: e.clientX, y: e.clientY, items: [
      { label: 'Otwórz', icon: 'ic-mailopen', on: () => openMsg(m) },
      { label: m.seen ? 'Oznacz nieprzeczytane' : 'Oznacz przeczytane', icon: 'ic-mail', on: async () => { await api.flag(accId, { folder: fld, uid: realUid, flag: '\\Seen', value: !m.seen }); setList(l => ({ ...l, messages: l.messages.map(x => x.uid === m.uid ? { ...x, seen: !m.seen } : x) })); loadFoldersFor(accId) } },
      { label: m.flagged ? 'Usuń flagę' : 'Oflaguj', icon: 'ic-flag', on: () => toggleStar(m) },
      ...labelItems,
      { label: LABELS.length ? 'Zarządzaj etykietami…' : 'Utwórz etykietę…', icon: 'ic-tag', on: () => setShowLabels(true) },
      { label: 'Archiwizuj', icon: 'ic-archive', on: async () => { const d = jf().find(f => f.specialUse === '\\Archive')?.path; if (d) { await api.move(accId, { folder: fld, uid: realUid, dest: d }); setList(l => ({ total: Math.max(0, l.total - 1), messages: l.messages.filter(x => x.uid !== m.uid) })); loadFoldersFor(accId) } } },
      { label: 'Usuń', icon: 'ic-trash', danger: true, on: async () => { await api.del(accId, { folder: fld, uid: realUid }); setList(l => ({ total: Math.max(0, l.total - 1), messages: l.messages.filter(x => x.uid !== m.uid) })); loadFoldersFor(accId) } },
    ] })
  }

  const doLogout = () => { if (confirm('Wylogować się z Danaco Mail?')) api.logout().finally(() => onLogout()) }
  function plikMenu(e: React.MouseEvent) {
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
      { label: user.displayName || user.email, icon: 'ic-users', on: () => {} },
      { label: 'Ustawienia', icon: 'ic-gear', on: () => setShowSettings(true) },
      { label: 'Wyloguj się', icon: 'ic-x', danger: true, on: doLogout },
    ] })
  }
  function moveMenu(e: React.MouseEvent) { e.stopPropagation(); if (!message) { flash('Wybierz wiadomość'); return } setCtx({ x: e.clientX, y: e.clientY, items: folders.filter(f => f.path !== folder).slice(0, 14).map(f => ({ label: folderLabel(f), icon: 'ic-folder', on: () => action('move', f.path) })) }) }
  function newMenu(e: React.MouseEvent) { e.stopPropagation(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setCtx({ x: r.left, y: r.bottom + 4, items: [
    { label: 'Nowa wiadomość', icon: 'ic-edit', on: () => openCompose('new') },
    { label: 'Nowe wydarzenie', icon: 'ic-cal', on: () => setModule('calendar') },
    { label: 'Nowe zadanie', icon: 'ic-task', on: () => setModule('tasks') },
    { label: 'Nowy kontakt', icon: 'ic-users', on: () => setModule('contacts') },
  ] }) }
  function categorizeMenu(e: React.MouseEvent) { e.stopPropagation(); if (!message) { flash('Wybierz wiadomość'); return } const cats = (prefs?.categories || [{ id: 'c1', name: 'Sprawy bieżące', color: '#1AB4EA' }, { id: 'c2', name: 'Ważne / pilne', color: '#E8B500' }, { id: 'c3', name: 'Faktury', color: '#c0453f' }]); setCtx({ x: e.clientX, y: e.clientY, items: [...cats.map((c: any) => ({ label: c.name, icon: 'ic-tag', on: () => { savePrefs({ ...prefs, msgCat: { ...(prefs.msgCat || {}), [folder + ':' + message.uid]: c.id } }); flash('Kategoria: ' + c.name) } })), { label: 'Zarządzaj kategoriami…', icon: 'ic-gear', on: () => setShowSettings(true) }] }) }
  function snoozeMenu(e: React.MouseEvent) { e.stopPropagation(); if (!message) { flash('Wybierz wiadomość'); return } const opts = ['Za godzinę', 'Dziś wieczorem', 'Jutro rano', 'Przyszły tydzień']; setCtx({ x: e.clientX, y: e.clientY, items: opts.map(label => ({ label, icon: 'ic-clock', on: () => { savePrefs({ ...prefs, snoozed: { ...(prefs.snoozed || {}), [folder + ':' + message.uid]: label } }); flash('Odłożono: ' + label) } })) }) }
  function pinMsg() { if (!message) { flash('Wybierz wiadomość'); return } const p = prefs?.pinned || {}; const key = folder + ':' + message.uid; const next = { ...p }; if (next[key]) delete next[key]; else next[key] = true; savePrefs({ ...prefs, pinned: next }); flash(next[key] ? 'Przypięto' : 'Odpięto') }
  function filterMenu(e: React.MouseEvent) { e.stopPropagation(); setCtx({ x: e.clientX, y: e.clientY, items: ([['all', 'Wszystkie'], ['unread', 'Nieprzeczytane'], ['flagged', 'Oflagowane'], ['attach', 'Z załącznikami']] as const).map(([v, l]) => ({ label: (filt === v ? '✓ ' : '') + l, icon: 'ic-sort', on: () => setFilt(v) })) }) }
  const onSearchKey = (e: KeyboardEvent) => { if (e.key === 'Enter') { setSearch(searchInput.trim()); setModule('mail') } }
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
  // Drag & drop wiadomości na folder w pasku bocznym (tylko w obrębie tego samego konta)
  const onDropFolder = (accId: string, path: string) => {
    const d = dragRef.current; dragRef.current = null; setDropPath('')
    if (!d) return
    if (accId !== d.acct) return flash('Nie można przenosić między różnymi kontami')
    if (path === d.folder) return
    api.move(d.acct, { folder: d.folder, uid: d.uid, dest: path })
      .then(() => { setList(l => ({ total: Math.max(0, l.total - 1), messages: l.messages.filter(x => x.uid !== d.rowUid) })); applyThreads('delete', uid => uid === d.rowUid); if (selUid === d.rowUid) { setMessage(null); setSelUid(null); setOpenCtx(null) }; loadFoldersFor(accId); flash('Przeniesiono') })
      .catch(() => flash('Nie udało się przenieść'))
  }
  const filterByLabel = (lab: { id: string; name: string }) => { const q = 'label:Danaco_' + lab.id; setUnified(false); setSearchInput(q); setSearch(q); setModule('mail'); if (typeof window !== 'undefined' && window.innerWidth < 820) setFpaneHide(true) }
  const cur = folders.find(f => f.path === folder)
  const labelSearch = /^label:Danaco_(\w+)$/.exec(search)
  const title = unified ? 'Wszystkie odebrane' : (labelSearch ? `Etykieta: ${LABELS.find(l => l.id === labelSearch[1])?.name || '…'}` : (search ? `Wyniki: „${search}"` : (cur ? folderLabel(cur) : folder)))
  const totalUnseen = folders.reduce((s, f) => s + (f.unseen || 0), 0)
  const filteredRows = filt === 'all' ? list.messages : list.messages.filter(m => filt === 'unread' ? !m.seen : filt === 'flagged' ? m.flagged : m.hasAttachments)
  const prevUnseen = useRef(0)
  useEffect(() => {
    if (totalUnseen > prevUnseen.current && prevUnseen.current > 0 && prefs?.notify?.desktop !== false && typeof Notification !== 'undefined') {
      if (Notification.permission === 'granted') {
        const nu = prefs?.notify?.preview !== false ? list.messages.find(m => !m.seen) : null   // podgląd najnowszej nieprzeczytanej
        const body = nu ? `${nu.fromText || nu.from?.[0]?.address || ''}: ${nu.subject}` : 'Nowe wiadomości — nieprzeczytane: ' + totalUnseen
        try { new Notification('Danaco Mail', { body }) } catch { /* */ }
      }
      else if (Notification.permission === 'default') Notification.requestPermission()
    }
    prevUnseen.current = totalUnseen
  }, [totalUnseen]) // eslint-disable-line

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
        if (moves.size) { loadList(); refreshFolders() }
        else if (flagU.length || readU.length) { setList(l => ({ ...l, messages: l.messages.map(x => flagU.includes(x.uid) ? { ...x, flagged: true } : readU.includes(x.uid) ? { ...x, seen: true } : x) })); refreshFolders() }
      } catch { /* */ }
    })()
  }, [list.messages, prefs?.rules]) // eslint-disable-line

  const RAIL: { id: Module; ic: string; label: string; badge?: number }[] = [
    { id: 'mail', ic: 'ic-mail', label: 'Poczta', badge: totalUnseen },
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

  function Splitter({ on }: { on: (dx: number) => void }) {
    const start = useRef(0)
    return <div className="dm-split" onMouseDown={e => {
      start.current = e.clientX
      const mv = (ev: MouseEvent) => { on(ev.clientX - start.current); start.current = ev.clientX }
      const up = () => { window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up) }
      window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up)
    }} />
  }
  const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

  return (
    <div className="dm" data-theme={theme} data-density={prefs?.mail?.density || 'comfortable'} data-motion={prefs?.a11y?.reduceMotion ? 'reduce' : undefined} data-reading={message ? '1' : undefined}>
      <IconDefs />
      {/* RAIL */}
      <nav className="dm-rail">
        <button className="dm-rham" title="Zwiń/rozwiń panel" onClick={() => setFpaneHide(h => !h)}><Ic id="ic-menu" /></button>
        {RAIL.filter(r => (prefs?.mod?.[r.id] ?? true) !== false).map(r => (
          <button key={r.id} className={'dm-rb' + (module === r.id ? ' on' : '')} onClick={() => setModule(r.id)}>
            <Ic id={r.ic} />{r.label}{!!r.badge && <span className="bd" />}
          </button>
        ))}
        <div className="dm-rsp" />
        <button className="dm-rb" onClick={() => setShowSettings(true)}><Ic id="ic-gear" />Ustaw.</button>
        <div className="dm-rav av" title={user.email + ' — menu / wyloguj'} style={{ cursor: 'pointer' }} onClick={userMenu}>{(user.displayName || user.email)[0]?.toUpperCase()}</div>
      </nav>

      {/* RIGHT COLUMN */}
      <div className="dm-rcol">
        {/* zone 1: title bar — wąskie wyszukiwanie z prawej */}
        <header className="dm-title">
          <div className="dm-brand">Danaco <b>Mail</b></div>
          <div className="dm-tsp" />
          <div className="dm-search"><Ic id="ic-search" /><input value={searchInput} onChange={e => setSearchInput(e.target.value)} onKeyDown={onSearchKey} placeholder="Szukaj — np. from:jan temat:umowa is:unread has:attachment after:2026-01-01" />
            {(search || searchInput) && <button className="clr" title="Wyczyść" onClick={clearFilters}><Ic id="ic-x" /></button>}
          </div>
          <div className="dm-fltwrap">
            <button className={'dm-ti' + (showFilters ? ' on' : '')} title="Filtry wyszukiwania" onClick={() => setShowFilters(s => !s)}><Ic id="ic-sort" /></button>
            {showFilters && <>
              <div className="dm-popbd" onClick={() => setShowFilters(false)} />
              <div className="dm-fltpop">
                <div className="h">Wyszukiwanie zaawansowane</div>
                <label>Nadawca (od)<input value={flt2.from} onChange={e => setFlt2({ ...flt2, from: e.target.value })} placeholder="np. jan@firma.pl" /></label>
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
          <button className={'dm-ti' + (!mydayHide ? ' on' : '')} title="Mój dzień" onClick={() => setMydayHide(h => !h)}><Ic id="ic-cal" /></button>
          <button className="dm-ti" title="Powiadomienia"><Ic id="ic-bell" /><span className="bd" /></button>
          <button className="dm-ti" title="Ustawienia" onClick={() => setShowSettings(true)}><Ic id="ic-gear" /></button>
          <div className="dm-tav av" title={user.email + ' — kliknij, aby wylogować'} style={{ cursor: 'pointer' }} onClick={userMenu}>{(user.displayName || user.email)[0]?.toUpperCase()}</div>
        </header>

        {/* zone 2: ribbon */}
        <div className="dm-tabs">
          <div className="dm-tab file" onClick={plikMenu}>Plik</div>
          <div className={'dm-tab' + (tab === 'home' ? ' on' : '')} onClick={() => setTab('home')}>Strona główna</div>
          <div className={'dm-tab' + (tab === 'view' ? ' on' : '')} onClick={() => setTab('view')}>Widok</div>
          <div className={'dm-tab' + (tab === 'help' ? ' on' : '')} onClick={() => setTab('help')}>Pomoc</div>
        </div>
        {module === 'mail' && <div className="dm-tool">
          {module === 'mail' && tab === 'home' && <>
            <div className="dm-grp"><button className="dm-tb pri" onClick={() => openCompose('new')}><Ic id="ic-edit" /> Nowa wiadomość</button><button className="dm-tb ico" title="Nowy element" onClick={newMenu}><Ic id="ic-chev" cls="cv" /></button></div>
            <div className="dm-grp">
              <button className="dm-tb" onClick={() => action('delete')}><Ic id="ic-trash" /> Usuń</button>
              <button className="dm-tb" onClick={() => action('archive')}><Ic id="ic-archive" /> Archiwizuj</button>
              <button className="dm-tb" onClick={() => action('spam')}><Ic id="ic-spam" /> Zgłoś</button>
              <button className="dm-tb" onClick={moveMenu}><Ic id="ic-move" /> Przenieś do <Ic id="ic-chev" cls="cv" /></button>
            </div>
            <div className="dm-grp">
              <button className="dm-tb" onClick={() => action('reply')}><Ic id="ic-reply" /> Odpowiedz</button>
              <button className="dm-tb" onClick={() => action('replyAll')}><Ic id="ic-replyall" /> Wszystkim</button>
              <button className="dm-tb" onClick={() => action('forward')}><Ic id="ic-forward" /> Prześlij</button>
            </div>
            <div className="dm-grp">
              <button className="dm-tb" onClick={categorizeMenu}><Ic id="ic-tag" /> Kategoryzuj <Ic id="ic-chev" cls="cv" /></button>
              <button className="dm-tb" onClick={() => action('flag')}><Ic id="ic-flag" /> Oflaguj</button>
              <button className="dm-tb" onClick={() => action('unread')}><Ic id="ic-mailopen" /> Przeczytane</button>
              <button className="dm-tb" onClick={snoozeMenu}><Ic id="ic-clock" /> Odłóż <Ic id="ic-chev" cls="cv" /></button>
              <button className="dm-tb" onClick={pinMsg}><Ic id="ic-pin" /> Przypnij</button>
            </div>
            <div className="dm-grp">
              <button className="dm-tb" onClick={() => setShowSettings(true)}><Ic id="ic-rules" /> Reguły <Ic id="ic-chev" cls="cv" /></button>
              <button className="dm-tb" onClick={() => setModule('contacts')}><Ic id="ic-users" /> Grupy</button>
            </div>
            <div className="dm-grp">
              <button className="dm-tb" onClick={() => action('speak')}><Ic id="ic-bell" /> Czytaj na głos</button>
              <button className="dm-tb" onClick={() => setModule('addons')}><Ic id="ic-ai" /> Asystent AI</button>
            </div>
            <div className="dm-grp">
              <button className="dm-tb gold" onClick={() => action('print')}><Ic id="ic-pdf" /> Eksport PDF</button>
              <button className="dm-tb" onClick={() => action('print')}><Ic id="ic-print" /> Drukuj</button>
              <button className="dm-tb" onClick={() => action('translate')}><Ic id="ic-translate" /> Przetłumacz</button>
            </div>
            <div className="dm-grp" style={{ marginLeft: 'auto', borderRight: 'none' }}>
              <button className="dm-tb" onClick={filterMenu}><Ic id="ic-sort" /> Filtruj <Ic id="ic-chev" cls="cv" /></button>
              <button className="dm-tb" onClick={() => { loadList(); refreshFolders(); flash('Odświeżono') }}><Ic id="ic-refresh" /> Odśwież</button>
              <button className="dm-tb ico" title="Dostosuj pasek" onClick={() => setShowSettings(true)}><Ic id="ic-dots" /></button>
            </div>
          </>}
          {module === 'mail' && tab === 'view' && <>
            <div className="dm-grp">
              <button className="dm-tb" onClick={() => setFpaneHide(h => !h)}><Ic id="ic-inbox" /> Panel folderów</button>
              <button className="dm-tb" onClick={() => setMydayHide(h => !h)}><Ic id="ic-cal" /> Mój dzień</button>
            </div>
            <div className="dm-grp">
              <button className="dm-tb" title="Przełącz listę: płasko / wątki (konwersacje)" onClick={() => setViewMode(v => v === 'threads' ? 'flat' : 'threads')}><Ic id="ic-sort" /> Lista: {viewMode === 'threads' ? 'wątki' : 'płasko'}</button>
            </div>
            <div className="dm-grp">
              <button className="dm-tb" onClick={() => setTheme(t => t === 'dark' ? 'light' : 'dark')}><Ic id="ic-density" /> Motyw: {theme === 'dark' ? 'ciemny' : 'jasny'}</button>
              <button className="dm-tb" onClick={() => { loadList(true); refreshFolders(); flash('Zsynchronizowano') }}><Ic id="ic-refresh" /> Synchronizuj</button>
            </div>
          </>}
          {module === 'mail' && tab === 'help' && <div className="dm-grp" style={{ borderRight: 'none' }}>
            <button className="dm-tb" onClick={() => flash('Danaco Mail 1.0 · mail.danaco-core.pl')}><Ic id="ic-shield" /> O aplikacji</button>
            <button className="dm-tb" onClick={() => setShowSettings(true)}><Ic id="ic-gear" /> Ustawienia</button>
          </div>}
        </div>}

        {/* zone 3: body */}
        <div className="dm-body">
          {module === 'mail' ? <>
            {!fpaneHide && <>
              <aside className="dm-fpane" style={{ width: W.f }}>
                {accountId ? <FolderPane accounts={accounts} accountId={accountId} onAccount={setAccountId} foldersByAccount={foldersByAccount} folder={folder}
                  unified={unified} onUnified={enterUnified}
                  onFolder={selectFolder} onCompose={() => openCompose('new')} onAddAccount={() => setShowAdd(true)}
                  onAddFolder={addFolder} onFolderCtx={folderCtx} onAccountCtx={accountCtx} labelOf={labelOf}
                  onDropFolder={onDropFolder} dropPath={dropPath} setDropPath={setDropPath}
                  labels={LABELS} activeLabel={labelSearch?.[1]} onLabel={filterByLabel} onManageLabels={() => setShowLabels(true)} />
                  : <div style={{ padding: 16, color: 'var(--tx3)' }}>Dodaj konto…</div>}
              </aside>
              <Splitter on={dx => setW(w => ({ ...w, f: clamp(w.f + dx, 200, 380) }))} />
            </>}
            {(() => {
              const rp = prefs?.mail?.readingPane || 'right'
              const listInner = accountId ? <MessageList title={title} total={list.total} rows={filteredRows} loading={loadingList} odswieza={odswieza} activeUid={selUid} selected={selected}
                onSelect={openMsg} onToggleStar={toggleStar} onSelChange={setSelected} onBulk={onBulk} onRefresh={() => { loadList(true); refreshFolders() }} onRowCtx={rowCtx}
                onRowDrag={(m: any) => { dragRef.current = { acct: m._acct || accountId, folder: m._acct ? 'INBOX' : folder, uid: m._uid ?? m.uid, rowUid: m.uid } }}
                labels={LABELS}
                hasMore={hasMore} onMore={loadMore} loadingMore={loadingMore}
                threadGroups={threadsActive ? threadList.threads : undefined} viewMode={viewMode} onViewMode={setViewMode}
                folderChip={(m: any) => { if (!m._folder) return null; const f = (foldersByAccount[m._acct || accountId] || []).find(x => x.path === m._folder); return f ? folderLabel(f) : m._folder }}
                focusedTabs={false} avatars={prefs?.mail?.senderImages !== false}
                catOf={(uid: number) => { const id = prefs?.msgCat?.[folder + ':' + uid]; return (prefs?.categories || []).find((c: any) => c.id === id)?.color }}
                isPinned={(uid: number) => !!prefs?.pinned?.[folder + ':' + uid]} />
                : <div style={{ padding: 24, color: 'var(--tx3)' }}>Dodaj konto pocztowe, aby rozpocząć.</div>
              const readerInner = <ReadingPane accountId={openCtx?.acct || accountId} folder={openCtx?.folder || folder} folders={folders} message={message} loading={loadingMsg} onAction={action} show={!!message} blockImages={prefs?.priv?.remoteImages !== false} eadmin={eadminDostep} />
              if (rp === 'bottom') return <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
                <div className="dm-list" style={{ flex: '0 0 46%', minHeight: 0 }}>{listInner}</div>
                <div className="dm-readerwrap" style={{ flex: 1, minHeight: 0, marginTop: 8 }}>{readerInner}</div>
              </div>
              if (rp === 'off') return <div className="dm-list" style={{ flex: 1, minWidth: 0 }}>{listInner}</div>
              return <>
                <div className="dm-list" style={{ width: W.l, flex: 'none' }}>{listInner}</div>
                <Splitter on={dx => setW(w => ({ ...w, l: clamp(w.l + dx, 300, 620) }))} />
                <div className="dm-readerwrap">{readerInner}</div>
              </>
            })()}
            {!mydayHide && <>
              <Splitter on={dx => setW(w => ({ ...w, m: clamp(w.m - dx, 240, 420) }))} />
              <aside className="dm-myday" style={{ width: W.m }}><MyDay prefs={prefs} savePrefs={savePrefs} flash={flash} /></aside>
            </>}
          </> : <div className="dm-mod">{
            module === 'calendar' ? <Calendar flash={flash} accounts={accounts} accountId={accountId} />
              : module === 'contacts' ? <Contacts prefs={prefs} flash={flash} accounts={accounts} accountId={accountId} />
              : module === 'tasks' ? <Tasks prefs={prefs} savePrefs={savePrefs} flash={flash} />
              : module === 'pulpit' ? <Pulpit prefs={prefs} savePrefs={savePrefs} accounts={accounts} setModule={setModule} openCompose={() => openCompose('new')} eadmin={eadminDostep} />
              : module === 'serwer' && serwerDostep ? <PrzestrzenSerwerowa flash={flash} />
              : module === 'addons' ? <Addons prefs={prefs} savePrefs={savePrefs} flash={flash} eadmin={eadminDostep} uruchomWEAdminie={uruchomWEAdminie} />
              : module === 'eadmin' && eadminDostep ? <EAdmin flash={flash} prefill={eadminPrefill} onPrefill={() => setEadminPrefill(null)} />
              : <ModulePlaceholder module={module} />
          }</div>}
        </div>

        {/* zone 5: bottom bar */}
        <footer className="dm-bottom">
          <span className="b"><span className="dot" /> Połączono</span>
          <span className="b">{acct ? acct.email : 'brak konta'}</span>
          <span className="b">{title}: {list.total}</span>
          {!!totalUnseen && <span className="b">Nieprzeczytane: {totalUnseen}</span>}
          <span className="bsp" />
          <span className="b">{accounts.length} {accounts.length === 1 ? 'konto' : 'konta/kont'}</span>
          <button className="b" onClick={() => { loadList(true); refreshFolders(); flash('Zsynchronizowano') }}><Ic id="ic-refresh" cls="sm" /> Synchronizuj</button>
          <button className="b" onClick={() => setTheme(t => t === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? 'Jasny' : 'Ciemny'}</button>
        </footer>
      </div>

      {ctx && <><div className="dm-ctxback" onClick={() => setCtx(null)} /><div className="dm-ctx" style={{ left: Math.min(ctx.x, window.innerWidth - 230), top: Math.min(ctx.y, window.innerHeight - 60 - ctx.items.length * 40) }} onClick={e => e.stopPropagation()}>
        {ctx.items.map((it, i) => <button key={i} className={it.danger ? 'danger' : ''} onClick={() => { setCtx(null); it.on() }}>{it.dot ? <span className="ctxdot" style={{ background: it.dot }} /> : <Ic id={it.icon} cls="sm" />} {it.label}</button>)}
      </div></>}

      {compose && acct && <Compose accountId={accountId} accounts={accounts} init={compose} prefs={prefs} onContacts={harvestContacts} eadmin={eadminDostep} onClose={() => setCompose(null)} onSent={m => { setCompose(null); flash(m); refreshFolders() }} />}
      {prefs?.mail?.readingPane === 'off' && message && <NewWindow title={message.subject || 'Wiadomość'} w={840} h={780} onClose={() => { setMessage(null); setSelUid(null) }} render={() => <div className="dm-readerwrap" style={{ height: '100vh', border: 'none', borderRadius: 0 }}><ReadingPane accountId={openCtx?.acct || accountId} folder={openCtx?.folder || folder} folders={folders} message={message} loading={loadingMsg} onAction={action} show={!!message} blockImages={prefs?.priv?.remoteImages !== false} eadmin={eadminDostep} /></div>} />}
      {showAdd && <AccountModal onClose={() => setShowAdd(false)} onSaved={async m => { setShowAdd(false); flash(m); const accs = await loadAccounts(); if (accs.length) setAccountId(accs[accs.length - 1].id) }} />}
      {editAccount && <AccountModal account={editAccount} onClose={() => setEditAccount(null)} onSaved={async m => { setEditAccount(null); flash(m); await loadAccounts(); loadFoldersFor(editAccount.id); loadList() }} />}
      {showSettings && <SettingsView user={user} accounts={accounts} folders={folders} prefs={prefs} savePrefs={savePrefs} theme={theme} setTheme={setTheme} onClose={() => setShowSettings(false)} onLogout={onLogout} onAccountsChanged={loadAccounts} onEditAccount={a => { setShowSettings(false); setEditAccount(a) }} onAddAccount={() => { setShowSettings(false); setShowAdd(true) }} flash={flash} />}
      {showHelp && <div className="dm-popbd help" onClick={() => setShowHelp(false)}>
        <div className="dm-help" onClick={e => e.stopPropagation()}>
          <div className="hh">Skróty klawiszowe<button onClick={() => setShowHelp(false)}><Ic id="ic-x" /></button></div>
          <ul>
            <li><span><kbd>J</kbd> <kbd>K</kbd></span> następna / poprzednia wiadomość</li>
            <li><span><kbd>Enter</kbd></span> otwórz zaznaczoną</li>
            <li><span><kbd>Esc</kbd></span> wróć do listy</li>
            <li><span><kbd>R</kbd></span> odpowiedz</li>
            <li><span><kbd>A</kbd></span> odpowiedz wszystkim</li>
            <li><span><kbd>F</kbd></span> prześlij dalej</li>
            <li><span><kbd>C</kbd></span> nowa wiadomość</li>
            <li><span><kbd>E</kbd></span> archiwizuj</li>
            <li><span><kbd>S</kbd></span> oznacz gwiazdką</li>
            <li><span><kbd>U</kbd></span> oznacz jako nieprzeczytane</li>
            <li><span><kbd>Del</kbd> <kbd>#</kbd></span> usuń (do kosza)</li>
            <li><span><kbd>/</kbd></span> szukaj</li>
            <li><span><kbd>?</kbd></span> ta pomoc</li>
          </ul>
          <div className="tip">Wskazówka: w wyszukiwarce działają operatory — <code>from:</code> <code>to:</code> <code>subject:</code> <code>is:unread</code> <code>has:attachment</code> <code>after:2026-01-01</code>. Możesz też przeciągnąć wiadomość na folder, aby ją przenieść.</div>
        </div>
      </div>}
      {showLabels && <div className="dm-popbd help" onClick={() => setShowLabels(false)}>
        <div className="dm-lblmgr" onClick={e => e.stopPropagation()}>
          <div className="hh">Etykiety<button onClick={() => setShowLabels(false)}><Ic id="ic-x" /></button></div>
          <div className="body">
            {LABELS.length === 0 && <div className="empty">Nie masz jeszcze etykiet. Utwórz pierwszą, aby kolorowo oznaczać wiadomości — zapisują się na serwerze i są widoczne także w innych programach pocztowych.</div>}
            {LABELS.map(lab => (
              <div key={lab.id} className="lrow">
                <span className="sw big" style={{ background: lab.color }} />
                <input value={lab.name} maxLength={24} onChange={e => savePrefs({ ...prefs, labels: LABELS.map(x => x.id === lab.id ? { ...x, name: e.target.value } : x) })} />
                <div className="pal">{PALETTE.map(c => <button key={c} className={'sw' + (lab.color === c ? ' on' : '')} style={{ background: c }} title="Zmień kolor" onClick={() => savePrefs({ ...prefs, labels: LABELS.map(x => x.id === lab.id ? { ...x, color: c } : x) })} />)}</div>
                <button className="del" title="Usuń etykietę" onClick={() => savePrefs({ ...prefs, labels: LABELS.filter(x => x.id !== lab.id) })}><Ic id="ic-trash" /></button>
              </div>
            ))}
          </div>
          <div className="foot">
            <button className="dm-rb2 p" onClick={() => { const id = 'l' + Math.random().toString(36).slice(2, 8); savePrefs({ ...prefs, labels: [...LABELS, { id, name: 'Nowa etykieta', color: PALETTE[LABELS.length % PALETTE.length] }] }) }}><Ic id="ic-plus" /> Dodaj etykietę</button>
          </div>
        </div>
      </div>}
      {toast && <div className="dm-toast">{toast}</div>}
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
        <div><b style={{ fontSize: 16 }}>{names[module]}</b><br />Moduł aktywny w kolejnym wdrożeniu — szkielet i pasek sekcyjny już działają.</div>
      </div>
    </div>
  )
}
