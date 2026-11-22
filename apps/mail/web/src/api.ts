// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
export interface ApiError extends Error { status?: number; body?: any }
async function req(path: string, opts: RequestInit = {}): Promise<any> {
  const r = await fetch(path, { credentials: 'same-origin', ...opts })
  const ct = r.headers.get('content-type') || ''
  const body = ct.includes('application/json') ? await r.json() : await r.text()
  if (!r.ok) {
    // Wygasła sesja: aplikacja wraca do logowania zamiast sypać błędami przy każdej czynności.
    if (r.status === 401 && !path.startsWith('/api/auth/')) window.dispatchEvent(new Event('dm-unauthorized'))
    const err: ApiError = Object.assign(new Error((body && body.error) || r.statusText), { status: r.status, body })
    throw err
  }
  return body
}
const JH = { 'Content-Type': 'application/json' }
const post = (p: string, d?: any) => req(p, { method: 'POST', headers: JH, body: JSON.stringify(d ?? {}) })

export const api = {
  // --- auth ---
  me: () => req('/api/auth/me'),
  register: (d: { email: string; password: string; displayName?: string }) => post('/api/auth/register', d),
  login: (d: { email: string; password: string }) => post('/api/auth/login', d),
  pinLogin: (d: { email: string; pin: string }) => post('/api/auth/pin-login', d),
  setPin: (pin: string) => post('/api/auth/pin', { pin }),
  removePin: () => req('/api/auth/pin', { method: 'DELETE' }),
  logout: () => post('/api/auth/logout'),
  // --- webauthn ---
  waRegOptions: () => post('/api/auth/webauthn/register/options'),
  waRegVerify: (credential: any, deviceName?: string) => post('/api/auth/webauthn/register/verify', { credential, deviceName }),
  waCredentials: () => req('/api/auth/webauthn/credentials'),
  waLoginOptions: () => post('/api/auth/webauthn/login/options'),
  waLoginVerify: (credential: any) => post('/api/auth/webauthn/login/verify', { credential }),
  // --- mail accounts ---
  accounts: () => req('/api/mail/accounts'),
  preset: (email: string) => req('/api/mail/preset?email=' + encodeURIComponent(email)),
  presets: () => req('/api/mail/presets'),
  testAccountCfg: (d: any) => post('/api/mail/accounts-test', d),
  addAccount: (d: any) => post('/api/mail/accounts', d),
  updateAccount: (id: string, d: any) => req('/api/mail/accounts/' + id, { method: 'PUT', headers: JH, body: JSON.stringify(d) }),
  deleteAccount: (id: string) => req('/api/mail/accounts/' + id, { method: 'DELETE' }),
  testAccount: (id: string) => post(`/api/mail/accounts/${id}/test`),
  // --- mail data ---
  folders: (id: string) => req(`/api/mail/${id}/folders`),
  messages: (id: string, folder: string, limit = 50, offset = 0, search?: string) =>
    req(`/api/mail/${id}/messages?folder=${encodeURIComponent(folder)}&limit=${limit}&offset=${offset}` + (search ? `&search=${encodeURIComponent(search)}` : '')),
  // Wątki/konwersacje — grupowanie po Message-ID / References po stronie serwera
  threads: (id: string, folder: string, limit = 50, offset = 0, scan = 500) =>
    req(`/api/mail/${id}/threads?folder=${encodeURIComponent(folder)}&limit=${limit}&offset=${offset}&scan=${scan}`),
  // Wyszukiwanie pełnotekstowe po wszystkich folderach konta (operatory parsuje backend)
  searchAll: (id: string, q: string, limit = 100) =>
    req(`/api/mail/${id}/search?q=${encodeURIComponent(q)}&limit=${limit}`),
  message: (id: string, folder: string, uid: number, markSeen = true) =>
    req(`/api/mail/${id}/message?folder=${encodeURIComponent(folder)}&uid=${uid}&markSeen=${markSeen ? 1 : 0}`),
  flag: (id: string, d: { folder: string; uid: number; flag: string; value: boolean }) => post(`/api/mail/${id}/flag`, d),
  move: (id: string, d: { folder: string; uid: number; dest: string }) => post(`/api/mail/${id}/move`, d),
  del: (id: string, d: { folder: string; uid: number }) => post(`/api/mail/${id}/delete`, d),
  send: (id: string, d: any) => post(`/api/mail/${id}/send`, d),
  saveDraft: (id: string, d: any) => post(`/api/mail/${id}/draft`, d),
  scheduleSend: (id: string, d: any) => post(`/api/mail/${id}/schedule`, d),
  listScheduled: () => req('/api/mail/scheduled'),
  cancelScheduled: (id: string) => req('/api/mail/scheduled/' + id, { method: 'DELETE' }),
  // --- folders ---
  createFolder: (id: string, path: string) => post(`/api/mail/${id}/folders`, { path }),
  renameFolder: (id: string, path: string, newPath: string) => req(`/api/mail/${id}/folders`, { method: 'PUT', headers: JH, body: JSON.stringify({ path, newPath }) }),
  deleteFolder: (id: string, path: string) => req(`/api/mail/${id}/folders`, { method: 'DELETE', headers: JH, body: JSON.stringify({ path }) }),
  emptyFolder: (id: string, folder: string) => post(`/api/mail/${id}/folder/empty`, { folder }),
  markFolderSeen: (id: string, folder: string) => post(`/api/mail/${id}/folder/seen-all`, { folder }),
  // --- bulk ---
  bulkFlag: (id: string, d: { folder: string; uids: number[]; flag: string; value: boolean }) => post(`/api/mail/${id}/bulk/flag`, d),
  bulkMove: (id: string, d: { folder: string; uids: number[]; dest: string }) => post(`/api/mail/${id}/bulk/move`, d),
  bulkDelete: (id: string, d: { folder: string; uids: number[] }) => post(`/api/mail/${id}/bulk/delete`, d),
  prefs: () => req('/api/mail/prefs'),
  savePrefs: (d: any) => req('/api/mail/prefs', { method: 'PUT', headers: JH, body: JSON.stringify(d) }),
  /// Zapis przy zamykaniu lub odświeżaniu karty: `keepalive` pozwala żądaniu dokończyć się po zniknięciu strony.
  savePrefsOnExit: (d: any) => { try { void fetch('/api/mail/prefs', { method: 'PUT', headers: JH, body: JSON.stringify(d), keepalive: true, credentials: 'same-origin' }).catch(() => {}) } catch { /* za duże dla keepalive — zapis przepadnie */ } },
  // --- filtry Sieve (serwerowe, ManageSieve) ---
  getFilters: (id: string) => req(`/api/mail/${id}/filters`),
  saveFilters: (id: string, d: { enabled: boolean; rules: any[] }) => req(`/api/mail/${id}/filters`, { method: 'PUT', headers: JH, body: JSON.stringify(d) }),
  // --- kalendarz i kontakty (CalDAV/CardDAV przez Stalwart, Fala D / M3) ---
  calendar: (id: string, from: string, to: string) => req(`/api/mail/${id}/calendar?from=${from}&to=${to}`),
  addEvent: (id: string, d: any) => post(`/api/mail/${id}/calendar`, d),
  updateEvent: (id: string, d: any) => req(`/api/mail/${id}/calendar`, { method: 'PUT', headers: JH, body: JSON.stringify(d) }),
  deleteEvent: (id: string, href: string) => req(`/api/mail/${id}/calendar?href=${encodeURIComponent(href)}`, { method: 'DELETE' }),
  contacts: (id: string) => req(`/api/mail/${id}/contacts`),
  addContact: (id: string, d: any) => post(`/api/mail/${id}/contacts`, d),
  updateContact: (id: string, d: any) => req(`/api/mail/${id}/contacts`, { method: 'PUT', headers: JH, body: JSON.stringify(d) }),
  deleteContact: (id: string, href: string) => req(`/api/mail/${id}/contacts?href=${encodeURIComponent(href)}`, { method: 'DELETE' }),
  attachmentUrl: (id: string, folder: string, uid: number, index: number, inline?: boolean) =>
    `/api/mail/${id}/attachment?folder=${encodeURIComponent(folder)}&uid=${uid}&index=${index}${inline ? '&inline=1' : ''}`,
  // --- e-Administrator (panel operatorski; proxy do rdzenia danaco-eadmin-core) ---
  // Strumień odpowiedzi idzie osobno przez EventSource: GET /api/eadmin/strumien (SSE).
  eadminDostep: () => req('/api/eadmin/dostep'),
  hotmailDostep: () => req('/api/hotmail/dostep'),
  eadminStan: () => req('/api/eadmin/stan'),
  eadminPolecenie: (tekst: string, katalog?: string) => post('/api/eadmin/polecenie', katalog ? { tekst, katalog } : { tekst }),
  eadminStop: () => post('/api/eadmin/stop'),
  // Środowisko e-Administratora (tylko odczyt, za bramką operatora):
  eadminSystemy: () => req('/api/eadmin/systemy'),                 // usługi danaco-* (systemctl, odczyt)
  eadminHarmonogram: () => req('/api/eadmin/harmonogram'),         // autonomia F6 (przelotka harmonogram_lista)
  eadminHistoria: () => req('/api/eadmin/historia'),               // ostatnie biegi rdzenia
  eadminPamiec: () => req('/api/eadmin/pamiec'),                   // lista notatek pamiec-eadmin
  eadminPamiecCzytaj: (nazwa: string) => req('/api/eadmin/pamiec/czytaj?nazwa=' + encodeURIComponent(nazwa)),
  eadminSkille: () => req('/api/eadmin/skille'),                   // biblioteka kompetencji (F5)
}
