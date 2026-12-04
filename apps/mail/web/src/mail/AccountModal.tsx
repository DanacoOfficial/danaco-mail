// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import { useState } from 'react'
import { api } from '../api'
import type { Account } from '../types'
import { errText } from './util'

const empty = { email: '', fromName: '', label: '', username: '', password: '', imapHost: '', imapPort: 993, imapSecure: true, smtpHost: '', smtpPort: 587, smtpSecure: false, smtpStarttls: true }

export function AccountModal({ onClose, onSaved, account }: { onClose: () => void; onSaved: (msg: string) => void; account?: Account | null }) {
  const editing = !!account
  const [f, setF] = useState(() => account
    ? { email: account.email, fromName: account.fromName || '', label: account.label || '', username: account.username, password: '', imapHost: account.imapHost, imapPort: account.imapPort, imapSecure: account.imapSecure, smtpHost: account.smtpHost, smtpPort: account.smtpPort, smtpSecure: account.smtpSecure, smtpStarttls: account.smtpStarttls }
    : { ...empty })
  const [busy, setBusy] = useState<'' | 'test' | 'save'>(''); const [test, setTest] = useState<any>(null); const [err, setErr] = useState('')
  const upd = (p: Partial<typeof f>) => setF(s => ({ ...s, ...p }))

  async function onEmailBlur() {
    if (editing || !f.email.includes('@')) return
    let preset: any = null
    try { preset = (await api.preset(f.email)).preset } catch { /* ignore */ }
    setF(s => ({
      ...s,
      ...(preset ? { imapHost: preset.imap_host, imapPort: preset.imap_port, imapSecure: preset.imap_secure, smtpHost: preset.smtp_host, smtpPort: preset.smtp_port, smtpSecure: preset.smtp_secure, smtpStarttls: preset.smtp_starttls } : {}),
      username: (!s.username || s.username === s.fromName) ? s.email : s.username,
      label: s.label || s.email,
    }))
  }
  async function doTest() {
    setBusy('test'); setErr(''); setTest(null)
    try { setTest((editing && !f.password) ? await api.testAccount(account!.id) : await api.testAccountCfg(f)) }
    catch (ex: any) { setErr('Test nie powiódł się: ' + errText(ex)) } finally { setBusy('') }
  }
  async function save() {
    setBusy('save'); setErr('')
    try {
      if (editing) {
        const { password, ...rest } = f
        const payload: any = { ...rest }
        if (password) payload.password = password        // puste hasło = bez zmian
        await api.updateAccount(account!.id, payload); onSaved('Konto zaktualizowane.')
      } else { await api.addAccount(f); onSaved('Konto pocztowe dodane.') }
    }
    catch (ex: any) { setErr('Nie udało się zapisać: ' + errText(ex)) } finally { setBusy('') }
  }
  const ok = f.email && f.username && f.imapHost && f.smtpHost && (editing || !!f.password)

  return (
    <div className="modal-back" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }} onKeyDown={e => { if (e.key === 'Escape') onClose() }}>
      <div className="modal wide" role="dialog" aria-modal="true" aria-label={editing ? 'Edytuj konto' : 'Dodaj konto pocztowe'}>
        <div className="modal-head"><h3>{editing ? 'Edytuj konto' : 'Dodaj konto pocztowe'}</h3><button className="icon-btn" aria-label="Zamknij" onClick={onClose}>✕</button></div>
        <div className="modal-body">
          <div className="grid2">
            <label className="field"><span>Adres e-mail</span><input type="email" value={f.email} onChange={e => upd({ email: e.target.value })} onBlur={onEmailBlur} placeholder="ty@danaco-group.pl" /></label>
            <label className="field"><span>Nazwa wyświetlana (od)</span><input value={f.fromName} onChange={e => upd({ fromName: e.target.value })} placeholder="Jan Kowalski" /></label>
          </div>
          <div className="grid2">
            <label className="field"><span>Użytkownik (login IMAP)</span><input value={f.username} onChange={e => upd({ username: e.target.value })} placeholder="zwykle = e-mail" /></label>
            <label className="field"><span>Hasło</span><input type="password" value={f.password} onChange={e => upd({ password: e.target.value })} autoComplete="new-password" placeholder={editing ? 'zostaw puste = bez zmian' : ''} /></label>
          </div>
          <div className="chip" style={{ marginBottom: 14 }}>ⓘ Po wpisaniu adresu serwery uzupełnią się automatycznie (OVH, Gmail, Microsoft 365)</div>
          <div className="grid2">
            <label className="field"><span>Serwer IMAP</span><input value={f.imapHost} onChange={e => upd({ imapHost: e.target.value })} placeholder="ssl0.ovh.net" /></label>
            <div className="grid2">
              <label className="field"><span>Port IMAP</span><input type="number" value={f.imapPort} onChange={e => upd({ imapPort: +e.target.value })} /></label>
              <label className="field"><span>SSL</span><select value={f.imapSecure ? '1' : '0'} onChange={e => upd({ imapSecure: e.target.value === '1' })}><option value="1">SSL/TLS</option><option value="0">Brak</option></select></label>
            </div>
          </div>
          <div className="grid2">
            <label className="field"><span>Serwer SMTP</span><input value={f.smtpHost} onChange={e => upd({ smtpHost: e.target.value })} placeholder="ssl0.ovh.net" /></label>
            <div className="grid2">
              <label className="field"><span>Port SMTP</span><input type="number" value={f.smtpPort} onChange={e => upd({ smtpPort: +e.target.value })} /></label>
              <label className="field"><span>Szyfrowanie</span><select value={f.smtpSecure ? 'ssl' : f.smtpStarttls ? 'tls' : 'none'} onChange={e => upd({ smtpSecure: e.target.value === 'ssl', smtpStarttls: e.target.value === 'tls' })}><option value="tls">STARTTLS</option><option value="ssl">SSL/TLS</option><option value="none">Brak</option></select></label>
            </div>
          </div>
          {test && <div style={{ marginTop: 6 }} className="small">
            <div>IMAP: {test.imap?.ok ? <span className="ok">✓ połączono ({test.imap.folders} folderów)</span> : <span className="err">✗ {test.imap?.error || 'błąd'}</span>}</div>
            <div>SMTP: {test.smtp?.ok ? <span className="ok">✓ uwierzytelniono</span> : <span className="err">✗ {test.smtp?.error || 'błąd'}</span>}</div>
          </div>}
          {err && <div className="err">{err}</div>}
        </div>
        <div className="modal-foot">
          <button className="btn" onClick={doTest} disabled={!ok || busy !== ''}>{busy === 'test' ? <span className="spin" /> : '🔌'} Testuj połączenie</button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn" onClick={onClose}>Anuluj</button>
            <button className="btn btn-primary" onClick={save} disabled={!ok || busy !== ''}>{busy === 'save' ? <span className="spin" /> : null} {editing ? 'Zapisz zmiany' : 'Zapisz konto'}</button>
          </div>
        </div>
      </div>
    </div>
  )
}
