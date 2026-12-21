import { useEffect, useRef, useState } from 'react'
import { FORMATION_SLOTS, getPitchRows } from '../utils/squadRules'
import { setDragSlot } from '../utils/pitchDrag'
import type { UseSquadReturn } from '../hooks/useSquad'
import { BenchDropZone } from './BenchDropZone'
import { CaptainPicker } from './CaptainPicker'
import { PlayerPickerModal } from './PlayerPickerModal'

interface FormationPitchProps {
  squad: UseSquadReturn
}

export function FormationPitch({ squad }: FormationPitchProps) {
  const [activeSlot, setActiveSlot] = useState<string | null>(null)
  const [draggingSlot, setDraggingSlot] = useState<string | null>(null)
  const touch = useRef<{ id: number; x: number; y: number } | null>(null)
  const bench = useRef<HTMLDivElement>(null)
  const [overBench, setOverBench] = useState(false)
  const didDrag = useRef(false)
  const slots = FORMATION_SLOTS[squad.state.formation]
  const rows = getPitchRows(squad.state.formation)

  const finger = useRef({ x: 0, y: 0 })
  const badge = useRef<HTMLDivElement>(null)
  const moving = draggingSlot && squad.state.startingXI[draggingSlot]
  useEffect(() => {
    if (!draggingSlot || !touch.current) return
    let frame: number
    const follow = () => {
      const { x, y } = finger.current
      const inside = !!bench.current?.contains(document.elementFromPoint(x, y))
      setOverBench(inside)
      if (badge.current) {
        const left = Math.max(8, Math.min(x - 90, window.innerWidth - 188))
        badge.current.style.transform = `translate(${left}px, ${Math.max(4, y - 64)}px)`
      }
      if (!inside) {
        const edge = 72
        const speed = Math.max(0, y + edge - window.innerHeight) - Math.max(0, edge - y)
        if (speed) window.scrollBy({ top: Math.sign(speed) * Math.ceil(Math.abs(speed) / 5), behavior: 'instant' })
      }
      frame = requestAnimationFrame(follow)
    }
    frame = requestAnimationFrame(follow)
    return () => cancelAnimationFrame(frame)
  }, [draggingSlot])

  const activeSlotData = activeSlot ? slots.find((s) => s.id === activeSlot) : null
  const currentPlayerId = activeSlot ? squad.state.startingXI[activeSlot] : null

  const handleSelect = (playerId: string) => {
    if (!activeSlot) return
    squad.pickPlayerForSlot(activeSlot, playerId)
    setActiveSlot(null)
  }

  const handleClear = () => {
    if (!activeSlot) return
    squad.assignToSlot(activeSlot, null)
    setActiveSlot(null)
  }

  const handleSlotClick = (slotId: string) => {
    if (didDrag.current) {
      didDrag.current = false
      return
    }
    setActiveSlot(slotId)
  }

  return (
    <>
      {moving && touch.current && (
        <div ref={badge} aria-hidden="true" className="pointer-events-none fixed left-0 top-0 z-50 w-[180px] truncate rounded-lg bg-england-navy p-3 text-center text-sm font-bold text-white shadow-lg">
          {overBench ? 'Release to bench' : squad.resolvePlayer(moving)?.name}
        </div>
      )}
      <p className="sr-only" role="status">
        {squad.starterPlayers.length} starters, {squad.benchPlayers.length} substitutes
      </p>
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 p-4">
          <h2 className="text-lg font-bold text-england-navy">Starting XI</h2>
          <p className="mt-1 text-sm text-slate-500">
            Select a position to pick a player. Drag a starter to the bench or select “Move to bench”.
          </p>
        </div>

        <div className="p-4">
          <div className="relative mx-auto max-w-lg overflow-hidden rounded-xl bg-pitch shadow-inner">
            <div className="absolute inset-0 opacity-20">
              <div className="absolute left-1/2 top-1/2 h-24 w-24 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white" />
              <div className="absolute left-0 right-0 top-1/2 h-0.5 -translate-y-1/2 bg-white/60" />
              <div className="absolute bottom-0 left-1/2 h-16 w-40 -translate-x-1/2 border-2 border-b-0 border-white/60" />
              <div className="absolute top-0 left-1/2 h-16 w-40 -translate-x-1/2 border-2 border-t-0 border-white/60" />
            </div>

            <div className="relative space-y-3 p-4 py-6">
              {rows.map((row, rowIndex) => (
                <div key={rowIndex} className="flex justify-center gap-2">
                  {row.map((slotId) => {
                    const slot = slots.find((s) => s.id === slotId)!
                    const playerId = squad.state.startingXI[slotId]
                    const player = playerId ? squad.resolvePlayer(playerId) : null
                    const isCaptain = Boolean(player && playerId === squad.state.captainId)
                    const isDragging = draggingSlot === slotId

                    return (
                      <div
                        key={slotId}
                        role="button"
                        aria-haspopup="dialog"
                        aria-label={`${slot.label}, ${player?.name ?? 'Pick a player'}${player && isCaptain ? ', captain' : ''}`}
                        tabIndex={0}
                        onClick={() => handleSlotClick(slotId)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            handleSlotClick(slotId)
                          }
                        }}
                        onPointerDown={(e) => {
                          if (!player || e.pointerType !== 'touch' || !e.isPrimary) return
                          didDrag.current = false
                          touch.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
                          e.currentTarget.setPointerCapture(e.pointerId)
                        }}
                        onPointerMove={(e) => {
                          const start = touch.current
                          if (!start || start.id !== e.pointerId) return
                          if (!didDrag.current && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 8) return
                          didDrag.current = true
                          finger.current = { x: e.clientX, y: e.clientY }
                          setDraggingSlot(slotId)
                        }}
                        onPointerUp={(e) => {
                          if (touch.current?.id !== e.pointerId) return
                          if (didDrag.current && bench.current?.contains(document.elementFromPoint(e.clientX, e.clientY))) {
                            squad.assignToSlot(slotId, null)
                          }
                          // End auto-scroll immediately; lostpointercapture can arrive later.
                          touch.current = null
                          setDraggingSlot(null)
                          setOverBench(false)
                          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                            e.currentTarget.releasePointerCapture(e.pointerId)
                          }
                          setTimeout(() => { didDrag.current = false }, 0)
                        }}
                        onPointerCancel={() => {
                          touch.current = null
                          setDraggingSlot(null)
                          setOverBench(false)
                          didDrag.current = false
                        }}
                        onLostPointerCapture={(e) => {
                          if (touch.current?.id !== e.pointerId) return
                          touch.current = null
                          setDraggingSlot(null)
                          setOverBench(false)
                          setTimeout(() => { didDrag.current = false }, 0)
                        }}
                        draggable={!!player}
                        onDragStart={(e) => {
                          if (touch.current) {
                            e.preventDefault()
                            return
                          }
                          if (!player) return
                          didDrag.current = true
                          setDraggingSlot(slotId)
                          setDragSlot(e, slotId)
                        }}
                        onDragEnd={() => {
                          setDraggingSlot(null)
                          setTimeout(() => {
                            didDrag.current = false
                          }, 0)
                        }}
                        className={[
                          'flex min-w-0 w-20 cursor-pointer flex-col items-center rounded-lg border-2 px-1 py-2 text-center transition-all',
                          isDragging
                            ? 'border-white/60 bg-white/60 opacity-50'
                            : 'border-white/30 bg-white/90 hover:border-white hover:bg-white hover:shadow-md',
                          player ? 'touch-none select-none cursor-grab active:cursor-grabbing' : '',
                        ].join(' ')}
                      >
                        <span className="text-[10px] font-bold uppercase text-pitch">{slot.label}</span>
                        {player ? (
                          <>
                            <span className="mt-0.5 max-w-full break-all line-clamp-2 text-[11px] font-semibold leading-tight text-england-navy">
                              {player.name.split(' ').pop()}
                            </span>
                            {isCaptain && (
                              <span className="mt-0.5 rounded bg-england-navy px-1 text-[8px] font-bold text-white">
                                C
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="mt-1 text-[10px] text-slate-600">Pick</span>
                        )}
                      </div>
                    )
                  })}
                </div>
              ))}
            </div>
          </div>

          {squad.selectedPlayers.length > 0 && (
            <div className="mt-4 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2.5">
              <CaptainPicker squad={squad} />
            </div>
          )}

          <div ref={bench} className={overBench ? 'mt-4 rounded-lg ring-2 ring-england-red' : 'mt-4'}>
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-400">
              Bench ({squad.benchPlayers.length})
            </h3>
            <BenchDropZone squad={squad} className="min-h-[3rem] p-3">
              {squad.benchPlayers.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {squad.benchPlayers.map((player) => (
                    <span
                      key={player.id}
                      className="rounded-full bg-white px-3 py-1 text-xs font-medium text-england-navy ring-1 ring-slate-200"
                    >
                      {player.name}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-center text-xs text-slate-400">
                  Drag a starter here to bench them
                </p>
              )}
            </BenchDropZone>
          </div>
        </div>
      </div>

      <PlayerPickerModal
        open={activeSlot !== null}
        onClose={() => setActiveSlot(null)}
        onSelect={handleSelect}
        squad={squad}
        slotLabel={activeSlotData?.label}
        slotSubPositions={activeSlotData?.subPositions}
        currentPlayerId={currentPlayerId}
        onClear={currentPlayerId ? handleClear : undefined}
      />
    </>
  )
}
