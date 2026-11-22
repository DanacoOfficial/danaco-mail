// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import { useState, useEffect, useRef, useCallback } from 'react'
import type { Account, CalEvent, CardContact } from '../types'
import { api } from '../api'
import { Ic } from './icons'
import { dialog } from './Dialog'

const uid = () => Math.random().toString(36).slice(2, 9)
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const AV = ['#a3322d', '#0A6486', '#8A6E00', '#4A7A60', '#5b3f99', '#22325C', '#b5651d', '#2e8b57']
const avc = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return AV[h % AV.length] }
const inits = (s: string) => { const p = (s || '?').trim().split(/[\s@.]+/).filter(Boolean); return ((p[0]?.[0] || '?') + (p[1]?.[0] || '')).toUpperCase() }
type Pr = { prefs: any; savePrefs: (p: any) => void; flash: (m: string) => void }
// Kalendarz i Kontakty pracują na serwerze (CalDAV/CardDAV przez Stalwart) — Fala D / M3.
type PrDav = { flash: (m: string) => void; accounts: Account[]; accountId: string }
interface Ev { id: string; date: string; time?: string; end?: string; title: string; place?: string; note?: string; color?: string; done?: boolean; remind?: string }
interface Tk { id: string; title: string; done?: boolean; due?: string; priority?: string; note?: string }
const DOW = ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd']

/* ===================== KALENDARZ (CalDAV) ===================== */
type EvForm = { href?: string; uid?: string; etag?: string | null; date: string; time: string; endTime: string; title: string; place: string; note: string }

