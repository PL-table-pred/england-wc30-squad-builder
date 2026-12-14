import { recoverDraft } from '../utils/recoverDraft'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Formation, Player, Position, SquadState, SubPosition } from '../types/player'
import {
  createCustomPlayer,
  isCustomPlayerId,
  playersFromSquadState,
  resolveSquadPlayer,
} from '../lib/customPlayers'
import { PLAYERS_BY_ID } from '../data/players'
import {
  autoAssignStartingXI,
  canAddPlayer,
  createEmptyStartingXI,
  FORMATION_SLOTS,
  fitsKeeperRole,
  isFormation,
  STORAGE_KEY,
  validateSquad,
} from '../utils/squadRules'
import { decodeSquadFromUrl } from '../utils/shareSquad'

const MAX_HISTORY = 50

interface UndoState {
  past: SquadState[]
  present: SquadState
  future: SquadState[]
}

function emptySquad(): SquadState {
  return {
    selectedIds: [],
    startingXI: createEmptyStartingXI('4-3-3'),
    formation: '4-3-3',
    captainId: null,
    customPlayers: {},
  }
}

function isKnownPlayerId(id: string, customPlayers: Record<string, Player>): boolean {
  return Boolean(PLAYERS_BY_ID[id] || customPlayers[id])
}

function normalizeState(raw: Partial<SquadState> & Pick<SquadState, 'selectedIds'>): SquadState {
  const customPlayers = { ...(raw.customPlayers ?? {}) }
  const validIds = raw.selectedIds.filter((id) => isKnownPlayerId(id, customPlayers))
  const formation = raw.formation && isFormation(raw.formation) ? raw.formation : '4-3-3'
  const slots = FORMATION_SLOTS[formation]
  const startingXI = createEmptyStartingXI(formation)
  for (const slot of slots) {
    const playerId = raw.startingXI?.[slot.id]
    const player = playerId && resolveSquadPlayer(playerId, customPlayers)
    if (playerId && player && validIds.includes(playerId) && fitsKeeperRole(slot.id, player)) {
      startingXI[slot.id] = playerId
    }
  }
  const prunedCustom: Record<string, Player> = {}
  for (const id of validIds) {
    if (isCustomPlayerId(id) && customPlayers[id]) {
      prunedCustom[id] = customPlayers[id]
    }
  }
  return {
    selectedIds: validIds,
    startingXI,
    formation,
    captainId: raw.captainId && validIds.includes(raw.captainId) ? raw.captainId : null,
    customPlayers: prunedCustom,
  }
}

function readDraft() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored) {
      return { ...recoverDraft(JSON.parse(stored)), failed: false }
    }
  } catch {
    return { state: emptySquad(), repaired: false, failed: true }
  }
  return { state: emptySquad(), repaired: false, failed: false }
}

export function readSavedSquad(): SquadState {
  return readDraft().state
}

export interface UseSquadOptions {
  /** When false, do not read/write localStorage (admin bot editor). */
  persist?: boolean
  /** Initial squad for the admin editor. */
  initialState?: SquadState | null
  /** The home route remounts the editor when this changes, isolating undo history. */
  shareParam?: string | null
}

