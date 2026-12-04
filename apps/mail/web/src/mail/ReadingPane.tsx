// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import { useEffect, useRef, useState } from 'react'
import type { MsgFull, Folder } from '../types'
import { api } from '../api'
import { fmtFull, initials, ext, fmtSize, escapeHtml } from './util'
import { Ic } from './icons'

type Att = MsgFull['attachments'][number]
function previewKind(att: Att): 'image' | 'pdf' | 'text' | null {
  const ct = (att.contentType || '').toLowerCase()
  const e = (att.filename.split('.').pop() || '').toLowerCase()
  if (ct.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'].includes(e)) return 'image'
  if (ct === 'application/pdf' || e === 'pdf') return 'pdf'
  if (ct.startsWith('text/') || ['txt', 'log', 'csv', 'md', 'json', 'xml', 'ics'].includes(e)) return 'text'
  return null
}
/// Zwykły tekst wiadomości z klikalnymi adresami URL (kropka lub przecinek na końcu nie należy do adresu).
function textToHtml(text: string): string {
  const safe = escapeHtml(text)
  return safe.replace(/\bhttps?:\/\/[^\s<>"]+/g, u => { const m = /[.,;:!?)\]]+$/.exec(u); const tail = m ? m[0] : ''; const href = tail ? u.slice(0, -tail.length) : u; return `<a href="${href}">${href}</a>${tail}` })
}

/// Podgląd pliku w ramce przez adres blob: — działa niezależnie od nagłówka Content-Disposition serwera
/// (z „attachment” przeglądarka pobierałaby plik zamiast go wyświetlić).
function BlobFrame({ url, title, text }: { url: string; title: string; text?: boolean }) {
  const [src, setSrc] = useState(''); const [err, setErr] = useState(false)
  useEffect(() => {
    let alive = true, obj = ''
    fetch(url, { credentials: 'same-origin' }).then(r => { if (!r.ok) throw new Error(String(r.status)); return r.blob() })
      .then(b => { if (!alive) return; obj = URL.createObjectURL(text ? new Blob([b], { type: 'text/plain;charset=utf-8' }) : b); setSrc(obj) })
      .catch(() => { if (alive) setErr(true) })
    return () => { alive = false; if (obj) URL.revokeObjectURL(obj) }
  }, [url, text])
  if (err) return <div className="dm-attprev-none"><p>Nie udało się wczytać podglądu.</p></div>
  return src ? <iframe src={src} title={title} /> : <div className="dm-attprev-none" role="status"><span className="spin" /></div>
}

export function ReadingPane({ accountId, folder, message, loading, onAction, blockImages = true, eadmin = false }: {
  accountId: string; folder: string; folders: Folder[]; message: MsgFull | null; loading: boolean
  onAction: (action: string, arg?: any) => void; show: boolean; blockImages?: boolean; eadmin?: boolean
}) {
  const ref = useRef<HTMLIFrameElement>(null)
  const [ovf, setOvf] = useState(false)
  const [showImages, setShowImages] = useState(false)
  const [blockedN, setBlockedN] = useState(0)
  const [details, setDetails] = useState(false)
  const [preview, setPreview] = useState<Att | null>(null)   // podgląd załącznika w oknie wiadomości
  useEffect(() => { if (!preview) return; const h = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setPreview(null) } }; window.addEventListener('keydown', h, true); return () => window.removeEventListener('keydown', h, true) }, [preview])

  // Dopasowanie treści do szerokości panelu (zoom przy zbyt szerokiej poczcie) i — na telefonie —
  // wysokość ramki równa wysokości treści, żeby całą wiadomość przewijać jednym ruchem.
  const fit = () => {
    const ifr = ref.current; const d = ifr?.contentDocument
    if (!ifr || !d?.body || !d.documentElement) return
    const w = ifr.clientWidth
    d.body.style.zoom = ''
    const sw = d.documentElement.scrollWidth
    if (w > 0 && sw > w + 2) d.body.style.zoom = String(Math.max(0.25, w / sw))
    if (window.matchMedia('(max-width: 820px)').matches) { ifr.style.height = '0px'; ifr.style.height = d.documentElement.scrollHeight + 'px' }
    else ifr.style.height = ''
  }
  useEffect(() => {
    const ifr = ref.current; if (!ifr) return
    if (!message) { ifr.srcdoc = ''; setBlockedN(0); return }
    let inner = message.html ? message.html : `<div style="white-space:pre-wrap;word-break:break-word">${textToHtml(message.text || '(brak treści)')}</div>`
    if (message.html) {   // osadzone obrazy (cid:) → adres załącznika (nasz serwer, nie zewnętrzny)
      inner = inner.replace(/src\s*=\s*(["'])cid:([^"']+)\1/gi, (mm, q, cid) => {
        const nc = String(cid).replace(/[<>]/g, '').toLowerCase()
        const att = message.attachments.find(a => a.cid && a.cid.replace(/[<>]/g, '').toLowerCase() === nc)
        return att ? `src=${q}${api.attachmentUrl(accountId, folder, message.uid, att.index)}${q}` : mm
      })
      inner = inner.replace(/<meta\b[^>]*http-equiv\s*=\s*["']?refresh[^>]*>/gi, '')   // przekierowanie omijałoby blokadę obrazów
    }
    let blocked = 0
    const remote = !blockImages || showImages
    if (!remote && message.html) {   // neutralizuj zewnętrzne obrazy (piksele śledzące)
      inner = inner
        .replace(/(<img\b[^>]*?)\s(?:src|srcset)\s*=\s*(["'])(https?:\/\/[^"']*)\2/gi, (_m, pre, q, url) => { blocked++; return `${pre} data-bsrc=${q}${url}${q}` })
        .replace(/url\(\s*(['"]?)(https?:\/\/[^)'"]*)\1\s*\)/gi, () => { blocked++; return 'url()' })
    }
    setBlockedN(blocked)
    // Polityka treści ramki: bez skryptów i zasobów zewnętrznych poza obrazami (te tylko za zgodą użytkownika).
    const csp = `default-src 'none'; img-src 'self' data: blob:${remote ? ' https: http:' : ''}; style-src 'unsafe-inline'; font-src data:; frame-src 'none'; form-action 'none'`
    ifr.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank">
      <style>html{overflow-x:hidden}body{font-family:Manrope,'Segoe UI',Inter,sans-serif;color:#1A1A24;margin:0;padding:20px 26px;font-size:14px;line-height:1.55;word-wrap:break-word;overflow-wrap:anywhere}img{max-width:100%;height:auto}a{color:#0A6486}blockquote{border-left:2px solid #ddd;margin:8px 0;padding-left:14px;color:#555}table{max-width:100%}@media(max-width:820px){body{padding:14px 14px 20px}}</style>
      </head><body>${inner}</body></html>`
  }, [message, showImages, blockImages]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setOvf(false); setShowImages(false); setPreview(null); setDetails(false) }, [message])
  useEffect(() => {
    const ifr = ref.current; if (!ifr) return
    const onLoad = () => { fit(); try { ifr.contentDocument?.addEventListener('load', fit, true) } catch { /* ramka bez dostępu */ } }
    ifr.addEventListener('load', onLoad)
    const ro = new ResizeObserver(() => fit()); ro.observe(ifr)
    return () => { ifr.removeEventListener('load', onLoad); ro.disconnect() }
  }, [message])

  if (loading) return <div className="loading" role="status">
    <div className="dm-mobbar abs"><button className="dm-mobback" onClick={() => onAction('back')} aria-label="Wróć do listy"><Ic id="ic-back" /> <span>Wróć</span></button></div>
    <span className="spin" /> Wczytywanie wiadomości…
  </div>
  if (!message) return (
    <div className="reader-empty">
      <Ic id="ic-mail" /><div style={{ fontSize: 14 }}>Wybierz wiadomość, aby ją przeczytać</div>
    </div>
  )
  const from = message.from?.[0]
  const toList = message.to.map(t => t.address).join(', ')
  const mi = (icon: string, label: string, act: string, arr?: boolean, danger?: boolean) =>
    <button role="menuitem" className={'mi' + (danger ? ' danger' : '')} onClick={() => { setOvf(false); onAction(act) }}><Ic id={icon} /> {label}{arr && <Ic id="ic-chev" cls="arr" />}</button>
  // Obrazy osadzone w treści (cid:) nie są załącznikami do pobrania — nie pokazujemy ich jako plików.
  const html = message.html || ''
  const files = message.attachments.filter(a => !(a.cid && html.toLowerCase().includes('cid:' + a.cid.replace(/[<>]/g, '').toLowerCase())))
  const addr = (a: { name: string; address: string }) => a.name ? `${a.name} <${a.address}>` : a.address
  return (
    <div className="dm-read">
      <div className="dm-rhd">
        <div className="dm-mobbar">
          <button className="dm-mobback" onClick={() => onAction('back')} aria-label="Wróć do listy"><Ic id="ic-back" /> <span>Wróć</span></button>
          <span className="sp" />
          <button className="mb" onClick={() => onAction('archive')} title="Archiwizuj" aria-label="Archiwizuj"><Ic id="ic-archive" /></button>
          <button className="mb" onClick={() => onAction('delete')} title="Usuń" aria-label="Usuń"><Ic id="ic-trash" /></button>
          <button className="mb" onClick={() => onAction('unread')} title="Oznacz jako nieprzeczytane" aria-label="Oznacz jako nieprzeczytane"><Ic id="ic-mailopen" /></button>
        </div>
        <h2>{message.subject}</h2>
        <div className="dm-rm">
          <div className="dm-rav3 av" style={{ background: 'linear-gradient(135deg,#1AB4EA,#22325C)' }}>{initials(from?.name || from?.address || '?')}</div>
          <div className="w"><b>{from?.name || from?.address || '(nieznany)'}</b><span>{from?.address}{toList && <> → {toList}</>}</span></div>
          <div className="dt">{fmtFull(message.date)}</div>
        </div>
        <button className="dm-rdet" aria-expanded={details} onClick={() => setDetails(d => !d)}>{details ? 'Ukryj szczegóły' : 'Szczegóły'}</button>
        {details && <dl className="dm-rdl">
          <dt>Od</dt><dd>{message.from.map(addr).join(', ') || '—'}</dd>
          <dt>Do</dt><dd>{message.to.map(addr).join(', ') || '—'}</dd>
          {message.cc.length > 0 && <><dt>DW</dt><dd>{message.cc.map(addr).join(', ')}</dd></>}
          <dt>Data</dt><dd>{fmtFull(message.date)}</dd>
        </dl>}
        <div className="dm-rreply">
          <button className="dm-rb2 p" onClick={() => onAction('reply')}><Ic id="ic-reply" /> Odpowiedz</button>
          <button className="dm-rb2" onClick={() => onAction('replyAll')}><Ic id="ic-replyall" /> Wszystkim</button>
          <button className="dm-rb2" onClick={() => onAction('forward')}><Ic id="ic-forward" /> <span>Prześlij dalej</span></button>
          <button className="dm-rb2 ico dm-hide-m" onClick={() => onAction('archive')} title="Archiwizuj (E)" aria-label="Archiwizuj"><Ic id="ic-archive" /></button>
          <button className="dm-rb2 ico dm-hide-m" onClick={() => onAction('delete')} title="Usuń (Del)" aria-label="Usuń"><Ic id="ic-trash" /></button>
          <div className="dm-ovfwrap">
            <button className="dm-rb2 ico" onClick={() => setOvf(o => !o)} aria-label="Więcej czynności" aria-haspopup="menu" aria-expanded={ovf}><Ic id="ic-dots" /></button>
            {ovf && <>
              <div style={{ position: 'fixed', inset: 0, zIndex: 55 }} onClick={() => setOvf(false)} />
              <div className="dm-ovf" role="menu" onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setOvf(false) } }}>
                {mi('ic-trash', 'Usuń', 'delete', false, true)}
                {mi('ic-mailopen', 'Oznacz jako nieprzeczytane', 'unread')}
                {mi('ic-flag', 'Oflaguj / usuń flagę', 'flag')}
                {mi('ic-rules', 'Reguły i ustawienia', 'settings')}
                <div className="sep" />
                {mi('ic-spam', 'Zgłoś jako spam', 'spam')}
                {mi('ic-print', 'Drukuj', 'print')}
                {mi('ic-pdf', 'Zapisz jako PDF', 'print')}
              </div>
            </>}
          </div>
        </div>
        {eadmin && <div className="dm-rea">
          <span className="et"><Ic id="ic-shield" cls="sm" /> e-Admin:</span>
          <button className="dm-rb2" title="Streszczenie wiadomości od e-Administratora (wynik w panelu e-Admin)" onClick={() => onAction('ea-stresc')}>Streść</button>
          <button className="dm-rb2" title="Tłumaczenie wiadomości (wynik w panelu e-Admin)" onClick={() => onAction('ea-tlumacz')}>Przetłumacz</button>
          <button className="dm-rb2" title="Propozycja odpowiedzi od e-Administratora (wynik w panelu e-Admin)" onClick={() => onAction('ea-odpowiedz')}>Zredaguj odpowiedź</button>
          <button className="dm-rb2" title="Propozycja segregacji: kategoria, folder, reguła (wynik w panelu e-Admin)" onClick={() => onAction('ea-segreguj')}>Zaproponuj segregację</button>
        </div>}
      </div>
      {blockImages && !showImages && blockedN > 0 && (
        <div className="dm-imgbar">
          <Ic id="ic-shield" /> <span>Zablokowano obrazy zewnętrzne ({blockedN}) — ochrona przed śledzeniem.</span>
          <button className="dm-rb2" onClick={() => setShowImages(true)}><Ic id="ic-image" /> Pokaż obrazy</button>
        </div>
      )}
      <div className="dm-rbd"><iframe ref={ref} sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" title="Treść wiadomości" /></div>
      {files.length > 0 && (
        <div className="dm-attach">
          {files.map(att => {
            const kind = previewKind(att)
            const dl = api.attachmentUrl(accountId, folder, message.uid, att.index)
            const inner = <>
              <span className="ex">{ext(att.filename)}</span>
              <span style={{ minWidth: 0 }}><b>{att.filename}</b><span>{fmtSize(att.size)}{kind ? ' · podgląd' : ''}</span></span>
            </>
            return (
              <div key={att.index} className="dm-att">
                {kind
                  ? <button className="dm-att-open" onClick={() => setPreview(att)} title="Podgląd w oknie">{inner}</button>
                  : <a className="dm-att-open" href={dl} download={att.filename} title="Pobierz">{inner}</a>}
                {kind && <a className="dm-att-dl" href={dl} download={att.filename} title="Pobierz" aria-label={'Pobierz ' + att.filename}><Ic id="ic-download" /></a>}
              </div>
            )
          })}
        </div>
      )}
      {preview && (() => {
        const kind = previewKind(preview)
        const url = api.attachmentUrl(accountId, folder, message.uid, preview.index, true)
        const dl = api.attachmentUrl(accountId, folder, message.uid, preview.index)
        return (
          <div className="dm-attprev" role="dialog" aria-label={'Podgląd: ' + preview.filename}>
            <div className="dm-attprev-bar">
              <button className="dm-rb2 back" onClick={() => setPreview(null)}><Ic id="ic-back" /> <span>Wróć</span></button>
              <b className="dm-attprev-name">{preview.filename}</b>
              <span className="dm-attprev-sz">{fmtSize(preview.size)}</span>
              <a className="dm-rb2" href={dl} download={preview.filename}><Ic id="ic-download" /> <span>Pobierz</span></a>
              <a className="dm-rb2 ico" href={url} target="_blank" rel="noreferrer" title="Otwórz w nowej karcie" aria-label="Otwórz w nowej karcie"><Ic id="ic-link" /></a>
            </div>
            <div className="dm-attprev-body">
              {kind === 'image'
                ? <img src={url} alt={preview.filename} />
                : kind === 'pdf' && window.matchMedia('(pointer: coarse)').matches
                  ? <div className="dm-attprev-none"><Ic id="ic-pdf" /><p>Przeglądarka telefonu nie wyświetla plików PDF w oknie wiadomości.</p><a className="dm-rb2 p" href={url} target="_blank" rel="noreferrer"><Ic id="ic-link" /> Otwórz w nowej karcie</a><a className="dm-rb2" href={dl} download={preview.filename}><Ic id="ic-download" /> Pobierz plik</a></div>
                  : (kind === 'pdf' || kind === 'text')
                    ? <BlobFrame url={url} title={preview.filename} text={kind === 'text'} />
                    :<div className="dm-attprev-none"><Ic id="ic-clip" /><p>Podglądu nie można wyświetlić dla tego typu pliku.</p><a className="dm-rb2 p" href={dl} download={preview.filename}><Ic id="ic-download" /> Pobierz plik</a></div>}
            </div>
          </div>
        )
      })()}
    </div>
  )
}
