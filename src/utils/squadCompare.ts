import { playerIdentity, playersFromSquadState } from '../lib/customPlayers'
import type { Player, SquadState } from '../types/player'
import { computeSquadStats } from './squadStats'

export interface SquadDiff {
  onlyA: Player[]
  onlyB: Player[]
  shared: Player[]
  sameCaptain: boolean
  captainA: Player | null
  captainB: Player | null
  sameFormation: boolean
  formationA: string
  formationB: string
  statsA: ReturnType<typeof computeSquadStats>
  statsB: ReturnType<typeof computeSquadStats>
}

export function diffSquads(stateA: SquadState, stateB: SquadState): SquadDiff {
  const playersA = playersFromSquadState(stateA)
  const playersB = playersFromSquadState(stateB)
  const setA = new Set(playersA.map(playerIdentity))
  const setB = new Set(playersB.map(playerIdentity))
  const captainA = playersA.find(p => p.id === stateA.captainId) ?? null
  const captainB = playersB.find(p => p.id === stateB.captainId) ?? null
  return {
    onlyA: playersA.filter(p => !setB.has(playerIdentity(p))),
    onlyB: playersB.filter(p => !setA.has(playerIdentity(p))),
    shared: playersA.filter(p => setB.has(playerIdentity(p))),
    sameCaptain: captainA && captainB ? playerIdentity(captainA) === playerIdentity(captainB) : captainA === captainB,
    captainA,
    captainB,
    sameFormation: stateA.formation === stateB.formation,
    formationA: stateA.formation,
    formationB: stateB.formation,
    statsA: computeSquadStats(playersA),
    statsB: computeSquadStats(playersB),
  }
}

export function extractShareParam(url: string): string | null {
  try {
    const parsed = new URL(url.trim(), window.location.origin)
    return parsed.searchParams.get('s')
  } catch {
    if (url.includes('s=')) {
      const match = url.match(/[?&]s=([^&]+)/)
      return match ? decodeURIComponent(match[1]) : null
    }
    return url.trim() || null
  }
}
