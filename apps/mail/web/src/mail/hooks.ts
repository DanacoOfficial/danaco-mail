import { useEffect, useRef, useState } from 'react'

export function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const h = () => setOn(mq.matches)
    h(); mq.addEventListener('change', h)
    return () => mq.removeEventListener('change', h)
  }, [query])
  return on
}

// Warstwy (czytanie, szuflada, edytor, ustawienia) dokładają wpis historii; „wstecz” zamyka najwyższą.
const stack: string[] = []
const closers = new Map<string, () => void>()
let ignorePops = 0
let listening = false
function onPop() {
  if (ignorePops > 0) { ignorePops--; return }
  const top = stack.pop()
  if (top) { const c = closers.get(top); closers.delete(top); c?.() }
}

// Cofnięcie wpisu jest asynchroniczne, dodanie — natychmiastowe: bez odroczenia zamknięcie jednej warstwy
// w chwili otwarcia drugiej zdejmowało nowy wpis i kolejne „wstecz” wychodziło z aplikacji.
let pendingBack = 0
let backTimer: ReturnType<typeof setTimeout> | undefined
function flushBack() {
  const n = pendingBack; pendingBack = 0
  if (n > 0) { ignorePops++; history.go(-n) }
}
export function useBackLayer(id: string, open: boolean, close: () => void, enabled = true) {
  const closeRef = useRef(close); closeRef.current = close
  useEffect(() => {
    if (!enabled || !open) return
    if (!listening) { window.addEventListener('popstate', onPop); listening = true }
    if (pendingBack > 0) { pendingBack--; history.replaceState({ dmLayer: id }, '') }
    else history.pushState({ dmLayer: id }, '')
    stack.push(id); closers.set(id, () => closeRef.current())
    return () => {
      const i = stack.lastIndexOf(id)
      if (i >= 0) { stack.splice(i, 1); closers.delete(id); pendingBack++; clearTimeout(backTimer); backTimer = setTimeout(flushBack, 0) }
    }
  }, [id, open, enabled])
}

export function useOnFocusBack(fn: () => void, minMs = 60000) {
  const ref = useRef(fn); ref.current = fn
  useEffect(() => {
    let last = Date.now()
    const h = () => { if (document.visibilityState === 'visible' && Date.now() - last > minMs) { last = Date.now(); ref.current() } }
    document.addEventListener('visibilitychange', h); window.addEventListener('online', h); window.addEventListener('focus', h)
    return () => { document.removeEventListener('visibilitychange', h); window.removeEventListener('online', h); window.removeEventListener('focus', h) }
  }, [minMs])
}
