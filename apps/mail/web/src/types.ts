// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
export interface User { id: string; email: string; displayName: string }
export interface Account {
  id: string; label: string; email: string; fromName: string; replyTo: string
  imapHost: string; imapPort: number; imapSecure: boolean
  smtpHost: string; smtpPort: number; smtpSecure: boolean; smtpStarttls: boolean
  username: string; color: string; sortOrder: number
}
export interface Folder { path: string; name: string; delimiter: string; specialUse: string | null; subscribed: boolean; messages: number | null; unseen: number | null }
export interface Addr { name: string; address: string }
export interface MsgRow {
  uid: number; subject: string; from: Addr[]; fromText: string; to: Addr[]; date: string | null
  flags: string[]; seen: boolean; flagged: boolean; answered: boolean; draft: boolean; size: number; hasAttachments: boolean
}
// Wątek/konwersacja z endpointu /threads — nagłówek wątku + wiadomości od najnowszej
export interface ThreadRow {
  id: string; subject: string; date: string | null
  count: number; unseen: number; flagged: boolean; hasAttachments: boolean
  messages: MsgRow[]
}
export interface MsgFull {
  uid: number; subject: string; from: Addr[]; to: Addr[]; cc: Addr[]; date: string | null
  messageId: string | null; inReplyTo: string | null; references: string[]
  html: string | null; text: string | null; flags: string[]
  attachments: { index: number; filename: string; contentType: string; size: number; cid: string | null; inline: boolean }[]
}

// Filtry Sieve (serwerowe) — reguły wykonywane przez serwer pocztowy (Fala D / M2)
export type SieveField = 'from' | 'to' | 'subject' | 'body'
export type SieveActionType = 'move' | 'markread' | 'flag' | 'discard'
export interface SieveCondition { field: SieveField; value: string }
export interface SieveRule {
  id: string; name: string; enabled: boolean
  match: 'all' | 'any'
  conditions: SieveCondition[]
  action: { type: SieveActionType; folder?: string }
}
export interface SieveVacation { enabled: boolean; subject: string; body: string; days: number; addresses?: string[] }
export interface SieveForward { enabled: boolean; address: string; keepCopy: boolean }
export interface SieveFilters { enabled: boolean; rules: SieveRule[]; hasScript?: boolean; activeScript?: string | null; vacation?: SieveVacation | null; forward?: SieveForward | null }

// Kalendarz i kontakty — CalDAV/CardDAV przez serwer (Fala D / M3)
export interface CalEvent {
  uid: string; href: string; etag: string | null
  summary: string
  start: string            // 'YYYY-MM-DD' (cały dzień) albo 'YYYY-MM-DDTHH:MM[:SS]'
  end: string | null
  allDay: boolean
  location: string; description: string
}
export interface CardContact {
  uid: string; href: string; etag: string | null
  fn: string; emails: string[]; tels: string[]; org: string; note: string
}
