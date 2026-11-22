// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import type React from 'react'
import { useState } from 'react'
import type { Account, Folder } from '../types'
import { folderLabel } from './util'
import { Ic } from './icons'

const SP: Record<string, string> = { '\\Sent': 'ic-send', '\\Drafts': 'ic-draft', '\\Junk': 'ic-spam', '\\Trash': 'ic-trash', '\\Archive': 'ic-archive' }
const ficon = (f: Folder) => f.path.toUpperCase() === 'INBOX' ? 'ic-inbox' : (f.specialUse && SP[f.specialUse]) || 'ic-folder'
const ORDER = ['INBOX', '\\Sent', '\\Drafts', '\\Archive', '\\Junk', '\\Trash']
const rank = (f: Folder) => { const i = ORDER.indexOf(f.path.toUpperCase() === 'INBOX' ? 'INBOX' : (f.specialUse || '')); return i < 0 ? 99 : i }
const sortFolders = (fs: Folder[]) => [...fs].sort((a, b) => rank(a) - rank(b) || folderLabel(a).localeCompare(folderLabel(b)))

export function FolderPane({ accounts, accountId, onAccount, foldersByAccount, folder, unified, onUnified, onFolder, onAddAccount, onAddFolder, onFolderCtx, onAccountCtx, labelOf, onDropFolder, dropPath, setDropPath, labels, activeLabel, onLabel, onManageLabels }: {
  accounts: Account[]; accountId: string; onAccount: (id: string) => void
  foldersByAccount: Record<string, Folder[]>; folder: string; unified: boolean; onUnified: () => void; onFolder: (accId: string, path: string) => void
  onCompose: () => void; onAddAccount: () => void; onAddFolder: () => void
  onFolderCtx: (e: React.MouseEvent, f: Folder) => void; onAccountCtx: (e: React.MouseEvent, a: Account) => void
  labelOf: (a: Account) => string
  onDropFolder?: (accId: string, path: string) => void; dropPath?: string; setDropPath?: (p: string) => void
  labels?: { id: string; name: string; color: string }[]; activeLabel?: string; onLabel?: (lab: { id: string; name: string; color: string }) => void; onManageLabels?: () => void
}) {
  // Domyślnie WSZYSTKIE konta rozwinięte; zwijanie zapamiętywane per konto.
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const activeFolders = foldersByAccount[accountId] || []
  const find = (u: string) => activeFolders.find(f => u === 'INBOX' ? f.path.toUpperCase() === 'INBOX' : f.specialUse === u)
  const sent = find('\\Sent'), drafts = find('\\Drafts')
  // Licznik „nieprzeczytane/wszystkie" — zwykły tekst, bez kolorowego kółka.
  const count = (f: Folder) => f.messages == null ? null : <span className="cnt">{(f.unseen || 0)}/{f.messages}</span>
  // Drag & drop wiadomości na folder (klucz cel = konto::ścieżka, aby rozróżnić foldery o tej samej nazwie na różnych kontach).
  const dkey = (accId: string, path: string) => accId + '::' + path
  const dnd = (accId: string, path: string) => onDropFolder ? {
    onDragOver: (e: React.DragEvent) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; const k = dkey(accId, path); if (dropPath !== k) setDropPath?.(k) },
    onDragLeave: () => { if (dropPath === dkey(accId, path)) setDropPath?.('') },
    onDrop: (e: React.DragEvent) => { e.preventDefault(); onDropFolder(accId, path) },
  } : {}
  const isDrop = (accId: string, path: string) => dropPath === dkey(accId, path) ? ' drop' : ''
  // Sumy INBOX wszystkich kont — dla wspólnej skrzynki.
  const inboxUnseenAll = accounts.reduce((s, a) => s + ((foldersByAccount[a.id] || []).find(f => f.path.toUpperCase() === 'INBOX')?.unseen || 0), 0)
  const inboxTotalAll = accounts.reduce((s, a) => s + ((foldersByAccount[a.id] || []).find(f => f.path.toUpperCase() === 'INBOX')?.messages || 0), 0)
  const favRow = (f: Folder | undefined, label: string, icon: string) => f
    ? <button type="button" className={'dm-fl' + (!unified && folder === f.path ? ' on' : '') + isDrop(accountId, f.path)} aria-current={!unified && folder === f.path ? 'page' : undefined} onClick={() => onFolder(accountId, f.path)} onContextMenu={e => onFolderCtx(e, f)} {...dnd(accountId, f.path)}>
        <Ic id={icon} /><span className="nm">{label}</span>{count(f)}
      </button> : null

  return (
    <>
      <div className="dm-fsec"><Ic id="ic-chev" cls="cv" /> Ulubione
        <button className="add" title="Nowy folder" aria-label="Nowy folder" onClick={onAddFolder}><Ic id="ic-plus" cls="sm" /></button>
      </div>
      <button type="button" className={'dm-fl' + (unified ? ' on' : '')} aria-current={unified ? 'page' : undefined} onClick={onUnified} title="Scalona skrzynka wszystkich kont">
        <Ic id="ic-inbox" /><span className="nm">Wszystkie odebrane</span>{inboxTotalAll > 0 && <span className="cnt">{inboxUnseenAll}/{inboxTotalAll}</span>}
      </button>
      {favRow(sent, 'Wysłane', 'ic-send')}
      {favRow(drafts, 'Robocze', 'ic-draft')}

      {accounts.map(a => {
        const col = collapsed[a.id] ?? false          // domyślnie rozwinięte
        const letter = (labelOf(a) || a.email)[0]?.toUpperCase() || '?'
        const accFolders = foldersByAccount[a.id]
        const active = a.id === accountId
        return (
          <div key={a.id} className={'dm-acc' + (col ? ' col' : '')}>
            <button type="button" className="dm-acc-h" aria-expanded={!col} onClick={() => setCollapsed(c => ({ ...c, [a.id]: !col }))}
              onContextMenu={e => onAccountCtx(e, a)} title={a.email}>
              <Ic id="ic-chev" cls="cv" />
              <span className="av2 av" style={{ background: a.color || '#0A6486' }}>{letter}</span>
              <b>{labelOf(a)}</b>
            </button>
            <div className="dm-acc-body">
              {accFolders
                ? sortFolders(accFolders).map(f => (
                  <button type="button" key={f.path} className={'dm-fl sub' + (active && !unified && folder === f.path ? ' on' : '') + isDrop(a.id, f.path)} aria-current={active && !unified && folder === f.path ? 'page' : undefined} onClick={() => onFolder(a.id, f.path)}
                    onContextMenu={active ? (e => onFolderCtx(e, f)) : undefined} title={folderLabel(f)} {...dnd(a.id, f.path)}>
                    <Ic id={ficon(f)} /><span className="nm">{folderLabel(f)}</span>
                    {count(f)}
                  </button>))
                : <div className="dm-fl sub" style={{ color: 'var(--tx3)', fontSize: 12 }}>Wczytywanie…</div>}
            </div>
          </div>
        )
      })}
      {onLabel && (
        <>
          <div className="dm-fsec"><Ic id="ic-chev" cls="cv" /> Etykiety
            <button className="add" title="Zarządzaj etykietami" aria-label="Zarządzaj etykietami" onClick={onManageLabels}><Ic id="ic-plus" cls="sm" /></button>
          </div>
          {(labels || []).length === 0
            ? <button type="button" className="dm-fl sub" style={{ color: 'var(--tx3)', fontSize: 12 }} onClick={onManageLabels}>Utwórz pierwszą etykietę…</button>
            : (labels || []).map(lab => (
              <button type="button" key={lab.id} className={'dm-fl' + (activeLabel === lab.id ? ' on' : '')} onClick={() => onLabel(lab)} title={'Filtruj: ' + lab.name}>
                <span className="dm-ldot" style={{ background: lab.color }} /><span className="nm">{lab.name}</span>
              </button>))}
        </>
      )}
      <button type="button" className="dm-fl" style={{ marginTop: 8, color: 'var(--cyan-d)', fontWeight: 700, paddingLeft: 16 }} onClick={onAddAccount}>
        <Ic id="ic-plus" /><span className="nm">Dodaj konto</span>
      </button>
    </>
  )
}
