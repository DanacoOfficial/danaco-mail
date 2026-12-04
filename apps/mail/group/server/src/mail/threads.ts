// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Danaco Mail — grupowanie wiadomości w wątki/konwersacje (Fala C).
// Podstawa: nagłówki Message-ID / In-Reply-To / References (union-find po identyfikatorach).
// Uzupełnienie: osierocone odpowiedzi (temat z prefiksem Re:/Odp:/Fwd, bez pasujących
// referencji w przeskanowanym zakresie) dołączane są do wątku o tym samym temacie bazowym.
// Logika czysta (bez IMAP) — testowalna jednostkowo.

export interface ThreadableMsg {
  uid: number
  subject: string
  date: string | null
  messageId: string | null
  inReplyTo: string | null
  references: string[]
}

const REPLY_RE = /^\s*((re|odp|fwd|fw|pd)(\[\d+\])?\.?\s*:\s*)+/i
export function normalizeSubject(s: string): string {
  return (s || '').replace(REPLY_RE, '').replace(/\s+/g, ' ').trim().toLowerCase() || '(bez tematu)'
}
const isReplySubject = (s: string) => REPLY_RE.test(s || '')

class UnionFind {
  private parent = new Map<string, string>()
  find(x: string): string {
    const p = this.parent.get(x)
    if (p === undefined) { this.parent.set(x, x); return x }
    if (p === x) return x
    const root = this.find(p)
    this.parent.set(x, root)
    return root
  }
  union(a: string, b: string) { const ra = this.find(a), rb = this.find(b); if (ra !== rb) this.parent.set(ra, rb) }
}

// Zwraca wątki: każda grupa posortowana od najnowszej wiadomości; grupy od najnowszego wątku.
export function groupThreads<T extends ThreadableMsg>(rows: T[]): T[][] {
  const uf = new UnionFind()
  const keyOf = (m: T) => m.messageId || `uid:${m.uid}`
  for (const m of rows) {
    const self = keyOf(m)
    uf.find(self)
    const links = [...(m.references || []), ...(m.inReplyTo ? [m.inReplyTo] : [])]
    for (const r of links) if (r) uf.union(self, r)
  }
  const clusters = new Map<string, T[]>()
  for (const m of rows) {
    const root = uf.find(keyOf(m))
    const g = clusters.get(root) || []
    g.push(m)
    clusters.set(root, g)
  }
  let groups = [...clusters.values()]

  // Osierocone odpowiedzi: klaster złożony wyłącznie z tematów-odpowiedzi dołącz do klastra
  // „kotwicznego" (zawierającego temat bazowy) o tym samym znormalizowanym temacie.
  const bySubject = new Map<string, T[][]>()
  for (const g of groups) {
    const k = normalizeSubject(g[0].subject)
    const l = bySubject.get(k) || []
    l.push(g)
    bySubject.set(k, l)
  }
  const absorbed = new Set<T[]>()
  for (const list of bySubject.values()) {
    if (list.length < 2) continue
    const anchors = list.filter(g => g.some(m => !isReplySubject(m.subject)))
    const orphans = list.filter(g => g.every(m => isReplySubject(m.subject)))
    if (!anchors.length || !orphans.length) continue
    const target = anchors.sort((a, b) => b.length - a.length)[0]
    for (const o of orphans) { target.push(...o); absorbed.add(o) }
  }
  groups = groups.filter(g => !absorbed.has(g))

  const ts = (m: T) => (m.date ? Date.parse(m.date) || 0 : 0)
  for (const g of groups) g.sort((a, b) => ts(b) - ts(a) || b.uid - a.uid)
  groups.sort((a, b) => ts(b[0]) - ts(a[0]) || b[0].uid - a[0].uid)
  return groups
}
