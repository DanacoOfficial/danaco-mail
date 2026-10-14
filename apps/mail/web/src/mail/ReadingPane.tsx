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

export function ReadingPane({ accountId, folder, message, loading, onAction, blockImages = true, eadmin = false }: {
  accountId: string; folder: string; folders: Folder[]; message: MsgFull | null; loading: boolean
  onAction: (action: string, arg?: any) => void; show: boolean; blockImages?: boolean; eadmin?: boolean
}) {
  const ref = useRef<HTMLIFrameElement>(null)
  const [ovf, setOvf] = useState(false)
  const [showImages, setShowImages] = useState(false)
  const [blockedN, setBlockedN] = useState(0)
  const [preview, setPreview] = useState<Att | null>(null)   // podgląd załącznika w oknie wiadomości
  useEffect(() => { if (!preview) return; const h = (e: KeyboardEvent) => { if (e.key === 'Escape') setPreview(null) }; window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h) }, [preview])
  useEffect(() => {
    const ifr = ref.current; if (!ifr) return
    if (!message) { ifr.srcdoc = ''; setBlockedN(0); return }
    let inner = message.html
      ? message.html
      : `<pre style="white-space:pre-wrap;font-family:Manrope,'Segoe UI',sans-serif;font-size:14px;margin:0">${escapeHtml(message.text || '(brak treści)')}</pre>`
    if (message.html) {   // osadzone obrazy (cid:) → adres załącznika (nasz serwer, nie zewnętrzny)
      inner = inner.replace(/src\s*=\s*(["'])cid:([^"']+)\1/gi, (mm, q, cid) => {
        const nc = String(cid).replace(/[<>]/g, '').toLowerCase()
        const att = message.attachments.find(a => a.cid && a.cid.replace(/[<>]/g, '').toLowerCase() === nc)
        return att ? `src=${q}${api.attachmentUrl(accountId, folder, message.uid, att.index)}${q}` : mm
      })
    }
    let blocked = 0
    if (blockImages && !showImages && message.html) {   // neutralizuj zewnętrzne obrazy (piksele śledzące)
      inner = inner
        .replace(/(<img\b[^>]*?)\s(?:src|srcset)\s*=\s*(["'])(https?:\/\/[^"']*)\2/gi, (_m, pre, q, url) => { blocked++; return `${pre} data-bsrc=${q}${url}${q}` })
        .replace(/url\(\s*(['"]?)(https?:\/\/[^)'"]*)\1\s*\)/gi, () => { blocked++; return 'url()' })
    }
    setBlockedN(blocked)
    ifr.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><base target="_blank">
      <style>body{font-family:Manrope,'Segoe UI',Inter,sans-serif;color:#1A1A24;margin:0;padding:20px 26px;font-size:14px;line-height:1.55;word-wrap:break-word;overflow-wrap:anywhere}img{max-width:100%;height:auto}a{color:#0A6486}blockquote{border-left:2px solid #ddd;margin:8px 0;padding-left:14px;color:#555}table{max-width:100%}</style>
      </head><body>${inner}</body></html>`
  }, [message, showImages, blockImages])
  useEffect(() => { setOvf(false); setShowImages(false); setPreview(null) }, [message])

  if (loading) return <div className="loading"><span className="spin" /> Wczytywanie wiadomości…</div>
  if (!message) return (
    <div className="reader-empty">
      <Ic id="ic-mail" /><div style={{ fontSize: 14 }}>Wybierz wiadomość, aby ją przeczytać</div>
    </div>
  )
  const from = message.from?.[0]
  const toList = message.to.map(t => t.address).join(', ')
  const mi = (icon: string, label: string, act: string, arr?: boolean, danger?: boolean) =>
    <button className={'mi' + (danger ? ' danger' : '')} onClick={() => { setOvf(false); onAction(act) }}><Ic id={icon} /> {label}{arr && <Ic id="ic-chev" cls="arr" />}</button>
  return (
    <div className="dm-read">
      <div className="dm-rhd">
        <button className="dm-mobback" onClick={() => onAction('back')}><Ic id="ic-chev" /> Wróć do listy</button>
        <h2>{message.subject}</h2>
        <div className="dm-rm">
          <div className="dm-rav3 av" style={{ background: 'linear-gradient(135deg,#1AB4EA,#22325C)' }}>{initials(from?.name || from?.address || '?')}</div>
          <div className="w"><b>{from?.name || from?.address || '(nieznany)'}</b><span>{from?.address}{toList && <> → {toList}</>}</span></div>
          <div className="dt">{fmtFull(message.date)}</div>
        </div>
        <div className="dm-rreply">
          <button className="dm-rb2 p" onClick={() => onAction('reply')}><Ic id="ic-reply" /> Odpowiedz</button>
          <button className="dm-rb2" onClick={() => onAction('replyAll')}><Ic id="ic-replyall" /> Wszystkim</button>
          <button className="dm-rb2" onClick={() => onAction('forward')}><Ic id="ic-forward" /> Prześlij dalej</button>
          <div className="dm-ovfwrap">
            <button className="dm-rb2 ico" onClick={() => setOvf(o => !o)}><Ic id="ic-dots" /></button>
            {ovf && <>
              <div style={{ position: 'fixed', inset: 0, zIndex: 55 }} onClick={() => setOvf(false)} />
              <div className="dm-ovf">
                {mi('ic-trash', 'Usuń', 'delete', false, true)}
                {mi('ic-mailopen', 'Oznacz jako nieprzeczytane', 'unread')}
                {mi('ic-flag', 'Oflaguj', 'flag')}
                {mi('ic-rules', 'Dostosowanie akcji', 'settings')}
                <div className="sep" />
                {mi('ic-spam', 'Zgłoś', 'spam', true)}
                {mi('ic-print', 'Drukuj', 'print')}
                {mi('ic-pdf', 'Zapisz jako PDF', 'print', true)}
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
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 16px', background: 'var(--surface-2)', borderBottom: '1px solid var(--line)', fontSize: 13, color: 'var(--tx2)' }}>
          <Ic id="ic-shield" /> Zablokowano obrazy zewnętrzne ({blockedN}) — ochrona przed śledzeniem.
          <button className="dm-rb2" style={{ marginLeft: 'auto' }} onClick={() => setShowImages(true)}><Ic id="ic-image" /> Pokaż obrazy</button>
        </div>
      )}
      <div className="dm-rbd"><iframe ref={ref} sandbox="allow-popups allow-popups-to-escape-sandbox" title="Treść wiadomości" /></div>
      {message.attachments.length > 0 && (
        <div className="dm-attach">
          {message.attachments.map(att => {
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
                {kind && <a className="dm-att-dl" href={dl} download={att.filename} title="Pobierz"><Ic id="ic-download" /></a>}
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
          <div className="dm-attprev">
            <div className="dm-attprev-bar">
              <button className="dm-rb2 back" onClick={() => setPreview(null)}><Ic id="ic-chev" /> Wróć do wiadomości</button>
              <b className="dm-attprev-name">{preview.filename}</b>
              <span className="dm-attprev-sz">{fmtSize(preview.size)}</span>
              <a className="dm-rb2" href={dl} download={preview.filename}><Ic id="ic-download" /> Pobierz</a>
              <a className="dm-rb2 ico" href={url} target="_blank" rel="noreferrer" title="Otwórz w nowej karcie"><Ic id="ic-link" /></a>
            </div>
            <div className="dm-attprev-body">
              {kind === 'image'
                ? <img src={url} alt={preview.filename} />
                : (kind === 'pdf' || kind === 'text')
                  ? <iframe src={url} title={preview.filename} />
                  : <div className="dm-attprev-none"><Ic id="ic-clip" /><p>Podglądu nie można wyświetlić dla tego typu pliku.</p><a className="dm-rb2 p" href={dl} download={preview.filename}><Ic id="ic-download" /> Pobierz plik</a></div>}
            </div>
          </div>
        )
      })()}
    </div>
  )
}
