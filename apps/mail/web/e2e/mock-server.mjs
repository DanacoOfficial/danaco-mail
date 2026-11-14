// Makieta API Danaco Mail do testów interfejsu: serwuje dist i odtwarza kontrakt /api/*.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'

const PORT = Number(process.env.PORT || 8199)
const DIST = process.env.DIST
const MAILS = Number(process.env.MAILS || 1500)

const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' }
const NAMES = ['Anna Kowalska', 'Jan Nowak', 'Piotr Wiśniewski', 'Katarzyna Wójcik', 'Tomasz Kamiński', 'Magdalena Lewandowska', 'Danaco Newsletter', 'Sklep Online', 'Biuro Rachunkowe', 'Michał Zieliński']
const SUBJ = ['Oferta współpracy', 'Faktura za listopad', 'Spotkanie w czwartek', 'Re: Umowa najmu', 'Zapytanie ofertowe', 'Przypomnienie o płatności', 'Dokumenty do podpisu', 'Raport tygodniowy', 'Zaproszenie na szkolenie', 'Potwierdzenie zamówienia']

function rnd(seed) { let s = seed; return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296 } }
function mkMessages(acct, folder, n, base) {
  const r = rnd(base)
  const now = Date.now()
  const out = []
  for (let i = 1; i <= n; i++) {
    const nm = NAMES[Math.floor(r() * NAMES.length)]
    const sj = SUBJ[Math.floor(r() * SUBJ.length)] + (r() < 0.3 ? ' #' + i : '')
    const bulk = nm === 'Danaco Newsletter' || nm === 'Sklep Online'
    const addr = bulk ? 'no-reply@' + nm.toLowerCase().replace(/\s+/g, '') + '.pl' : nm.toLowerCase().replace(/[^a-z]+/g, '.').replace(/\.$/, '') + '@firma.pl'
    out.push({
      uid: i, subject: sj, from: [{ name: nm, address: addr }], fromText: nm, to: [{ name: '', address: acct.email }],
      date: new Date(now - (n - i) * 1000 * 60 * 47).toISOString(), flags: [], seen: r() > 0.35, flagged: r() < 0.06, answered: false, draft: false,
      size: 2000 + Math.floor(r() * 90000), hasAttachments: r() < 0.15, messageId: `m${acct.id}${folder}${i}@x`, inReplyTo: null, references: [],
    })
  }
  return out
}

const state = {
  user: { id: 'u1', email: 'test@danaco.test', displayName: 'Tester' },
  accounts: [
    { id: 'a1', label: 'Główne', email: 'jan@danaco.test', fromName: 'Jan Tester', replyTo: '', imapHost: 'x', imapPort: 993, imapSecure: true, smtpHost: 'x', smtpPort: 587, smtpSecure: false, smtpStarttls: true, username: 'jan', color: '#0A6486', sortOrder: 0 },
    { id: 'a2', label: 'Biuro', email: 'biuro@danaco.test', fromName: '', replyTo: '', imapHost: 'x', imapPort: 993, imapSecure: true, smtpHost: 'x', smtpPort: 587, smtpSecure: false, smtpStarttls: true, username: 'biuro', color: '#7C4DFF', sortOrder: 1 },
  ],
  prefs: { signatures: [{ id: 's1', name: 'Firmowy', html: '<p>Z poważaniem,<br><b>Jan Tester</b><br>Danaco</p>' }], defaultSigId: 's1', labels: [], categories: undefined },
  folders: {}, msgs: {}, outbox: [], drafts: [], log: [], failNext: {}, delay: Number(process.env.DELAY || 0),
}
function init() {
state.folders = {}; state.msgs = {}; state.outbox = []; state.drafts = []; state.log = []; state.failNext = {}; state.delay = 0
state.sieve = { enabled: false, rules: [], vacation: null, forward: null }
state.prefs = { signatures: [{ id: 's1', name: 'Firmowy', html: '<p>Z poważaniem,<br><b>Jan Tester</b><br>Danaco</p>' }, { id: 's2', name: 'Biuro', html: '<p>Biuro Danaco</p>' }], defaultSigId: 's1', sigByAccount: { a2: 's2' }, labels: [] }
for (const a of state.accounts) {
  const sizes = a.id === 'a1' ? { INBOX: MAILS, Sent: 30, Drafts: 2, Trash: 5, Junk: 3, Archive: 12 } : { INBOX: 40, Sent: 4, Drafts: 0, Trash: 0, Junk: 0, Archive: 0 }
  state.folders[a.id] = Object.keys(sizes).map(p => ({ path: p, name: p, delimiter: '/', specialUse: p === 'INBOX' ? '\\Inbox' : ({ Sent: '\\Sent', Drafts: '\\Drafts', Trash: '\\Trash', Junk: '\\Junk', Archive: '\\Archive' })[p], subscribed: true, messages: null, unseen: null }))
  for (const p of Object.keys(sizes)) state.msgs[a.id + '|' + p] = mkMessages(a, p, sizes[p], a.id.charCodeAt(1) * 100 + p.length)
}
const A1I = state.msgs['a1|INBOX']
// wątek testowy
for (let i = 0; i < 4; i++) { const m = A1I[A1I.length - 1 - i]; m.subject = (i ? 'Re: ' : '') + 'Umowa najmu lokalu'; m.messageId = 'th' + i + '@x'; m.references = i ? ['th0@x'] : []; m.inReplyTo = i ? 'th0@x' : null }
}
init()