export function Calendar({ flash, accounts, accountId, firstDay = 1 }: PrDav & { firstDay?: number }) {
  const [acc, setAcc] = useState(accountId)
  const [cursor, setCursor] = useState(new Date())
  const [view, setView] = useState<'month' | 'list'>('month')
  const [events, setEvents] = useState<CalEvent[]>([])
  const [loading, setLoading] = useState(false)
  const [davErr, setDavErr] = useState('')
  const [edit, setEdit] = useState<EvForm | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (accounts.length && !accounts.some(a => a.id === acc)) setAcc(accounts[0].id) }, [accounts, acc])
  const y = cursor.getFullYear(), m = cursor.getMonth()
  const todayIso = iso(new Date())
  // Zakres pobrania obejmuje i widok miesiąca, i listę nadchodzących (60 dni od dziś).
  const load = useCallback(async () => {
    if (!acc) return
    const first = new Date(y, m, 1), last = new Date(y, m + 1, 0), today = new Date()
    const plus60 = new Date(); plus60.setDate(plus60.getDate() + 60)
    setLoading(true); setDavErr('')
    try { const r = await api.calendar(acc, iso(first < today ? first : today), iso(last > plus60 ? last : plus60)); setEvents(r.events || []) }
    catch (e: any) { setEvents([]); setDavErr(e?.body?.detail || e.message || 'Błąd kalendarza') }
    finally { setLoading(false) }
  }, [acc, y, m])
  useEffect(() => { load() }, [load])

  const evDate = (e: CalEvent) => e.start.slice(0, 10)
  const evTime = (e: CalEvent) => (e.allDay ? '' : e.start.slice(11, 16))
  const dayEvents = (di: string) => events.filter(e => evDate(e) === di).sort((a, b) => a.start.localeCompare(b.start))
  const newEv = (date: string) => setEdit({ date, time: '09:00', endTime: '', title: '', place: '', note: '' })
  const editEv = (e: CalEvent) => setEdit({ href: e.href, uid: e.uid, etag: e.etag, date: evDate(e), time: evTime(e), endTime: e.end && !e.allDay && e.end.slice(0, 10) === evDate(e) ? e.end.slice(11, 16) : '', title: e.summary, place: e.location, note: e.description })

  async function save() {
    if (!edit || busy) return
    if (!edit.title.trim()) return flash('Podaj tytuł.')
    const d = {
      summary: edit.title.trim(),
      start: edit.time ? `${edit.date}T${edit.time}` : edit.date,
      end: edit.time && edit.endTime ? `${edit.date}T${edit.endTime}` : undefined,
      location: edit.place.trim() || undefined, description: edit.note.trim() || undefined,
    }
    setBusy(true)
    try {
      if (edit.href) await api.updateEvent(acc, { ...d, href: edit.href, uid: edit.uid, etag: edit.etag || undefined })
      else await api.addEvent(acc, d)
      setEdit(null); flash('Zapisano wydarzenie.'); load()
    } catch (e: any) { flash('Nie zapisano: ' + (e?.body?.detail || e.message)) }
    finally { setBusy(false) }
  }
  async function remove() {
    if (!edit?.href || busy) return
    if (!(await dialog.confirm('Usunąć wydarzenie „' + edit.title + '"?', { ok: 'Usuń', danger: true }))) return
    setBusy(true)
    try { await api.deleteEvent(acc, edit.href); setEdit(null); flash('Usunięto wydarzenie.'); load() }
    catch (e: any) { flash('Nie usunięto: ' + (e?.body?.detail || e.message)) }
    finally { setBusy(false) }
  }

  const start = (new Date(y, m, 1).getDay() - firstDay + 7) % 7
  const dowHead = [...DOW.slice(firstDay === 0 ? 6 : firstDay - 1), ...DOW.slice(0, firstDay === 0 ? 6 : firstDay - 1)]
  const days = new Date(y, m + 1, 0).getDate()
  const cells: (Date | null)[] = []
  for (let i = 0; i < start; i++) cells.push(null)
  for (let d = 1; d <= days; d++) cells.push(new Date(y, m, d))
  while (cells.length % 7) cells.push(null)
  const upcoming = events.filter(e => evDate(e) >= todayIso).sort((a, b) => a.start.localeCompare(b.start)).slice(0, 100)
  const upDays = [...new Set(upcoming.map(evDate))]

  return (
    <div className="dm-mwrap">
      <div className="dm-mtop">
        <h2>Kalendarz</h2>
        {accounts.length > 1 && <select className="dm-mbtn" value={acc} onChange={e => setAcc(e.target.value)} title="Konto, którego kalendarz przeglądasz">{accounts.map(a => <option key={a.id} value={a.id}>{a.email}</option>)}</select>}
        <button className="dm-mbtn" onClick={() => setCursor(new Date())}>Dziś</button>
        <button className="dm-mbtn" onClick={() => setCursor(new Date(y, m - 1, 1))}><Ic id="ic-chev" cls="sm" /></button>
        <span style={{ fontWeight: 700, minWidth: 130, textAlign: 'center' }}>{cursor.toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' })}</span>
        <button className="dm-mbtn" onClick={() => setCursor(new Date(y, m + 1, 1))} style={{ transform: 'scaleX(-1)' }}><Ic id="ic-chev" cls="sm" /></button>
        <div style={{ display: 'flex', gap: 4, marginLeft: 10 }}>{(['month', 'list'] as const).map(v => <button key={v} className={'dm-mbtn' + (view === v ? ' p' : '')} onClick={() => setView(v)}>{v === 'month' ? 'Miesiąc' : 'Nadchodzące'}</button>)}</div>
        {loading && <span style={{ color: 'var(--tx3)', fontSize: 12 }}>Wczytywanie…</span>}
        <span className="sp" />
        <button className="dm-mbtn" onClick={load} title="Odśwież z serwera"><Ic id="ic-refresh" /></button>
        <button className="dm-mbtn p" onClick={() => newEv(todayIso)} disabled={!!davErr}><Ic id="ic-plus" /> Nowe wydarzenie</button>
      </div>
      {davErr ? <div className="dm-empty2" style={{ flex: 1 }}>
        <Ic id="ic-cal" />
        <div><b style={{ fontSize: 16 }}>Kalendarz niedostępny</b><br />{davErr}</div>
      </div> : view === 'month' ? <div className="dm-calwrap">
        <div className="dm-calhead">{dowHead.map(d => <span key={d}>{d}</span>)}</div>
        <div className="dm-calgrid">
          {cells.map((d, i) => {
            if (!d) return <div key={i} className="dm-cell muted" />
            const di = iso(d); const evs = dayEvents(di)
            return <div key={i} className={'dm-cell' + (di === todayIso ? ' today' : '')} onClick={() => newEv(di)}>
              <span className="dn">{d.getDate()}</span>
              {evs.slice(0, 4).map(e => <span key={e.href} className="dm-cev" style={{ background: '#1AB4EA' }} onClick={ev => { ev.stopPropagation(); editEv(e) }}>{evTime(e) && <b>{evTime(e)} </b>}{e.summary}</span>)}
              {evs.length > 4 && <span style={{ fontSize: 10, color: 'var(--tx3)' }}>+{evs.length - 4} więcej</span>}
            </div>
          })}
        </div>
      </div> : <div className="dm-calwrap" style={{ padding: 0, overflow: 'auto' }}>
        {upDays.map(di => { const evs = dayEvents(di); const d = new Date(di + 'T00:00:00'); return <div key={di}>
          <div className="dm-grouphd" style={{ color: di === todayIso ? 'var(--cyan-d)' : undefined }}>{d.toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
          {evs.map(e => <div key={e.href} className="dm-titem" onClick={() => editEv(e)}><span className="dm-pri" style={{ background: '#1AB4EA' }} /><span className="meta" style={{ width: 100, flex: 'none' }}>{evTime(e) || 'cały dzień'}</span><span className="tt">{e.summary}</span>{e.location && <span className="meta">{e.location}</span>}</div>)}
        </div> })}
        {upDays.length === 0 && !loading && <div style={{ padding: 24, color: 'var(--tx3)' }}>Brak nadchodzących wydarzeń w ciągu najbliższych 60 dni.</div>}
        <button className="dm-mbtn" style={{ margin: 14 }} onClick={() => newEv(todayIso)}><Ic id="ic-plus" /> Dodaj wydarzenie</button>
      </div>}
      {edit && <div className="dm-mback" onMouseDown={e => { if (e.target === e.currentTarget) setEdit(null) }}>
        <div className="dm-mmodal">
          <div className="mh"><Ic id="ic-cal" /> {edit.href ? 'Edytuj wydarzenie' : 'Nowe wydarzenie'}<span className="x" onClick={() => setEdit(null)}><Ic id="ic-x" /></span></div>
          <div className="mb">
            <div className="dm-fld"><label>Tytuł</label><input value={edit.title} autoFocus onChange={e => setEdit({ ...edit, title: e.target.value })} /></div>
            <div style={{ display: 'flex', gap: 10 }}>
              <div className="dm-fld" style={{ flex: 1 }}><label>Data</label><input type="date" value={edit.date} onChange={e => setEdit({ ...edit, date: e.target.value })} /></div>
              <div className="dm-fld" style={{ width: 130 }}><label>Od (puste = cały dzień)</label><input type="time" value={edit.time} onChange={e => setEdit({ ...edit, time: e.target.value })} /></div>
              <div className="dm-fld" style={{ width: 110 }}><label>Do</label><input type="time" value={edit.endTime} onChange={e => setEdit({ ...edit, endTime: e.target.value })} /></div>
            </div>
            <div className="dm-fld"><label>Miejsce</label><input value={edit.place} onChange={e => setEdit({ ...edit, place: e.target.value })} /></div>
            <div className="dm-fld"><label>Opis</label><textarea value={edit.note} onChange={e => setEdit({ ...edit, note: e.target.value })} /></div>
            <div style={{ fontSize: 12, color: 'var(--tx3)' }}>Wydarzenie zapisuje się na serwerze (CalDAV) — zobaczysz je także w innych programach kalendarza.</div>
          </div>
          <div className="mf">
            <button className="dm-mbtn p" onClick={save} disabled={busy}>{busy ? '…' : 'Zapisz'}</button>
            {edit.href && <button className="dm-mbtn" style={{ color: 'var(--red)' }} onClick={remove} disabled={busy}>Usuń</button>}
            <button className="dm-mbtn" onClick={() => setEdit(null)}>Anuluj</button>
          </div>
        </div>
      </div>}
    </div>
  )
}

/* ===================== ZADANIA ===================== */
export function Tasks({ prefs, savePrefs, flash }: Pr) {
  const tasks: Tk[] = prefs?.tasks || []
  const setTasks = (n: Tk[]) => savePrefs({ ...prefs, tasks: n })
  const [text, setText] = useState(''); const [showDone, setShowDone] = useState(false); const [sortBy, setSortBy] = useState('due')
  const add = () => { if (!text.trim()) return; setTasks([...tasks, { id: uid(), title: text.trim(), done: false, priority: 'normal', due: '' }]); setText('') }
  const upd = (id: string, p: Partial<Tk>) => setTasks(tasks.map(t => t.id === id ? { ...t, ...p } : t))
  const today = iso(new Date())
  const PRO: Record<string, number> = { high: 0, normal: 1, low: 2 }
  const sorter = (a: Tk, b: Tk) => sortBy === 'priority' ? (PRO[a.priority || 'normal'] - PRO[b.priority || 'normal']) : sortBy === 'title' ? a.title.localeCompare(b.title) : (a.due || '9999').localeCompare(b.due || '9999')
  const groups: [string, (t: Tk) => boolean][] = [
    ['Zaległe', t => !t.done && !!t.due && t.due < today],
    ['Dziś', t => !t.done && t.due === today],
    ['Nadchodzące', t => !t.done && !!t.due && t.due > today],
    ['Bez terminu', t => !t.done && !t.due],
  ]
  const PRC: Record<string, string> = { high: '#c0453f', normal: '#1AB4EA', low: '#9AA8BE' }
  const row = (t: Tk) => (
    <div key={t.id} className={'dm-titem' + (t.done ? ' done' : '')}>
      <span className="dm-tckk" onClick={() => upd(t.id, { done: !t.done })}>{t.done && <Ic id="ic-check" cls="sm" />}</span>
      <span className="dm-pri" style={{ background: PRC[t.priority || 'normal'] }} />
      <span className="tt" onClick={async () => { const n = await dialog.prompt('Tytuł zadania:', t.title); if (n != null && n.trim()) upd(t.id, { title: n.trim() }) }}>{t.title}</span>
      <input type="date" className="meta" style={{ border: 'none', background: 'none', color: 'var(--tx3)' }} value={t.due || ''} onChange={e => upd(t.id, { due: e.target.value })} />
      <select className="meta" style={{ border: 'none', background: 'none' }} value={t.priority} onChange={e => upd(t.id, { priority: e.target.value })}><option value="high">Wysoki</option><option value="normal">Normalny</option><option value="low">Niski</option></select>
      <button className="dm-lhi" onClick={() => setTasks(tasks.filter(x => x.id !== t.id))}><Ic id="ic-trash" cls="sm" /></button>
    </div>
  )
  return (
    <div className="dm-mwrap">
      <div className="dm-mtop"><h2>Zadania</h2><span className="sp" /><select className="dm-mbtn" value={sortBy} onChange={e => setSortBy(e.target.value)}><option value="due">Wg terminu</option><option value="priority">Wg priorytetu</option><option value="title">Wg nazwy</option></select><button className="dm-mbtn" onClick={() => setShowDone(s => !s)}>{showDone ? 'Ukryj ukończone' : 'Pokaż ukończone'}</button><button className="dm-mbtn" onClick={() => setTasks(tasks.filter(t => !t.done))}>Wyczyść ukończone</button></div>
      <div style={{ padding: '12px 18px', borderBottom: '1px solid var(--hair)', display: 'flex', gap: 8 }}>
        <input className="dm-sel2" placeholder="Dodaj zadanie i naciśnij Enter…" value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add() }} />
        <button className="dm-mbtn p" onClick={add}><Ic id="ic-plus" /> Dodaj</button>
      </div>
      <div className="dm-mlist2">
        {groups.map(([label, fn]) => { const g = tasks.filter(fn).sort(sorter); return g.length ? <div key={label}><div className="dm-grouphd">{label} · {g.length}</div>{g.map(row)}</div> : null })}
        {showDone && (() => { const g = tasks.filter(t => t.done); return g.length ? <div><div className="dm-grouphd">Ukończone · {g.length}</div>{g.map(row)}</div> : null })()}
        {tasks.length === 0 && <div style={{ padding: 24, color: 'var(--tx3)' }}>Brak zadań. Dodaj pierwsze powyżej.</div>}
      </div>
    </div>
  )
}

