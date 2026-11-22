// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import { useEffect, useRef, useState } from 'react'
import type { Account, User, Folder, SieveRule, SieveFilters, SieveVacation, SieveForward } from '../types'
import { api } from '../api'
import { registerPasskey, passkeySupported } from '../webauthn'
import { Ic } from './icons'
import { dialog } from './Dialog'
import { EMAIL_RE, errText, folderLabel, onAccent } from './util'
import { SECTIONS, type Field } from './settingsConfig'

type Sig = { id: string; name: string; html: string }
type Rule = { id: string; name: string; field?: string; contains?: string; action?: string; dest?: string; from?: string; folder?: string }
type Cat = { id: string; name: string; color: string }
const uid = () => Math.random().toString(36).slice(2, 9)
// Etykiety pól i akcji filtrów Sieve (serwerowych) — Fala D / M2
const SIEVE_FLD: Record<string, string> = { from: 'nadawca', to: 'odbiorca', subject: 'temat', body: 'treść' }
const SIEVE_ACT: Record<string, string> = { move: 'przenieś', markread: 'oznacz przeczytane', flag: 'oflaguj', discard: 'odrzuć' }
const DEFAULT_ACCENT = '#3B6FB0'
const ACCENTS = [DEFAULT_ACCENT, '#1AB4EA', '#22325C', '#E8B500', '#0e7c66', '#c0453f', '#5b3f99']

