// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import React from 'react'
import { createRoot } from 'react-dom/client'
import './tokens.css' // tokeny systemu projektowego Danaco (--dn-*) — PRZED stylami aplikacji
import App from './App'
import './styles.css'
import './mostek-tokeny.css' // warstwa zgodności: zmienne aplikacji → tokeny --dn-* (PO stylach)

// Motyw: jawny wybór użytkownika (localStorage) → data-theme na <html>;
// bez wyboru decyduje preferencja systemowa (@media prefers-color-scheme w tokens.css).
// Jednorazowe przestawienie na motyw jasny (wrzesień 2026) — wykonywane raz na
// przeglądarkę; późniejszy wybór Operatora zostaje uszanowany.
try {
  if (!localStorage.getItem('danaco-motyw-jasny-2026-09')) {
    localStorage.setItem('danaco-theme', 'light')
    localStorage.setItem('danaco-motyw-jasny-2026-09', '1')
  }
} catch { /* prywatne okno bez pamięci lokalnej */ }
const zapisanyMotyw = localStorage.getItem('danaco-theme')
if (zapisanyMotyw === 'dark' || zapisanyMotyw === 'light') document.documentElement.setAttribute('data-theme', zapisanyMotyw)

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>)