/* ===================== KONTAKTY (CardDAV) ===================== */
type CtForm = { href?: string; uid?: string; etag?: string | null; name: string; emails: string; tels: string; org: string; note: string }

export function Contacts({ prefs, flash, accounts, accountId }: PrDav & { prefs: any }) {
  const [acc, setAcc] = useState(accountId)
  useEffect(() => { if (accounts.length && !accounts.some(a => a.id === acc)) setAcc(accounts[0].id) }, [accounts, acc])
  const [contacts, setContacts] = useState<CardContact[]>([])
  const [loading, setLoading] = useState(false)
  const [davErr, setDavErr] = useState('')
  const [q, setQ] = useState(''); const [selHref, setSelHref] = useState<string | null>(null)
  const [edit, setEdit] = useState<CtForm | null>(null)
  const [busy, setBusy] = useState(false)
  const harvested: string[] = prefs?.contacts || []

  const load = useCallback(async () => {
    if (!acc) return
    setLoading(true); setDavErr('')
    try { const r = await api.contacts(acc); setContacts(r.contacts || []) }
    catch (e: any) { setContacts([]); setDavErr(e?.body?.detail || e.message || 'Błąd kontaktów') }
    finally { setLoading(false) }
  }, [acc])
  useEffect(() => { load() }, [load])

  const list = contacts.filter(c => (c.fn + ' ' + c.emails.join(' ') + ' ' + c.org).toLowerCase().includes(q.toLowerCase()))
  const sel = contacts.find(c => c.href === selHref)
  const splitList = (s: string) => s.split(/[,;]/).map(x => x.trim()).filter(Boolean)

  async function save() {
    if (!edit || busy) return
    if (!edit.name.trim()) return flash('Podaj nazwę.')
    const d = { fn: edit.name.trim(), emails: splitList(edit.emails), tels: splitList(edit.tels), org: edit.org.trim() || undefined, note: edit.note.trim() || undefined }
    setBusy(true)
    try {
      const r: any = edit.href ? await api.updateContact(acc, { ...d, href: edit.href, uid: edit.uid, etag: edit.etag || undefined }) : await api.addContact(acc, d)
      setEdit(null); setSelHref(r?.contact?.href || null); flash('Zapisano kontakt.'); load()
    } catch (e: any) { flash('Nie zapisano: ' + (e?.body?.detail || e.message)) }
    finally { setBusy(false) }
  }
  async function remove(c: CardContact) {
    if (busy || !(await dialog.confirm(`Usunąć kontakt „${c.fn}"?`, { ok: 'Usuń', danger: true }))) return
    setBusy(true)
    try { await api.deleteContact(acc, c.href); if (selHref === c.href) setSelHref(null); flash('Usunięto kontakt.'); load() }
    catch (e: any) { flash('Nie usunięto: ' + (e?.body?.detail || e.message)) }
    finally { setBusy(false) }
  }
  // Import zebranych adresów (z pisanych wiadomości) do serwerowej książki adresowej.
  async function importH() {
    const known = new Set(contacts.flatMap(c => c.emails.map(e => e.toLowerCase())))
    const add = harvested.filter(e => !known.has(e.toLowerCase()))
    if (!add.length) return flash('Brak nowych kontaktów do importu.')
    setBusy(true)
    try { for (const e of add) await api.addContact(acc, { fn: e.split('@')[0], emails: [e] }); flash(`Zaimportowano ${add.length} kontaktów.`) }
    catch (e: any) { flash('Błąd importu: ' + (e?.body?.detail || e.message)) }
    finally { setBusy(false); load() }
  }
  const exportVcf = () => {
    if (!contacts.length) return flash('Brak kontaktów.')
    const vcf = contacts.map(c => `BEGIN:VCARD\nVERSION:3.0\nFN:${c.fn}\n${c.emails.map(e => 'EMAIL:' + e + '\n').join('')}${c.tels.map(t => 'TEL:' + t + '\n').join('')}${c.org ? 'ORG:' + c.org + '\n' : ''}END:VCARD`).join('\n')
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([vcf], { type: 'text/vcard' })); a.download = 'kontakty-danaco.vcf'; a.click(); flash('Wyeksportowano vCard.')
  }

  return (
    <div className="dm-mwrap">
      <div className="dm-mtop">
        <h2>Kontakty</h2>
        {accounts.length > 1 && <select className="dm-mbtn" value={acc} onChange={e => { setSelHref(null); setAcc(e.target.value) }} title="Konto, którego książkę adresową przeglądasz">{accounts.map(a => <option key={a.id} value={a.id}>{a.email}</option>)}</select>}
        {loading && <span style={{ color: 'var(--tx3)', fontSize: 12 }}>Wczytywanie…</span>}
        <span className="sp" />
        <button className="dm-mbtn" onClick={load} title="Odśwież z serwera"><Ic id="ic-refresh" /></button>
        <button className="dm-mbtn" onClick={importH} disabled={!!davErr || busy}><Ic id="ic-archive" /> Importuj z poczty</button>
        <button className="dm-mbtn" onClick={exportVcf}><Ic id="ic-pdf" /> Eksport vCard</button>
        <button className="dm-mbtn p" onClick={() => setEdit({ name: '', emails: '', tels: '', org: '', note: '' })} disabled={!!davErr}><Ic id="ic-plus" /> Nowy kontakt</button>
      </div>
      {davErr ? <div className="dm-empty2" style={{ flex: 1 }}>
        <Ic id="ic-users" />
        <div><b style={{ fontSize: 16 }}>Kontakty niedostępne</b><br />{davErr}</div>
      </div> : <div className="dm-mbody">
        <div className="dm-clist">
          <div style={{ padding: 12 }}><input className="dm-sel2" placeholder="Szukaj…" value={q} onChange={e => setQ(e.target.value)} /></div>
          {list.map(c => <div key={c.href} className={'dm-crow' + (selHref === c.href ? ' on' : '')} onClick={() => setSelHref(c.href)}>
            <div className="av" style={{ background: avc(c.fn) }}>{inits(c.fn)}</div>
            <div style={{ minWidth: 0 }}><b>{c.fn}</b><span>{c.emails[0] || ''}</span></div>
          </div>)}
          {contacts.length === 0 && !loading && <div style={{ padding: 18, color: 'var(--tx3)', fontSize: 13 }}>Brak kontaktów na serwerze. Dodaj lub zaimportuj z poczty.</div>}
        </div>
        <div className="dm-cdet">
          {sel ? <>
            <div className="av big" style={{ background: avc(sel.fn) }}>{inits(sel.fn)}</div>
            <h2 style={{ fontSize: 22, fontWeight: 700 }}>{sel.fn}</h2>
            <div style={{ color: 'var(--tx3)', marginBottom: 16 }}>{sel.org}</div>
            {sel.emails.map((e, i) => <div key={i} className="dm-stat"><span>E-mail</span><b>{e}</b></div>)}
            {sel.tels.map((t, i) => <div key={i} className="dm-stat"><span>Telefon</span><b>{t}</b></div>)}
            {sel.note && <div style={{ marginTop: 12, fontSize: 13, color: 'var(--tx2)' }}>{sel.note}</div>}
            <div style={{ display: 'flex', gap: 8, marginTop: 18 }}>
              <button className="dm-mbtn" onClick={() => setEdit({ href: sel.href, uid: sel.uid, etag: sel.etag, name: sel.fn, emails: sel.emails.join(', '), tels: sel.tels.join(', '), org: sel.org, note: sel.note })}><Ic id="ic-edit" /> Edytuj</button>
              <button className="dm-mbtn" style={{ color: 'var(--red)' }} onClick={() => remove(sel)} disabled={busy}><Ic id="ic-trash" /> Usuń</button>
            </div>
          </> : <div style={{ color: 'var(--tx3)', marginTop: 40, textAlign: 'center' }}>Wybierz kontakt z listy.</div>}
        </div>
      </div>}
      {edit && <div className="dm-mback" onMouseDown={e => { if (e.target === e.currentTarget) setEdit(null) }}>
        <div className="dm-mmodal"><div className="mh"><Ic id="ic-users" /> {edit.href ? 'Edytuj kontakt' : 'Nowy kontakt'}<span className="x" onClick={() => setEdit(null)}><Ic id="ic-x" /></span></div>
          <div className="mb">
            <div className="dm-fld"><label>Nazwa</label><input value={edit.name} autoFocus onChange={e => setEdit({ ...edit, name: e.target.value })} /></div>
            <div className="dm-fld"><label>E-mail (przecinek oddziela kolejne)</label><input value={edit.emails} onChange={e => setEdit({ ...edit, emails: e.target.value })} /></div>
            <div style={{ display: 'flex', gap: 10 }}><div className="dm-fld" style={{ flex: 1 }}><label>Telefon</label><input value={edit.tels} onChange={e => setEdit({ ...edit, tels: e.target.value })} /></div><div className="dm-fld" style={{ flex: 1 }}><label>Firma</label><input value={edit.org} onChange={e => setEdit({ ...edit, org: e.target.value })} /></div></div>
            <div className="dm-fld"><label>Notatka</label><textarea value={edit.note} onChange={e => setEdit({ ...edit, note: e.target.value })} /></div>
            <div style={{ fontSize: 12, color: 'var(--tx3)' }}>Kontakt zapisuje się na serwerze (CardDAV) — będzie podpowiadany przy adresowaniu wiadomości.</div>
          </div>
          <div className="mf"><button className="dm-mbtn p" onClick={save} disabled={busy}>{busy ? '…' : 'Zapisz'}</button><button className="dm-mbtn" onClick={() => setEdit(null)}>Anuluj</button></div>
        </div>
      </div>}
    </div>
  )
}