export function useSquad(options?: UseSquadOptions) {
  const [shared] = useState(() =>
    options?.shareParam ? decodeSquadFromUrl(options.shareParam) : null,
  )
  const isPreview = shared !== null
  const persist = options?.persist !== false && options?.shareParam == null
  const initial = shared ?? options?.initialState

  const [draft] = useState(() => persist && !initial ? readDraft() : null)
  const [storageFailed, setStorageFailed] = useState(draft?.failed ?? false)
  const [{ past, present, future }, setUndo] = useState<UndoState>(() => ({
    past: [],
    present: initial ? normalizeState(initial) : draft?.state ?? emptySquad(),
    future: [],
  }))

  const state = present

  const pushState = useCallback((updater: SquadState | ((prev: SquadState) => SquadState)) => {
    setUndo(({ past, present: current, future: _future }) => {
      const next = typeof updater === 'function' ? updater(current) : updater
      if (next === current) return { past, present: current, future: _future }
      return {
        past: [...past, current].slice(-MAX_HISTORY),
        present: next,
        future: [],
      }
    })
  }, [])

  const selectedPlayers = useMemo(() => playersFromSquadState(state), [state])

  const starterPlayers = useMemo(() => {
    const starterIds = new Set(Object.values(state.startingXI).filter(Boolean))
    return selectedPlayers.filter((player) => starterIds.has(player.id))
  }, [selectedPlayers, state.startingXI])

  const validation = useMemo(
    () => validateSquad(selectedPlayers, state.captainId, state.formation, state.startingXI),
    [selectedPlayers, state.captainId, state.formation, state.startingXI],
  )

  // Never overwrite an unreadable draft on mount. Retry storage on the next edit.
  const lastState = useRef(draft?.state)
  useEffect(() => {
    if (!persist || lastState.current === state) return
    lastState.current = state
    try {
      if (!state.selectedIds.length && state.formation === '4-3-3') {
        localStorage.removeItem(STORAGE_KEY)
      } else {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
      }
      setStorageFailed(false)
    } catch {
      setStorageFailed(true)
    }
  }, [state, persist])

  const resolvePlayer = useCallback(
    (id: string) => resolveSquadPlayer(id, state.customPlayers ?? {}),
    [state.customPlayers],
  )

  const addPlayerToSquad = useCallback(
    (player: Player, prev: SquadState): SquadState | null => {
      const currentPlayers = playersFromSquadState(prev)
      const check = canAddPlayer(player, currentPlayers)
      if (!check.allowed) return null

      const customPlayers = { ...(prev.customPlayers ?? {}) }
      if (player.isCustom) {
        customPlayers[player.id] = player
      }

      // Adding to the squad is a bench action. Only a pitch pick assigns a slot.
      return { ...prev, selectedIds: [...prev.selectedIds, player.id], customPlayers }
    },
    [],
  )

  const addPlayer = useCallback(
    (id: string) => {
      const player = resolveSquadPlayer(id, state.customPlayers ?? {})
      if (!player) return

      pushState((prev) => addPlayerToSquad(player, prev) ?? prev)
    },
    [pushState, addPlayerToSquad, state.customPlayers],
  )

  const addCustomPlayer = useCallback(
    (name: string, position: Position, subPosition: SubPosition) => {
      const player = createCustomPlayer(name, position, subPosition)
      pushState((prev) => addPlayerToSquad(player, prev) ?? prev)
      return player
    },
    [pushState, addPlayerToSquad],
  )

  const removePlayer = useCallback(
    (id: string) => {
      pushState((prev) => {
        const selectedIds = prev.selectedIds.filter((pid) => pid !== id)
        const startingXI = { ...prev.startingXI }
        for (const slotId of Object.keys(startingXI)) {
          if (startingXI[slotId] === id) startingXI[slotId] = null
        }
        const customPlayers = { ...(prev.customPlayers ?? {}) }
        if (isCustomPlayerId(id)) {
          delete customPlayers[id]
        }
        return {
          ...prev,
          selectedIds,
          startingXI,
          customPlayers,
          captainId: prev.captainId === id ? null : prev.captainId,
        }
      })
    },
    [pushState],
  )

  const setFormation = useCallback(
    (formation: Formation) => {
      pushState((prev) => {
        if (formation === prev.formation) return prev
        const starterIds = new Set(Object.values(prev.startingXI))
        const starters = playersFromSquadState(prev).filter((player) => starterIds.has(player.id))
        return {
          ...prev,
          formation,
          startingXI: autoAssignStartingXI(formation, starters, prev.startingXI),
        }
      })
    },
    [pushState],
  )

  const setCaptain = useCallback(
    (id: string | null) => {
      pushState((prev) => ({ ...prev, captainId: id }))
    },
    [pushState],
  )

  const pickPlayerForSlot = useCallback(
    (slotId: string, playerId: string) => {
      pushState((prev) => {
        const customPlayers = prev.customPlayers ?? {}
        const player = resolveSquadPlayer(playerId, customPlayers)
        if (!player || !Object.hasOwn(prev.startingXI, slotId) || !fitsKeeperRole(slotId, player)) return prev

        const updated = prev.selectedIds.includes(playerId) ? prev : addPlayerToSquad(player, prev)
        if (!updated) return prev
        const startingXI = { ...updated.startingXI, [slotId]: playerId }
        for (const key of Object.keys(startingXI)) {
          if (key !== slotId && startingXI[key] === playerId) {
            startingXI[key] = null
          }
        }
        return { ...updated, startingXI }
      })
    },
    [pushState, addPlayerToSquad],
  )

  const assignToSlot = useCallback(
    (slotId: string, playerId: string | null) => {
      pushState((prev) => {
        if (prev.startingXI[slotId] === playerId) return prev
        if (!Object.hasOwn(prev.startingXI, slotId)) return prev
        if (playerId) {
          const player = resolveSquadPlayer(playerId, prev.customPlayers)
          if (!player || !prev.selectedIds.includes(playerId) || !fitsKeeperRole(slotId, player)) return prev
        }
        const startingXI = { ...prev.startingXI, [slotId]: playerId }
        if (playerId) {
          for (const key of Object.keys(startingXI)) {
            if (key !== slotId && startingXI[key] === playerId) {
              startingXI[key] = null
            }
          }
        }
        return { ...prev, startingXI }
      })
    },
    [pushState],
  )

  const resetSquad = useCallback(() => {
    setUndo({ past: [], present: emptySquad(), future: [] })
  }, [])

  const loadState = useCallback((next: SquadState) => {
    setUndo({ past: [], present: normalizeState(next), future: [] })
  }, [])

  const undo = useCallback(() => {
    setUndo(({ past, present, future }) => {
      if (past.length === 0) return { past, present, future }
      const previous = past[past.length - 1]
      return {
        past: past.slice(0, -1),
        present: previous,
        future: [present, ...future],
      }
    })
  }, [])

  const redo = useCallback(() => {
    setUndo(({ past, present, future }) => {
      if (future.length === 0) return { past, present, future }
      const next = future[0]
      return {
        past: [...past, present],
        present: next,
        future: future.slice(1),
      }
    })
  }, [])

  const canAdd = useCallback(
    (id: string) => {
      const player = resolveSquadPlayer(id, state.customPlayers ?? {})
      if (!player) return { allowed: false, reason: 'Unknown player' }
      return canAddPlayer(player, selectedPlayers)
    },
    [state.customPlayers, selectedPlayers],
  )

  const benchPlayers = useMemo(() => {
    const inXI = new Set(Object.values(state.startingXI).filter(Boolean))
    return selectedPlayers.filter((player) => !inXI.has(player.id))
  }, [selectedPlayers, state.startingXI])

  const canUndo = past.length > 0
  const canRedo = future.length > 0

  return {
    state,
    isPreview,
    storageFailed,
    repairedDraft: draft?.repaired && state === draft.state,
    selectedPlayers,
    starterPlayers,
    benchPlayers,
    validation,
    addPlayer,
    addCustomPlayer,
    removePlayer,
    setFormation,
    setCaptain,
    pickPlayerForSlot,
    assignToSlot,
    resetSquad,
    loadState,
    undo,
    redo,
    canUndo,
    canRedo,
    canAdd,
    resolvePlayer,
    isSelected: (id: string) => state.selectedIds.includes(id),
  }
}

export type UseSquadReturn = ReturnType<typeof useSquad>
