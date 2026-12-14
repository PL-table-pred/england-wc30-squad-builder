import { useRef } from 'react'

/** Touch browsers can suppress the click following a completed drag gesture. */
export function HistoryButton({ label, disabled, action }: {
  label: 'Undo' | 'Redo'; disabled: boolean; action: () => void
}) {
  const start = useRef<{ id: number; x: number; y: number } | null>(null)
  const suppressClickUntil = useRef(0)
  return <button type="button" disabled={disabled} title={`${label} (${label === 'Undo' ? 'Ctrl+Z' : 'Ctrl+Y'})`}
    className="touch-manipulation rounded-lg bg-slate-100 px-3 py-2 text-sm font-semibold text-england-navy transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40"
    onPointerDown={event => {
      if (event.pointerType === 'touch' && event.isPrimary) start.current = { id:event.pointerId,x:event.clientX,y:event.clientY }
    }}
    onPointerCancel={() => { start.current = null }}
    onPointerUp={event => {
      const down = start.current
      start.current = null
      if (!down || down.id !== event.pointerId || Math.hypot(event.clientX-down.x,event.clientY-down.y)>8) return
      suppressClickUntil.current = performance.now()+800
      event.preventDefault()
      action()
    }}
    onClick={event => {
      // Keyboard activation (detail=0) remains available immediately.
      if (event.detail !== 0 && performance.now()<suppressClickUntil.current) return
      action()
    }}>{label}</button>
}