function WorldClock() {
  const [now, setNow] = useState(new Date())
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t) }, [])
  const zones: [string, string][] = [['Warszawa', 'Europe/Warsaw'], ['Londyn', 'Europe/London'], ['Nowy Jork', 'America/New_York'], ['Tokio', 'Asia/Tokyo']]
  return <div className="dm-card"><h3><Ic id="ic-clock" /> Świat-zegar</h3>{zones.map(([n, z]) => <div key={z} className="dm-stat"><span>{n}</span><b>{now.toLocaleTimeString('pl-PL', { timeZone: z, hour: '2-digit', minute: '2-digit' })}</b></div>)}</div>
}
function Pomodoro() {
  const [sec, setSec] = useState(1500); const [run, setRun] = useState(false); const ref = useRef<any>(null)
  useEffect(() => { if (run) ref.current = setInterval(() => setSec(s => { if (s <= 1) { clearInterval(ref.current); setRun(false); return 0 } return s - 1 }), 1000); return () => clearInterval(ref.current) }, [run])
  const mm = String(Math.floor(sec / 60)).padStart(2, '0'), ss = String(sec % 60).padStart(2, '0')
  return <div className="dm-card"><h3><Ic id="ic-clock" /> Pomodoro</h3><div className="dm-kpi" style={{ textAlign: 'center', fontSize: 40 }}>{mm}:{ss}</div><div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 10 }}><button className="dm-mbtn p" onClick={() => setRun(r => !r)}>{run ? 'Pauza' : 'Start'}</button><button className="dm-mbtn" onClick={() => { setRun(false); setSec(1500) }}>Reset</button></div></div>
}

