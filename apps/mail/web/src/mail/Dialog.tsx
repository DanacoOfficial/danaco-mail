import { useEffect, useRef, useState } from 'react'

type Req =
  | { kind: 'confirm'; text: string; ok: string; danger: boolean; done: (v: boolean) => void }
  | { kind: 'prompt'; text: string; value: string; ok: string; done: (v: string | null) => void }

let push: ((r: Req) => void) | null = null

/// Okna pytań zamiast natywnych `confirm` / `prompt`: spójny wygląd, obsługa klawiatury
/// i dotyku, działają także w oknach innych niż główne (zwracają Promise).
export const dialog = {
  confirm: (text: string, o: { ok?: string; danger?: boolean } = {}) =>
    new Promise<boolean>(res => {
      if (!push) return res(window.confirm(text))
      push({ kind: 'confirm', text, ok: o.ok || 'OK', danger: !!o.danger, done: res })
    }),
  prompt: (text: string, value = '', ok = 'Zapisz') =>
    new Promise<string | null>(res => {
      if (!push) return res(window.prompt(text, value))
      push({ kind: 'prompt', text, value, ok, done: res })
    }),
}

export function DialogHost() {
  const [q, setQ] = useState<Req[]>([])
  const [val, setVal] = useState('')
  const okRef = useRef<HTMLButtonElement>(null)
  const inRef = useRef<HTMLInputElement>(null)
  useEffect(() => { push = r => setQ(x => [...x, r]); return () => { push = null } }, [])
  const cur = q[0]
  useEffect(() => { if (cur?.kind === 'prompt') setVal(cur.value) }, [cur])
  useEffect(() => { if (!cur) return; (cur.kind === 'prompt' ? inRef.current : okRef.current)?.focus(); if (cur.kind === 'prompt') inRef.current?.select() }, [cur])
  if (!cur) return null
  const finish = (ok: boolean) => {
    if (cur.kind === 'confirm') cur.done(ok); else cur.done(ok ? val : null)
    setQ(x => x.slice(1))
  }
  return (
    <div className="dm-dlgback" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) finish(false) }}
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); finish(false) } }}>
      <div className="dm-dlg" role="alertdialog" aria-modal="true" aria-label={cur.text}>
        <p>{cur.text}</p>
        {cur.kind === 'prompt' && <input ref={inRef} value={val} onChange={e => setVal(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') finish(true) }} />}
        <div className="btns">
          <button className="dm-rb2" onClick={() => finish(false)}>Anuluj</button>
          <button ref={okRef} className={'dm-rb2 p' + (cur.kind === 'confirm' && cur.danger ? ' danger' : '')} onClick={() => finish(true)}>{cur.ok}</button>
        </div>
      </div>
    </div>
  )
}
