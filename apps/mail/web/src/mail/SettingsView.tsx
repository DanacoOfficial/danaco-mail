import { useEffect, useRef, useState } from 'react'
import type { Account, User, Folder, SieveRule, SieveFilters } from '../types'
import { api } from '../api'
import { registerPasskey, passkeySupported } from '../webauthn'
import { Ic } from './icons'
import { folderLabel } from './util'
import { SECTIONS, type Field } from './settingsConfig'

type Sig = { id: string; name: string; html: string }
type Rule = { id: string; name: string; field?: string; contains?: string; action?: string; dest?: string; from?: string; folder?: string }
type Cat = { id: string; name: string; color: string }
const uid = () => Math.random().toString(36).slice(2, 9)
// Etykiety pól i akcji filtrów Sieve (serwerowych) — Fala D / M2
const SIEVE_FLD: Record<string, string> = { from: 'nadawca', to: 'odbiorca', subject: 'temat', body: 'treść' }
const SIEVE_ACT: Record<string, string> = { move: 'przenieś', markread: 'oznacz przeczytane', flag: 'oflaguj', discard: 'odrzuć' }
const ACCENTS = ['#1AB4EA', '#22325C', '#E8B500', '#0e7c66', '#c0453f', '#5b3f99']
const PLUGINS: [string, string, string][] = [
  ['google', 'Google — Kontakty, Dysk, Zdjęcia', '#1a73e8'], ['onedrive', 'OneDrive', '#0364b8'], ['hub', 'Danaco HUB', '#0E1A2E'],
  ['messenger', 'Facebook / Messenger', '#1877f2'], ['whatsapp', 'WhatsApp', '#25d366'], ['deepl', 'DeepL — tłumacz', '#0f2b46'], ['ai', 'Asystent AI Danaco', '#1AB4EA'],
]