/* ============ ŚRODOWISKO e-ADMINISTRATORA NA PULPICIE (żywy przegląd, tylko odczyt) ============ */
const STAN_KROPKA: Record<string, string> = { online: 'var(--dn-sukces, #2E9E6A)', laczenie: 'var(--dn-ostrz, #C68A1E)', offline: 'var(--dn-blad, #C0453F)' }

function PulpitEadmin({ setModule }: { setModule: (m: any) => void }) {
  const [stan, setStan] = useState<any>(null)
  const [systemy, setSystemy] = useState<any[] | null>(null)
  const [systemyBlad, setSystemyBlad] = useState('')
  const [harmonogram, setHarmonogram] = useState<any>(null)
  const [biegi, setBiegi] = useState<any[] | null>(null)
  useEffect(() => {
    let aktywne = true
    const pobierz = () => {
      api.eadminStan().then(r => { if (aktywne) setStan(r) }).catch(() => { if (aktywne) setStan(null) })
      api.eadminSystemy().then(r => { if (aktywne) { setSystemy(r?.systemy || []); setSystemyBlad('') } })
        .catch((e: any) => { if (aktywne) { setSystemy(null); setSystemyBlad(e?.body?.komunikat || 'Stan usług niedostępny.') } })
      api.eadminHarmonogram().then(r => { if (aktywne) setHarmonogram(r?.dane || null) }).catch(() => { if (aktywne) setHarmonogram(null) })
      api.eadminHistoria().then(r => { if (aktywne) setBiegi(Array.isArray(r?.wpisy) ? r.wpisy.slice(-5).reverse() : []) }).catch(() => { if (aktywne) setBiegi(null) })
    }
    pobierz()
    const t = setInterval(pobierz, 30000)
    return () => { aktywne = false; clearInterval(t) }
  }, [])
  const st = stan?.stan || 'laczenie'
  const zadania: any[] = Array.isArray(harmonogram?.zadania) ? harmonogram.zadania : []
  return <>
    <div className="dm-card"><h3><Ic id="ic-shield" /> Rdzeń e-Administratora</h3>
      <div className="dm-stat"><span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><span style={{ width: 10, height: 10, borderRadius: '50%', background: STAN_KROPKA[st] || 'var(--tx3)' }} />Stan połączenia</span><b>{st}</b></div>
      {stan?.silnik && <div className="dm-stat"><span>Silnik</span><b>{stan.silnik}</b></div>}
      {stan?.sesja && <div className="dm-stat"><span>Sesja</span><b title={stan.sesja}>{String(stan.sesja).slice(0, 12)}…</b></div>}
      <div className="dm-stat"><span>Polecenia w kolejce</span><b>{stan?.wKolejce ?? '—'}</b></div>
      {stan?.blad && <div style={{ fontSize: 12, color: 'var(--dn-blad-txt, #B23A34)', marginTop: 6 }}>{stan.blad}</div>}
      <button className="dm-mbtn" style={{ marginTop: 10 }} onClick={() => setModule('eadmin')}>Otwórz panel e-Admin</button>
    </div>
    <div className="dm-card"><h3><Ic id="ic-server" /> Usługi i serwery (danaco-*)</h3>
      {systemyBlad && <div style={{ color: 'var(--tx3)', fontSize: 13 }}>{systemyBlad}</div>}
      {!systemyBlad && !systemy && <div style={{ color: 'var(--tx3)', fontSize: 13 }}>Wczytywanie…</div>}
      {(systemy || []).slice(0, 10).map((u: any) => (
        <div key={u.jednostka} className="dm-stat" title={u.opis}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <span style={{ width: 9, height: 9, borderRadius: '50%', flex: 'none', background: u.podstan === 'running' ? 'var(--dn-sukces, #2E9E6A)' : u.stan === 'failed' ? 'var(--dn-blad, #C0453F)' : 'var(--tx3)' }} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{u.jednostka}</span>
          </span>
          <b>{u.podstan}</b>
        </div>
      ))}
      {systemy && systemy.length > 10 && <div style={{ fontSize: 12, color: 'var(--tx3)', marginTop: 4 }}>… i {systemy.length - 10} kolejnych</div>}
      <button className="dm-mbtn" style={{ marginTop: 10 }} onClick={() => setModule('serwer')}>Przestrzeń serwerowa</button>
    </div>
    <div className="dm-card"><h3><Ic id="ic-clock" /> Harmonogram autonomii (F6)</h3>
      {!harmonogram && <div style={{ color: 'var(--tx3)', fontSize: 13 }}>Harmonogram niedostępny (rdzeń offline?).</div>}
      {harmonogram && <>
        <div className="dm-stat"><span>Planista</span><b style={{ color: harmonogram.wlaczony ? 'var(--green)' : undefined }}>{harmonogram.wlaczony ? 'włączony' : 'wyłączony'}</b></div>
        <div className="dm-stat"><span>Wyzwalacze (inbox)</span><b>{harmonogram?.wyzwalacze?.wlaczone ? 'włączone' : 'wyłączone'}</b></div>
        {zadania.slice(0, 5).map((z: any, i: number) => (
          <div key={z?.nazwa || i} className="dm-stat"><span>{z?.nazwa || 'zadanie'}{z?.kiedy ? ' · ' + z.kiedy : ''}</span><b>{z?.wlaczone ? 'aktywne' : 'wstrzymane'}</b></div>
        ))}
        {zadania.length === 0 && <div style={{ color: 'var(--tx3)', fontSize: 13, marginTop: 4 }}>Brak zadań w harmonogramie — autonomia czeka na decyzję Operatora.</div>}
      </>}
    </div>
    <div className="dm-card"><h3><Ic id="ic-refresh" /> Ostatnie biegi rdzenia</h3>
      {!biegi && <div style={{ color: 'var(--tx3)', fontSize: 13 }}>Dziennik niedostępny (rdzeń offline?).</div>}
      {biegi && biegi.length === 0 && <div style={{ color: 'var(--tx3)', fontSize: 13 }}>Brak zarejestrowanych biegów.</div>}
      {(biegi || []).map((b: any, i: number) => (
        <div key={b?.id || i} className="dm-stat" title={String(b?.polecenie || '')}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{String(b?.polecenie || '(bez treści)').slice(0, 60)}</span>
          <b style={{ color: b?.ok === false ? 'var(--dn-blad-txt, #B23A34)' : 'var(--green)' }}>{b?.ok === false ? 'błąd' : 'OK'}</b>
        </div>
      ))}
      <button className="dm-mbtn" style={{ marginTop: 10 }} onClick={() => setModule('eadmin')}>Pełna historia w e-Adminie</button>
    </div>
    <div className="dm-card"><h3><Ic id="ic-grid" /> Środowisko — skróty</h3>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        <button className="dm-mbtn" onClick={() => setModule('eadmin')}><Ic id="ic-shield" /> e-Admin</button>
        <button className="dm-mbtn" onClick={() => setModule('addons')}><Ic id="ic-ai" /> Biblioteka kompetencji</button>
        <button className="dm-mbtn" onClick={() => setModule('serwer')}><Ic id="ic-server" /> Serwer</button>
      </div>
    </div>
  </>
}

