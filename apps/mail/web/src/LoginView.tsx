// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import { useState, type FormEvent } from 'react'
import { api } from './api'
import type { User } from './types'
import { passkeySupported, loginWithPasskey } from './webauthn'
import { Logo } from './Logo'

function mapErr(ex: any): string {
  if (ex?.status === 429) return 'Za dużo prób logowania z tego adresu. Odczekaj kilka minut i spróbuj ponownie.'
  const c = ex?.body?.error || ex?.message
  const m: Record<string, string> = {
    email_taken: 'Konto z tym adresem już istnieje.', bad_credentials: 'Nieprawidłowy e-mail lub hasło.',
    bad_pin: 'Nieprawidłowy PIN.', invalid: 'Sprawdź wprowadzone dane (hasło min. 8 znaków).', unknown_credential: 'Ten klucz nie jest powiązany z żadnym kontem.',
  }
  return m[c] || 'Wystąpił błąd. Spróbuj ponownie.'
}

export default function LoginView({ onAuthed }: { onAuthed: (u: User) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [tab, setTab] = useState<'password' | 'pin'>('password')
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('')
  const [pin, setPin] = useState(''); const [name, setName] = useState('')
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault(); setErr(''); setBusy(true)
    try {
      let r
      if (mode === 'register') r = await api.register({ email, password, displayName: name || undefined })
      else if (tab === 'password') r = await api.login({ email, password })
      else r = await api.pinLogin({ email, pin })
      onAuthed(r.user)
    } catch (ex) { setErr(mapErr(ex)) } finally { setBusy(false) }
  }
  async function passkey() {
    setErr(''); setBusy(true)
    try { const r = await loginWithPasskey(); onAuthed(r.user) }
    catch { setErr('Logowanie kluczem dostępu nie powiodło się lub zostało anulowane.') } finally { setBusy(false) }
  }

  return (
    <div className="login-wrap">
      <div className="login-hero">
        <div className="brand"><Logo size={44} /> Danaco&nbsp;Mail</div>
        <div>
          <h1>Twoja poczta.<br />Pod pełną kontrolą.</h1>
          <p>Niezależny, bezpieczny klient poczty IMAP dla wszystkich Twoich kont i adresów — w jednym, dopracowanym miejscu.</p>
          <div className="feat">
            <div><span className="dot" /> Wiele kont i adresów w jednej skrzynce</div>
            <div><span className="dot" /> Logowanie kluczem (Windows Hello / biometria), hasłem lub PIN-em</div>
            <div><span className="dot" /> Hasła kont szyfrowane i przechowywane wyłącznie na serwerze</div>
            <div><span className="dot" /> Foldery, wątki, wyszukiwanie, załączniki, reguły</div>
          </div>
        </div>
        <div className="foot">© {new Date().getFullYear()} Danaco Group · {window.location.host}</div>
      </div>

      <div className="login-panel">
        <div className="login-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 18 }} className="mobile-only">
            <Logo size={34} /><strong style={{ fontSize: 18 }}>Danaco Mail</strong>
          </div>
          <h2>{mode === 'login' ? 'Zaloguj się' : 'Utwórz konto'}</h2>
          <p className="sub">{mode === 'login' ? 'Witaj ponownie w Danaco Mail.' : 'Załóż konto dostępu do Danaco Mail.'}</p>

          {mode === 'login' && passkeySupported() && (
            <>
              <button type="button" className="btn btn-primary passkey-btn" onClick={passkey} disabled={busy}>
                {busy ? <span className="spin" /> : '🔐'} Zaloguj kluczem dostępu
              </button>
              <div className="divider">albo</div>
            </>
          )}

          {mode === 'login' && (
            <div className="tabs" role="tablist" aria-label="Sposób logowania">
              <button type="button" role="tab" aria-selected={tab === 'password'} className={tab === 'password' ? 'on' : ''} onClick={() => setTab('password')}>Hasło</button>
              <button type="button" role="tab" aria-selected={tab === 'pin'} className={tab === 'pin' ? 'on' : ''} onClick={() => setTab('pin')}>PIN</button>
            </div>
          )}

          <form onSubmit={submit}>
            {mode === 'register' && (
              <label className="field"><span>Imię i nazwisko</span>
                <input value={name} onChange={e => setName(e.target.value)} placeholder="Jan Kowalski" autoComplete="name" /></label>
            )}
            <label className="field"><span>Adres e-mail (login)</span>
              <input type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="ty@danaco-group.pl" autoComplete="username" /></label>

            {(mode === 'register' || tab === 'password') && (
              <label className="field"><span>Hasło</span>
                <input type="password" required value={password} onChange={e => setPassword(e.target.value)}
                  placeholder={mode === 'register' ? 'Min. 8 znaków' : '••••••••'} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} /></label>
            )}
            {mode === 'login' && tab === 'pin' && (
              <label className="field"><span>PIN</span>
                <input type="password" inputMode="numeric" required value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, ''))}
                  placeholder="4–12 cyfr" maxLength={12} autoComplete="off" /></label>
            )}

            {err && <div className="err" role="alert">{err}</div>}
            <button className="btn btn-primary" style={{ width: '100%', justifyContent: 'center', padding: 12, marginTop: 8 }} disabled={busy}>
              {busy ? <span className="spin" /> : null} {mode === 'login' ? 'Zaloguj się' : 'Utwórz konto'}
            </button>
          </form>

          <div className="divider" />
          <div className="small muted" style={{ textAlign: 'center' }}>
            {mode === 'login'
              ? <>Nie masz konta? <button type="button" className="linkbtn" onClick={() => { setMode('register'); setErr('') }}>Zarejestruj się</button></>
              : <>Masz już konto? <button type="button" className="linkbtn" onClick={() => { setMode('login'); setErr('') }}>Zaloguj się</button></>}
          </div>
        </div>
      </div>
    </div>
  )
}