export function SettingsView({ user, accounts, folders, prefs, savePrefs, prefsStatus, theme, setTheme, onClose, onLogout, onAccountsChanged, onEditAccount, onAddAccount, flash }: {
  user: User; accounts: Account[]; folders: Folder[]; prefs: any; savePrefs: (p: any) => void; prefsStatus: 'idle' | 'saving' | 'saved' | 'error'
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
  const get = (k: string, def: any) => { const v = k.split('.').reduce((o: any, p) => (o == null ? undefined : o[p]), P); return v === undefined ? def : v }
  const set = (k: string, v: any) => { const parts = k.split('.'); const n = JSON.parse(JSON.stringify(P || {})); let o = n; for (let i = 0; i < parts.length - 1; i++) { if (typeof o[parts[i]] !== 'object' || o[parts[i]] == null) o[parts[i]] = {}; o = o[parts[i]] } o[parts[parts.length - 1]] = v; savePrefs(n) }
  const save = (patch: any) => { savePrefs({ ...P, ...patch }) }
  const sigs: Sig[] = P.signatures || []
  const cats: Cat[] = P.categories || [{ id: 'c1', name: 'Sprawy bieżące', color: '#1AB4EA' }, { id: 'c2', name: 'Ważne / pilne', color: '#E8B500' }, { id: 'c3', name: 'Faktury', color: '#c0453f' }]

  useEffect(() => { api.me().then(r => setHasPin(!!r.hasPin)).catch(() => {}); api.waCredentials().then(r => setPks(r.credentials || [])).catch(() => {}) }, [])
  useEffect(() => { if (sigEdit && sigRef.current) sigRef.current.innerHTML = sigEdit.html || '' }, [sigEdit])

  // Filtry Sieve — ładowanie z serwera przy wejściu w sekcję Poczta > Filtry (serwer) i zmianie konta
  useEffect(() => {
    if (!(sec === 'poczta' && (sub === 'filtry' || sub === 'auto' || sub === 'przekaz'))) return
    const id = fAcct || accounts[0]?.id
    if (!id) { setFErr('Brak kont pocztowych.'); return }
    if (!fAcct) { setFAcct(id); return }
    setFErr(''); setFData(null)
    api.getFilters(id).then(setFData).catch((e: any) => setFErr(errText(e)))
  }, [sec, sub, fAcct]) // eslint-disable-line react-hooks/exhaustive-deps
  // Odpowiedź automatyczna i przekazywanie: skrypt Sieve na serwerze (te same dane co filtry).
  const NO_VAC: SieveVacation = { enabled: false, subject: '', body: '', days: 7, addresses: [] }
  const NO_FWD: SieveForward = { enabled: false, address: '', keepCopy: true }
  const [vac, setVac] = useState<SieveVacation>(NO_VAC)
  const [vacAddr, setVacAddr] = useState('')
  const [fwd, setFwd] = useState<SieveForward>(NO_FWD)
  useEffect(() => {
    if (!fData) return
    setVac({ ...NO_VAC, ...(fData.vacation || {}) }); setVacAddr((fData.vacation?.addresses || []).join(', '))
    setFwd({ ...NO_FWD, ...(fData.forward || {}) })
  }, [fData]) // eslint-disable-line react-hooks/exhaustive-deps
  async function saveExtra(patch: { vacation?: SieveVacation | null; forward?: SieveForward | null }) {
    const id = fAcct || accounts[0]?.id; if (!id || !fData) return
    setFBusy(true)
    try {
      // Serwer wykonuje skrypt Sieve tylko wtedy, gdy jest aktywny: włączona odpowiedź lub przekazywanie aktywuje go,
      // a po wyłączeniu obu skrypt zostaje aktywny tylko dla zapisanych i włączonych reguł.
      const vac2 = 'vacation' in patch ? patch.vacation : fData.vacation, fwd2 = 'forward' in patch ? patch.forward : fData.forward
      const on = !!vac2?.enabled || !!fwd2?.enabled || (fData.enabled && fData.rules.length > 0)
      const r = await api.saveFilters(id, { enabled: on, rules: fData.rules, ...patch } as any)
      setFData({ ...fData, ...patch, ...(r && Array.isArray(r.rules) ? r : {}) }); flash('Zapisano na serwerze.')
    } catch (e: any) { flash('Błąd zapisu: ' + errText(e)) } finally { setFBusy(false) }
  }
  const serverHead = <>
    {accounts.length > 1 && <div className="dm-field2"><label htmlFor="dm-fa2">Konto</label><select id="dm-fa2" className="dm-sel2" style={{ maxWidth: 320 }} value={fAcct} onChange={e => { setFAcct(e.target.value); setFData(null) }}>{accounts.map(a => <option key={a.id} value={a.id}>{a.email}</option>)}</select></div>}
    {fErr && <div className="note">Serwer filtrów (ManageSieve) niedostępny dla tego konta: {fErr}</div>}
    {!fErr && !fData && <div className="note" role="status">Ładowanie ustawień z serwera…</div>}
  </>
  async function saveSieve(next: SieveFilters) {
    const id = fAcct || accounts[0]?.id; if (!id) return
    setFBusy(true)
    try { await api.saveFilters(id, { enabled: next.enabled || !!next.vacation?.enabled || !!next.forward?.enabled, rules: next.rules }); setFData(next); flash('Filtry zapisane na serwerze.') }
    catch (e: any) { flash('Błąd zapisu filtrów: ' + errText(e)) }
    finally { setFBusy(false) }
  }

  const section = SECTIONS.find(s => s.id === sec)!
  const subObj = section.subs.find(s => s.id === sub) || section.subs[0]
  function goSec(id: string) { const s = SECTIONS.find(x => x.id === id)!; setSec(id); setSub(s.subs[0].id) }

  function setAccent(c: string) { save({ accent: c }); document.querySelectorAll<HTMLElement>('.dm').forEach(el => { el.style.setProperty('--cyan', c); el.style.setProperty('--on-accent', onAccent(c)) }) }
  async function addKey() { setBusy('key'); try { await registerPasskey('Klucz · ' + new Date().toLocaleDateString('pl-PL')); setPks((await api.waCredentials()).credentials); flash('Dodano klucz dostępu.') } catch { flash('Nie udało się dodać klucza.') } finally { setBusy('') } }
  async function savePin() { if (!/^\d{4,12}$/.test(pin)) return flash('PIN: 4–12 cyfr.'); setBusy('pin'); try { await api.setPin(pin); setHasPin(true); setPin(''); flash('PIN ustawiony.') } catch (e: any) { flash('Nie ustawiono PIN-u: ' + errText(e)) } finally { setBusy('') } }
  function saveSig() { if (!sigEdit) return; const html = sigRef.current?.innerHTML || ''; const s: Sig = { ...sigEdit, html }; const list = sigs.some(x => x.id === s.id) ? sigs.map(x => x.id === s.id ? s : x) : [...sigs, s]; save({ signatures: list, defaultSigId: P.defaultSigId || s.id }); setSigEdit(null); flash('Podpis zapisany.') }
  const scmd = (c: string, v?: string) => { document.execCommand(c, false, v); sigRef.current?.focus() }
  const Toggle = ({ on, s, label }: { on: boolean; s: (v: boolean) => void; label: string }) => <button type="button" role="switch" aria-checked={on} aria-label={label} className={'dm-tgl' + (on ? ' on' : '')} onClick={() => s(!on)} />

  function field(f: Field, i: number) {
    if (f.t === 'head') return <div key={i} className="gh">{f.label}</div>
    const row = (ctrl: any) => <div key={i} className="dm-srow"><div className="w"><b>{(f as any).label}</b>{(f as any).desc && <span>{(f as any).desc}</span>}</div>{ctrl}</div>
    if (f.t === 'info') return row(<span style={{ fontSize: 13, color: 'var(--tx2)', fontWeight: 600 }}>{f.val}</span>)
    if (f.t === 'toggle') return row(<Toggle on={!!get(f.k, f.def)} s={v => set(f.k, v)} label={f.label} />)
    if (f.t === 'select') return row(<select aria-label={f.label} className="dm-sel2" style={{ maxWidth: 280 }} value={get(f.k, f.def)} onChange={e => set(f.k, e.target.value)}>{f.opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>)
    if (f.t === 'text') return row(<input aria-label={f.label} className="dm-sel2" style={{ maxWidth: 320 }} value={get(f.k, f.def || '')} placeholder={f.ph} onChange={e => set(f.k, e.target.value)} />)
    if (f.t === 'number') return row(<input aria-label={f.label} type="number" className="dm-sel2" style={{ maxWidth: 150 }} value={get(f.k, f.def)} min={f.min} max={f.max}
      onChange={e => { const n = e.target.valueAsNumber; if (Number.isFinite(n)) set(f.k, Math.min(f.max ?? n, Math.max(f.min ?? n, n))) }} />)
    if (f.t === 'color') return row(<input aria-label={f.label} type="color" value={get(f.k, f.def)} onChange={e => set(f.k, e.target.value)} />)
    return null
  }

  function expSettings() { const blob = new Blob([JSON.stringify(P, null, 2)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'danaco-mail-ustawienia.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000) }
  function impSettings(file?: File) {
    if (!file) return
    const r = new FileReader()
    r.onload = async () => {
      try {
        const data = JSON.parse(r.result as string)
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('format')
        if (await dialog.confirm('Zaimportować ustawienia z pliku? Zastąpią odpowiadające im bieżące ustawienia (podpisy, reguły, etykiety).', { ok: 'Importuj' })) { savePrefs({ ...P, ...data }); flash('Zaimportowano ustawienia.') }
      } catch { flash('Niepoprawny plik ustawień.') }
    }
    r.readAsText(file)
  }

  const rules: any[] = P.rules || []

  function custom(id: string) {
    if (id === 'accounts') return <>
      <h2>Twoje konta</h2>
      <div className="dm-srow" style={{ border: 'none', justifyContent: 'space-between' }}><b style={{ fontSize: 14 }}>Konta e-mail</b><button className="dm-sbtn p" onClick={onAddAccount}><Ic id="ic-plus" /> Dodaj konto</button></div>
      {accounts.map(a => <div key={a.id} className="dm-acct"><div className="ico" style={{ background: a.color || '#0A6486' }}>{(a.label || a.email)[0]?.toUpperCase()}</div>
        <div className="w"><b>{(P.acctNames?.[a.id]) || a.label || a.email}</b><span>{a.email} · {a.imapHost}:{a.imapPort}</span></div>
        <button className="dm-sbtn p" onClick={() => onEditAccount(a)}>Edytuj / hasło</button>
        <button className="dm-sbtn" onClick={async () => { const n = await dialog.prompt('Nazwa konta:', (P.acctNames?.[a.id]) || a.label || a.email); if (n != null) save({ acctNames: { ...(P.acctNames || {}), [a.id]: n.trim() } }) }}>Zmień nazwę</button>
        <button className="dm-sbtn danger" onClick={async () => { if (await dialog.confirm(`Usunąć ${a.email}? Wiadomości na serwerze pozostaną nienaruszone.`, { ok: 'Usuń', danger: true })) { try { await api.deleteAccount(a.id); onAccountsChanged(); flash('Konto usunięte.') } catch (e: any) { flash('Nie usunięto konta: ' + errText(e)) } } }}>Usuń</button></div>)}
      <div className="gh">Konto domyślne</div>
      <p className="note">Konto otwierane po uruchomieniu aplikacji.</p>
      <select aria-label="Konto domyślne" className="dm-sel2" style={{ maxWidth: 320 }} value={get('defaultAccount', accounts[0]?.id || '')} onChange={e => set('defaultAccount', e.target.value)}>{accounts.map(a => <option key={a.id} value={a.id}>{a.email}</option>)}</select>
    </>
    if (id === 'signatures') return <>
      <h2>Podpisy</h2><p className="note">Twórz podpisy HTML — formatowanie, kolory, obrazy, linki. Domyślny pojawia się automatycznie w nowej wiadomości.</p>
      {!sigEdit && <><div className="dm-srow" style={{ border: 'none', justifyContent: 'space-between' }}><b style={{ fontSize: 14 }}>Twoje podpisy</b><button className="dm-sbtn p" onClick={() => setSigEdit({ id: uid(), name: 'Nowy podpis', html: '' })}><Ic id="ic-plus" /> Dodaj podpis</button></div>
        {sigs.length === 0 && <div className="note">Brak podpisów.</div>}
        {sigs.map(s => <div key={s.id} className="dm-sig"><div className="pv"><b>{s.name} {P.defaultSigId === s.id && <span style={{ color: 'var(--cyan-d)', fontSize: 11 }}>· domyślny</span>}</b><div dangerouslySetInnerHTML={{ __html: s.html }} /></div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}><button className="dm-sbtn" onClick={() => setSigEdit(s)}>Edytuj</button><button className="dm-sbtn" onClick={() => save({ defaultSigId: s.id })}>Domyślny</button><button className="dm-sbtn danger" onClick={async () => { if (await dialog.confirm(`Usunąć podpis „${s.name}”?`, { ok: 'Usuń', danger: true })) save({ signatures: sigs.filter(x => x.id !== s.id), defaultSigId: P.defaultSigId === s.id ? (sigs.find(x => x.id !== s.id)?.id) : P.defaultSigId }) }}>Usuń</button></div></div>)}
        {sigs.length > 0 && accounts.length > 0 && <div style={{ marginTop: 20 }}><div className="gh">Podpis dla konta</div>
          {accounts.map(a => <div key={a.id} className="dm-srow" style={{ justifyContent: 'space-between' }}><span>{a.email}</span>
            <select aria-label={'Podpis dla konta ' + a.email} className="dm-sel2" style={{ maxWidth: 260 }} value={(P.sigByAccount?.[a.id]) || ''} onChange={e => save({ sigByAccount: { ...(P.sigByAccount || {}), [a.id]: e.target.value } })}>
              <option value="">— domyślny —</option>{sigs.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select></div>)}
        </div>}</>}
      {sigEdit && <><div className="dm-field2"><label htmlFor="dm-signame">Nazwa podpisu</label><input id="dm-signame" className="dm-sel2" value={sigEdit.name} onChange={e => setSigEdit({ ...sigEdit, name: e.target.value })} /></div>
        <div className="dm-sed"><div className="dm-sed-tb">
          <button className="tbtn" aria-label="Pogrubienie" onMouseDown={e => { e.preventDefault(); scmd('bold') }}><b>B</b></button><button className="tbtn" aria-label="Kursywa" onMouseDown={e => { e.preventDefault(); scmd('italic') }}><i>I</i></button><button className="tbtn" aria-label="Podkreślenie" onMouseDown={e => { e.preventDefault(); scmd('underline') }}><u>U</u></button>
          <label className="tbtn clr" title="Kolor tekstu"><span style={{ borderBottom: '3px solid #1AB4EA' }}>A</span><input type="color" aria-label="Kolor tekstu" onChange={e => scmd('foreColor', e.target.value)} /></label>
          <select className="tsel" aria-label="Czcionka" onChange={e => scmd('fontName', e.target.value)} defaultValue="Manrope"><option>Manrope</option><option>Arial</option><option>Georgia</option><option>Times New Roman</option></select>
          <button className="tbtn" aria-label="Odnośnik" onMouseDown={async e => { e.preventDefault(); const u = await dialog.prompt('Adres URL:', 'https://', 'Wstaw'); if (u && u !== 'https://') scmd('createLink', u) }}><Ic id="ic-link" /></button>
          <label className="tbtn" title="Wstaw obraz"><Ic id="ic-image" /><input type="file" accept="image/*" hidden aria-label="Wstaw obraz" onChange={e => { const f = e.target.files?.[0]; if (f) { const r = new FileReader(); r.onload = () => scmd('insertImage', r.result as string); r.readAsDataURL(f) } e.target.value = '' }} /></label>
        </div><div ref={sigRef} className="dm-sed-body" contentEditable suppressContentEditableWarning role="textbox" aria-label="Treść podpisu" /></div>
        <div style={{ display: 'flex', gap: 8 }}><button className="dm-sbtn p" onClick={saveSig}>Zapisz podpis</button><button className="dm-sbtn" onClick={() => setSigEdit(null)}>Anuluj</button></div></>}
    </>
    if (id === 'categories') return <>
      <h2>Kategorie</h2>
      <div className="dm-srow" style={{ border: 'none', justifyContent: 'space-between' }}><b style={{ fontSize: 14 }}>Kolory i nazwy</b><button className="dm-sbtn p" onClick={async () => { const n = await dialog.prompt('Nazwa kategorii:', '', 'Utwórz'); if (n?.trim()) save({ categories: [...cats, { id: uid(), name: n.trim(), color: ACCENTS[cats.length % ACCENTS.length] }] }) }}><Ic id="ic-plus" /> Utwórz nową</button></div>
      {cats.map(c => <div key={c.id} className="dm-cat"><span className="dot" style={{ background: c.color }} /><b>{c.name}</b>
        <label className="ci" title="Zmień kolor" style={{ overflow: 'hidden', position: 'relative' }}><Ic id="ic-tag" cls="sm" /><input type="color" aria-label={'Kolor kategorii ' + c.name} value={c.color} onChange={e => save({ categories: cats.map(x => x.id === c.id ? { ...x, color: e.target.value } : x) })} style={{ position: 'absolute', inset: 0, opacity: 0 }} /></label>
        <button className="ci" title="Zmień nazwę" aria-label={'Zmień nazwę kategorii ' + c.name} onClick={async () => { const n = await dialog.prompt('Nazwa:', c.name); if (n?.trim()) save({ categories: cats.map(x => x.id === c.id ? { ...x, name: n.trim() } : x) }) }}><Ic id="ic-edit" cls="sm" /></button>
        <button className="ci del" title="Usuń kategorię" aria-label={'Usuń kategorię ' + c.name} onClick={() => save({ categories: cats.filter(x => x.id !== c.id) })}><Ic id="ic-trash" cls="sm" /></button></div>)}
    </>
    if (id === 'appearance') return <>
      <h2>Wygląd</h2><div className="gh">Motyw</div>
      <div style={{ display: 'flex', gap: 10 }}>{(['light', 'dark'] as const).map(t => <button key={t} aria-pressed={theme === t} onClick={() => setTheme(t)} style={{ border: '2px solid ' + (theme === t ? 'var(--cyan)' : 'var(--line)'), borderRadius: 12, padding: 10, width: 120, cursor: 'pointer', textAlign: 'center', fontWeight: 600, fontSize: 12 }}><div style={{ height: 48, borderRadius: 8, marginBottom: 8, background: t === 'light' ? 'linear-gradient(135deg,#fff,#eaf7fd)' : 'linear-gradient(135deg,#0E1A2E,#16243f)' }} />{t === 'light' ? 'Jasny' : 'Ciemny'}</button>)}</div>
      <div className="gh">Kolor akcentu</div>
      <div style={{ display: 'flex', gap: 10 }}>{ACCENTS.map(c => <button key={c} aria-label={'Akcent ' + c} aria-pressed={(P.accent || DEFAULT_ACCENT) === c} onClick={() => setAccent(c)} style={{ width: 32, height: 32, borderRadius: 8, background: c, cursor: 'pointer', boxShadow: (P.accent || DEFAULT_ACCENT) === c ? '0 0 0 2px var(--surface),0 0 0 4px var(--cyan)' : 'none' }} />)}</div>
      <div className="gh">Gęstość listy</div>
      <div className="dm-field2"><select aria-label="Gęstość listy" className="dm-sel2" value={get('mail.density', 'comfortable')} onChange={e => set('mail.density', e.target.value)}><option value="comfortable">Komfortowa</option><option value="cozy">Przytulna</option><option value="compact">Kompaktowa</option></select></div>
    </>
    if (id === 'about') return <><h2>Informacje</h2><div className="dm-srow"><div className="w"><b>Wersja Danaco Mail</b></div><span>1.0.0</span></div><div className="dm-srow"><div className="w"><b>Serwer</b></div><span>{window.location.host}</span></div><div className="dm-srow"><div className="w"><b>Zalogowano jako</b></div><span>{user.email}</span></div><div className="dm-srow"><div className="w"><b>Konta</b></div><span>{accounts.length}</span></div><button className="dm-sbtn" style={{ marginTop: 14 }} onClick={() => { navigator.clipboard?.writeText('Danaco Mail 1.0.0 · ' + window.location.host + ' · ' + user.email); flash('Skopiowano.') }}><Ic id="ic-copy" /> Kopiuj informacje</button></>
    if (id === 'security') return <>
      <h2>Bezpieczeństwo</h2><p className="note">Hasła kont pocztowych są szyfrowane i przechowywane wyłącznie na serwerze.</p>
      <div className="dm-srow"><div className="w"><b>Klucze dostępu (Windows Hello / biometria)</b><span>{pks.length} aktywnych · logowanie bez hasła</span></div><button className="dm-sbtn" onClick={addKey} disabled={!passkeySupported() || busy === 'key'}>{busy === 'key' ? '…' : 'Dodaj klucz'}</button></div>
      <div className="dm-srow"><div className="w"><b>PIN</b><span>{hasPin ? 'Ustawiony' : 'Brak'}</span></div><div style={{ display: 'flex', gap: 8 }}><input aria-label="Nowy PIN" className="dm-sel2" style={{ width: 130 }} inputMode="numeric" value={pin} maxLength={12} onChange={e => setPin(e.target.value.replace(/\D/g, ''))} placeholder="4–12 cyfr" /><button className="dm-sbtn" onClick={savePin} disabled={busy === 'pin'}>{hasPin ? 'Zmień' : 'Ustaw'}</button>{hasPin && <button className="dm-sbtn danger" onClick={async () => { try { await api.removePin(); setHasPin(false); flash('PIN usunięty.') } catch (e: any) { flash('Nie usunięto PIN-u: ' + errText(e)) } }}>Usuń</button>}</div></div>
      <div style={{ marginTop: 18 }}><button className="dm-sbtn danger" onClick={async () => { await api.logout(); onLogout() }}>Wyloguj się</button></div>
    </>
    if (id === 'rules') return <><h2>Reguły i filtry</h2><p className="note">Automatyczne akcje na wiadomościach w Odebranych: przenieś do folderu, oflaguj, oznacz przeczytane, do spamu. Działają, gdy aplikacja jest otwarta — reguły działające zawsze to „Filtry (serwer)”.</p>
      <button className="dm-sbtn p" onClick={() => setRuleEdit({ id: uid(), name: '', field: 'from', contains: '', action: 'move', dest: '' })}><Ic id="ic-plus" /> Nowa reguła</button>
      {rules.length === 0 && <div className="note" style={{ marginTop: 12 }}>Brak reguł.</div>}
      {rules.map(r => { const act = r.action || 'move'; const dn = folderLabel((folders.find(f => f.path === (r.dest || r.folder)) || { specialUse: null, name: r.dest || r.folder || '' }) as any); const desc = act === 'move' ? `→ ${dn}` : act === 'spam' ? '→ Spam' : act === 'flag' ? '→ oflaguj' : '→ przeczytane'; const fl = r.field === 'subject' ? 'temat' : r.field === 'to' ? 'odbiorca' : 'nadawca'; return <div key={r.id} className="dm-srow"><div className="w"><b>{r.name || '(reguła)'}</b><span>{fl} zawiera „{r.contains ?? r.from}" {desc}</span></div><div style={{ display: 'flex', gap: 6 }}><button className="dm-sbtn" onClick={() => setRuleEdit(r)}>Edytuj</button><button className="dm-sbtn danger" onClick={() => save({ rules: rules.filter(x => x.id !== r.id) })}>Usuń</button></div></div> })}
      {ruleEdit && <div className="dm-mback" onMouseDown={e => { if (e.target === e.currentTarget) setRuleEdit(null) }} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setRuleEdit(null) } }}>
        <div className="dm-mmodal" role="dialog" aria-modal="true" aria-label="Reguła"><div className="mh"><Ic id="ic-rules" /> {rules.some(x => x.id === ruleEdit.id) ? 'Edytuj regułę' : 'Nowa reguła'}<button className="x" aria-label="Zamknij" onClick={() => setRuleEdit(null)}><Ic id="ic-x" /></button></div>
          <div className="mb">
            <div className="dm-fld"><label htmlFor="dm-rn">Nazwa</label><input id="dm-rn" value={ruleEdit.name} autoFocus onChange={e => setRuleEdit({ ...ruleEdit, name: e.target.value })} placeholder="np. Faktury do folderu" /></div>
            <div style={{ display: 'flex', gap: 10 }}>
              <div className="dm-fld" style={{ width: 130 }}><label htmlFor="dm-rf">Jeśli</label><select id="dm-rf" value={ruleEdit.field || 'from'} onChange={e => setRuleEdit({ ...ruleEdit, field: e.target.value })}><option value="from">Nadawca</option><option value="subject">Temat</option><option value="to">Odbiorca</option></select></div>
              <div className="dm-fld" style={{ flex: 1 }}><label htmlFor="dm-rc">zawiera</label><input id="dm-rc" value={ruleEdit.contains ?? ruleEdit.from ?? ''} onChange={e => setRuleEdit({ ...ruleEdit, contains: e.target.value, from: undefined })} placeholder="np. faktura, @ovh.pl" /></div>
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <div className="dm-fld" style={{ width: 190 }}><label htmlFor="dm-ra">Akcja</label><select id="dm-ra" value={ruleEdit.action || 'move'} onChange={e => setRuleEdit({ ...ruleEdit, action: e.target.value })}><option value="move">Przenieś do folderu</option><option value="read">Oznacz przeczytane</option><option value="flag">Oflaguj</option><option value="spam">Do spamu</option></select></div>
              {(ruleEdit.action || 'move') === 'move' && <div className="dm-fld" style={{ flex: 1 }}><label htmlFor="dm-rd">Folder</label><select id="dm-rd" value={ruleEdit.dest || ''} onChange={e => setRuleEdit({ ...ruleEdit, dest: e.target.value })}><option value="">— wybierz —</option>{folders.filter(f => f.specialUse !== '\\Inbox' && f.path.toUpperCase() !== 'INBOX').map(f => <option key={f.path} value={f.path}>{folderLabel(f)}</option>)}</select></div>}
            </div>
          </div>
          <div className="mf"><button className="dm-mbtn p" onClick={() => { if (!ruleEdit.name.trim()) return flash('Podaj nazwę.'); if (!(ruleEdit.contains ?? ruleEdit.from)) return flash('Podaj frazę.'); if ((ruleEdit.action || 'move') === 'move' && !ruleEdit.dest) return flash('Wybierz folder.'); const ex = rules.some(x => x.id === ruleEdit.id); save({ rules: ex ? rules.map(x => x.id === ruleEdit.id ? ruleEdit : x) : [...rules, ruleEdit] }); setRuleEdit(null); flash('Regułę zapisano.') }}>Zapisz</button><button className="dm-mbtn" onClick={() => setRuleEdit(null)}>Anuluj</button></div>
        </div>
      </div>}</>
    if (id === 'vacation') return <>
      <h2>Odpowiedź automatyczna (serwer)</h2><p className="note">Serwer sam odpowiada nadawcom, gdy jesteś nieobecny — także przy zamkniętej aplikacji. Ta sama odpowiedź nie jest wysyłana temu samemu nadawcy częściej niż co wybraną liczbę dni.</p>
      {serverHead}
      {fData && <>
        <div className="dm-srow"><div className="w"><b>Odpowiedź automatyczna</b><span>{vac.enabled ? 'Włączona — serwer odpowiada na nową pocztę' : 'Wyłączona'}</span></div><Toggle on={vac.enabled} s={v => setVac({ ...vac, enabled: v })} label="Odpowiedź automatyczna" /></div>
        <div className="dm-field2"><label htmlFor="dm-vsub">Temat odpowiedzi</label><input id="dm-vsub" className="dm-sel2" value={vac.subject} maxLength={200} placeholder="Poza biurem" onChange={e => setVac({ ...vac, subject: e.target.value })} /></div>
        <div className="dm-field2" style={{ maxWidth: 560 }}><label htmlFor="dm-vbody">Treść odpowiedzi</label><textarea id="dm-vbody" className="dm-sel2" rows={6} value={vac.body} maxLength={5000} placeholder="Dziękuję za wiadomość. Do powrotu odpowiem z opóźnieniem…" onChange={e => setVac({ ...vac, body: e.target.value })} /></div>
        <div className="dm-field2" style={{ maxWidth: 220 }}><label htmlFor="dm-vdays">Odpowiadaj tej samej osobie co (dni)</label><input id="dm-vdays" className="dm-sel2" type="number" min={1} max={30} value={vac.days} onChange={e => { const n = e.target.valueAsNumber; if (Number.isFinite(n)) setVac({ ...vac, days: Math.min(30, Math.max(1, Math.round(n))) }) }} /></div>
        <div className="dm-field2"><label htmlFor="dm-vadr">Dodatkowe adresy, na które przychodzi poczta (opcjonalnie)</label><input id="dm-vadr" className="dm-sel2" value={vacAddr} placeholder="alias@firma.pl, biuro@firma.pl" onChange={e => setVacAddr(e.target.value)} /></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="dm-sbtn p" disabled={fBusy} onClick={() => {
            if (vac.enabled && !vac.body.trim()) return flash('Podaj treść odpowiedzi automatycznej.')
            const addresses = vacAddr.split(/[,;\s]+/).map(s => s.trim()).filter(Boolean)
            if (addresses.some(a => !EMAIL_RE.test(a))) return flash('Popraw dodatkowe adresy — jeden z nich jest nieprawidłowy.')
            saveExtra({ vacation: { ...vac, subject: vac.subject.trim(), addresses } })
          }}>{fBusy ? '…' : 'Zapisz na serwerze'}</button>
          {fData.vacation && <button className="dm-sbtn danger" disabled={fBusy} onClick={async () => { if (await dialog.confirm('Usunąć odpowiedź automatyczną z serwera?', { ok: 'Usuń', danger: true })) saveExtra({ vacation: null }) }}>Usuń z serwera</button>}
        </div>
      </>}
    </>
    if (id === 'forward') return <>
      <h2>Przekazywanie (serwer)</h2><p className="note">Serwer przekazuje nową pocztę na wskazany adres przy dostarczaniu — także przy zamkniętej aplikacji.</p>
      {serverHead}
      {fData && <>
        <div className="dm-srow"><div className="w"><b>Przekazywanie poczty</b><span>{fwd.enabled ? 'Włączone' : 'Wyłączone'}</span></div><Toggle on={fwd.enabled} s={v => setFwd({ ...fwd, enabled: v })} label="Przekazywanie poczty" /></div>
        <div className="dm-field2"><label htmlFor="dm-fwa">Przekazuj na adres</label><input id="dm-fwa" className="dm-sel2" type="email" value={fwd.address} placeholder="adres@domena.pl" onChange={e => setFwd({ ...fwd, address: e.target.value })} /></div>
        <div className="dm-srow"><div className="w"><b>Zachowaj kopię w skrzynce</b><span>Wyłączone: wiadomość trafia tylko na adres docelowy</span></div><Toggle on={fwd.keepCopy} s={v => setFwd({ ...fwd, keepCopy: v })} label="Zachowaj kopię w skrzynce" /></div>
        <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
          <button className="dm-sbtn p" disabled={fBusy} onClick={() => {
            if (fwd.enabled && !EMAIL_RE.test(fwd.address.trim())) return flash('Podaj poprawny adres, na który przekazywać pocztę.')
            saveExtra({ forward: { ...fwd, address: fwd.address.trim() } })
          }}>{fBusy ? '…' : 'Zapisz na serwerze'}</button>
          {fData.forward && <button className="dm-sbtn danger" disabled={fBusy} onClick={async () => { if (await dialog.confirm('Usunąć przekazywanie z serwera?', { ok: 'Usuń', danger: true })) saveExtra({ forward: null }) }}>Usuń z serwera</button>}
        </div>
      </>}
    </>
    if (id === 'filters') return <>
      <h2>Filtry (serwer)</h2><p className="note">Reguły Sieve wykonywane przez serwer pocztowy przy dostarczaniu — działają także przy zamkniętej aplikacji. Zapis przez ManageSieve na koncie pocztowym (skrypt „danaco-filtry").</p>
      {accounts.length > 1 && <div className="dm-field2"><label htmlFor="dm-fa">Konto</label><select id="dm-fa" className="dm-sel2" style={{ maxWidth: 320 }} value={fAcct} onChange={e => { setFAcct(e.target.value); setFData(null) }}>{accounts.map(a => <option key={a.id} value={a.id}>{a.email}</option>)}</select></div>}
      {fErr && <div className="note">Serwer filtrów (ManageSieve) niedostępny dla tego konta: {fErr}</div>}
      {!fErr && !fData && <div className="note" role="status">Ładowanie filtrów z serwera…</div>}
      {fData && <>
        <div className="dm-srow"><div className="w"><b>Filtry aktywne na serwerze</b><span>{fData.enabled ? 'Skrypt jest aktywny — reguły działają przy dostarczaniu' : 'Skrypt wyłączony — reguły zapisane, ale nie działają'}</span></div><Toggle on={fData.enabled} s={v => saveSieve({ ...fData, enabled: v })} label="Filtry aktywne na serwerze" /></div>
        <div className="dm-srow" style={{ border: 'none', justifyContent: 'space-between' }}><b style={{ fontSize: 14 }}>Reguły ({fData.rules.length})</b><button className="dm-sbtn p" disabled={fBusy} onClick={() => setFEdit({ id: uid(), name: '', enabled: true, match: 'all', conditions: [{ field: 'from', value: '' }], action: { type: 'move', folder: '' } })}><Ic id="ic-plus" /> Nowa reguła</button></div>
        {fData.rules.length === 0 && <div className="note">Brak reguł na serwerze.</div>}
        {fData.rules.map(r => <div key={r.id} className="dm-srow"><div className="w" style={{ opacity: r.enabled ? 1 : .55 }}><b>{r.name || '(reguła)'}</b><span>{r.conditions.map(c => `${SIEVE_FLD[c.field]} zawiera „${c.value}"`).join(r.match === 'any' ? ' lub ' : ' i ')} → {r.action.type === 'move' ? `przenieś do „${r.action.folder}"` : SIEVE_ACT[r.action.type]}</span></div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}><Toggle on={r.enabled} s={v => saveSieve({ ...fData, rules: fData.rules.map(x => x.id === r.id ? { ...x, enabled: v } : x) })} label={'Reguła ' + r.name} /><button className="dm-sbtn" onClick={() => setFEdit({ ...r, conditions: r.conditions.map(c => ({ ...c })), action: { ...r.action } })}>Edytuj</button><button className="dm-sbtn danger" disabled={fBusy} onClick={async () => { if (await dialog.confirm('Usunąć regułę z serwera?', { ok: 'Usuń', danger: true })) saveSieve({ ...fData, rules: fData.rules.filter(x => x.id !== r.id) }) }}>Usuń</button></div></div>)}
      </>}
      {fEdit && fData && <div className="dm-mback" onMouseDown={e => { if (e.target === e.currentTarget) setFEdit(null) }} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setFEdit(null) } }}>
        <div className="dm-mmodal" role="dialog" aria-modal="true" aria-label="Filtr serwerowy"><div className="mh"><Ic id="ic-rules" /> {fData.rules.some(x => x.id === fEdit.id) ? 'Edytuj filtr serwerowy' : 'Nowy filtr serwerowy'}<button className="x" aria-label="Zamknij" onClick={() => setFEdit(null)}><Ic id="ic-x" /></button></div>
          <div className="mb">
            <div className="dm-fld"><label htmlFor="dm-fn">Nazwa</label><input id="dm-fn" value={fEdit.name} autoFocus onChange={e => setFEdit({ ...fEdit, name: e.target.value })} placeholder="np. Faktury do folderu" /></div>
            {fEdit.conditions.map((c, i) => <div key={i} style={{ display: 'flex', gap: 10 }}>
              <div className="dm-fld" style={{ width: 160 }}><label>{i === 0 ? 'Jeśli' : (fEdit.match === 'any' ? 'lub' : 'oraz')}</label><select aria-label="Pole warunku" value={c.field} onChange={e => setFEdit({ ...fEdit, conditions: fEdit.conditions.map((x, j) => j === i ? { ...x, field: e.target.value as any } : x) })}><option value="from">Nadawca (Od)</option><option value="to">Odbiorca (Do/DW)</option><option value="subject">Temat</option><option value="body">Treść</option></select></div>
              <div className="dm-fld" style={{ flex: 1 }}><label>zawiera</label><input aria-label="Fraza warunku" value={c.value} onChange={e => setFEdit({ ...fEdit, conditions: fEdit.conditions.map((x, j) => j === i ? { ...x, value: e.target.value } : x) })} placeholder="np. faktura, @ovh.pl" /></div>
              {fEdit.conditions.length > 1 && <button className="dm-sbtn danger" style={{ alignSelf: 'flex-end' }} aria-label="Usuń warunek" onClick={() => setFEdit({ ...fEdit, conditions: fEdit.conditions.filter((_, j) => j !== i) })}>✕</button>}
            </div>)}
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <button className="dm-sbtn" onClick={() => setFEdit({ ...fEdit, conditions: [...fEdit.conditions, { field: 'subject', value: '' }] })}><Ic id="ic-plus" /> Dodaj warunek</button>
              {fEdit.conditions.length > 1 && <select aria-label="Dopasowanie warunków" className="dm-sel2" style={{ maxWidth: 240 }} value={fEdit.match} onChange={e => setFEdit({ ...fEdit, match: e.target.value as any })}><option value="all">spełnione wszystkie warunki</option><option value="any">spełniony dowolny warunek</option></select>}
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <div className="dm-fld" style={{ width: 210 }}><label htmlFor="dm-fat">Akcja</label><select id="dm-fat" value={fEdit.action.type} onChange={e => setFEdit({ ...fEdit, action: { ...fEdit.action, type: e.target.value as any } })}><option value="move">Przenieś do folderu</option><option value="markread">Oznacz przeczytane</option><option value="flag">Oflaguj</option><option value="discard">Odrzuć (usuń)</option></select></div>
              {fEdit.action.type === 'move' && <div className="dm-fld" style={{ flex: 1 }}><label htmlFor="dm-ffo">Folder</label><input id="dm-ffo" list="dm-sieve-folders" value={fEdit.action.folder || ''} onChange={e => setFEdit({ ...fEdit, action: { ...fEdit.action, folder: e.target.value } })} placeholder="np. Faktury" /><datalist id="dm-sieve-folders">{folders.filter(f => f.specialUse !== '\\Inbox' && f.path.toUpperCase() !== 'INBOX').map(f => <option key={f.path} value={f.path}>{folderLabel(f)}</option>)}</datalist></div>}
            </div>
          </div>
          <div className="mf"><button className="dm-mbtn p" disabled={fBusy} onClick={() => { if (!fEdit.name.trim()) return flash('Podaj nazwę.'); if (fEdit.conditions.some(c => !c.value.trim())) return flash('Uzupełnij warunki.'); if (fEdit.action.type === 'move' && !fEdit.action.folder) return flash('Podaj folder.'); const ex = fData.rules.some(x => x.id === fEdit.id); saveSieve({ ...fData, rules: ex ? fData.rules.map(x => x.id === fEdit.id ? fEdit : x) : [...fData.rules, fEdit] }); setFEdit(null) }}>{fBusy ? '…' : 'Zapisz na serwerze'}</button><button className="dm-mbtn" onClick={() => setFEdit(null)}>Anuluj</button></div>
        </div>
      </div>}</>
    if (id === 'impexp') return <><h2>Eksport i import</h2>
      <p className="note">Kopia wszystkich ustawień aplikacji (podpisy, etykiety, reguły, kategorie, preferencje) w jednym pliku JSON. Hasła kont pocztowych nie są w niej zapisywane.</p>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}><button className="dm-sbtn" onClick={expSettings}><Ic id="ic-archive" /> Eksportuj ustawienia (JSON)</button><label className="dm-sbtn"><Ic id="ic-archive" /> Importuj ustawienia<input type="file" accept="application/json" hidden onChange={e => { impSettings(e.target.files?.[0]); e.target.value = '' }} /></label></div></>
    return null
  }

  // wyszukiwarka ustawień
  const matches = q.trim() ? SECTIONS.flatMap(s => s.subs.map(sb => ({ s, sb }))).filter(({ s, sb }) => (s.label + ' ' + sb.label + ' ' + (sb.fields || []).map(f => (f as any).label || '').join(' ')).toLowerCase().includes(q.toLowerCase())) : []
  const status = prefsStatus === 'saving' ? 'Zapisywanie…' : prefsStatus === 'saved' ? '✓ Zapisano' : prefsStatus === 'error' ? '⚠ Błąd zapisu' : ''

  return (
    <div className="dm-set-back" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }} onKeyDown={e => { if (e.key === 'Escape' && !e.defaultPrevented) onClose() }}>
      <div className="dm-set" role="dialog" aria-modal="true" aria-label="Ustawienia Danaco Mail">
        <div className="dm-set-head"><Ic id="ic-gear" /> Ustawienia — Danaco Mail
          <span className={'state' + (status ? ' on' : '')} role="status" style={{ marginLeft: 'auto', color: prefsStatus === 'error' ? '#ffb4ae' : '#7CE0B0' }}>{status}</span>
          <div style={{ position: 'relative' }}><input aria-label="Szukaj ustawień" value={q} onChange={e => setQ(e.target.value)} placeholder="Szukaj ustawień…" style={{ background: 'rgba(255,255,255,.12)', border: 'none', borderRadius: 8, padding: '7px 12px', color: '#fff', fontSize: 13, width: 220 }} /></div>
          <button className="x" aria-label="Zamknij ustawienia" onClick={onClose} autoFocus><Ic id="ic-x" /></button></div>
        <div className="dm-set-body">
          <nav className="dm-set-nav" aria-label="Sekcje ustawień">{SECTIONS.map(s => <button key={s.id} className={'dm-sn' + (sec === s.id ? ' on' : '')} aria-current={sec === s.id} onClick={() => { setQ(''); goSec(s.id) }}><Ic id={s.icon} /> {s.label}</button>)}</nav>
          {q.trim()
            ? <div className="dm-set-cont"><h2>Wyniki: „{q}"</h2>{matches.length === 0 && <div className="note">Brak wyników.</div>}{matches.map(({ s, sb }, i) => <button key={i} className="dm-srow dm-srlink" onClick={() => { setQ(''); setSec(s.id); setSub(sb.id) }}><div className="w"><b>{sb.label}</b><span>{s.label}</span></div><Ic id="ic-chev" /></button>)}</div>
            : <>
              <div className="dm-set-sub" role="tablist" aria-label="Podsekcje">{section.subs.map(sb => <button key={sb.id} role="tab" aria-selected={subObj.id === sb.id} className={'dm-su2' + (subObj.id === sb.id ? ' on' : '')} onClick={() => setSub(sb.id)}>{sb.label}</button>)}</div>
              <div className="dm-set-cont">{subObj.custom ? custom(subObj.custom) : <><h2>{subObj.label}</h2>{(subObj.fields || []).map(field)}</>}</div>
            </>}
        </div>
      </div>
    </div>
  )
}