/* ===================== PULPIT ===================== */
export function Pulpit({ prefs, savePrefs, accounts, setModule, openCompose, eadmin }: { prefs: any; savePrefs: (p: any) => void; accounts: Account[]; setModule: (m: any) => void; openCompose: () => void; eadmin?: boolean }) {
  const events: Ev[] = prefs?.calendar || []; const tasks: Tk[] = prefs?.tasks || []
  const today = iso(new Date())
  const todayEv = events.filter(e => e.date === today).sort((a, b) => (a.time || '').localeCompare(b.time || ''))
  const dueTasks = tasks.filter(t => !t.done && (!t.due || t.due <= today))
  return (
    <div className="dm-mwrap">
      <div className="dm-mtop"><h2>Pulpit</h2><span className="sp" /><button className="dm-mbtn p" onClick={openCompose}><Ic id="ic-edit" /> Nowa wiadomość</button></div>
      <div className="dm-dash">
        {eadmin && <PulpitEadmin setModule={setModule} />}
        <div className="dm-card"><h3><Ic id="ic-users" /> Konta ({accounts.length})</h3>
          {accounts.map(a => <div key={a.id} className="dm-stat"><span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><span style={{ width: 10, height: 10, borderRadius: 3, background: a.color || '#0A6486' }} />{a.email}</span><b>{a.imapHost}</b></div>)}
          {accounts.length === 0 && <div style={{ color: 'var(--tx3)', fontSize: 13 }}>Brak kont.</div>}
        </div>
        <div className="dm-card"><h3><Ic id="ic-cal" /> Dziś — agenda</h3>
          {todayEv.length ? todayEv.map(e => <div key={e.id} className="dm-stat"><span><b style={{ color: 'var(--cyan-d)' }}>{e.time || '—'}</b> {e.title}</span></div>) : <div style={{ color: 'var(--tx3)', fontSize: 13 }}>Brak wydarzeń.</div>}
          <button className="dm-mbtn" style={{ marginTop: 10 }} onClick={() => setModule('calendar')}>Otwórz kalendarz</button>
        </div>
        <div className="dm-card"><h3><Ic id="ic-task" /> Zadania na dziś</h3>
          <div className="dm-kpi">{dueTasks.length}</div>
          <div style={{ color: 'var(--tx3)', fontSize: 12, marginBottom: 8 }}>do zrobienia</div>
          {dueTasks.slice(0, 5).map(t => <div key={t.id} className="dm-stat"><span>{t.title}</span></div>)}
          <button className="dm-mbtn" style={{ marginTop: 10 }} onClick={() => setModule('tasks')}>Otwórz zadania</button>
        </div>
        <div className="dm-card"><h3><Ic id="ic-ai" /> Szybkie akcje</h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button className="dm-mbtn" onClick={openCompose}><Ic id="ic-edit" /> Napisz</button>
            <button className="dm-mbtn" onClick={() => setModule('calendar')}><Ic id="ic-cal" /> Kalendarz</button>
            <button className="dm-mbtn" onClick={() => setModule('contacts')}><Ic id="ic-users" /> Kontakty</button>
            <button className="dm-mbtn" onClick={() => setModule('tasks')}><Ic id="ic-task" /> Zadania</button>
          </div>
        </div>
        <div className="dm-card"><h3><Ic id="ic-note" /> Notatki</h3>
          <textarea value={prefs?.notes || ''} onChange={e => savePrefs({ ...prefs, notes: e.target.value })} placeholder="Szybka notatka…" style={{ width: '100%', minHeight: 110, border: '1px solid var(--line)', borderRadius: 9, padding: 10, fontFamily: 'inherit', fontSize: 13, resize: 'vertical', color: 'var(--tx)', background: 'var(--surface)' }} />
        </div>
        <WorldClock />
        <Pomodoro />
      </div>
    </div>
  )
}

