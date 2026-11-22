// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Mail — parser zapytań wyszukiwania (Fala C).
// Zamienia zapytanie użytkownika (operatory w stylu "from:jan temat:umowa is:unread")
// na kryteria IMAP SEARCH (imapflow SearchObject). Pełnotekstowość zapewnia kryterium
// TEXT (nagłówki + treść) — indeks FTS utrzymuje serwer pocztowy (Stalwart);
// aplikacja nie przechowuje lokalnej kopii wiadomości.

export type SearchCriteria = Record<string, unknown>

export interface ParsedQuery {
  criteria: SearchCriteria   // kryteria główne (AND w obrębie obiektu; pierwsza fraza wolna → text)
  extraText: string[]        // kolejne frazy wolne (TEXT) — przecinane po UID-ach (AND)
  needsAttachment: boolean   // has:attachment — filtr po bodyStructure (IMAP nie ma kryterium)
}

function tokenize(q: string): string[] {
  return q.match(/[^\s"]*"[^"]*"|\S+/g) || []
}
function unquote(v: string): string { return v.replace(/^"|"$/g, '').replace(/"/g, '') }
const DAY_MS = 86400000
function toDate(v: string): Date | null { const d = new Date(v + 'T00:00:00'); return isNaN(d.getTime()) ? null : d }
function toBytes(v: string): number | null {
  const m = /^(\d+(?:\.\d+)?)([km]?b?)$/i.exec(v)
  if (!m) return null
  const mult = m[2].toLowerCase().startsWith('m') ? 1048576 : m[2].toLowerCase().startsWith('k') ? 1024 : 1
  return Math.round(parseFloat(m[1]) * mult)
}

export function parseSearchQuery(q: string): ParsedQuery {
  const criteria: SearchCriteria = {}
  const extraText: string[] = []
  let needsAttachment = false
  let firstText: string | null = null
  const pushText = (t: string) => { if (!t) return; if (firstText === null) firstText = t; else extraText.push(t) }

  for (const tok of tokenize(q.trim())) {
    const m = /^([a-ząćęłńóśźż_-]+):(.*)$/i.exec(tok)
    if (!m) { pushText(unquote(tok)); continue }
    const op = m[1].toLowerCase(), val = unquote(m[2])
    if (!val && op !== 'in') continue
    switch (op) {
      case 'from': case 'od': criteria.from = val; break
      case 'to': case 'do': criteria.to = val; break
      case 'cc': criteria.cc = val; break
      case 'subject': case 'temat': criteria.subject = val; break
      case 'after': case 'po': { const d = toDate(val); if (d) criteria.since = d; break }
      // BEFORE w IMAP jest rozłączne z podaną datą — dodajemy dzień, aby zakres był domknięty
      case 'before': case 'przed': { const d = toDate(val); if (d) criteria.before = new Date(d.getTime() + DAY_MS); break }
      case 'is': {
        const v = val.toLowerCase()
        if (v === 'unread' || v === 'unseen' || v === 'nieprzeczytane') criteria.seen = false
        else if (v === 'read' || v === 'seen' || v === 'przeczytane') criteria.seen = true
        else if (v === 'flagged' || v === 'starred' || v === 'oflagowane') criteria.flagged = true
        else if (v === 'unflagged') criteria.flagged = false
        else if (v === 'answered') criteria.answered = true
        else if (v === 'unanswered') criteria.answered = false
        else if (v === 'draft') criteria.draft = true
        break
      }
      case 'has': { const v = val.toLowerCase(); if (v === 'attachment' || v === 'zalacznik' || v === 'załącznik') needsAttachment = true; break }
      case 'label': case 'keyword': case 'etykieta': criteria.keyword = val; break
      case 'larger': case 'smaller': { const n = toBytes(val); if (n !== null) criteria[op] = n; break }
      case 'in': break // zakres (in:all — wszystkie foldery) obsługiwany w warstwie routingu/klienta
      default: pushText(unquote(tok))
    }
  }
  if (firstText !== null) criteria.text = firstText
  if (Object.keys(criteria).length === 0 && extraText.length === 0) criteria.all = true
  return { criteria, extraText, needsAttachment }
}
