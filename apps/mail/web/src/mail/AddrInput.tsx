import { forwardRef, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { Ic } from './icons'
import { EMAIL_RE, parseAddrs } from './util'

export type Contact = { email: string; name?: string }
export type AddrHandle = { flush: () => string[] }

/// Pole adresatów: adresy jako „pigułki”, podpowiedzi z książki kontaktów (także po przecinku),
/// wklejanie wielu adresów naraz, usuwanie klawiszem Backspace. Zapis „Imię <adres>” sprowadza do adresu.
export const AddrInput = forwardRef<AddrHandle, {
  label: string; value: string[]; onChange: (v: string[]) => void; contacts: Contact[]
  suggest?: boolean; autoFocus?: boolean; placeholder?: string; id: string; extra?: React.ReactNode
}>(function AddrInput({ label, value, onChange, contacts, suggest = true, autoFocus, placeholder, id, extra }, ref) {
  const [draft, setDraft] = useState('')
  const [hi, setHi] = useState(0)
  const [open, setOpen] = useState(false)
  const inp = useRef<HTMLInputElement>(null)
  const has = (a: string) => value.some(x => x.toLowerCase() === a.toLowerCase())

  const commit = (text: string, base = value): string[] => {
    const { ok, bad } = parseAddrs(text)
    const add = [...ok, ...bad].filter(a => !base.some(x => x.toLowerCase() === a.toLowerCase()))
    const next = add.length ? [...base, ...add] : base
    if (add.length) onChange(next)
    return next
  }
  useImperativeHandle(ref, () => ({ flush: () => { const n = draft.trim() ? commit(draft) : value; setDraft(''); return n } }))

  const list = useMemo(() => {
    const q = draft.trim().toLowerCase()
    if (!suggest || q.length < 1) return []
    return contacts.filter(c => !has(c.email) && (c.email.toLowerCase().includes(q) || (c.name || '').toLowerCase().includes(q))).slice(0, 7)
  }, [draft, contacts, value, suggest]) // eslint-disable-line react-hooks/exhaustive-deps
  const showList = open && list.length > 0

  const pick = (c: Contact) => { commit(c.email); setDraft(''); setHi(0); inp.current?.focus() }
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (showList && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); setHi(h => (h + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length); return }
    if (showList && (e.key === 'Enter' || e.key === 'Tab') && list[hi]) { e.preventDefault(); pick(list[hi]); return }
    if (e.key === 'Escape' && showList) { e.stopPropagation(); setOpen(false); return }
    if (e.key === 'Enter' || e.key === ',' || e.key === ';') { if (draft.trim()) { e.preventDefault(); commit(draft); setDraft('') } else if (e.key !== 'Enter') e.preventDefault(); return }
    if (e.key === 'Backspace' && !draft && value.length) { e.preventDefault(); onChange(value.slice(0, -1)) }
  }
  return (
    <div className="dm-cf dm-addr">
      <label htmlFor={id}>{label}</label>
      <div className="dm-chipsin" onClick={() => inp.current?.focus()}>
        {value.map(a => <span key={a} className={'dm-addrchip' + (EMAIL_RE.test(a) ? '' : ' bad')} title={EMAIL_RE.test(a) ? a : 'Nieprawidłowy adres: ' + a}>
          {a}<button type="button" aria-label={'Usuń adres ' + a} onClick={e => { e.stopPropagation(); onChange(value.filter(x => x !== a)) }}><Ic id="ic-x" cls="sm" /></button>
        </span>)}
        <input id={id} ref={inp} value={draft} autoFocus={autoFocus} autoComplete="off" autoCapitalize="off" spellCheck={false} inputMode="email"
          role="combobox" aria-expanded={showList} aria-controls={id + '-lb'} aria-autocomplete="list"
          placeholder={value.length ? '' : placeholder}
          onChange={e => { const v = e.target.value; if (/[,;\n]/.test(v)) { commit(v); setDraft('') } else setDraft(v); setOpen(true); setHi(0) }}
          onPaste={e => { const t = e.clipboardData.getData('text'); if (/[,;\n]/.test(t)) { e.preventDefault(); commit(draft + t); setDraft('') } }}
          onKeyDown={onKey} onFocus={() => setOpen(true)} onBlur={() => { if (draft.trim()) { commit(draft); setDraft('') } setOpen(false) }} />
        {showList && <ul id={id + '-lb'} role="listbox" className="dm-sugg">
          {list.map((c, i) => <li key={c.email} role="option" aria-selected={i === hi} className={i === hi ? 'on' : ''}
            onMouseDown={e => { e.preventDefault(); pick(c) }} onMouseEnter={() => setHi(i)}>
            {c.name ? <><b>{c.name}</b><span>{c.email}</span></> : <b>{c.email}</b>}
          </li>)}
        </ul>}
      </div>
      {extra}
    </div>
  )
})
