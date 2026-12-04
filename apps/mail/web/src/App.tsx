// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import { useEffect, useState, useCallback } from 'react'
import { api } from './api'
import type { User } from './types'
import LoginView from './LoginView'
import MailApp from './mail/MailApp'

export default function App() {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)
  const refresh = useCallback(async () => {
    try { const r = await api.me(); setUser(r.user) } catch { setUser(null) } finally { setLoading(false) }
  }, [])
  useEffect(() => { refresh() }, [refresh])
  useEffect(() => { const h = () => setUser(null); window.addEventListener('dm-unauthorized', h); return () => window.removeEventListener('dm-unauthorized', h) }, [])

  if (loading) return <div style={{ height: '100%', display: 'grid', placeItems: 'center', color: 'var(--text-4)' }}><span className="spin" /></div>
  if (!user) return <LoginView onAuthed={setUser} />
  return <MailApp user={user} onLogout={() => setUser(null)} />
}
