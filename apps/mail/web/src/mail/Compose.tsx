import { useRef, useState, useEffect } from 'react'
import type { Account } from '../types'
import { api } from '../api'
import { Ic } from './icons'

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
const ext = (n: string) => (n.split('.').pop() || '?').slice(0, 4)

export function Compose({ accountId, accounts, init, onClose, onSent, prefs, win, eadmin, onContacts }: {
  accountId: string; accounts: Account[]; init: ComposeInit; onClose: () => void; onSent: (msg: string) => void; prefs?: any; win?: Window; onContacts?: (emails: string[]) => void; eadmin?: boolean
}) {
  const [fromId, setFromId] = useState(init.fromId || accountId)
  const [showOpts, setShowOpts] = useState(false)
  const [to, setTo] = useState(init.to || ''); const [cc, setCc] = useState(init.cc || ''); const [bcc, setBcc] = useState('')
  const [showCc, setShowCc] = useState(!!init.cc || prefs?.compose?.alwaysCc === true || prefs?.compose?.alwaysBcc === true); const [subject, setSubject] = useState(init.subject || '')
  const [busy, setBusy] = useState(''); const [err, setErr] = useState(''); const [atts, setAtts] = useState<Att[]>([])
  const [stat, setStat] = useState('none'); const [priority, setPriority] = useState('normal'); const [sens, setSens] = useState('normal')
  const [pending, setPending] = useState<number | null>(null); const sendTimer = useRef<any>(null)
  const [receipt, setReceipt] = useState(false); const [replyTo, setReplyTo] = useState(''); const [showReply, setShowReply] = useState(false)
  const bodyRef = useRef<HTMLDivElement>(null)
  const lastDraft = useRef<number | undefined>(undefined)   // UID ostatniej roboczej (autozapis nadpisuje)
  const sigs: Sig[] = prefs?.signatures || []
  const doc = win?.document || document
  const acct = accounts.find(a => a.id === fromId)
  const [showSched, setShowSched] = useState(false); const [sendAt, setSendAt] = useState('')
  const [showEmoji, setShowEmoji] = useState(false); const [spell, setSpell] = useState(prefs?.compose?.spellcheck !== false)
  // Podpowiedzi adresatów: serwerowa książka kontaktów (CardDAV, Fala D / M3) + adresy zebrane
  // z pisanych wiadomości (prefs.contacts). Brak DAV (np. konto OVH) ignorujemy po cichu.
  const [srvContacts, setSrvContacts] = useState<string[]>([])
  useEffect(() => {
    let alive = true
    api.contacts(fromId)
      .then((r: any) => { if (alive) setSrvContacts(((r?.contacts || []) as any[]).flatMap(c => (c.emails || []) as string[])) })
      .catch(() => { if (alive) setSrvContacts([]) })
    return () => { alive = false }
  }, [fromId])
  const contacts: string[] = Array.from(new Set([...srvContacts, ...((prefs?.contacts || []) as string[])]))
  const EMO = ['😀','😁','😂','🙂','😉','😊','😍','😘','🤩','🤔','🙃','😎','🥳','🤝','👍','👎','👏','🙏','💪','✅','❌','⚠️','❗','❓','💡','📌','📎','📅','📞','✉️','📧','💼','📈','📊','💰','🏨','⚖️','🔑','🔒','⭐','🔥','🎉','❤️','☕','🚀']
  const harvest = () => onContacts?.([...parse(to), ...parse(cc), ...parse(bcc)])

  useEffect(() => {
    if (!bodyRef.current) return
    const def = sigs.find(x => x.id === (prefs?.sigByAccount?.[fromId] || prefs?.defaultSigId)) || sigs[0]
    const sig = def ? def.html : ''
    const quote = init.html || ''
    const pos = prefs?.compose?.sigPosition || 'above'
    let html: string
    if (!quote) html = '<p><br></p>' + (sig ? `<br><br>${sig}` : '')                 // nowa wiadomość: podpis na dole
    else if (pos === 'below') html = '<p><br></p>' + quote + (sig ? `<br><br>${sig}` : '') // odpowiedź: podpis pod cytatem
    else html = '<p><br></p>' + (sig ? `${sig}<br>` : '') + quote                    // odpowiedź: podpis nad cytatem (domyślnie)
    bodyRef.current.innerHTML = html
  }, []) // eslint-disable-line

  // Autozapis wersji roboczej co 30 s (nadpisuje poprzednią, nie mnoży kopii).
  const saveRef = useRef<() => void>(() => {})
  saveRef.current = () => {
    const has = (bodyRef.current?.innerText || '').trim() || subject.trim() || to.trim()
    if (has && !busy && pending == null) api.saveDraft(fromId, { ...payload(), replaceUid: lastDraft.current }).then((r: any) => { if (r?.uid) lastDraft.current = r.uid }).catch(() => {})
  }
  useEffect(() => {
    if (prefs?.compose?.autosave === false) return
    const t = setInterval(() => saveRef.current(), 30000)
    return () => clearInterval(t)
  }, [prefs?.compose?.autosave]) // eslint-disable-line

  const cmd = (c: string, v?: string) => { doc.execCommand(c, false, v); bodyRef.current?.focus() }
  function setSize(px: number) {
    doc.execCommand('styleWithCSS', false, 'true'); doc.execCommand('fontSize', false, '7')
    bodyRef.current?.querySelectorAll('font[size="7"]').forEach(el => { const sp = doc.createElement('span'); sp.style.fontSize = px + 'px'; sp.innerHTML = (el as HTMLElement).innerHTML; el.replaceWith(sp) })
    bodyRef.current?.focus()
  }
  function insertTable() {
    const r = +(prompt('Liczba wierszy:', '3') || 0), c = +(prompt('Liczba kolumn:', '3') || 0)
    if (!r || !c) return
    let h = '<table style="border-collapse:collapse;width:100%">'
    for (let i = 0; i < r; i++) { h += '<tr>'; for (let j = 0; j < c; j++) h += '<td style="border:1px solid #c8d2e0;padding:6px;min-width:40px">&nbsp;</td>'; h += '</tr>' }
    cmd('insertHTML', h + '</table><p><br></p>')
  }
  async function addFiles(files: FileList | null, asImage = false) {
    if (!files) return
    for (const f of Array.from(files)) {
      const dataUrl = await new Promise<string>(res => { const r = new FileReader(); r.onload = () => res(r.result as string); r.readAsDataURL(f) })
      if (asImage && f.type.startsWith('image/')) { cmd('insertImage', dataUrl); continue }
      setAtts(a => [...a, { filename: f.name, contentBase64: dataUrl.split(',')[1] || '', contentType: f.type || 'application/octet-stream', size: f.size }])
    }
  }
  const parse = (s: string) => s.split(/[,;]/).map(x => x.trim()).filter(Boolean)
  function payload() {
    const inner = bodyRef.current?.innerHTML || ''
    const st = STATIONERY.find(s => s.id === stat)?.style || {}
    const styleStr = Object.entries(st).map(([k, v]) => `${k.replace(/[A-Z]/g, m => '-' + m.toLowerCase())}:${v}`).join(';')
    return {
      to: parse(to), cc: parse(cc), bcc: parse(bcc), subject,
      html: styleStr ? `<div style="${styleStr};padding:4px">${inner}</div>` : inner, text: bodyRef.current?.innerText || '',
      inReplyTo: init.inReplyTo, references: init.references,
      priority, sensitivity: sens, readReceipt: receipt, replyTo: replyTo || undefined,
      attachments: atts.map(({ filename, contentBase64, contentType }) => ({ filename, contentBase64, contentType })),
    }
  }
  async function doSend() {
    // Okno mogło zniknąć w trakcie odliczania — wtedy `payload()` zwróciłby pustą
    // treść. Lepiej nie wysłać nic niż wysłać pustą wiadomość.
    if (!bodyRef.current) return
    setBusy('send'); try { await api.send(fromId, payload()); harvest(); onSent('Wiadomość wysłana.') }
    catch (ex: any) { setErr('Nie udało się wysłać: ' + (ex?.body?.detail || ex?.message || 'błąd')); setBusy('') }
  }
  function send() {
    setErr(''); if (parse(to).length === 0) { setErr('Podaj co najmniej jednego odbiorcę.'); return }
    const undo = prefs?.compose?.undoSend ?? 5
    if (undo > 0) { let left = undo; setPending(left); sendTimer.current = setInterval(() => { left -= 1; setPending(left); if (left <= 0) { clearInterval(sendTimer.current); sendTimer.current = null; setPending(null); doSend() } }, 1000); return }
    doSend()
  }
  function cancelSend() { if (sendTimer.current) { clearInterval(sendTimer.current); sendTimer.current = null }; setPending(null) }
  // Odliczanie „cofnij wysyłkę" żyło poza Reactem: zamknięcie okna go nie gasiło.
  // Po zamknięciu `bodyRef.current` jest już pusty, więc odliczanie kończyło się
  // wysłaniem PUSTEJ wiadomości do adresata. Gasimy je przy odmontowaniu.
  useEffect(() => () => { if (sendTimer.current) clearInterval(sendTimer.current) }, [])
  /// Zamknięcie okna: przerywa odliczanie i pyta, jeśli jest co stracić.
  function zamknij() {
    if (sendTimer.current) { clearInterval(sendTimer.current); sendTimer.current = null; setPending(null); flashLocal('Wysyłka przerwana — wiadomość została w oknie.'); return }
    const cos = (bodyRef.current?.innerText || '').trim() || subject.trim() || to.trim() || atts.length > 0
    if (cos && !confirm('Zamknąć okno wiadomości? Niezapisana treść przepadnie.')) return
    onClose()
  }
  async function draft() { setBusy('draft'); try { const r: any = await api.saveDraft(fromId, { ...payload(), replaceUid: lastDraft.current }); if (r?.uid) lastDraft.current = r.uid; setErr(''); flashLocal('Zapisano w Roboczych.') } catch (ex: any) { setErr('Nie zapisano: ' + (ex?.body?.detail || ex?.message || '')) } finally { setBusy('') } }
  async function schedule() {
    setErr(''); if (parse(to).length === 0) { setErr('Podaj odbiorcę.'); return }
    if (!sendAt) { setErr('Wybierz datę i godzinę.'); return }
    const iso = new Date(sendAt).toISOString()
    if (new Date(iso).getTime() < Date.now()) { setErr('Termin musi być w przyszłości.'); return }
    setBusy('sched'); try { await api.scheduleSend(fromId, { ...payload(), sendAt: iso }); harvest(); onSent('Zaplanowano wysyłkę: ' + new Date(iso).toLocaleString('pl-PL')) }
    catch (ex: any) { setErr('Nie zaplanowano: ' + (ex?.body?.detail || ex?.message || '')) } finally { setBusy('') }
  }
  const [note, setNote] = useState(''); const flashLocal = (m: string) => { setNote(m); setTimeout(() => setNote(''), 2500) }

  // Akcje e-Administratora na szkicu (filar F4): polecenie z kontekstem szkicu →
  // POST /api/eadmin/polecenie; wynik spływa strumieniem w panelu e-Admin.
  async function eadminSzkic(tryb: 'zredaguj' | 'przetlumacz') {
    const tresc = (bodyRef.current?.innerText || '').trim().slice(0, 6000)
    if (!tresc && !subject.trim()) { setErr('Napisz najpierw szkic wiadomości.'); return }
    const polecenie = (tryb === 'zredaguj'
      ? 'Zredaguj poniższy szkic wiadomości e-mail: popraw styl, ton i strukturę; podaj gotową wersję po polsku.'
      : 'Przetłumacz poniższy szkic wiadomości e-mail na język angielski (a jeśli jest po angielsku — na polski), zachowując ton.')
      + `\n\nTemat: ${subject}\nDo: ${to}\nSzkic:\n${tresc}`
    try { await api.eadminPolecenie(polecenie); setErr(''); flashLocal('Wysłano do e-Administratora — wynik znajdziesz w panelu e-Admin.') }
    catch (ex: any) { setErr('e-Admin: nie wysłano — ' + (ex?.body?.komunikat || ex?.body?.detail || ex?.message || 'błąd')) }
  }

  const tb = (c: string, label: React.ReactNode, title: string, v?: string) => <button className="tbtn" title={title} onMouseDown={e => { e.preventDefault(); cmd(c, v) }}>{label}</button>

  const frame = (
    <div className="dm-cmp" style={win ? { width: '100%', height: '100vh', borderRadius: 0, boxShadow: 'none' } : undefined}>
      <div className="dm-cmp-head"><Ic id="ic-edit" /> Nowa wiadomość <button className="x" onClick={zamknij}><Ic id="ic-x" /></button></div>
      <div className="dm-cf"><label>Od</label>
        <select className="tsel" style={{ flex: 1, height: 28 }} value={fromId} onChange={e => setFromId(e.target.value)}>{accounts.map(a => <option key={a.id} value={a.id}>{a.fromName ? `${a.fromName} <${a.email}>` : a.email}</option>)}</select>
      </div>
      <div className="dm-cf"><label>Do</label><input list="dmcontacts" value={to} onChange={e => setTo(e.target.value)} placeholder="odbiorca@…  (przecinek oddziela)" autoFocus />
        {!showCc && <span className="mini" onClick={() => setShowCc(true)}>DW/UDW</span>}</div>
      {showCc && <>
        <div className="dm-cf"><label>DW</label><input list="dmcontacts" value={cc} onChange={e => setCc(e.target.value)} /></div>
        <div className="dm-cf"><label>UDW</label><input list="dmcontacts" value={bcc} onChange={e => setBcc(e.target.value)} /></div>
      </>}
      <div className="dm-cf"><label>Temat</label><input value={subject} onChange={e => setSubject(e.target.value)} placeholder="Temat wiadomości" /><span className="mini" onClick={() => setShowOpts(v => !v)}>{showOpts ? 'Mniej opcji' : 'Więcej opcji'}</span></div>
      {showOpts && <div className="dm-cf" style={{ gap: 16, flexWrap: 'wrap' }}>
        <label style={{ width: 'auto' }}>Priorytet</label>
        <select className="tsel" value={priority} onChange={e => setPriority(e.target.value)}><option value="high">Wysoki</option><option value="normal">Normalny</option><option value="low">Niski</option></select>
        <label style={{ width: 'auto' }}>Poufność</label>
        <select className="tsel" value={sens} onChange={e => setSens(e.target.value)}><option value="normal">Normalna</option><option value="personal">Osobista</option><option value="private">Prywatna</option><option value="company-confidential">Poufna</option></select>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, width: 'auto', fontWeight: 500, color: 'var(--tx2)', cursor: 'pointer' }}><input type="checkbox" checked={receipt} onChange={e => setReceipt(e.target.checked)} /> Potwierdzenie przeczytania</label>
        {!showReply ? <span className="mini" onClick={() => setShowReply(true)}>Odpowiedz‑do</span>
          : <><label style={{ width: 'auto' }}>Odpowiedz‑do</label><input style={{ flex: 1, minWidth: 160 }} value={replyTo} onChange={e => setReplyTo(e.target.value)} placeholder="adres zwrotny" /></>}
      </div>}

      <div className="dm-cmp-tb">
        {tb('undo', <Ic id="ic-undo" />, 'Cofnij')}{tb('redo', <span style={{ display: 'inline-block', transform: 'scaleX(-1)' }}><Ic id="ic-undo" /></span>, 'Ponów')}
        <span className="gsep" />
        <select className="tsel" title="Czcionka" onChange={e => cmd('fontName', e.target.value)} defaultValue={prefs?.compose?.font || "Manrope"}>{FONTS.map(f => <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>)}</select>
        <select className="tsel" title="Rozmiar" onChange={e => setSize(+e.target.value)} defaultValue={String(prefs?.compose?.size || 16)}>{SIZES.map(n => <option key={n} value={n}>{n}</option>)}</select>
        <span className="gsep" />
        {tb('bold', <b>B</b>, 'Pogrubienie')}{tb('italic', <i>I</i>, 'Kursywa')}{tb('underline', <u>U</u>, 'Podkreślenie')}{tb('strikeThrough', <s>S</s>, 'Przekreślenie')}
        {tb('subscript', <span>x₂</span>, 'Indeks dolny')}{tb('superscript', <span>x²</span>, 'Indeks górny')}
        <label className="tbtn clr" title="Kolor tekstu"><span style={{ borderBottom: '3px solid #1AB4EA', lineHeight: '10px' }}>A</span><input type="color" onChange={e => cmd('foreColor', e.target.value)} /></label>
        <label className="tbtn clr" title="Wyróżnienie"><span style={{ background: '#FDF3B0', padding: '0 2px', borderRadius: 2 }}>A</span><input type="color" onChange={e => cmd('hiliteColor', e.target.value)} /></label>
        <span className="gsep" />
        <select className="tsel" title="Styl akapitu" onChange={e => cmd('formatBlock', e.target.value)} defaultValue="P"><option value="P">Akapit</option><option value="H1">Nagłówek 1</option><option value="H2">Nagłówek 2</option><option value="H3">Nagłówek 3</option><option value="PRE">Kod</option></select>
        {tb('insertUnorderedList', <Ic id="ic-rules" />, 'Lista punktowana')}{tb('insertOrderedList', <span style={{ fontSize: 12 }}>1.</span>, 'Lista numerowana')}
        {tb('outdent', <span>⇤</span>, 'Zmniejsz wcięcie')}{tb('indent', <span>⇥</span>, 'Zwiększ wcięcie')}
        {tb('justifyLeft', <span>≡</span>, 'Do lewej')}{tb('justifyCenter', <span>≣</span>, 'Wyśrodkuj')}{tb('justifyRight', <span>≖</span>, 'Do prawej')}{tb('justifyFull', <span>☰</span>, 'Wyjustuj')}
        {tb('formatBlock', <span>❝</span>, 'Cytat', 'BLOCKQUOTE')}
        <span className="gsep" />
        <button className="tbtn" title="Odnośnik" onMouseDown={e => { e.preventDefault(); const u = (win || window).prompt('Adres URL:'); if (u) cmd('createLink', u) }}><Ic id="ic-link" /></button>
        {tb('unlink', <span style={{ fontSize: 11, textDecoration: 'line-through' }}>🔗</span>, 'Usuń odnośnik')}
        <label className="tbtn" title="Obraz w treści"><Ic id="ic-image" /><input type="file" accept="image/*" hidden onChange={e => addFiles(e.target.files, true)} /></label>
        <button className="tbtn" title="Tabela" onMouseDown={e => { e.preventDefault(); insertTable() }}><span>▦</span></button>
        {tb('insertHorizontalRule', <span>―</span>, 'Linia pozioma')}
        {tb('removeFormat', <span style={{ fontSize: 11 }}>⌫</span>, 'Wyczyść formatowanie')}
        <button className="tbtn" title="Emoji" onMouseDown={e => { e.preventDefault(); setShowEmoji(v => !v) }}>😊</button>
        <button className={'tbtn' + (spell ? ' on' : '')} title="Sprawdzanie pisowni" onMouseDown={e => { e.preventDefault(); setSpell(v => !v) }} style={spell ? { color: 'var(--cyan-d)' } : undefined}>ABC</button>
        <span className="gsep" />
        <label className="tbtn" title="Załącznik"><Ic id="ic-clip" /><input type="file" multiple hidden onChange={e => addFiles(e.target.files)} /></label>
        <select className="tsel" title="Podpis" value="" onChange={e => { const sg = sigs.find(x => x.id === e.target.value); if (sg) cmd('insertHTML', sg.html); e.currentTarget.value = '' }}>
          <option value="">Podpis…</option>{sigs.map(sg => <option key={sg.id} value={sg.id}>{sg.name}</option>)}{sigs.length === 0 && <option disabled>Brak — Ustawienia</option>}
        </select>
        <select className="tsel" title="Papeteria" value={stat} onChange={e => setStat(e.target.value)}>{STATIONERY.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
      </div>

      {showEmoji && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 2, padding: '8px 14px', borderBottom: '1px solid var(--line)', background: 'var(--surface-2)' }}>
        {EMO.map(em => <button key={em} className="tbtn" style={{ fontSize: 18 }} onMouseDown={e => { e.preventDefault(); cmd('insertText', em) }}>{em}</button>)}
      </div>}
      <div ref={bodyRef} className="dm-cmp-body" data-ph="Napisz wiadomość…" contentEditable spellCheck={spell} lang="pl" suppressContentEditableWarning style={{ fontFamily: prefs?.compose?.font, fontSize: (prefs?.compose?.size || 16) + 'px', ...(STATIONERY.find(s => s.id === stat)?.style || {}) } as any} />
      <datalist id="dmcontacts">{contacts.map((c, i) => <option key={i} value={c} />)}</datalist>
      {atts.length > 0 && <div className="dm-chips">{atts.map((a, i) => <span key={i} className="dm-chip"><span className="ex">{ext(a.filename)}</span>{a.filename}<button onClick={() => setAtts(x => x.filter((_, j) => j !== i))}><Ic id="ic-x" cls="sm" /></button></span>)}</div>}
      {pending != null && <div className="err" style={{ color: 'var(--cyan-d)', display: 'flex', alignItems: 'center', gap: 10, fontWeight: 700 }}>Wysyłanie za {pending} s… <button className="ghost" style={{ padding: '4px 12px', borderRadius: 8, border: '1px solid var(--line-2)' }} onClick={cancelSend}>Cofnij</button></div>}
      {err && <div className="err">{err}</div>}
      {note && <div className="err" style={{ color: 'var(--green)' }}>{note}</div>}
      <div className="dm-cmp-foot">
        <button className="dm-send" onClick={send} disabled={!!busy || pending != null}>{busy === 'send' ? '…' : <Ic id="ic-send" />} Wyślij</button>
        <button className="ghost" onClick={draft} disabled={!!busy}><Ic id="ic-draft" /> Zapisz roboczą</button>
        {!showSched ? <button className="ghost" onClick={() => setShowSched(true)} disabled={!!busy}><Ic id="ic-clock" /> Wyślij później</button>
          : <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><input type="datetime-local" className="tsel" value={sendAt} onChange={e => setSendAt(e.target.value)} /><button className="dm-send" style={{ padding: '8px 12px' }} onClick={schedule} disabled={busy === 'sched'}>Zaplanuj</button><button className="ghost" onClick={() => setShowSched(false)}>×</button></span>}
        <button className="ghost" onClick={onClose}>Odrzuć</button>
        {eadmin && <>
          <button className="ghost" title="e-Administrator zredaguje szkic (wynik w panelu e-Admin)" onClick={() => eadminSzkic('zredaguj')} disabled={!!busy || pending != null}><Ic id="ic-shield" /> e-Admin: zredaguj</button>
          <button className="ghost" title="e-Administrator przetłumaczy szkic (wynik w panelu e-Admin)" onClick={() => eadminSzkic('przetlumacz')} disabled={!!busy || pending != null}><Ic id="ic-shield" /> e-Admin: przetłumacz</button>
        </>}
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 12, color: 'var(--tx3)' }}>{acct?.email}</span>
      </div>
    </div>
  )
  return win ? frame : <div className="dm-cmp-back" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>{frame}</div>
}
