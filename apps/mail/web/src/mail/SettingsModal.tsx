// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import { useEffect, useState } from 'react'
import { api } from '../api'
import { registerPasskey, passkeySupported } from '../webauthn'
import type { Account, User } from '../types'

export function SettingsModal({ user, accounts, onClose, onLogout, onAccountsChanged, toast }: {
  user: User; accounts: Account[]; onClose: () => void; onLogout: () => void; onAccountsChanged: () => void; toast: (m: string) => void
}) {
  const [hasPin, setHasPin] = useState(false); const [pin, setPin] = useState(''); const [pks, setPks] = useState<any[]>([]); const [busy, setBusy] = useState('')
  useEffect(() => {
    api.me().then(r => setHasPin(r.hasPin)).catch(() => {})
    api.waCredentials().then(r => setPks(r.credentials || [])).catch(() => {})
  }, [])
  async function addKey() {
    setBusy('key')
    try { await registerPasskey('Klucz · ' + new Date().toLocaleDateString('pl-PL')); setPks((await api.waCredentials()).credentials); toast('Klucz dostępu dodany.') }
    catch { toast('Nie udało się dodać klucza dostępu.') } finally { setBusy('') }
  }
  async function savePin() {
    if (!/^\d{4,12}$/.test(pin)) { toast('PIN: 4–12 cyfr.'); return }
    setBusy('pin'); try { await api.setPin(pin); setHasPin(true); setPin(''); toast('PIN ustawiony.') } finally { setBusy('') }
  }
  async function removePin() { await api.removePin(); setHasPin(false); toast('PIN usunięty.') }
  async function delAccount(id: string, email: string) {
    if (!confirm(`Usunąć konto ${email}? Wiadomości na serwerze pozostaną nienaruszone.`)) return
    await api.deleteAccount(id); onAccountsChanged(); toast('Konto usunięte.')
  }
  async function logout() { await api.logout(); onLogout() }

  return (
    <div className="modal-back" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal">
        <div className="modal-head"><h3>Ustawienia i bezpieczeństwo</h3><button className="icon-btn" onClick={onClose}>✕</button></div>
        <div className="modal-body">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 18 }}>
            <div className="avatar" style={{ width: 44, height: 44 }}>{(user.displayName || user.email)[0]?.toUpperCase()}</div>
            <div><div style={{ fontWeight: 700 }}>{user.displayName}</div><div className="muted small">{user.email}</div></div>
          </div>

          <div className="folder-sec" style={{ padding: '4px 0' }}>Logowanie</div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid var(--border-subtle)' }}>
            <div><div style={{ fontWeight: 600 }}>Klucze dostępu (Windows Hello / biometria)</div><div className="muted small">{pks.length} aktywnych · logowanie bez hasła</div></div>
            <button className="btn btn-sm" onClick={addKey} disabled={!passkeySupported() || busy === 'key'}>{busy === 'key' ? <span className="spin" /> : '＋'} Dodaj klucz</button>
          </div>
          <div style={{ padding: '12px 0', borderBottom: '1px solid var(--border-subtle)' }}>
            <div style={{ fontWeight: 600, marginBottom: 6 }}>PIN {hasPin && <span className="chip">ustawiony</span>}</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input inputMode="numeric" value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, ''))} placeholder="4–12 cyfr" maxLength={12} style={{ maxWidth: 160 }} />
              <button className="btn btn-sm" onClick={savePin} disabled={busy === 'pin'}>{hasPin ? 'Zmień' : 'Ustaw'}</button>
              {hasPin && <button className="btn btn-sm btn-danger" onClick={removePin}>Usuń</button>}
            </div>
          </div>

          <div className="folder-sec" style={{ padding: '14px 0 4px' }}>Konta pocztowe ({accounts.length})</div>
          {accounts.map(a => (
            <div key={a.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '7px 0' }}>
              <div><div style={{ fontWeight: 600 }}>{a.email}</div><div className="muted small">{a.imapHost}:{a.imapPort}</div></div>
              <button className="btn btn-sm btn-danger" onClick={() => delAccount(a.id, a.email)}>Usuń</button>
            </div>
          ))}
        </div>
        <div className="modal-foot">
          <button className="btn btn-danger" onClick={logout}>Wyloguj się</button>
          <button className="btn btn-primary" onClick={onClose}>Gotowe</button>
        </div>
      </div>
    </div>
  )
}
