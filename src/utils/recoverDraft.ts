import { PLAYERS_BY_ID } from '../data/players'
import { defaultSubPositionForPosition, playerIdentity, positionFromSubPosition } from '../lib/customPlayers'
import type { Player, SquadState } from '../types/player'
import { canAddPlayer, createEmptyStartingXI, fitsKeeperRole, isFormation } from './squadRules'

function recoverPlayer(id: string, custom: SquadState['customPlayers']): Player | undefined {
  if (Object.hasOwn(PLAYERS_BY_ID, id)) return PLAYERS_BY_ID[id]
  if (!/^custom:[a-zA-Z0-9_-]+$/.test(id)) return
  const p = custom?.[id]
  if (!p || typeof p.name !== 'string' || !p.name.trim()) return
  if (!['GK', 'DEF', 'MID', 'FWD'].includes(p.position)) return
  const valid = ['GK', 'CB', 'LB', 'RB', 'LWB', 'RWB', 'CDM', 'CM', 'CAM', 'LM', 'RM', 'LW', 'RW', 'ST', 'CF']
  const subPosition = valid.includes(p.subPosition) && positionFromSubPosition(p.subPosition) === p.position
    ? p.subPosition : defaultSubPositionForPosition(p.position)
  return {
    id, name: p.name.trim(), position: p.position, subPosition,
    birthYear: 2000, currentClub: '', isCustom: true,
  }
}

// Only local drafts are repaired. Shared links and posted squads use strict validation.
export function recoverDraft(value: unknown): { state: SquadState; repaired: boolean } {
  if (!value || typeof value !== 'object') throw new Error('Unreadable draft')
  const raw = value as Partial<SquadState>
  const formation = raw.formation && isFormation(raw.formation) ? raw.formation : '4-3-3'
  const startingXI = createEmptyStartingXI(formation)
  const previous = raw.startingXI ?? {}
  const ids = Array.isArray(raw.selectedIds) ? raw.selectedIds : Object.values(previous).filter(Boolean)
  if (!Array.isArray(raw.selectedIds) && !ids.length) throw new Error('Missing squad')
  const customPlayers: Record<string, Player> = {}
  const players: Player[] = []
  const resolved = new Map<string, Player>()
  const identities = new Map<string, Player>()
  let repaired = formation !== raw.formation || !Array.isArray(raw.selectedIds)

  for (const id of ids) {
    const player = typeof id === 'string' && recoverPlayer(id, raw.customPlayers)
    if (!player || !canAddPlayer(player, players).allowed) {
      repaired = true
      if (player) {
        const original = identities.get(playerIdentity(player))
        if (original) resolved.set(player.id, original)
      }
      continue
    }
    players.push(player)
    resolved.set(player.id, player)
    identities.set(playerIdentity(player), player)
    if (player.isCustom) {
      customPlayers[player.id] = player
      const old = raw.customPlayers?.[player.id]
      if (old?.subPosition !== player.subPosition || old.id !== player.id || !old.isCustom) repaired = true
    }
  }

  const used = new Set<string>()
  for (const [slot, id] of Object.entries(previous)) {
    if (id == null) continue
    const player = resolved.get(id)
    if (!Object.hasOwn(startingXI, slot) || !player || used.has(player.id) || !fitsKeeperRole(slot, player)) {
      repaired = true
      continue
    }
    startingXI[slot] = player.id
    used.add(player.id)
  }
  const captainId = raw.captainId ? resolved.get(raw.captainId)?.id ?? null : null
  return {
    state: { formation, startingXI, captainId, selectedIds: players.map(p => p.id), customPlayers },
    repaired: repaired || captainId !== (raw.captainId ?? null),
  }
}
