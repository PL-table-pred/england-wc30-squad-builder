import type { Formation, Player, SquadState } from '../types/player'
import { PLAYERS_BY_ID } from '../data/players.js'
import { MAX_GOALKEEPERS, MAX_SQUAD_SIZE } from '../types/player.js'
import { isCustomPlayerId, playerIdentity, playersFromSquadState, positionFromSubPosition } from '../lib/customPlayers.js'
import { createEmptyStartingXI, fitsKeeperRole, isFormation, validCatalogRole, validateSquad } from './squadRules.js'

export interface SharedCustomPlayer {
  i: string
  n: string
  p: Player['position']
  sp: Player['subPosition']
}

export interface SharedSquadPayload {
  f: Formation
  s: string[]
  xi: Record<string, string | null>
  c: string | null
  cp?: SharedCustomPlayer[]
}

export function encodeSquadToUrl(state: SquadState): string {
  const custom = state.customPlayers ?? {}
  const cp: SharedCustomPlayer[] = state.selectedIds
    .filter(isCustomPlayerId)
    .map((id) => {
      const player = custom[id]
      if (!player) return null
      return { i: id, n: player.name, p: player.position, sp: player.subPosition }
    })
    .filter((row): row is SharedCustomPlayer => row !== null)

  const payload: SharedSquadPayload = {
    f: state.formation,
    s: state.selectedIds,
    xi: state.startingXI,
    c: state.captainId,
    ...(cp.length > 0 ? { cp } : {}),
  }
  const json = JSON.stringify(payload)
  return btoa(unescape(encodeURIComponent(json)))
}

export function decodeSquadFromUrl(encoded: string): SquadState | null {
  try {
    if (!encoded || encoded.length > 8192) return null
    const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0))
    const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    const payload = JSON.parse(json) as SharedSquadPayload
    const { f, s, cp = [], xi = {}, c = null } = payload
    if (!isFormation(f) || !Array.isArray(s) || s.length > MAX_SQUAD_SIZE) return null
    const selected = new Set(s)
    if (selected.size !== s.length || s.some(id => typeof id !== 'string')) return null
    if (c !== null && !selected.has(c)) return null
    if (!Array.isArray(cp) || cp.length > s.length) return null

    const customPlayers: Record<string, Player> = {}
    for (const row of cp) {
      if (typeof row?.i !== 'string' || !/^custom:[a-zA-Z0-9_-]+$/.test(row.i) ||
          !selected.has(row.i) || Object.hasOwn(customPlayers, row.i)) return null
      if (typeof row.n !== 'string' || !row.n.trim()) return null
      if (!['GK','CB','LB','RB','LWB','RWB','CDM','CM','CAM','LM','RM','LW','RW','ST','CF'].includes(row.sp)
          || positionFromSubPosition(row.sp) !== row.p) return null
      customPlayers[row.i] = {
        id: row.i, name: row.n.trim(), position: row.p, subPosition: row.sp,
        birthYear: 2000, currentClub: '', isCustom: true,
      }
    }

    const identities = new Set<string>()
    let keepers = 0
    for (const id of s) {
      const pool = isCustomPlayerId(id) ? customPlayers : PLAYERS_BY_ID
      if (!Object.hasOwn(pool, id)) return null
      const player = pool[id]
      const identity = playerIdentity(player)
      if (!validCatalogRole(player) || identity === 'name:' || identities.has(identity)) return null
      identities.add(identity)
      if (player.position === 'GK') keepers++
    }
    if (keepers > MAX_GOALKEEPERS) return null

    // Partial drafts may leave slots empty, but each starter must belong to the squad.
    if (!xi || typeof xi !== 'object' || Array.isArray(xi)) return null
    const startingXI = createEmptyStartingXI(f)
    const starters = new Set<string>()
    for (const [slot, id] of Object.entries(xi)) {
      if (!Object.hasOwn(startingXI, slot)) return null
      if (id === null) continue
      if (!selected.has(id) || starters.has(id)) return null
      if (!fitsKeeperRole(slot, PLAYERS_BY_ID[id] ?? customPlayers[id])) return null
      starters.add(id)
      startingXI[slot] = id
    }
    return {
      formation: f, selectedIds: s, startingXI, captainId: c,
      ...(cp.length ? { customPlayers } : {}),
    }
  } catch {
    return null
  }
}

// Shared drafts can be unfinished. Rankings and community statistics require a complete squad.
export function decodeCompletePrediction(encoded: string): SquadState | null {
  const state = decodeSquadFromUrl(encoded)
  if (!state) return null
  const result = validateSquad(playersFromSquadState(state), state.captainId, state.formation, state.startingXI)
  return result.isComplete ? state : null
}

export function buildShareUrl(state: SquadState): string {
  return buildSquadUrl(encodeSquadToUrl(state))
}

export function buildSquadUrl(encoded: string): string {
  const url = new URL('/', window.location.origin)
  url.searchParams.set('s', encoded)
  url.hash = 'builder'
  return url.toString()
}
