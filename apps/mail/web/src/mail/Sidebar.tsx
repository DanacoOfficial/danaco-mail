// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import type { Account, Folder } from '../types'
import { folderIcon, folderLabel, FOLDER_ORDER } from './util'

function FolderItem({ f, on, onClick }: { f: Folder; on: boolean; onClick: () => void }) {
  const unread = f.unseen || 0
  return (
    <div className={'folder' + (on ? ' on' : '')} onClick={onClick}>
      <span className="fi">{folderIcon(f)}</span>
      <span className="fname">{folderLabel(f)}</span>
      {unread > 0 && <span className="badge">{unread > 99 ? '99+' : unread}</span>}
    </div>
  )
}

export function Sidebar({ accounts, accountId, onAccount, folders, folder, onFolder, onCompose, onAddAccount, onSettings, open }: {
  accounts: Account[]; accountId: string; onAccount: (id: string) => void
  folders: Folder[]; folder: string; onFolder: (p: string) => void
  onCompose: () => void; onAddAccount: () => void; onSettings: () => void; open: boolean
}) {
  const special = folders.filter(f => f.specialUse).sort((a, b) => FOLDER_ORDER.indexOf(a.specialUse!) - FOLDER_ORDER.indexOf(b.specialUse!))
  const others = folders.filter(f => !f.specialUse).sort((a, b) => a.name.localeCompare(b.name, 'pl'))
  return (
    <aside className={'sidebar' + (open ? ' open' : '')}>
      <div className="compose-row"><button className="btn btn-gold btn-compose" onClick={onCompose}>✏️ Nowa wiadomość</button></div>
      <div className="acct-switch">
        <select value={accountId} onChange={e => { e.target.value === '__add' ? onAddAccount() : onAccount(e.target.value) }}>
          {accounts.map(a => <option key={a.id} value={a.id}>{a.email}</option>)}
          <option value="__add">＋ Dodaj konto…</option>
        </select>
      </div>
      <div className="folders">
        {special.map(f => <FolderItem key={f.path} f={f} on={f.path === folder} onClick={() => onFolder(f.path)} />)}
        {others.length > 0 && <div className="folder-sec">Foldery</div>}
        {others.map(f => <FolderItem key={f.path} f={f} on={f.path === folder} onClick={() => onFolder(f.path)} />)}
        <div className="folder-sec">Konto</div>
        <div className="folder" onClick={onSettings}><span className="fi">⚙️</span><span className="fname">Ustawienia i bezpieczeństwo</span></div>
      </div>
    </aside>
  )
}
