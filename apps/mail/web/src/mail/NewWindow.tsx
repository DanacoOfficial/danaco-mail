import { useEffect, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'

export function NewWindow({ title, w = 940, h = 820, onClose, render }: {
  title: string; w?: number; h?: number; onClose: () => void; render: (win: Window) => React.ReactNode
}) {
  const closed = useRef(false)
  useEffect(() => {
    const features = `width=${w},height=${h},menubar=no,toolbar=no,location=no,status=no,resizable=yes,scrollbars=yes`
    const win = window.open('', '_blank', features)
    if (!win) { alert('Zezwól na wyskakujące okna (popup), aby pisać w osobnym oknie.'); onClose(); return }
    win.document.title = title
    // skopiuj arkusze stylów i fonty z głównego dokumentu
    document.head.querySelectorAll('style').forEach(n => win.document.head.appendChild(n.cloneNode(true)))
    document.head.querySelectorAll('link[rel="stylesheet"]').forEach(n => {
      const l = win.document.createElement('link'); l.rel = 'stylesheet'; l.href = (n as HTMLLinkElement).href; win.document.head.appendChild(l)
    })
    document.head.querySelectorAll('link[href*="fonts.g"]').forEach(n => {
      const o = n as HTMLLinkElement; const l = win.document.createElement('link'); l.rel = o.rel; l.href = o.href; if (o.crossOrigin) l.crossOrigin = o.crossOrigin; win.document.head.appendChild(l)
    })
    // sprite ikon musi trafic do nowego dokumentu, inaczej <use href="#ic-*"> nie ma czego pokazac
    const sprite = document.getElementById('dm-sprite-ikon')
    if (sprite) win.document.body.appendChild(sprite.cloneNode(true))
    const theme = (document.querySelector('.dm') as HTMLElement)?.dataset.theme || 'light'
    win.document.body.style.margin = '0'
    const rootDiv = win.document.createElement('div'); rootDiv.className = 'dm'; rootDiv.setAttribute('data-theme', theme); win.document.body.appendChild(rootDiv)
    const root: Root = createRoot(rootDiv)
    root.render(render(win))
    const finish = () => { if (!closed.current) { closed.current = true; onClose() } }
    win.addEventListener('beforeunload', finish)
    const timer = setInterval(() => { if (win.closed) { clearInterval(timer); finish() } }, 500)
    return () => { clearInterval(timer); try { root.unmount() } catch { /* */ } try { if (!win.closed) win.close() } catch { /* */ } }
  }, []) // eslint-disable-line
  return null
}
