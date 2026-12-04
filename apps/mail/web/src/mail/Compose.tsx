// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import { useRef, useState, useEffect } from 'react'
import type { Account } from '../types'
import { api } from '../api'
import { Ic } from './icons'
import { AddrInput, type AddrHandle, type Contact } from './AddrInput'
import { dialog } from './Dialog'
import { errText, escapeHtml, parseAddrs, playTone } from './util'

export interface ComposeInit { fromId?: string; to?: string; cc?: string; subject?: string; html?: string; inReplyTo?: string; references?: string[] }
type Att = { filename: string; contentBase64: string; contentType: string; size: number }
type Sig = { id: string; name: string; html: string }

const FONTS = ['Manrope', 'Arial', 'Arial Black', 'Baskerville', 'Bookman Old Style', 'Calibri', 'Cambria', 'Candara', 'Century Gothic', 'Comic Sans MS', 'Consolas', 'Constantia', 'Corbel', 'Courier New', 'Didot', 'Franklin Gothic', 'Futura', 'Garamond', 'Georgia', 'Gill Sans', 'Helvetica', 'Impact', 'Lato', 'Lucida Console', 'Lucida Sans', 'Monaco', 'Montserrat', 'Open Sans', 'Optima', 'Palatino Linotype', 'Plus Jakarta Sans', 'PT Sans', 'Roboto', 'Rockwell', 'Segoe Print', 'Segoe Script', 'Segoe UI', 'Source Sans Pro', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana']
const SIZES = (() => { const a: number[] = []; for (let i = 5; i <= 16; i++) a.push(i); for (let i = 18; i <= 36; i += 2) a.push(i); for (let i = 40; i <= 65; i += 5) a.push(i); return a })()
const STATIONERY: { id: string; name: string; style: Record<string, string> }[] = [
  { id: 'none', name: 'Brak papeterii', style: {} },
  { id: 'clean', name: 'Danaco — czysta', style: { fontFamily: 'Manrope, sans-serif', color: '#1b2433' } },
  { id: 'navy', name: 'Danaco — granat', style: { fontFamily: 'Georgia, serif', color: '#16243f', background: '#f7f9fc' } },
  { id: 'warm', name: 'Ciepła kość', style: { fontFamily: 'Georgia, serif', color: '#3a2e1a', background: '#fbf7ef' } },
]
const EMO = ['😀', '😁', '😂', '🙂', '😉', '😊', '😍', '😘', '🤩', '🤔', '🙃', '😎', '🥳', '🤝', '👍', '👎', '👏', '🙏', '💪', '✅', '❌', '⚠️', '❗', '❓', '💡', '📌', '📎', '📅', '📞', '✉️', '📧', '💼', '📈', '📊', '💰', '🏨', '⚖️', '🔑', '🔒', '⭐', '🔥', '🎉', '❤️', '☕', '🚀']
const ext = (n: string) => (n.split('.').pop() || '?').slice(0, 4)
const MAX_TOTAL_MB = 18   // serwer przyjmuje JSON do 25 MB, a base64 powiększa pliki o ok. 37%
const ATTACH_HINT = /załącz|załącznik|w załączeniu|attach/i

const sigFor = (prefs: any, sigs: Sig[], accId: string): Sig | undefined => sigs.find(x => x.id === (prefs?.sigByAccount?.[accId] || prefs?.defaultSigId)) || sigs[0]
const sigBlock = (s?: Sig) => s ? `<div data-dm-sig="${escapeHtml(s.id)}">${s.html}</div>` : ''

export function Compose({ accountId, accounts, init, onClose, onSent, prefs, win, eadmin, onContacts }: {
  accountId: string; accounts: Account[]; init: ComposeInit; onClose: () => void; onSent: (msg: string) => void; prefs?: any; win?: Window; onContacts?: (emails: string[]) => void; eadmin?: boolean
}) {
  const [fromId, setFromId] = useState(init.fromId || accountId)
  const [showOpts, setShowOpts] = useState(false)
  const [to, setTo] = useState<string[]>(() => parseAddrs(init.to || '').ok)
  const [cc, setCc] = useState<string[]>(() => parseAddrs(init.cc || '').ok)
  const [bcc, setBcc] = useState<string[]>([])
  const toRef = useRef<AddrHandle>(null), ccRef = useRef<AddrHandle>(null), bccRef = useRef<AddrHandle>(null)
  const [showCc, setShowCc] = useState(!!init.cc || prefs?.compose?.alwaysCc === true || prefs?.compose?.alwaysBcc === true)
  const [subject, setSubject] = useState(init.subject || '')
  const [busy, setBusy] = useState(''); const [err, setErr] = useState(''); const [atts, setAtts] = useState<Att[]>([])
  const [stat, setStat] = useState('none'); const [priority, setPriority] = useState('normal'); const [sens, setSens] = useState('normal')
  const [pending, setPending] = useState<number | null>(null); const sendTimer = useRef<any>(null)
  const [receipt, setReceipt] = useState(prefs?.track?.readReceipt === true); const [replyTo, setReplyTo] = useState(''); const [showReply, setShowReply] = useState(false)
  const bodyRef = useRef<HTMLDivElement>(null)
  const lastDraft = useRef<number | undefined>(undefined)   // UID ostatniej roboczej (autozapis nadpisuje)
  const savedSnap = useRef('')                              // stan ostatnio zapisanej roboczej — autozapis tylko po zmianie
  const sigs: Sig[] = prefs?.signatures || []
  const doc = win?.document || document
  const acct = accounts.find(a => a.id === fromId)
  const [showSched, setShowSched] = useState(false); const [sendAt, setSendAt] = useState('')
  const [showEmoji, setShowEmoji] = useState(false); const [spell, setSpell] = useState(prefs?.compose?.spellcheck !== false)
  const [dropHint, setDropHint] = useState(false)
  const [note, setNote] = useState(''); const noteT = useRef<any>(null)
  const flashLocal = (m: string) => { setNote(m); clearTimeout(noteT.current); noteT.current = setTimeout(() => setNote(''), 2500) }
  const title = init.subject?.startsWith('Fwd:') ? 'Przekazywanie wiadomości' : init.inReplyTo ? 'Odpowiedź' : 'Nowa wiadomość'

  // Podpowiedzi adresatów: serwerowa książka kontaktów (CardDAV) + adresy zebrane z pisanych wiadomości.
  // Brak DAV (np. konto OVH) ignorujemy po cichu.
  const [srvContacts, setSrvContacts] = useState<Contact[]>([])
  useEffect(() => {
    let alive = true
    api.contacts(fromId)
      .then((r: any) => { if (alive) setSrvContacts(((r?.contacts || []) as any[]).flatMap(c => ((c.emails || []) as string[]).map(email => ({ email, name: c.fn as string })))) })
      .catch(() => { if (alive) setSrvContacts([]) })
    return () => { alive = false }
  }, [fromId])
  const contacts: Contact[] = (() => {
    const seen = new Set<string>(), out: Contact[] = []
    for (const c of [...srvContacts, ...((prefs?.contacts || []) as string[]).map(email => ({ email }))]) { const k = c.email.toLowerCase(); if (!seen.has(k)) { seen.add(k); out.push(c) } }
    return out
  })()
  const suggest = prefs?.addr?.autoComplete !== false

  // Treść początkowa: podpis (w znaczniku, żeby dało się go podmienić przy zmianie konta „Od”) i cytat.
  useEffect(() => {
    if (!bodyRef.current) return
    const sig = sigBlock(sigFor(prefs, sigs, fromId))
    const quote = init.html || ''
    const pos = prefs?.compose?.sigPosition || 'above'
    let html: string
    if (!quote) html = '<p><br></p>' + (sig ? `<br><br>${sig}` : '')                  // nowa wiadomość: podpis na dole
    else if (pos === 'below') html = '<p><br></p>' + quote + (sig ? `<br><br>${sig}` : '') // odpowiedź: podpis pod cytatem
    else html = '<p><br></p>' + (sig ? `${sig}<br>` : '') + quote                     // odpowiedź: podpis nad cytatem (domyślnie)
    bodyRef.current.innerHTML = html
    if (to.length || init.inReplyTo) { const el = bodyRef.current; el.focus(); const r = document.createRange(); r.setStart(el, 0); r.collapse(true); const s = window.getSelection(); s?.removeAllRanges(); s?.addRange(r) }
    savedSnap.current = snapshot()
  }, []) // eslint-disable-line

  // Zmiana konta „Od” podmienia podpis, o ile nadal stoi w treści w swoim znaczniku.
  function changeFrom(id: string) {
    setFromId(id)
    const el = bodyRef.current?.querySelector<HTMLElement>('[data-dm-sig]'); if (!el) return
    const ns = sigFor(prefs, sigs, id)
    if (ns && ns.id !== el.dataset.dmSig) { el.dataset.dmSig = ns.id; el.innerHTML = ns.html }
  }

  const cmd = (c: string, v?: string) => { doc.execCommand(c, false, v); bodyRef.current?.focus() }
  function setSize(px: number) {
    doc.execCommand('styleWithCSS', false, 'true'); doc.execCommand('fontSize', false, '7')
    bodyRef.current?.querySelectorAll('font[size="7"]').forEach(el => { const sp = doc.createElement('span'); sp.style.fontSize = px + 'px'; sp.innerHTML = (el as HTMLElement).innerHTML; el.replaceWith(sp) })
    bodyRef.current?.focus()
  }
  async function insertTable() {
    const r = +(await dialog.prompt('Liczba wierszy:', '3', 'Dalej') || 0), c = +(await dialog.prompt('Liczba kolumn:', '3', 'Wstaw') || 0)
    if (!r || !c) return
    let h = '<table style="border-collapse:collapse;width:100%">'
    for (let i = 0; i < r; i++) { h += '<tr>'; for (let j = 0; j < c; j++) h += '<td style="border:1px solid #c8d2e0;padding:6px;min-width:40px">&nbsp;</td>'; h += '</tr>' }
    cmd('insertHTML', h + '</table><p><br></p>')
  }
  const totalMb = (extra = 0) => (atts.reduce((s, a) => s + a.size, 0) + extra) / 1048576
  const limitMb = Math.min(Number(prefs?.att?.maxMb) || MAX_TOTAL_MB, MAX_TOTAL_MB)
  async function addFiles(files: FileList | File[] | null, asImage = false) {
    if (!files) return
    for (const f of Array.from(files)) {
      if (totalMb(f.size) > limitMb) { setErr(`Plik „${f.name}” przekracza limit wiadomości (${limitMb} MB łącznie).`); continue }
      const dataUrl = await new Promise<string>(res => { const r = new FileReader(); r.onload = () => res(r.result as string); r.readAsDataURL(f) })
      if (asImage && f.type.startsWith('image/')) { cmd('insertImage', dataUrl); continue }
      setAtts(a => [...a, { filename: f.name, contentBase64: dataUrl.split(',')[1] || '', contentType: f.type || 'application/octet-stream', size: f.size }])
    }
  }
  async function pasteFiles(e: React.ClipboardEvent) {
    const imgs = Array.from(e.clipboardData.files).filter(f => f.type.startsWith('image/'))
    if (!imgs.length) return
    e.preventDefault(); await addFiles(imgs, true)
  }
  function recipients() {
    const t = toRef.current?.flush() ?? to, c = ccRef.current?.flush() ?? cc, b = bccRef.current?.flush() ?? bcc
    return { to: t, cc: c, bcc: b }
  }
  function payload(rcp = { to, cc, bcc }) {
    const clone = bodyRef.current?.cloneNode(true) as HTMLElement | undefined
    clone?.querySelectorAll('[data-dm-sig]').forEach(el => el.removeAttribute('data-dm-sig'))
    const inner = clone?.innerHTML || ''
    const st = STATIONERY.find(s => s.id === stat)?.style || {}
    const styleStr = Object.entries(st).map(([k, v]) => `${k.replace(/[A-Z]/g, m => '-' + m.toLowerCase())}:${v}`).join(';')
    return {
      to: rcp.to.filter(a => parseAddrs(a).ok.length), cc: rcp.cc.filter(a => parseAddrs(a).ok.length), bcc: rcp.bcc.filter(a => parseAddrs(a).ok.length), subject,
      html: styleStr ? `<div style="${styleStr};padding:4px">${inner}</div>` : inner, text: bodyRef.current?.innerText || '',
      inReplyTo: init.inReplyTo, references: init.references,
      priority, sensitivity: sens, readReceipt: receipt, replyTo: replyTo || undefined,
      attachments: atts.map(({ filename, contentBase64, contentType }) => ({ filename, contentBase64, contentType })),
    }
  }
  function snapshot() {
    return JSON.stringify([to, cc, bcc, subject, bodyRef.current?.innerHTML || '', atts.map(a => a.filename + a.size), fromId])
  }
  const hasContent = () => !!((bodyRef.current?.innerText || '').trim() || subject.trim() || to.length || cc.length || bcc.length || atts.length)
  // Treść zmieniona względem ostatniego zapisu — poza podpisem wstawionym automatycznie.
  const changed = () => snapshot() !== savedSnap.current

  // Autozapis wersji roboczej co 30 s — tylko gdy coś się zmieniło od ostatniego zapisu.
  const saveRef = useRef<() => void>(() => {})
  saveRef.current = () => {
    if (!hasContent() || busy || pending != null || !changed()) return
    const snap = snapshot()
    api.saveDraft(fromId, { ...payload(), replaceUid: lastDraft.current }).then((r: any) => { savedSnap.current = snap; if (r?.uid) lastDraft.current = r.uid }).catch(() => {})
  }
  useEffect(() => {
    if (prefs?.compose?.autosave === false) return
    const t = setInterval(() => saveRef.current(), 30000)
    return () => clearInterval(t)
  }, [prefs?.compose?.autosave]) // eslint-disable-line

  async function doSend(rcp: { to: string[]; cc: string[]; bcc: string[] }) {
    // Okno mogło zniknąć w trakcie odliczania — wtedy `payload()` zwróciłby pustą
    // treść. Lepiej nie wysłać nic niż wysłać pustą wiadomość.
    if (!bodyRef.current) return
    setBusy('send')
    try {
      await api.send(fromId, { ...payload(rcp), draftUid: lastDraft.current }); if (prefs?.addr?.autoAdd !== false) onContacts?.([...rcp.to, ...rcp.cc, ...rcp.bcc])
      if (prefs?.sound?.enabled && prefs?.sound?.sent !== false) playTone('sent', prefs?.sound?.volume)
      onSent('Wiadomość wysłana.')
    } catch (ex: any) { setErr('Nie udało się wysłać: ' + errText(ex)); setBusy('') }
  }
  async function send() {
    setErr('')
    const rcp = recipients()
    if (rcp.to.length === 0 && rcp.cc.length === 0 && rcp.bcc.length === 0) { setErr('Podaj co najmniej jednego odbiorcę.'); return }
    const bad = [...rcp.to, ...rcp.cc, ...rcp.bcc].filter(a => !parseAddrs(a).ok.length)
    if (bad.length) { setErr('Popraw nieprawidłowy adres: ' + bad[0]); return }
    if (rcp.to.length === 0) { setErr('Dodaj odbiorcę w polu „Do”.'); return }
    if (!subject.trim() && !(await dialog.confirm('Wiadomość nie ma tematu. Wysłać mimo to?', { ok: 'Wyślij' }))) return
    const mine = (bodyRef.current?.innerText || '').split('\n').filter(l => !l.trim().startsWith('>')).join(' ')
    if (prefs?.compose?.attachWarn !== false && atts.length === 0 && ATTACH_HINT.test(mine) && !bodyRef.current?.querySelector('img') && !(await dialog.confirm('W treści wspomniano o załączniku, ale nie dodano żadnego pliku. Wysłać mimo to?', { ok: 'Wyślij' }))) return
    const undo = prefs?.compose?.undoSend ?? 5
    if (undo > 0) { let left = undo; setPending(left); sendTimer.current = setInterval(() => { left -= 1; setPending(left); if (left <= 0) { clearInterval(sendTimer.current); sendTimer.current = null; setPending(null); doSend(rcp) } }, 1000); return }
    doSend(rcp)
  }
  function cancelSend() { if (sendTimer.current) { clearInterval(sendTimer.current); sendTimer.current = null }; setPending(null) }
  // Odliczanie „cofnij wysyłkę” żyło poza Reactem: zamknięcie okna go nie gasiło.
  // Po zamknięciu `bodyRef.current` jest już pusty, więc odliczanie kończyło się
  // wysłaniem PUSTEJ wiadomości do adresata. Gasimy je przy odmontowaniu.
  useEffect(() => () => { if (sendTimer.current) clearInterval(sendTimer.current) }, [])
  /// Zamknięcie okna: przerywa odliczanie i pyta, jeśli jest co stracić.
  async function requestClose() {
    if (sendTimer.current) { cancelSend(); flashLocal('Wysyłka przerwana — wiadomość została w oknie.'); return }
    if (hasContent() && changed() && !(await dialog.confirm('Zamknąć okno wiadomości? Niezapisana treść przepadnie.', { ok: 'Zamknij', danger: true }))) return
    onClose()
  }
  async function draft() {
    setBusy('draft')
    try { const snap = snapshot(); const r: any = await api.saveDraft(fromId, { ...payload(recipients()), replaceUid: lastDraft.current }); savedSnap.current = snap; if (r?.uid) lastDraft.current = r.uid; setErr(''); flashLocal('Zapisano w Roboczych.') }
    catch (ex: any) { setErr('Nie zapisano: ' + errText(ex)) } finally { setBusy('') }
  }
  // Systemowy przycisk „wstecz” na telefonie: niezapisana treść trafia do Roboczych zamiast przepaść.
  const backRef = useRef<() => void>(() => {})
  backRef.current = async () => {
    cancelSend()
    if (!(hasContent() && changed())) { onClose(); return }
    try { await api.saveDraft(fromId, { ...payload(recipients()), replaceUid: lastDraft.current }); onSent('Zapisano w Roboczych.') }
    catch (ex: any) { setErr('Nie zapisano roboczej: ' + errText(ex)) }
  }
  useEffect(() => { const h = () => backRef.current(); window.addEventListener('dm-compose-back', h); return () => window.removeEventListener('dm-compose-back', h) }, [])
  async function schedule() {
    setErr(''); const rcp = recipients()
    if (rcp.to.length === 0) { setErr('Podaj odbiorcę.'); return }
    if (!sendAt) { setErr('Wybierz datę i godzinę.'); return }
    const iso = new Date(sendAt).toISOString()
    if (new Date(iso).getTime() < Date.now()) { setErr('Termin musi być w przyszłości.'); return }
    setBusy('sched'); try { await api.scheduleSend(fromId, { ...payload(rcp), sendAt: iso }); if (prefs?.addr?.autoAdd !== false) onContacts?.([...rcp.to, ...rcp.cc, ...rcp.bcc]); onSent('Zaplanowano wysyłkę: ' + new Date(iso).toLocaleString('pl-PL')) }
    catch (ex: any) { setErr('Nie zaplanowano: ' + errText(ex)) } finally { setBusy('') }
  }

  // Akcje e-Administratora na szkicu (filar F4): command z kontekstem szkicu →
  // POST /api/eadmin/command; wynik spływa strumieniem w panelu e-Admin.
  async function eadminDraftAction(tryb: 'zredaguj' | 'przetlumacz') {
    const content = (bodyRef.current?.innerText || '').trim().slice(0, 6000)
    if (!content && !subject.trim()) { setErr('Napisz najpierw szkic wiadomości.'); return }
    const command = (tryb === 'zredaguj'
      ? 'Zredaguj poniższy szkic wiadomości e-mail: popraw styl, ton i strukturę; podaj gotową wersję po polsku.'
      : 'Przetłumacz poniższy szkic wiadomości e-mail na język angielski (a jeśli jest po angielsku — na polski), zachowując ton.')
      + `\n\nTemat: ${subject}\nDo: ${to.join(', ')}\nSzkic:\n${content}`
    try { await api.eadminPolecenie(command); setErr(''); flashLocal('Wysłano do e-Administratora — wynik znajdziesz w panelu e-Admin.') }
    catch (ex: any) { setErr('e-Admin: nie wysłano — ' + errText(ex)) }
  }

  const tb = (c: string, label: React.ReactNode, title: string, v?: string) => <button type="button" className="tbtn" title={title} aria-label={title} onMouseDown={e => { e.preventDefault(); cmd(c, v) }}>{label}</button>
  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer?.types || []).includes('Files')
  const minLocal = (() => { const d = new Date(Date.now() - new Date().getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16) })()

  const frame = (
    <div className="dm-cmp" role="dialog" aria-modal="true" aria-label={title} style={win ? { width: '100%', height: '100vh', borderRadius: 0, boxShadow: 'none' } : undefined}
      onKeyDown={e => {
        if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); requestClose() }
        else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); if (!busy && pending == null) send() }
        else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (!busy) draft() }
      }}
      onDragOver={e => { if (hasFiles(e)) { e.preventDefault(); setDropHint(true) } }}
      onDragLeave={e => { if (e.currentTarget === e.target) setDropHint(false) }}
      onDrop={e => { if (hasFiles(e)) { e.preventDefault(); setDropHint(false); addFiles(e.dataTransfer.files) } }}>
      <div className="dm-cmp-head"><Ic id="ic-edit" /> <span className="tt">{title}</span>
        <button className="send-top" onClick={send} disabled={!!busy || pending != null} aria-label="Wyślij"><Ic id="ic-send" /></button>
        <button className="x" onClick={requestClose} aria-label="Zamknij okno wiadomości" title="Zamknij (Esc)"><Ic id="ic-x" /></button></div>
      <div className="dm-cf"><label htmlFor="dm-from">Od</label>
        <select id="dm-from" className="tsel" style={{ flex: 1, height: 28 }} value={fromId} onChange={e => changeFrom(e.target.value)}>{accounts.map(a => <option key={a.id} value={a.id}>{a.fromName ? `${a.fromName} <${a.email}>` : a.email}</option>)}</select>
      </div>
      <AddrInput ref={toRef} id="dm-to" label="Do" value={to} onChange={setTo} contacts={contacts} suggest={suggest} autoFocus={!to.length && !init.inReplyTo} placeholder="odbiorca@…"
        extra={!showCc && <button type="button" className="mini" onClick={() => setShowCc(true)}>DW/UDW</button>} />
      {showCc && <>
        <AddrInput ref={ccRef} id="dm-cc" label="DW" value={cc} onChange={setCc} contacts={contacts} suggest={suggest} />
        <AddrInput ref={bccRef} id="dm-bcc" label="UDW" value={bcc} onChange={setBcc} contacts={contacts} suggest={suggest} />
      </>}
      <div className="dm-cf"><label htmlFor="dm-subj">Temat</label><input id="dm-subj" value={subject} onChange={e => setSubject(e.target.value)} placeholder="Temat wiadomości" /><button type="button" className="mini" onClick={() => setShowOpts(v => !v)}>{showOpts ? 'Mniej opcji' : 'Więcej opcji'}</button></div>
      {showOpts && <div className="dm-cf opts" style={{ gap: 16, flexWrap: 'wrap' }}>
        <label style={{ width: 'auto' }}>Priorytet</label>
        <select className="tsel" value={priority} onChange={e => setPriority(e.target.value)}><option value="high">Wysoki</option><option value="normal">Normalny</option><option value="low">Niski</option></select>
        <label style={{ width: 'auto' }}>Poufność</label>
        <select className="tsel" value={sens} onChange={e => setSens(e.target.value)}><option value="normal">Normalna</option><option value="personal">Osobista</option><option value="private">Prywatna</option><option value="company-confidential">Poufna</option></select>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, width: 'auto', fontWeight: 500, color: 'var(--tx2)', cursor: 'pointer' }}><input type="checkbox" checked={receipt} onChange={e => setReceipt(e.target.checked)} style={{ flex: 'none', width: 'auto' }} /> Potwierdzenie przeczytania</label>
        {!showReply ? <button type="button" className="mini" onClick={() => setShowReply(true)}>Odpowiedz‑do</button>
          : <><label htmlFor="dm-rt" style={{ width: 'auto' }}>Odpowiedz‑do</label><input id="dm-rt" style={{ flex: 1, minWidth: 160 }} value={replyTo} onChange={e => setReplyTo(e.target.value)} placeholder="adres zwrotny" /></>}
      </div>}

      <div className="dm-cmp-tb" role="toolbar" aria-label="Formatowanie">
        {tb('undo', <Ic id="ic-undo" />, 'Cofnij')}{tb('redo', <span style={{ display: 'inline-block', transform: 'scaleX(-1)' }}><Ic id="ic-undo" /></span>, 'Ponów')}
        <span className="gsep" />
        <select className="tsel" title="Czcionka" aria-label="Czcionka" onChange={e => cmd('fontName', e.target.value)} defaultValue={prefs?.compose?.font || 'Manrope'}>{FONTS.map(f => <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>)}</select>
        <select className="tsel" title="Rozmiar" aria-label="Rozmiar czcionki" onChange={e => setSize(+e.target.value)} defaultValue={String(prefs?.compose?.size || 16)}>{SIZES.map(n => <option key={n} value={n}>{n}</option>)}</select>
        <span className="gsep" />
        {tb('bold', <b>B</b>, 'Pogrubienie')}{tb('italic', <i>I</i>, 'Kursywa')}{tb('underline', <u>U</u>, 'Podkreślenie')}{tb('strikeThrough', <s>S</s>, 'Przekreślenie')}
        {tb('subscript', <span>x₂</span>, 'Indeks dolny')}{tb('superscript', <span>x²</span>, 'Indeks górny')}
        <label className="tbtn clr" title="Kolor tekstu"><span style={{ borderBottom: '3px solid #1AB4EA', lineHeight: '10px' }}>A</span><input type="color" aria-label="Kolor tekstu" onChange={e => cmd('foreColor', e.target.value)} /></label>
        <label className="tbtn clr" title="Wyróżnienie"><span style={{ background: '#FDF3B0', padding: '0 2px', borderRadius: 2 }}>A</span><input type="color" aria-label="Kolor wyróżnienia" onChange={e => cmd('hiliteColor', e.target.value)} /></label>
        <span className="gsep" />
        <select className="tsel" title="Styl akapitu" aria-label="Styl akapitu" onChange={e => cmd('formatBlock', e.target.value)} defaultValue="P"><option value="P">Akapit</option><option value="H1">Nagłówek 1</option><option value="H2">Nagłówek 2</option><option value="H3">Nagłówek 3</option><option value="PRE">Kod</option></select>
        {tb('insertUnorderedList', <Ic id="ic-rules" />, 'Lista punktowana')}{tb('insertOrderedList', <span style={{ fontSize: 12 }}>1.</span>, 'Lista numerowana')}
        {tb('outdent', <span>⇤</span>, 'Zmniejsz wcięcie')}{tb('indent', <span>⇥</span>, 'Zwiększ wcięcie')}
        {tb('justifyLeft', <span>≡</span>, 'Do lewej')}{tb('justifyCenter', <span>≣</span>, 'Wyśrodkuj')}{tb('justifyRight', <span>≖</span>, 'Do prawej')}{tb('justifyFull', <span>☰</span>, 'Wyjustuj')}
        {tb('formatBlock', <span>❝</span>, 'Cytat', 'BLOCKQUOTE')}
        <span className="gsep" />
        <button type="button" className="tbtn" title="Odnośnik" aria-label="Odnośnik" onMouseDown={async e => { e.preventDefault(); const u = await dialog.prompt('Adres URL:', 'https://', 'Wstaw'); if (u && u !== 'https://') cmd('createLink', u) }}><Ic id="ic-link" /></button>
        {tb('unlink', <span style={{ fontSize: 11, textDecoration: 'line-through' }}>🔗</span>, 'Usuń odnośnik')}
        <label className="tbtn" title="Obraz w treści"><Ic id="ic-image" /><input type="file" accept="image/*" hidden aria-label="Wstaw obraz" onChange={e => { addFiles(e.target.files, true); e.target.value = '' }} /></label>
        <button type="button" className="tbtn" title="Tabela" aria-label="Wstaw tabelę" onMouseDown={e => { e.preventDefault(); insertTable() }}><span>▦</span></button>
        {tb('insertHorizontalRule', <span>―</span>, 'Linia pozioma')}
        {tb('removeFormat', <span style={{ fontSize: 11 }}>⌫</span>, 'Wyczyść formatowanie')}
        <button type="button" className="tbtn" title="Emoji" aria-label="Emoji" onMouseDown={e => { e.preventDefault(); setShowEmoji(v => !v) }}>😊</button>
        <button type="button" className={'tbtn' + (spell ? ' on' : '')} title="Sprawdzanie pisowni" aria-label="Sprawdzanie pisowni" aria-pressed={spell} onMouseDown={e => { e.preventDefault(); setSpell(v => !v) }} style={spell ? { color: 'var(--cyan-d)' } : undefined}>ABC</button>
        <span className="gsep" />
        <label className="tbtn" title="Załącznik"><Ic id="ic-clip" /><input type="file" multiple hidden aria-label="Dodaj załącznik" onChange={e => { addFiles(e.target.files); e.target.value = '' }} /></label>
        <select className="tsel" title="Podpis" aria-label="Wstaw podpis" value="" onChange={e => { const sg = sigs.find(x => x.id === e.target.value); if (sg) cmd('insertHTML', sg.html); e.currentTarget.value = '' }}>
          <option value="">Podpis…</option>{sigs.map(sg => <option key={sg.id} value={sg.id}>{sg.name}</option>)}{sigs.length === 0 && <option disabled>Brak — Ustawienia</option>}
        </select>
        <select className="tsel" title="Papeteria" aria-label="Papeteria" value={stat} onChange={e => setStat(e.target.value)}>{STATIONERY.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
      </div>

      {showEmoji && <div className="dm-emoji">
        {EMO.map(em => <button type="button" key={em} className="tbtn" style={{ fontSize: 18 }} onMouseDown={e => { e.preventDefault(); cmd('insertText', em) }}>{em}</button>)}
      </div>}
      <div ref={bodyRef} className="dm-cmp-body" data-ph="Napisz wiadomość…" contentEditable spellCheck={spell} lang="pl" role="textbox" aria-multiline="true" aria-label="Treść wiadomości" suppressContentEditableWarning onPaste={pasteFiles}
        style={{ fontFamily: prefs?.compose?.font, fontSize: (prefs?.compose?.size || 16) + 'px', ...(STATIONERY.find(s => s.id === stat)?.style || {}) } as any} />
      {atts.length > 0 && <div className="dm-chips">{atts.map((a, i) => <span key={i} className="dm-chip"><span className="ex">{ext(a.filename)}</span>{a.filename}<span className="sz">{a.size < 1048576 ? Math.max(1, Math.round(a.size / 1024)) + ' KB' : (a.size / 1048576).toFixed(1) + ' MB'}</span><button type="button" aria-label={'Usuń załącznik ' + a.filename} onClick={() => setAtts(x => x.filter((_, j) => j !== i))}><Ic id="ic-x" cls="sm" /></button></span>)}</div>}
      {pending != null && <div className="err pend" role="status">Wysyłanie za {pending} s… <button className="ghost" onClick={cancelSend}>Cofnij</button></div>}
      {err && <div className="err" role="alert">{err}</div>}
      {note && <div className="err ok" role="status">{note}</div>}
      <div className="dm-cmp-foot">
        <button className="dm-send" onClick={send} disabled={!!busy || pending != null} title="Wyślij (Ctrl+Enter)">{busy === 'send' ? '…' : <Ic id="ic-send" />} Wyślij</button>
        <button className="ghost" onClick={draft} disabled={!!busy} title="Zapisz roboczą (Ctrl+S)" aria-label="Zapisz roboczą"><Ic id="ic-draft" /> <span className="lbl">Zapisz roboczą</span></button>
        {!showSched ? <button className="ghost" onClick={() => setShowSched(true)} disabled={!!busy} aria-label="Wyślij później"><Ic id="ic-clock" /> <span className="lbl">Wyślij później</span></button>
          : <span className="sched"><input type="datetime-local" className="tsel" aria-label="Termin wysyłki" min={minLocal} value={sendAt} onChange={e => setSendAt(e.target.value)} /><button className="dm-send" style={{ padding: '8px 12px' }} onClick={schedule} disabled={busy === 'sched'}>Zaplanuj</button><button className="ghost" aria-label="Anuluj planowanie" onClick={() => setShowSched(false)}>×</button></span>}
        <button className="ghost" onClick={async () => { if (hasContent() && changed() && !(await dialog.confirm('Odrzucić wiadomość?', { ok: 'Odrzuć', danger: true }))) return; onClose() }}>Odrzuć</button>
        {eadmin && <>
          <button className="ghost" title="e-Administrator zredaguje szkic (wynik w panelu e-Admin)" onClick={() => eadminDraftAction('zredaguj')} disabled={!!busy || pending != null}><Ic id="ic-shield" /> e-Admin: zredaguj</button>
          <button className="ghost" title="e-Administrator przetłumaczy szkic (wynik w panelu e-Admin)" onClick={() => eadminDraftAction('przetlumacz')} disabled={!!busy || pending != null}><Ic id="ic-shield" /> e-Admin: przetłumacz</button>
        </>}
        <span style={{ flex: 1 }} />
        <span className="from">{acct?.email}</span>
      </div>
      {dropHint && <div className="dm-drophint">Upuść pliki, aby dodać je jako załączniki</div>}
    </div>
  )
  // Kliknięcie w tło nie zamyka okna — wiadomość nie ginie przez przypadkowe kliknięcie obok.
  return win ? frame : <div className="dm-cmp-back">{frame}</div>
}