function folderList(aid) {
  return state.folders[aid].map(f => { const l = state.msgs[aid + '|' + f.path] || []; return { ...f, messages: l.length, unseen: l.filter(m => !m.seen).length } })
}
const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)) }
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function body(req) { const c = []; for await (const x of req) c.push(x); const s = Buffer.concat(c).toString(); try { return s ? JSON.parse(s) : {} } catch { return {} } }

function bodyOf(m) {
  const html = `<div><p>Dzień dobry,</p><p>to jest treść wiadomości „${m.subject}” od ${m.fromText}. Zażółć gęślą jaźń.</p>` +
    `<p><img alt="logo" width="40" height="20" src="https://obrazy.example/track.png"></p><p><img alt="osadzony" src="cid:logo1" width="60" height="30"></p>` +
    `<blockquote>Cytowany fragment wcześniejszej korespondencji.</blockquote><p><a href="https://example.com">Link</a></p>` +
    `<p>${'Lorem ipsum dolor sit amet. '.repeat(30)}</p></div>`
  return html
}
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

function find(aid, folder, uid) { return (state.msgs[aid + '|' + folder] || []).find(m => m.uid === uid) }
function remove(aid, folder, uids) { const k = aid + '|' + folder; state.msgs[k] = (state.msgs[k] || []).filter(m => !uids.includes(m.uid)) }
function moveTo(aid, src, uids, dest) {
  const moved = (state.msgs[aid + '|' + src] || []).filter(m => uids.includes(m.uid))
  remove(aid, src, uids)
  const k = aid + '|' + dest; state.msgs[k] = state.msgs[k] || []
  let next = Math.max(0, ...state.msgs[k].map(m => m.uid)) + 1
  const uidMap = {}
  for (const m of moved) { uidMap[m.uid] = next; state.msgs[k].push({ ...m, uid: next++ }) }
  return { moved: true, to: dest, uidMap }
}
function search(list, q) {
  let r = list
  const terms = []
  for (const tok of q.match(/(\w+:"[^"]+"|\w+:\S+|"[^"]+"|\S+)/g) || []) {
    const m = /^(\w+):(.*)$/.exec(tok)
    const v = m ? m[2].replace(/^"|"$/g, '') : tok.replace(/^"|"$/g, '')
    if (m && m[1] === 'is') { if (v === 'unread') r = r.filter(x => !x.seen); else if (v === 'flagged') r = r.filter(x => x.flagged) }
    else if (m && m[1] === 'has') r = r.filter(x => x.hasAttachments)
    else if (m && m[1] === 'from') r = r.filter(x => (x.fromText + x.from[0].address).toLowerCase().includes(v.toLowerCase()))
    else if (m && m[1] === 'subject') r = r.filter(x => x.subject.toLowerCase().includes(v.toLowerCase()))
    else if (!m) terms.push(v.toLowerCase())
  }
  for (const t of terms) r = r.filter(x => (x.subject + ' ' + x.fromText).toLowerCase().includes(t))
  return r
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  const p = url.pathname
  if (state.delay && p.startsWith('/api/')) await sleep(state.delay)
  try {
    if (p === '/health') return json(res, 200, { ok: true })
    if (p === '/__state') return json(res, 200, { outbox: state.outbox, drafts: state.drafts, log: state.log, prefs: state.prefs, sieve: state.sieve })
    if (p === '/__reset') { state.outbox = []; state.drafts = []; state.log = []; return json(res, 200, { ok: true }) }
    if (p === '/__init') { init(); return json(res, 200, { ok: true }) }
    if (p === '/__prefs' && req.method === 'POST') { state.prefs = { ...state.prefs, ...(await body(req)) }; return json(res, 200, { ok: true }) }
    if (p === '/__fail' && req.method === 'POST') { const b = await body(req); state.failNext[b.path] = b.count ?? 1; state.failCodes = { ...(state.failCodes || {}), [b.path]: b.code }; return json(res, 200, { ok: true }) }
    if (p === '/__delay' && req.method === 'POST') { const b = await body(req); state.delay = b.ms || 0; return json(res, 200, { ok: true }) }
    if (p === '/__newmail' && req.method === 'POST') {
      const b = await body(req); const l = state.msgs['a1|INBOX']; const uid = Math.max(...l.map(m => m.uid)) + 1
      for (let i = 0; i < (b.n || 1); i++) l.push({ ...l[l.length - 1], uid: uid + i, subject: 'Nowa wiadomość ' + (uid + i), seen: false, date: new Date().toISOString(), messageId: 'n' + uid + i })
      return json(res, 200, { ok: true })
    }
    if (p.startsWith('/api/')) {
      if (state.failNext[p] > 0) { state.failNext[p]--; return json(res, 502, { error: 'imap', code: (state.failCodes || {})[p], detail: 'Błąd testowy serwera' }) }
      if (p === '/api/auth/me') return json(res, 200, { user: state.user, hasPin: false })
      if (p === '/api/auth/login' || p === '/api/auth/register') return json(res, 200, { ok: true, user: state.user })
      if (p === '/api/auth/logout') return json(res, 200, { ok: true })
      if (p === '/api/auth/webauthn/credentials') return json(res, 200, { credentials: [] })
      if (p === '/api/eadmin/dostep' || p === '/api/hotmail/dostep') return json(res, 200, { dostep: false })
      if (p === '/api/mail/prefs') {
        if (req.method === 'PUT') { state.prefs = await body(req); state.log.push('PUT prefs'); return json(res, 200, { ok: true }) }
        return json(res, 200, state.prefs)
      }
      if (p === '/api/mail/accounts') return json(res, 200, { accounts: state.accounts })
      if (p === '/api/mail/scheduled') return json(res, 200, { scheduled: [] })
      const m = /^\/api\/mail\/([^/]+)\/(.+)$/.exec(p)
      if (m) {
        const aid = m[1], op = m[2]
        if (!state.folders[aid]) return json(res, 404, { error: 'account_not_found' })
        const q = url.searchParams
        if (op === 'folders' && req.method === 'GET') return json(res, 200, { folders: folderList(aid) })
        if (op === 'messages') {
          const folder = q.get('folder') || 'INBOX'
          const limit = Math.min(Math.max(+q.get('limit') || 50, 1), 200), offset = Math.max(+q.get('offset') || 0, 0)
          let all = (state.msgs[aid + '|' + folder] || []).slice().sort((a, b) => b.uid - a.uid)
          if (q.get('search')) all = search(all, q.get('search'))
          state.log.push(`messages ${aid} ${folder} limit=${q.get('limit')} offset=${offset}`)
          return json(res, 200, { total: all.length, offset, limit, messages: all.slice(offset, offset + limit) })
        }
        if (op === 'search') {
          const all = []
          for (const f of state.folders[aid]) for (const x of search(state.msgs[aid + '|' + f.path] || [], q.get('q') || '')) all.push({ ...x, folder: f.path })
          return json(res, 200, { total: all.length, messages: all.slice(0, +q.get('limit') || 100) })
        }
        if (op === 'threads') {
          const folder = q.get('folder') || 'INBOX'
          const limit = Math.min(+q.get('limit') || 50, 200), offset = +q.get('offset') || 0
          const all = (state.msgs[aid + '|' + folder] || []).slice().sort((a, b) => b.uid - a.uid)
          const groups = new Map()
          for (const x of all) { const k = x.subject.replace(/^(re:\s*)+/i, '').toLowerCase(); (groups.get(k) || groups.set(k, []).get(k)).push(x) }
          const threads = [...groups.entries()].map(([k, ms]) => ({ id: 't:' + k, subject: ms[0].subject, date: ms[0].date, count: ms.length, unseen: ms.filter(x => !x.seen).length, flagged: ms.some(x => x.flagged), hasAttachments: ms.some(x => x.hasAttachments), messages: ms }))
            .sort((a, b) => b.date.localeCompare(a.date))
          return json(res, 200, { totalThreads: threads.length, totalMessages: all.length, threads: threads.slice(offset, offset + limit) })
        }
        if (op === 'message') {
          const folder = q.get('folder') || 'INBOX', uid = +q.get('uid')
          const x = find(aid, folder, uid); if (!x) return json(res, 502, { error: 'imap', detail: 'not_found' })
          if (q.get('markSeen') !== '0') x.seen = true
          return json(res, 200, { uid, subject: x.subject, from: x.from, to: x.to, cc: [{ name: 'Kopia', address: 'kopia@firma.pl' }], date: x.date, messageId: x.messageId, inReplyTo: x.inReplyTo, references: x.references,
            html: bodyOf(x), text: 'Treść tekstowa', flags: x.flags.concat(x.seen ? ['\\Seen'] : []),
            attachments: x.hasAttachments ? [{ index: 0, filename: 'umowa.pdf', contentType: 'application/pdf', size: 52113, cid: null, inline: false }, { index: 1, filename: 'logo.png', contentType: 'image/png', size: 70, cid: 'logo1', inline: true }, { index: 2, filename: 'dane.xlsx', contentType: 'application/octet-stream', size: 9000, cid: null, inline: false }] : [{ index: 0, filename: 'logo.png', contentType: 'image/png', size: 70, cid: 'logo1', inline: true }] })
        }
        if (op === 'attachment') {
          const idx = +q.get('index')
          const mm = find(aid, q.get('folder') || 'INBOX', +q.get('uid'))
          const isLogo = mm && mm.hasAttachments ? idx === 1 : idx === 0
          if (isLogo) { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(PNG) }
          res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename*=UTF-8\'\'umowa.pdf' }); return res.end('%PDF-1.1\n%%EOF')
        }
        if (req.method === 'POST') {
          const b = await body(req)
          if (op === 'flag') { const x = find(aid, b.folder, b.uid); if (x) { if (b.flag === '\\Seen') x.seen = b.value; else if (b.flag === '\\Flagged') x.flagged = b.value; else x.flags = b.value ? [...new Set([...x.flags, b.flag])] : x.flags.filter(f => f !== b.flag) } return json(res, 200, { ok: true }) }
          if (op === 'move') return json(res, 200, moveTo(aid, b.folder, [b.uid], b.dest))
          if (op === 'delete') return json(res, 200, moveTo(aid, b.folder, [b.uid], 'Trash'))
          if (op === 'bulk/flag') { for (const u of b.uids) { const x = find(aid, b.folder, u); if (x) { if (b.flag === '\\Seen') x.seen = b.value; if (b.flag === '\\Flagged') x.flagged = b.value } } return json(res, 200, { ok: true }) }
          if (op === 'bulk/move') return json(res, 200, moveTo(aid, b.folder, b.uids, b.dest))
          if (op === 'bulk/delete') return json(res, 200, moveTo(aid, b.folder, b.uids, 'Trash'))
          if (op === 'send') {
            if (!Array.isArray(b.to) || !b.to.length || b.to.some(x => !/^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(x))) return json(res, 400, { error: 'invalid', detail: { fieldErrors: { to: ['Invalid email'] } } })
            state.outbox.push({ aid, ...b }); return json(res, 200, { messageId: 'sent1', accepted: b.to, rejected: [] })
          }
          if (op === 'draft') { state.drafts.push({ aid, ...b }); return json(res, 200, { ok: true, uid: 500 + state.drafts.length, folder: 'Drafts' }) }
          if (op === 'schedule') { state.log.push('schedule'); return json(res, 200, { ok: true, id: 's1', sendAt: b.sendAt }) }
          if (op === 'folder/seen-all') { for (const x of state.msgs[aid + '|' + b.folder] || []) x.seen = true; return json(res, 200, { ok: true }) }
          if (op === 'folder/empty') { state.msgs[aid + '|' + b.folder] = []; return json(res, 200, { ok: true }) }
          if (op === 'folders') { state.folders[aid].push({ path: b.path, name: b.path, delimiter: '/', specialUse: null, subscribed: true, messages: 0, unseen: 0 }); state.msgs[aid + '|' + b.path] = []; return json(res, 200, { ok: true }) }
        }
        if (op === 'contacts') return json(res, 200, { contacts: [{ uid: 'c1', href: 'c1', etag: null, fn: 'Anna Kowalska', emails: ['anna.kowalska@firma.pl'], tels: [], org: '', note: '' }, { uid: 'c2', href: 'c2', etag: null, fn: 'Adam Nowicki', emails: ['adam@nowicki.pl'], tels: [], org: '', note: '' }] })
        if (op === 'calendar') return json(res, 200, { events: [] })
        if (op === 'filters') { if (req.method === 'PUT') { const b = await body(req); for (const k of ['vacation', 'forward']) if (k in b) state.sieve[k] = b[k]; state.sieve.enabled = b.enabled; state.sieve.rules = b.rules || []; state.log.push('PUT filters') } return json(res, 200, state.sieve) }
      }
      return json(res, 404, { error: 'not_found', path: p })
    }
    // statyka
    let f = path.join(DIST, p === '/' ? 'index.html' : p)
    if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html')
    const ext = path.extname(f)
    res.writeHead(200, { 'Content-Type': mime[ext] || 'application/octet-stream', 'Cache-Control': 'no-store' })
    fs.createReadStream(f).pipe(res)
  } catch (e) { json(res, 500, { error: String(e) }) }
})
server.listen(PORT, '127.0.0.1', () => console.log('mock listening', PORT))
