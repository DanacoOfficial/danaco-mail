import { useState } from 'react'
import { Ic } from './icons'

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
  const startPad = (first.getDay() + 6) % 7 // pon=0
  const days = new Date(y, m + 1, 0).getDate()
  const cells: (Date | null)[] = []
  for (let i = 0; i < startPad; i++) cells.push(null)
  for (let d = 1; d <= days; d++) cells.push(new Date(y, m, d))
  const todayIso = iso(new Date())
  const dayEvents = events.filter(e => e.date === sel).sort((a, b) => (a.time || '').localeCompare(b.time || ''))

  function add() {
    const title = prompt('Tytuł zdarzenia:'); if (!title) return
    const time = prompt('Godzina (HH:MM), puste = cały dzień:', '09:00') || ''
    setEvents([...events, { id: Math.random().toString(36).slice(2), date: sel, time: time.trim(), title: title.trim() }])
    flash('Dodano zdarzenie')
  }
  function edit(e: Ev) {
    const title = prompt('Tytuł:', e.title); if (title == null) return
    const time = prompt('Godzina (HH:MM):', e.time || '') || ''
    setEvents(events.map(x => x.id === e.id ? { ...x, title: title.trim(), time: time.trim() } : x))
  }
  const toggle = (e: Ev) => setEvents(events.map(x => x.id === e.id ? { ...x, done: !x.done } : x))
  const del = (e: Ev) => { if (confirm('Usunąć zdarzenie?')) setEvents(events.filter(x => x.id !== e.id)) }

  return (
    <>
      <div className="dm-mdh"><Ic id="ic-cal" /> Mój dzień</div>
      <div className="dm-mini">
        <div className="cap">
          <button className="dm-lhi" onClick={() => setCursor(new Date(y, m - 1, 1))}><Ic id="ic-chev" cls="sm" /></button>
          <span>{cursor.toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' })}</span>
          <button className="dm-lhi" style={{ transform: 'rotate(180deg)' }} onClick={() => setCursor(new Date(y, m + 1, 1))}><Ic id="ic-chev" cls="sm" /></button>
        </div>
        <div className="dm-cal">
          {DOW.map((d, i) => <div key={'h' + i} className="dow">{d}</div>)}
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
          <button className="done" onClick={() => toggle(e)} title="Załatwione">{e.done && <Ic id="ic-check" cls="sm" />}</button>
          <button className="dm-lhi" onClick={() => del(e)} title="Usuń"><Ic id="ic-x" cls="sm" /></button>
        </div>
      ))}
      <button className="dm-tb" style={{ marginTop: 12, justifyContent: 'center', border: '1px dashed var(--line-2)', borderRadius: 9 }} onClick={add}><Ic id="ic-plus" /> Nowe zdarzenie</button>
    </>
  )
}
