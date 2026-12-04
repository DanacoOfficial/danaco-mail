// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import { useState } from 'react'
import { Ic } from './icons'
import { dialog } from './Dialog'

interface Ev { id: string; date: string; time?: string; title: string; place?: string; done?: boolean }
const DOW = ['P', 'W', 'Ś', 'C', 'P', 'S', 'N']
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export function MyDay({ prefs, savePrefs, flash }: { prefs: any; savePrefs: (p: any) => void; flash: (m: string) => void }) {
  const [cursor, setCursor] = useState(new Date())
  const [sel, setSel] = useState(iso(new Date()))
  const events: Ev[] = prefs?.calendar || []
  const setEvents = (next: Ev[]) => savePrefs({ ...prefs, calendar: next })

  const y = cursor.getFullYear(), m = cursor.getMonth()
  const first = new Date(y, m, 1)
  const firstDay = Number(prefs?.gen?.firstDay ?? 1)   // 1 = poniedziałek, 0 = niedziela, 6 = sobota
  const startPad = (first.getDay() - firstDay + 7) % 7
  const dow = [...DOW.slice(firstDay === 0 ? 6 : firstDay - 1), ...DOW.slice(0, firstDay === 0 ? 6 : firstDay - 1)]
  const days = new Date(y, m + 1, 0).getDate()
  const cells: (Date | null)[] = []
  for (let i = 0; i < startPad; i++) cells.push(null)
  for (let d = 1; d <= days; d++) cells.push(new Date(y, m, d))
  const todayIso = iso(new Date())
  const dayEvents = events.filter(e => e.date === sel).sort((a, b) => (a.time || '').localeCompare(b.time || ''))

  /// Pyta o godzinę do skutku: pusta = cały dzień, inaczej HH:MM (0–23 : 00–59). Anulowanie przerywa (zwraca null).
  async function askTime(def: string): Promise<string | null> {
    let v = def
    for (;;) {
      const r = await dialog.prompt('Godzina (HH:MM), puste = cały dzień:', v, 'Dalej'); if (r == null) return null
      const t = r.trim(); if (!t) return ''
      if (/^([01]?\d|2[0-3]):[0-5]\d$/.test(t)) return t.padStart(5, '0')
      flash('Podaj godzinę w formacie HH:MM, np. 09:30.'); v = t
    }
  }
  async function add() {
    const title = await dialog.prompt('Tytuł zdarzenia:', '', 'Dalej'); if (!title?.trim()) return
    const time = await askTime('09:00'); if (time == null) return
    setEvents([...events, { id: Math.random().toString(36).slice(2), date: sel, time, title: title.trim() }])
    flash('Dodano zdarzenie')
  }
  async function edit(e: Ev) {
    const title = await dialog.prompt('Tytuł:', e.title, 'Dalej'); if (title == null || !title.trim()) return
    const time = await askTime(e.time || ''); if (time == null) return
    setEvents(events.map(x => x.id === e.id ? { ...x, title: title.trim(), time } : x))
  }
  const toggle = (e: Ev) => setEvents(events.map(x => x.id === e.id ? { ...x, done: !x.done } : x))
  const del = async (e: Ev) => { if (await dialog.confirm('Usunąć zdarzenie?', { ok: 'Usuń', danger: true })) setEvents(events.filter(x => x.id !== e.id)) }

  return (
    <>
      <div className="dm-mdh"><Ic id="ic-cal" /> Mój dzień</div>
      <div className="dm-mini">
        <div className="cap">
          <button className="dm-lhi" aria-label="Poprzedni miesiąc" onClick={() => setCursor(new Date(y, m - 1, 1))}><Ic id="ic-chev" cls="sm" /></button>
          <span>{cursor.toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' })}</span>
          <button className="dm-lhi" aria-label="Następny miesiąc" style={{ transform: "rotate(180deg)" }} onClick={() => setCursor(new Date(y, m + 1, 1))}><Ic id="ic-chev" cls="sm" /></button>
        </div>
        <div className="dm-cal">
          {dow.map((d, i) => <div key={'h' + i} className="dow">{d}</div>)}
          {cells.map((d, i) => d
            ? <div key={i} className={'d' + (iso(d) === todayIso ? ' today' : '') + (iso(d) === sel && iso(d) !== todayIso ? ' muted' : '')}
                onClick={() => setSel(iso(d))} style={iso(d) === sel ? { outline: '2px solid var(--cyan)' } : undefined}>
                {d.getDate()}{events.some(e => e.date === iso(d)) && <span style={{ display: 'block', width: 4, height: 4, borderRadius: 9, background: 'var(--gold)', margin: '1px auto 0' }} />}
              </div>
            : <div key={i} />)}
        </div>
      </div>
      <div className="cap" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 800, fontSize: 12, color: 'var(--tx3)', textTransform: 'uppercase', letterSpacing: '.03em', margin: '4px 2px 8px' }}>
        {new Date(sel).toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' })}
      </div>
      {dayEvents.length === 0 && <div style={{ color: 'var(--tx3)', fontSize: 12.5, padding: '6px 2px' }}>Brak zdarzeń.</div>}
      {dayEvents.map(e => (
        <div key={e.id} className={'dm-ev' + (e.done ? ' is-done' : '')}>
          <span className="tm">{e.time || '—'}</span>
          <div className="evb" onClick={() => edit(e)} style={{ cursor: 'pointer' }}><b>{e.title}</b>{e.place && <span>{e.place}</span>}</div>
          <button className="done" aria-label="Oznacz jako załatwione" onClick={() => toggle(e)} title="Załatwione">{e.done && <Ic id="ic-check" cls="sm" />}</button>
          <button className="dm-lhi" aria-label="Usuń zdarzenie" onClick={() => del(e)} title="Usuń"><Ic id="ic-x" cls="sm" /></button>
        </div>
      ))}
      <button className="dm-tb" style={{ marginTop: 12, justifyContent: 'center', border: '1px dashed var(--line-2)', borderRadius: 9 }} onClick={add}><Ic id="ic-plus" /> Nowe zdarzenie</button>
    </>
  )
}
