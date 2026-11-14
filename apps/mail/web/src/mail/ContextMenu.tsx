import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Ic } from './icons'

export type CtxItem = { label: string; icon: string; danger?: boolean; dot?: string; sep?: boolean; disabled?: boolean; on: () => void }
export type Ctx = { x: number; y: number; items: CtxItem[] } | null

/// Menu kontekstowe: mieści się w oknie, zamyka się klawiszem Esc, przewijaniem i zmianą
/// rozmiaru okna, obsługuje strzałki. Na telefonie wysuwa się od dołu jako arkusz.
export function ContextMenu({ ctx, onClose, sheet }: { ctx: Ctx; onClose: () => void; sheet: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => {
    if (!ctx || sheet) { setPos(null); return }
    const el = ref.current; if (!el) return
    const w = el.offsetWidth, h = el.offsetHeight, M = 8
    setPos({ left: Math.max(M, Math.min(ctx.x, window.innerWidth - w - M)), top: Math.max(M, Math.min(ctx.y, window.innerHeight - h - M)) })
  }, [ctx, sheet])
  // Fokus na pierwszej pozycji dopiero, gdy menu jest już widoczne (przed ustaleniem położenia ma visibility:hidden).
  useEffect(() => {
    if (!ctx || (!sheet && !pos)) return
    ref.current?.querySelector<HTMLElement>('button:not(:disabled)')?.focus()
  }, [ctx, pos, sheet])
  useEffect(() => {
    if (!ctx) return
    const close = () => onClose()
    const onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); onClose() } }
    document.addEventListener('keydown', onEsc)
    const onScroll = (e: Event) => { if (e.target instanceof Node && ref.current?.contains(e.target)) return; onClose() }
    if (!sheet) window.addEventListener('resize', close)
    window.addEventListener('blur', close)
    document.addEventListener('scroll', onScroll, true)
    return () => { document.removeEventListener('keydown', onEsc); window.removeEventListener('resize', close); window.removeEventListener('blur', close); document.removeEventListener('scroll', onScroll, true) }
  }, [ctx, onClose, sheet])
  if (!ctx) return null
  const key = (e: React.KeyboardEvent) => {
    const btns = [...(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled)') || [])]
    const i = btns.indexOf(document.activeElement as HTMLElement)
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() }
    else if (e.key === 'ArrowDown') { e.preventDefault(); btns[(i + 1) % btns.length]?.focus() }
    else if (e.key === 'ArrowUp') { e.preventDefault(); btns[(i - 1 + btns.length) % btns.length]?.focus() }
    else if (e.key === 'Home') { e.preventDefault(); btns[0]?.focus() }
    else if (e.key === 'End') { e.preventDefault(); btns[btns.length - 1]?.focus() }
    else if (e.key === 'Tab') { e.preventDefault(); onClose() }
  }
  return <>
    <div className={'dm-ctxback' + (sheet ? ' sheet' : '')} onClick={onClose} onContextMenu={e => { e.preventDefault(); onClose() }} />
    <div ref={ref} role="menu" className={'dm-ctx' + (sheet ? ' sheet' : '')} onKeyDown={key} onClick={e => e.stopPropagation()}
      style={sheet ? undefined : { left: pos?.left ?? ctx.x, top: pos?.top ?? ctx.y, visibility: pos ? 'visible' : 'hidden' }}>
      {ctx.items.map((it, i) => it.sep
        ? <hr key={i} />
        : <button key={i} role="menuitem" disabled={it.disabled} className={it.danger ? 'danger' : ''} onClick={() => { onClose(); it.on() }}>
          {it.dot ? <span className="ctxdot" style={{ background: it.dot }} /> : <Ic id={it.icon} cls="sm" />} {it.label}
        </button>)}
    </div>
  </>
}