/* ===================== DODATKI / INTEGRACJE ===================== */
const INTEG: { id: string; name: string; desc: string; color: string; letter: string }[] = [
  { id: 'google', name: 'Google Workspace', desc: 'Kontakty, Dysk, Zdjęcia, Kalendarz', color: '#1a73e8', letter: 'G' },
  { id: 'onedrive', name: 'OneDrive', desc: 'Pliki i załączniki z chmury', color: '#0364b8', letter: 'OD' },
  { id: 'hub', name: 'Danaco HUB', desc: 'Sprawy, dokumenty, CRS', color: '#0E1A2E', letter: 'DH' },
  { id: 'messenger', name: 'Messenger', desc: 'Czat Facebook Messenger', color: '#1877f2', letter: 'M' },
  { id: 'whatsapp', name: 'WhatsApp', desc: 'Wiadomości WhatsApp', color: '#25d366', letter: 'W' },
  { id: 'deepl', name: 'DeepL', desc: 'Tłumaczenie wiadomości', color: '#0f2b46', letter: 'DL' },
  { id: 'ai', name: 'Asystent AI Danaco', desc: 'Podsumowania, sugestie, ton', color: '#1AB4EA', letter: 'AI' },
]
// Kompetencja z biblioteki e-Administratora (F5) — GET /api/eadmin/skille.
interface Kompetencja {
  nazwa: string; tytul: string; wersja?: string; opis: string
  uprawnienia?: { narzedzia?: string[]; powloka?: boolean; zapis?: boolean; siec?: boolean; uwaga?: string }
}
const SKILL_KOLORY: Record<string, string> = {
  'pisanie-pism': '#22325C', kodowanie: '#0A6486', orkiestracja: '#7C4DFF', tlumaczenia: '#0f2b46',
  'budowanie-srodowisk': '#2E9E5B', 'zarzadzanie-plikami': '#8A6E00', raporty: '#E8730C',
}
const skillLitery = (nazwa: string) => nazwa.split('-').map(cz => (cz[0] || '').toUpperCase()).join('').slice(0, 2) || '?'
// Szablon polecenia dla rdzenia — trafia do pola panelu e-Admin (prefill); operator
// dopisuje szczegóły zadania i sam wysyła (/api/eadmin/polecenie).
const skillSzablon = (k: Kompetencja) =>
  `Użyj kompetencji „${k.nazwa}" (${k.tytul}) z biblioteki /opt/danaco/eadmin-skille.\nZadanie: `