export function SettingsView({ user, accounts, folders, prefs, savePrefs, theme, setTheme, onClose, onLogout, onAccountsChanged, onEditAccount, onAddAccount, flash }: {
  user: User; accounts: Account[]; folders: Folder[]; prefs: any; savePrefs: (p: any) => void
  theme: 'light' | 'dark'; setTheme: (t: 'light' | 'dark') => void
  onClose: () => void; onLogout: () => void; onAccountsChanged: () => void; onEditAccount: (a: Account) => void; onAddAccount: () => void; flash: (m: string) => void
}) {
  const [sec, setSec] = useState('konta'); const [sub, setSub] = useState('twoje')
  const [hasPin, setHasPin] = useState(false); const [pin, setPin] = useState(''); const [pks, setPks] = useState<any[]>([]); const [busy, setBusy] = useState('')
  const [sigEdit, setSigEdit] = useState<Sig | null>(null); const sigRef = useRef<HTMLDivElement>(null)
  const [ruleEdit, setRuleEdit] = useState<Rule | null>(null)
  // Filtry Sieve (serwerowe) — stan sekcji Poczta > Filtry (serwer)
  const [fAcct, setFAcct] = useState('')
  const [fData, setFData] = useState<SieveFilters | null>(null)
  const [fErr, setFErr] = useState('')
  const [fBusy, setFBusy] = useState(false)
  const [fEdit, setFEdit] = useState<SieveRule | null>(null)
  const [q, setQ] = useState('')
  const P = prefs || {}
  const [saved, setSaved] = useState(false); const savedT = useRef<any>(null)
  const mark = () => { setSaved(true); clearTimeout(savedT.current); savedT.current = setTimeout(() => setSaved(false), 1500) }
  const get = (k: string, def: any) => { const v = k.split('.').reduce((o: any, p) => (o == null ? undefined : o[p]), P); return v === undefined ? def : v }
  const set = (k: string, v: any) => { const parts = k.split('.'); const n = JSON.parse(JSON.stringify(P || {})); let o = n; for (let i = 0; i < parts.length - 1; i++) { if (typeof o[parts[i]] !== 'object' || o[parts[i]] == null) o[parts[i]] = {}; o = o[parts[i]] } o[parts[parts.length - 1]] = v; savePrefs(n); mark() }
  const save = (patch: any) => { savePrefs({ ...P, ...patch }); mark() }
  const sigs: Sig[] = P.signatures || []
  const cats: Cat[] = P.categories || [{ id: 'c1', name: 'Sprawy bieżące', color: '#1AB4EA' }, { id: 'c2', name: 'Ważne / pilne', color: '#E8B500' }, { id: 'c3', name: 'Faktury', color: '#c0453f' }]

  useEffect(() => { api.me().then(r => setHasPin(!!r.hasPin)).catch(() => {}); api.waCredentials().then(r => setPks(r.credentials || [])).catch(() => {}) }, [])
  useEffect(() => { if (sigEdit && sigRef.current) sigRef.current.innerHTML = sigEdit.html || '' }, [sigEdit])

  // Filtry Sieve — ładowanie z serwera przy wejściu w sekcję Poczta > Filtry (serwer) i zmianie konta
  useEffect(() => {
    if (!(sec === 'poczta' && sub === 'filtry')) return
    const id = fAcct || accounts[0]?.id
    if (!id) { setFErr('Brak kont pocztowych.'); return }
    if (!fAcct) { setFAcct(id); return }
    setFErr(''); setFData(null)
    api.getFilters(id).then(setFData).catch((e: any) => setFErr(String(e?.body?.detail || e?.message || 'błąd połączenia')))
  }, [sec, sub, fAcct])
  async function saveSieve(next: SieveFilters) {
    const id = fAcct || accounts[0]?.id; if (!id) return
    setFBusy(true)
    try { await api.saveFilters(id, { enabled: next.enabled, rules: next.rules }); setFData(next); mark(); flash('Filtry zapisane na serwerze.') }
    catch (e: any) { flash('Błąd zapisu filtrów: ' + String(e?.body?.detail || e?.message || e)) }
    finally { setFBusy(false) }
  }

  const section = SECTIONS.find(s => s.id === sec)!
  const subObj = section.subs.find(s => s.id === sub) || section.subs[0]
  function goSec(id: string) { const s = SECTIONS.find(x => x.id === id)!; setSec(id); setSub(s.subs[0].id) }

  function setAccent(c: string) { save({ accent: c }); document.querySelectorAll<HTMLElement>('.dm').forEach(el => el.style.setProperty('--cyan', c)) }
  async function addKey() { setBusy('key'); try { await registerPasskey('Klucz · ' + new Date().toLocaleDateString('pl-PL')); setPks((await api.waCredentials()).credentials); flash('Dodano klucz dostępu.') } catch { flash('Nie udało się dodać klucza.') } finally { setBusy('') } }
  async function savePin() { if (!/^\d{4,12}$/.test(pin)) return flash('PIN: 4–12 cyfr.'); setBusy('pin'); try { await api.setPin(pin); setHasPin(true); setPin(''); flash('PIN ustawiony.') } finally { setBusy('') } }
  function saveSig() { if (!sigEdit) return; const html = sigRef.current?.innerHTML || ''; const s: Sig = { ...sigEdit, html }; const list = sigs.some(x => x.id === s.id) ? sigs.map(x => x.id === s.id ? s : x) : [...sigs, s]; save({ signatures: list, defaultSigId: P.defaultSigId || s.id }); setSigEdit(null); flash('Podpis zapisany.') }
  const scmd = (c: string, v?: string) => { document.execCommand(c, false, v); sigRef.current?.focus() }
  const Toggle = ({ on, s }: { on: boolean; s: (v: boolean) => void }) => <div className={'dm-tgl' + (on ? ' on' : '')} onClick={() => s(!on)} />

  function field(f: Field, i: number) {
    if (f.t === 'head') return <div key={i} className="gh">{f.label}</div>
    const row = (ctrl: any) => <div key={i} className="dm-srow"><div className="w"><b>{(f as any).label}</b>{(f as any).desc && <span>{(f as any).desc}</span>}</div>{ctrl}</div>
    if (f.t === 'info') return row(<span style={{ fontSize: 13, color: 'var(--tx2)', fontWeight: 600 }}>{f.val}</span>)
    if (f.t === 'toggle') return row(<Toggle on={!!get(f.k, f.def)} s={v => set(f.k, v)} />)
    if (f.t === 'select') return row(<select className="dm-sel2" style={{ maxWidth: 280 }} value={get(f.k, f.def)} onChange={e => set(f.k, e.target.value)}>{f.opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>)
    if (f.t === 'text') return row(<input className="dm-sel2" style={{ maxWidth: 320 }} value={get(f.k, f.def || '')} placeholder={f.ph} onChange={e => set(f.k, e.target.value)} />)
    if (f.t === 'number') return row(<input type="number" className="dm-sel2" style={{ maxWidth: 150 }} value={get(f.k, f.def)} min={f.min} max={f.max} onChange={e => set(f.k, +e.target.value)} />)
    if (f.t === 'color') return row(<input type="color" value={get(f.k, f.def)} onChange={e => set(f.k, e.target.value)} />)
    return null
  }

  function expSettings() { const blob = new Blob([JSON.stringify(P, null, 2)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'danaco-mail-ustawienia.json'; a.click() }
  function impSettings(file?: File) { if (!file) return; const r = new FileReader(); r.onload = () => { try { savePrefs({ ...P, ...JSON.parse(r.result as string) }); flash('Zaimportowano ustawienia.') } catch { flash('Niepoprawny plik.') } }; r.readAsText(file) }

  const rules: any[] = P.rules || []
  const subsList: any[] = P.subs || []

  function custom(id: string) {
    if (id === 'accounts') return <>
      <h2>Twoje konta</h2>
      <div className="dm-srow" style={{ border: 'none', justifyContent: 'space-between' }}><b style={{ fontSize: 14 }}>Konta e-mail</b><button className="dm-sbtn p" onClick={onAddAccount}><Ic id="ic-plus" /> Dodaj konto</button></div>
      {accounts.map(a => <div key={a.id} className="dm-acct"><div className="ico" style={{ background: a.color || '#0A6486' }}>{(a.label || a.email)[0]?.toUpperCase()}</div>
        <div className="w"><b>{(P.acctNames?.[a.id]) || a.label || a.email}</b><span>{a.email} · {a.imapHost}:{a.imapPort}</span></div>
        <button className="dm-sbtn p" onClick={() => onEditAccount(a)}>Edytuj / hasło</button>
        <button className="dm-sbtn" onClick={() => { const n = prompt('Nazwa konta:', (P.acctNames?.[a.id]) || a.label || a.email); if (n != null) save({ acctNames: { ...(P.acctNames || {}), [a.id]: n.trim() } }) }}>Zmień nazwę</button>
        <button className="dm-sbtn danger" onClick={async () => { if (confirm(`Usunąć ${a.email}?`)) { await api.deleteAccount(a.id); onAccountsChanged(); flash('Konto usunięte.') } }}>Usuń</button></div>)}
      <div className="gh">Konto domyślne</div>
      <select className="dm-sel2" style={{ maxWidth: 320 }} value={get('defaultAccount', accounts[0]?.id || '')} onChange={e => set('defaultAccount', e.target.value)}>{accounts.map(a => <option key={a.id} value={a.id}>{a.email}</option>)}</select>
    </>
    if (id === 'signatures') return <>
      <h2>Podpisy</h2><p className="note">Twórz podpisy HTML — formatowanie, kolory, obrazy, linki. Domyślny pojawia się automatycznie w nowej wiadomości.</p>
      {!sigEdit && <><div className="dm-srow" style={{ border: 'none', justifyContent: 'space-between' }}><b style={{ fontSize: 14 }}>Twoje podpisy</b><button className="dm-sbtn p" onClick={() => setSigEdit({ id: uid(), name: 'Nowy podpis', html: '' })}><Ic id="ic-plus" /> Dodaj podpis</button></div>
        {sigs.length === 0 && <div className="note">Brak podpisów.</div>}
        {sigs.map(s => <div key={s.id} className="dm-sig"><div className="pv"><b>{s.name} {P.defaultSigId === s.id && <span style={{ color: 'var(--cyan-d)', fontSize: 11 }}>· domyślny</span>}</b><div dangerouslySetInnerHTML={{ __html: s.html }} /></div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}><button className="dm-sbtn" onClick={() => setSigEdit(s)}>Edytuj</button><button className="dm-sbtn" onClick={() => save({ defaultSigId: s.id })}>Domyślny</button><button className="dm-sbtn danger" onClick={() => save({ signatures: sigs.filter(x => x.id !== s.id) })}>Usuń</button></div></div>)}
        {sigs.length > 0 && accounts.length > 0 && <div style={{ marginTop: 20 }}><div className="gh">Podpis dla konta</div>
          {accounts.map(a => <div key={a.id} className="dm-srow" style={{ justifyContent: 'space-between' }}><span>{a.email}</span>
            <select className="dm-sel2" style={{ maxWidth: 260 }} value={(P.sigByAccount?.[a.id]) || ''} onChange={e => save({ sigByAccount: { ...(P.sigByAccount || {}), [a.id]: e.target.value } })}>
              <option value="">— domyślny —</option>{sigs.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select></div>)}
        </div>}</>}
      {sigEdit && <><div className="dm-field2"><label>Nazwa podpisu</label><input className="dm-sel2" value={sigEdit.name} onChange={e => setSigEdit({ ...sigEdit, name: e.target.value })} /></div>
        <div className="dm-sed"><div className="dm-sed-tb">
          <button className="tbtn" onMouseDown={e => { e.preventDefault(); scmd('bold') }}><b>B</b></button><button className="tbtn" onMouseDown={e => { e.preventDefault(); scmd('italic') }}><i>I</i></button><button className="tbtn" onMouseDown={e => { e.preventDefault(); scmd('underline') }}><u>U</u></button>
          <label className="tbtn clr"><span style={{ borderBottom: '3px solid #1AB4EA' }}>A</span><input type="color" onChange={e => scmd('foreColor', e.target.value)} /></label>
          <select className="tsel" onChange={e => scmd('fontName', e.target.value)} defaultValue="Manrope"><option>Manrope</option><option>Arial</option><option>Georgia</option><option>Times New Roman</option></select>
          <button className="tbtn" onMouseDown={e => { e.preventDefault(); const u = prompt('URL:'); if (u) scmd('createLink', u) }}><Ic id="ic-link" /></button>
          <label className="tbtn"><Ic id="ic-image" /><input type="file" accept="image/*" hidden onChange={e => { const f = e.target.files?.[0]; if (f) { const r = new FileReader(); r.onload = () => scmd('insertImage', r.result as string); r.readAsDataURL(f) } }} /></label>
        </div><div ref={sigRef} className="dm-sed-body" contentEditable suppressContentEditableWarning /></div>
        <div style={{ display: 'flex', gap: 8 }}><button className="dm-sbtn p" onClick={saveSig}>Zapisz podpis</button><button className="dm-sbtn" onClick={() => setSigEdit(null)}>Anuluj</button></div></>}
    </>
    if (id === 'categories') return <>
      <h2>Kategorie</h2>
      <div className="dm-srow" style={{ border: 'none', justifyContent: 'space-between' }}><b style={{ fontSize: 14 }}>Kolory i nazwy</b><button className="dm-sbtn p" onClick={() => { const n = prompt('Nazwa kategorii:'); if (n) save({ categories: [...cats, { id: uid(), name: n.trim(), color: ACCENTS[cats.length % ACCENTS.length] }] }) }}><Ic id="ic-plus" /> Utwórz nową</button></div>
      {cats.map(c => <div key={c.id} className="dm-cat"><span className="dot" style={{ background: c.color }} /><b>{c.name}</b>
        <label className="ci" style={{ overflow: 'hidden', position: 'relative' }}><Ic id="ic-tag" cls="sm" /><input type="color" value={c.color} onChange={e => save({ categories: cats.map(x => x.id === c.id ? { ...x, color: e.target.value } : x) })} style={{ position: 'absolute', inset: 0, opacity: 0 }} /></label>
        <button className="ci" onClick={() => { const n = prompt('Nazwa:', c.name); if (n) save({ categories: cats.map(x => x.id === c.id ? { ...x, name: n.trim() } : x) }) }}><Ic id="ic-edit" cls="sm" /></button>
        <button className="ci del" onClick={() => save({ categories: cats.filter(x => x.id !== c.id) })}><Ic id="ic-trash" cls="sm" /></button></div>)}
    </>
    if (id === 'appearance') return <>
      <h2>Wygląd</h2><div className="gh">Motyw</div>
      <div style={{ display: 'flex', gap: 10 }}>{(['light', 'dark'] as const).map(t => <div key={t} onClick={() => setTheme(t)} style={{ border: '2px solid ' + (theme === t ? 'var(--cyan)' : 'var(--line)'), borderRadius: 12, padding: 10, width: 120, cursor: 'pointer', textAlign: 'center', fontWeight: 600, fontSize: 12 }}><div style={{ height: 48, borderRadius: 8, marginBottom: 8, background: t === 'light' ? 'linear-gradient(135deg,#fff,#eaf7fd)' : 'linear-gradient(135deg,#0E1A2E,#16243f)' }} />{t === 'light' ? 'Jasny' : 'Ciemny'}</div>)}</div>
      <div className="gh">Kolor akcentu</div>
      <div style={{ display: 'flex', gap: 10 }}>{ACCENTS.map(c => <span key={c} onClick={() => setAccent(c)} style={{ width: 28, height: 28, borderRadius: 8, background: c, cursor: 'pointer', boxShadow: (P.accent || '#1AB4EA') === c ? '0 0 0 2px #fff,0 0 0 4px var(--cyan)' : 'none' }} />)}</div>
      <div className="gh">Gęstość i pasek</div>
      <div className="dm-field2"><label>Gęstość listy</label><select className="dm-sel2" value={get('mail.density', 'comfortable')} onChange={e => set('mail.density', e.target.value)}><option value="comfortable">Komfortowa</option><option value="cozy">Przytulna</option><option value="compact">Kompaktowa</option></select></div>
      <div className="dm-srow"><div className="w"><b>Pokaż nazwy modułów na belce</b></div><Toggle on={get('nav.labels', true)} s={v => set('nav.labels', v)} /></div>
    </>
    if (id === 'about') return <><h2>Informacje</h2><div className="dm-srow"><div className="w"><b>Wersja Danaco Mail</b></div><span>1.0.0</span></div><div className="dm-srow"><div className="w"><b>Serwer</b></div><span>mail.danaco-core.pl</span></div><div className="dm-srow"><div className="w"><b>Zalogowano jako</b></div><span>{user.email}</span></div><div className="dm-srow"><div className="w"><b>Konta</b></div><span>{accounts.length}</span></div><button className="dm-sbtn" style={{ marginTop: 14 }} onClick={() => { navigator.clipboard?.writeText('Danaco Mail 1.0.0 · mail.danaco-core.pl · ' + user.email); flash('Skopiowano.') }}><Ic id="ic-copy" /> Kopiuj informacje</button></>
    if (id === 'security') return <>
      <h2>Bezpieczeństwo</h2><p className="note">Hasła kont pocztowych są szyfrowane i przechowywane wyłącznie na serwerze.</p>
      <div className="dm-srow"><div className="w"><b>Klucze dostępu (Windows Hello / biometria)</b><span>{pks.length} aktywnych · logowanie bez hasła</span></div><button className="dm-sbtn" onClick={addKey} disabled={!passkeySupported() || busy === 'key'}>{busy === 'key' ? '…' : 'Dodaj klucz'}</button></div>
      <div className="dm-srow"><div className="w"><b>PIN</b><span>{hasPin ? 'Ustawiony' : 'Brak'}</span></div><div style={{ display: 'flex', gap: 8 }}><input className="dm-sel2" style={{ width: 130 }} inputMode="numeric" value={pin} maxLength={12} onChange={e => setPin(e.target.value.replace(/\D/g, ''))} placeholder="4–12 cyfr" /><button className="dm-sbtn" onClick={savePin}>{hasPin ? 'Zmień' : 'Ustaw'}</button>{hasPin && <button className="dm-sbtn danger" onClick={async () => { await api.removePin(); setHasPin(false); flash('PIN usunięty.') }}>Usuń</button>}</div></div>
      <div style={{ marginTop: 18 }}><button className="dm-sbtn danger" onClick={async () => { await api.logout(); onLogout() }}>Wyloguj się</button></div>
    </>
    if (id === 'plugins') return <><h2>Wtyczki i integracje</h2><p className="note">Włącz/wyłącz integracje. Wyłączona wtyczka znika z paska bocznego i panelu wiadomości.</p>
      {PLUGINS.map(([id, name, color]) => <div key={id} className="dm-plug"><span className="pi" style={{ background: color }}>{name[0]}</span><div className="w"><b>{name}</b></div><Toggle on={(P.plugins || {})[id] !== false} s={v => save({ plugins: { ...(P.plugins || {}), [id]: v } })} /></div>)}</>
    if (id === 'rules') return <><h2>Reguły i filtry</h2><p className="note">Automatyczne akcje na wiadomościach w Odebranych: przenieś do folderu, oflaguj, oznacz przeczytane, do spamu. Działają, gdy aplikacja jest otwarta.</p>
      <button className="dm-sbtn p" onClick={() => setRuleEdit({ id: uid(), name: '', field: 'from', contains: '', action: 'move', dest: '' })}><Ic id="ic-plus" /> Nowa reguła</button>
      {rules.length === 0 && <div className="note" style={{ marginTop: 12 }}>Brak reguł.</div>}
      {rules.map(r => { const act = r.action || 'move'; const dn = folderLabel((folders.find(f => f.path === (r.dest || r.folder)) || { specialUse: null, name: r.dest || r.folder || '' }) as any); const desc = act === 'move' ? `→ ${dn}` : act === 'spam' ? '→ Spam' : act === 'flag' ? '→ oflaguj' : '→ przeczytane'; const fl = r.field === 'subject' ? 'temat' : r.field === 'to' ? 'odbiorca' : 'nadawca'; return <div key={r.id} className="dm-srow"><div className="w"><b>{r.name || '(reguła)'}</b><span>{fl} zawiera „{r.contains ?? r.from}" {desc}</span></div><div style={{ display: 'flex', gap: 6 }}><button className="dm-sbtn" onClick={() => setRuleEdit(r)}>Edytuj</button><button className="dm-sbtn danger" onClick={() => save({ rules: rules.filter(x => x.id !== r.id) })}>Usuń</button></div></div> })}
      {ruleEdit && <div className="dm-mback" onMouseDown={e => { if (e.target === e.currentTarget) setRuleEdit(null) }}>
        <div className="dm-mmodal"><div className="mh"><Ic id="ic-rules" /> {rules.some(x => x.id === ruleEdit.id) ? 'Edytuj regułę' : 'Nowa reguła'}<span className="x" onClick={() => setRuleEdit(null)}><Ic id="ic-x" /></span></div>
          <div className="mb">
            <div className="dm-fld"><label>Nazwa</label><input value={ruleEdit.name} autoFocus onChange={e => setRuleEdit({ ...ruleEdit, name: e.target.value })} placeholder="np. Faktury do folderu" /></div>
            <div style={{ display: 'flex', gap: 10 }}>
              <div className="dm-fld" style={{ width: 130 }}><label>Jeśli</label><select value={ruleEdit.field || 'from'} onChange={e => setRuleEdit({ ...ruleEdit, field: e.target.value })}><option value="from">Nadawca</option><option value="subject">Temat</option><option value="to">Odbiorca</option></select></div>
              <div className="dm-fld" style={{ flex: 1 }}><label>zawiera</label><input value={ruleEdit.contains ?? ruleEdit.from ?? ''} onChange={e => setRuleEdit({ ...ruleEdit, contains: e.target.value, from: undefined })} placeholder="np. faktura, @ovh.pl" /></div>
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <div className="dm-fld" style={{ width: 190 }}><label>Akcja</label><select value={ruleEdit.action || 'move'} onChange={e => setRuleEdit({ ...ruleEdit, action: e.target.value })}><option value="move">Przenieś do folderu</option><option value="read">Oznacz przeczytane</option><option value="flag">Oflaguj</option><option value="spam">Do spamu</option></select></div>
              {(ruleEdit.action || 'move') === 'move' && <div className="dm-fld" style={{ flex: 1 }}><label>Folder</label><select value={ruleEdit.dest || ''} onChange={e => setRuleEdit({ ...ruleEdit, dest: e.target.value })}><option value="">— wybierz —</option>{folders.filter(f => f.specialUse !== '\\Inbox' && f.path.toUpperCase() !== 'INBOX').map(f => <option key={f.path} value={f.path}>{folderLabel(f)}</option>)}</select></div>}
            </div>
          </div>
          <div className="mf"><button className="dm-mbtn p" onClick={() => { if (!ruleEdit.name.trim()) return flash('Podaj nazwę.'); if (!(ruleEdit.contains ?? ruleEdit.from)) return flash('Podaj frazę.'); if ((ruleEdit.action || 'move') === 'move' && !ruleEdit.dest) return flash('Wybierz folder.'); const ex = rules.some(x => x.id === ruleEdit.id); save({ rules: ex ? rules.map(x => x.id === ruleEdit.id ? ruleEdit : x) : [...rules, ruleEdit] }); setRuleEdit(null); flash('Regułę zapisano.') }}>Zapisz</button><button className="dm-mbtn" onClick={() => setRuleEdit(null)}>Anuluj</button></div>
        </div>
      </div>}</>
    if (id === 'filters') return <>
      <h2>Filtry (serwer)</h2><p className="note">Reguły Sieve wykonywane przez serwer pocztowy przy dostarczaniu — działają także przy zamkniętej aplikacji. Zapis przez ManageSieve na koncie pocztowym (skrypt „danaco-filtry").</p>
      {accounts.length > 1 && <div className="dm-field2"><label>Konto</label><select className="dm-sel2" style={{ maxWidth: 320 }} value={fAcct} onChange={e => { setFAcct(e.target.value); setFData(null) }}>{accounts.map(a => <option key={a.id} value={a.id}>{a.email}</option>)}</select></div>}
      {fErr && <div className="note">Serwer filtrów (ManageSieve) niedostępny dla tego konta: {fErr}</div>}
      {!fErr && !fData && <div className="note">Ładowanie filtrów z serwera…</div>}
      {fData && <>
        <div className="dm-srow"><div className="w"><b>Filtry aktywne na serwerze</b><span>{fData.enabled ? 'Skrypt jest aktywny — reguły działają przy dostarczaniu' : 'Skrypt wyłączony — reguły zapisane, ale nie działają'}</span></div><Toggle on={fData.enabled} s={v => saveSieve({ ...fData, enabled: v })} /></div>
        <div className="dm-srow" style={{ border: 'none', justifyContent: 'space-between' }}><b style={{ fontSize: 14 }}>Reguły ({fData.rules.length})</b><button className="dm-sbtn p" disabled={fBusy} onClick={() => setFEdit({ id: uid(), name: '', enabled: true, match: 'all', conditions: [{ field: 'from', value: '' }], action: { type: 'move', folder: '' } })}><Ic id="ic-plus" /> Nowa reguła</button></div>
        {fData.rules.length === 0 && <div className="note">Brak reguł na serwerze.</div>}
        {fData.rules.map(r => <div key={r.id} className="dm-srow"><div className="w" style={{ opacity: r.enabled ? 1 : .55 }}><b>{r.name || '(reguła)'}</b><span>{r.conditions.map(c => `${SIEVE_FLD[c.field]} zawiera „${c.value}"`).join(r.match === 'any' ? ' lub ' : ' i ')} → {r.action.type === 'move' ? `przenieś do „${r.action.folder}"` : SIEVE_ACT[r.action.type]}</span></div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}><Toggle on={r.enabled} s={v => saveSieve({ ...fData, rules: fData.rules.map(x => x.id === r.id ? { ...x, enabled: v } : x) })} /><button className="dm-sbtn" onClick={() => setFEdit({ ...r, conditions: r.conditions.map(c => ({ ...c })), action: { ...r.action } })}>Edytuj</button><button className="dm-sbtn danger" disabled={fBusy} onClick={() => { if (confirm('Usunąć regułę z serwera?')) saveSieve({ ...fData, rules: fData.rules.filter(x => x.id !== r.id) }) }}>Usuń</button></div></div>)}
      </>}
      {fEdit && fData && <div className="dm-mback" onMouseDown={e => { if (e.target === e.currentTarget) setFEdit(null) }}>
        <div className="dm-mmodal"><div className="mh"><Ic id="ic-rules" /> {fData.rules.some(x => x.id === fEdit.id) ? 'Edytuj filtr serwerowy' : 'Nowy filtr serwerowy'}<span className="x" onClick={() => setFEdit(null)}><Ic id="ic-x" /></span></div>
          <div className="mb">
            <div className="dm-fld"><label>Nazwa</label><input value={fEdit.name} autoFocus onChange={e => setFEdit({ ...fEdit, name: e.target.value })} placeholder="np. Faktury do folderu" /></div>
            {fEdit.conditions.map((c, i) => <div key={i} style={{ display: 'flex', gap: 10 }}>
              <div className="dm-fld" style={{ width: 160 }}><label>{i === 0 ? 'Jeśli' : (fEdit.match === 'any' ? 'lub' : 'oraz')}</label><select value={c.field} onChange={e => setFEdit({ ...fEdit, conditions: fEdit.conditions.map((x, j) => j === i ? { ...x, field: e.target.value as any } : x) })}><option value="from">Nadawca (Od)</option><option value="to">Odbiorca (Do/DW)</option><option value="subject">Temat</option><option value="body">Treść</option></select></div>
              <div className="dm-fld" style={{ flex: 1 }}><label>zawiera</label><input value={c.value} onChange={e => setFEdit({ ...fEdit, conditions: fEdit.conditions.map((x, j) => j === i ? { ...x, value: e.target.value } : x) })} placeholder="np. faktura, @ovh.pl" /></div>
              {fEdit.conditions.length > 1 && <button className="dm-sbtn danger" style={{ alignSelf: 'flex-end' }} onClick={() => setFEdit({ ...fEdit, conditions: fEdit.conditions.filter((_, j) => j !== i) })}>✕</button>}
            </div>)}
            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <button className="dm-sbtn" onClick={() => setFEdit({ ...fEdit, conditions: [...fEdit.conditions, { field: 'subject', value: '' }] })}><Ic id="ic-plus" /> Dodaj warunek</button>
              {fEdit.conditions.length > 1 && <select className="dm-sel2" style={{ maxWidth: 240 }} value={fEdit.match} onChange={e => setFEdit({ ...fEdit, match: e.target.value as any })}><option value="all">spełnione wszystkie warunki</option><option value="any">spełniony dowolny warunek</option></select>}
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <div className="dm-fld" style={{ width: 210 }}><label>Akcja</label><select value={fEdit.action.type} onChange={e => setFEdit({ ...fEdit, action: { ...fEdit.action, type: e.target.value as any } })}><option value="move">Przenieś do folderu</option><option value="markread">Oznacz przeczytane</option><option value="flag">Oflaguj</option><option value="discard">Odrzuć (usuń)</option></select></div>
              {fEdit.action.type === 'move' && <div className="dm-fld" style={{ flex: 1 }}><label>Folder</label><input list="dm-sieve-folders" value={fEdit.action.folder || ''} onChange={e => setFEdit({ ...fEdit, action: { ...fEdit.action, folder: e.target.value } })} placeholder="np. Faktury" /><datalist id="dm-sieve-folders">{folders.filter(f => f.specialUse !== '\\Inbox' && f.path.toUpperCase() !== 'INBOX').map(f => <option key={f.path} value={f.path}>{folderLabel(f)}</option>)}</datalist></div>}
            </div>
          </div>
          <div className="mf"><button className="dm-mbtn p" disabled={fBusy} onClick={() => { if (!fEdit.name.trim()) return flash('Podaj nazwę.'); if (fEdit.conditions.some(c => !c.value.trim())) return flash('Uzupełnij warunki.'); if (fEdit.action.type === 'move' && !fEdit.action.folder) return flash('Podaj folder.'); const ex = fData.rules.some(x => x.id === fEdit.id); saveSieve({ ...fData, rules: ex ? fData.rules.map(x => x.id === fEdit.id ? fEdit : x) : [...fData.rules, fEdit] }); setFEdit(null) }}>{fBusy ? '…' : 'Zapisz na serwerze'}</button><button className="dm-mbtn" onClick={() => setFEdit(null)}>Anuluj</button></div>
        </div>
      </div>}</>
    if (id === 'subs') return <><h2>Subskrypcje</h2><p className="note">Newslettery i wiadomości masowe wykryte w skrzynce.</p>{subsList.length === 0 ? <div className="note">Brak wykrytych subskrypcji.</div> : subsList.map((s, i) => <div key={i} className="dm-srow"><div className="w"><b>{s.email}</b></div><button className="dm-sbtn">Wypisz</button></div>)}</>
    if (id === 'impexp') return <><h2>Import / Eksport</h2>
      <div className="gh">Ustawienia aplikacji</div>
      <div style={{ display: 'flex', gap: 10 }}><button className="dm-sbtn" onClick={expSettings}><Ic id="ic-archive" /> Eksportuj ustawienia (JSON)</button><label className="dm-sbtn"><Ic id="ic-archive" /> Importuj ustawienia<input type="file" accept="application/json" hidden onChange={e => impSettings(e.target.files?.[0])} /></label></div>
      <div className="gh">Poczta i kontakty</div>
      <p className="note">Import/eksport skrzynek (MBOX/EML/PST), kontaktów (vCard) i kalendarza (ICS) — uruchamiany z modułu Magazyn; backend importu w przygotowaniu.</p>
      <div style={{ display: 'flex', gap: 10 }}><label className="dm-sbtn"><Ic id="ic-archive" /> Wybierz plik MBOX/EML<input type="file" accept=".mbox,.eml,.pst" hidden onChange={() => flash('Import skrzynki — wkrótce (backend).')} /></label><button className="dm-sbtn" onClick={() => flash('Eksport — wkrótce.')}><Ic id="ic-pdf" /> Eksportuj folder</button></div></>
    return null
  }

  // wyszukiwarka ustawień
  const matches = q.trim() ? SECTIONS.flatMap(s => s.subs.map(sb => ({ s, sb }))).filter(({ s, sb }) => (s.label + ' ' + sb.label + ' ' + (sb.fields || []).map(f => (f as any).label || '').join(' ')).toLowerCase().includes(q.toLowerCase())) : []

  return (
    <div className="dm-set-back" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="dm-set">
        <div className="dm-set-head"><Ic id="ic-gear" /> Ustawienia — Danaco Mail
          <span style={{ marginLeft: 'auto', marginRight: 12, fontSize: 12.5, fontWeight: 700, color: '#7CE0B0', opacity: saved ? 1 : 0, transition: 'opacity .25s' }}>✓ Zapisano</span>
          <div style={{ position: 'relative' }}><input value={q} onChange={e => setQ(e.target.value)} placeholder="Szukaj ustawień…" style={{ background: 'rgba(255,255,255,.12)', border: 'none', borderRadius: 8, padding: '7px 12px', color: '#fff', fontSize: 13, width: 220 }} /></div>
          <button className="x" onClick={onClose}><Ic id="ic-x" /></button></div>
        <div className="dm-set-body">
          <nav className="dm-set-nav">{SECTIONS.map(s => <div key={s.id} className={'dm-sn' + (sec === s.id ? ' on' : '')} onClick={() => goSec(s.id)}><Ic id={s.icon} /> {s.label}</div>)}</nav>
          {q.trim()
            ? <div className="dm-set-cont"><h2>Wyniki: „{q}"</h2>{matches.length === 0 && <div className="note">Brak wyników.</div>}{matches.map(({ s, sb }, i) => <div key={i} className="dm-srow" style={{ cursor: 'pointer' }} onClick={() => { setQ(''); setSec(s.id); setSub(sb.id) }}><div className="w"><b>{sb.label}</b><span>{s.label}</span></div><Ic id="ic-chev" /></div>)}</div>
            : <>
              <div className="dm-set-sub">{section.subs.map(sb => <div key={sb.id} className={'dm-su2' + (subObj.id === sb.id ? ' on' : '')} onClick={() => setSub(sb.id)}>{sb.label}</div>)}</div>
              <div className="dm-set-cont">{subObj.custom ? custom(subObj.custom) : <><h2>{subObj.label}</h2>{(subObj.fields || []).map(field)}</>}</div>
            </>}
        </div>
      </div>
    </div>
  )
}
