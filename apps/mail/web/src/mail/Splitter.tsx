import { useRef } from 'react'

/// Uchwyt zmiany szerokości kolumny: mysz, rysik i dotyk (pointer events), strzałki
/// klawiatury, a podwójne kliknięcie przywraca szerokość domyślną.
export function Splitter({ on, label, onReset, value, min, max }: { on: (dx: number) => void; label: string; onReset?: () => void; value: number; min: number; max: number }) {
  const last = useRef(0)
  const dragging = useRef(false)
  return <div className="dm-split" role="separator" aria-orientation="vertical" aria-label={label} aria-valuenow={value} aria-valuemin={min} aria-valuemax={max} tabIndex={0}
    onPointerDown={e => { if (e.button !== 0) return; dragging.current = true; last.current = e.clientX; e.currentTarget.setPointerCapture(e.pointerId); document.body.style.userSelect = 'none' }}
    onPointerMove={e => { if (!dragging.current) return; on(e.clientX - last.current); last.current = e.clientX }}
    onPointerUp={e => { dragging.current = false; document.body.style.userSelect = ''; try { e.currentTarget.releasePointerCapture(e.pointerId) } catch { /* już zwolniony */ } }}
    onPointerCancel={() => { dragging.current = false; document.body.style.userSelect = '' }}
    onDoubleClick={() => onReset?.()}
    onKeyDown={e => { if (e.key === 'ArrowLeft') { e.preventDefault(); on(-16) } else if (e.key === 'ArrowRight') { e.preventDefault(); on(16) } }} />
}