export function Addons({ prefs, savePrefs, flash, eadmin, uruchomWEAdminie }: Pr & { eadmin?: boolean; uruchomWEAdminie?: (polecenie: string) => void }) {
  const conn: Record<string, boolean> = prefs?.connections || {}
  const toggle = (id: string) => { const next = { ...conn, [id]: !conn[id] }; savePrefs({ ...prefs, connections: next }); flash(next[id] ? 'Połączono (konfiguracja kluczy w Ustawieniach).' : 'Rozłączono.') }
  // Biblioteka kompetencji e-Administratora — tylko dla operatora (bramka /api/eadmin).
  const [skille, setSkille] = useState<Kompetencja[] | null>(null)
  const [skilleBlad, setSkilleBlad] = useState('')
  useEffect(() => {
    if (!eadmin) return
    let aktywne = true
    api.eadminSkille()
      .then(r => { if (aktywne) { setSkille(Array.isArray(r?.kompetencje) ? r.kompetencje : []); setSkilleBlad('') } })
      .catch((e: any) => { if (aktywne) { setSkille(null); setSkilleBlad(e?.body?.komunikat || 'Biblioteka kompetencji niedostępna.') } })
    return () => { aktywne = false }
  }, [eadmin])
  return (
    <div className="dm-mwrap">
      <div className="dm-mtop"><h2>Dodatki i integracje</h2></div>
      <div style={{ flex: 1, overflow: 'auto' }}>
        {eadmin && <>
          <div className="dm-grouphd" style={{ padding: '14px 18px 0' }}>Biblioteka kompetencji e-Administratora{skille ? ` · ${skille.length}` : ''}</div>
          <div style={{ padding: '6px 18px 0', fontSize: 12.5, color: 'var(--tx3)' }}>
            Moduły wykonawcze rdzenia (pisanie, kodowanie, tłumaczenia, raporty, orkiestracja…). „Uruchom w e-Adminie" wstawia szablon polecenia do panelu — dopisz szczegóły i wyślij.
          </div>
          <div className="dm-intg" style={{ flex: 'none', overflow: 'visible' }}>
            {skilleBlad && <div style={{ color: 'var(--tx3)', fontSize: 13 }}>{skilleBlad}</div>}
            {!skilleBlad && !skille && <div style={{ color: 'var(--tx3)', fontSize: 13 }}>Wczytywanie biblioteki…</div>}
            {(skille || []).map(k => (
              <div key={k.nazwa} className="dm-icard">
                <div className="ih"><span className="pi" style={{ background: SKILL_KOLORY[k.nazwa] || '#1AB4EA' }}>{skillLitery(k.nazwa)}</span>
                  <div><b>{k.tytul || k.nazwa}</b><div className="st">{k.nazwa}{k.wersja ? ' · v' + k.wersja : ''}</div></div></div>
                <div className="st" style={{ minHeight: 34 }}>{k.opis}</div>
                {k.uprawnienia && <div className="st" title={k.uprawnienia.uwaga || undefined}>
                  {[k.uprawnienia.powloka ? 'powłoka' : '', k.uprawnienia.zapis ? 'zapis' : '', k.uprawnienia.siec ? 'sieć' : ''].filter(Boolean).join(' · ') || 'tylko odczyt'}
                </div>}
                <button className="dm-mbtn p" onClick={() => { if (uruchomWEAdminie) { uruchomWEAdminie(skillSzablon(k)); flash('Szablon kompetencji „' + k.nazwa + '" wstawiony do panelu e-Admin.') } }}>
                  <Ic id="ic-shield" /> Uruchom w e-Adminie
                </button>
              </div>
            ))}
          </div>
          <div className="dm-grouphd" style={{ padding: '8px 18px 0' }}>Integracje zewnętrzne</div>
        </>}
        <div className="dm-intg" style={{ flex: 'none', overflow: 'visible' }}>
          {INTEG.map(it => { const on = !!conn[it.id]; return (
            <div key={it.id} className="dm-icard">
              <div className="ih"><span className="pi" style={{ background: it.color }}>{it.letter}</span><div><b>{it.name}</b><div className="st">{it.desc}</div></div></div>
              <div className={'st' + (on ? ' on' : '')}>{on ? '● Połączono' : '○ Niepołączone'}</div>
              <button className={'dm-mbtn' + (on ? '' : ' p')} onClick={() => toggle(it.id)}>{on ? 'Rozłącz' : 'Połącz'}</button>
            </div>
          )})}
        </div>
      </div>
    </div>
  )
}
