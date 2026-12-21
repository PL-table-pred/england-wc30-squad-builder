import { ENGLAND_PLAYERS, INELIGIBLE_PLAYER_IDS } from '../data/players'
import type { Formation, PitchSlot, Player, SquadState } from '../types/player'
import { getAgeIn2030, MAX_SQUAD_SIZE } from '../types/player'
import { createEmptyStartingXI, FORMATIONS, FORMATION_SLOTS } from '../utils/squadRules'
import { encodeSquadToUrl } from '../utils/shareSquad'

export const BOT_STYLES = ['balanced', 'youth', 'experienced'] as const
export type BotStyle = typeof BOT_STYLES[number]
export const BOT_STYLE_LABELS: Record<BotStyle, string> = {
  balanced: 'Balanced', youth: 'Youth-focused', experienced: 'Experienced',
}
const PLAYER_WEIGHTS: Record<string, number> = {
  'gk-pickford': 5, 'gk-trafford': 4, 'gk-ramsdale': 3,
  'def-guehi': 5, 'def-stones': 4, 'def-livramento': 4, 'def-alexander-arnold': 4,
  'def-white': 3, 'def-shaw': 3, 'def-colwill': 3,
  'mid-bellingham': 6, 'mid-rice': 5, 'mid-foden': 5, 'mid-palmer': 5,
  'mid-mainoo': 4, 'mid-eze': 4,
  'fwd-saka': 6, 'fwd-kane': 5, 'fwd-watkins': 4, 'fwd-gordon': 4, 'fwd-bowen': 3,
}
const FORMATION_WEIGHTS: Partial<Record<Formation, number>> = { '4-3-3': 4, '4-2-3-1': 3, '3-4-3': 2, '3-5-2': 2 }
const CAPTAIN_WEIGHTS: Record<string, number> = {
  'mid-bellingham': 5, 'fwd-kane': 4, 'mid-rice': 3, 'fwd-saka': 3, 'mid-foden': 2, 'def-guehi': 2,
}
type Random = () => number

/** Reproducible simulation randomness; never used for authentication or batch identity. */
export function seededRandom(seed: string): Random {
  let value = 2166136261
  for (const char of seed) value = Math.imul(value ^ char.charCodeAt(0), 16777619)
  return () => {
    value += 0x6d2b79f5
    let n = Math.imul(value ^ (value >>> 15), 1 | value)
    n ^= n + Math.imul(n ^ (n >>> 7), 61 | n)
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296
  }
}

function pick<T>(items: T[], weight: (item: T) => number, random: Random): T {
  if (!items.length) throw new Error('No eligible players available')
  const weights = items.map(item => Math.max(0.001, weight(item)))
  let roll = random() * weights.reduce((sum, n) => sum + n, 0)
  for (let i = 0; i < items.length; i++) {
    roll -= weights[i]
    if (roll < 0) return items[i]
  }
  return items[items.length - 1]
}

function eligiblePool(pool: Player[]): Player[] {
  return [...new Map(pool.filter(p => !p.isCustom && !INELIGIBLE_PLAYER_IDS.some(id => id === p.id)).map(p => [p.id, p])).values()]
    .sort((a, b) => a.id.localeCompare(b.id))
}

/** Matching avoids consuming the only player who can fill a later role. */
function canFill(slots: PitchSlot[], pool: Player[]): boolean {
  const occupied = new Map<string, number>()
  function assign(index: number, visited: Set<string>): boolean {
    for (const player of pool) {
      if (visited.has(player.id) || !slots[index].subPositions.includes(player.subPosition)) continue
      visited.add(player.id)
      const previous = occupied.get(player.id)
      if (previous === undefined || assign(previous, visited)) {
        occupied.set(player.id, index)
        return true
      }
    }
    return false
  }
  return slots.every((_, index) => assign(index, new Set()))
}

export function getBotPoolReadiness(input: Player[]): { formations: Formation[]; error: string | null } {
  const pool = eligiblePool(input)
  if (pool.filter(p => p.position === 'GK').length < 3) return { formations: [], error: 'Enable at least 3 eligible goalkeepers.' }
  if (pool.filter(p => p.position !== 'GK').length < 23) return { formations: [], error: 'Enable at least 23 eligible outfield players.' }
  const formations = FORMATIONS.filter(f => canFill(FORMATION_SLOTS[f], pool))
  return { formations, error: formations.length ? null : 'No formation has complete position coverage. Enable centre-backs, left and right wide players, central midfielders, and strikers.' }
}

export function canGenerateBotSquad(pool: Player[]): boolean {
  return !getBotPoolReadiness(pool).error
}

function playerWeight(player: Player, style: BotStyle): number {
  const [peak, spread, familiarity] = style === 'youth' ? [24, 8, 0.4] : style === 'experienced' ? [31, 10, 1.1] : [27, 9, 0.8]
  const ageFactor = Math.max(0.03, Math.exp(-(((getAgeIn2030(player.birthYear) - peak) / spread) ** 2)))
  return (PLAYER_WEIGHTS[player.id] ?? 1) ** familiarity * ageFactor
}

export function generateBotSquadState(input: Player[] = ENGLAND_PLAYERS, options: {
  style?: BotStyle; seed?: string; formation?: Formation; random?: Random
} = {}): SquadState {
  const pool = eligiblePool(input)
  const readiness = getBotPoolReadiness(pool)
  if (readiness.error) throw new Error(readiness.error)
  const random = options.random ?? (options.seed !== undefined ? seededRandom(options.seed) : Math.random)
  const style = options.style ?? 'balanced'
  const formation = options.formation ?? pick(readiness.formations, f => FORMATION_WEIGHTS[f] ?? 1, random)
  if (!readiness.formations.includes(formation)) throw new Error('The enabled pool cannot sensibly fill ' + formation + '.')
  const remainingSlots = [...FORMATION_SLOTS[formation]].sort((a, b) =>
    pool.filter(p => a.subPositions.includes(p.subPosition)).length - pool.filter(p => b.subPositions.includes(p.subPosition)).length)
  const startingXI = createEmptyStartingXI(formation)
  const used = new Set<string>()
  while (remainingSlots.length) {
    const slot = remainingSlots.shift()!
    const candidates = pool.filter(p => !used.has(p.id) && slot.subPositions.includes(p.subPosition) &&
      canFill(remainingSlots, pool.filter(other => !used.has(other.id) && other.id !== p.id)))
    const choice = pick(candidates, p => playerWeight(p, style), random)
    startingXI[slot.id] = choice.id
    used.add(choice.id)
  }
  const starters = new Set(used)
  // Two reserve keepers, followed by cover for each distinct outfield role.
  while (pool.filter(p => used.has(p.id) && p.position === 'GK').length < 3) {
    used.add(pick(pool.filter(p => p.position === 'GK' && !used.has(p.id)), p => playerWeight(p, style), random).id)
  }
  const roles = [...new Map(FORMATION_SLOTS[formation].filter(s => s.id !== 'gk').map(s => [[...s.subPositions].sort().join(','), s])).values()]
  for (const role of roles) {
    if (pool.some(p => used.has(p.id) && !starters.has(p.id) && role.subPositions.includes(p.subPosition))) continue
    const candidates = pool.filter(p => !used.has(p.id) && role.subPositions.includes(p.subPosition))
    if (candidates.length && used.size < MAX_SQUAD_SIZE) used.add(pick(candidates, p => playerWeight(p, style), random).id)
  }
  const targets = { DEF: 8 + Math.floor(random() * 2), MID: 7 + Math.floor(random() * 2), FWD: 0 }
  targets.FWD = 23 - targets.DEF - targets.MID
  while (used.size < MAX_SQUAD_SIZE) {
    const selected = pool.filter(p => used.has(p.id))
    const remaining = pool.filter(p => p.position !== 'GK' && !used.has(p.id))
    const needed = remaining.filter(p => selected.filter(s => s.position === p.position).length < targets[p.position as keyof typeof targets])
    const choice = pick(needed.length ? needed : remaining, p => playerWeight(p, style), random)
    used.add(choice.id)
  }
  const xiPlayers = pool.filter(p => starters.has(p.id))
  const captain = pick(xiPlayers, p => (CAPTAIN_WEIGHTS[p.id] ?? 1) * (getAgeIn2030(p.birthYear) >= 26 ? 1.5 : 1), random)
  return { formation, selectedIds: [...used], startingXI, captainId: captain.id }
}

export function generateBotSquadParam(pool: Player[] = ENGLAND_PLAYERS): string {
  return encodeSquadToUrl(generateBotSquadState(pool))
}

export type BotCandidate = { style: BotStyle; state: SquadState; squadParam: string; averageAge: number }
export function generateBotBatch(pool: Player[], count: number, seed: string, options: { library?: boolean } = {}): { candidates: BotCandidate[]; warnings: string[] } {
  const maximum = options.library ? 150 : 50
  if (!Number.isInteger(count) || count < 1 || count > maximum) throw new Error('Choose a whole number from 1 to ' + maximum + '.')
  const readiness = getBotPoolReadiness(pool)
  if (readiness.error) throw new Error(readiness.error)
  const candidates: BotCandidate[] = []
  const selections = new Set<string>()
  const random = seededRandom(seed)
  const offset = Math.floor(random() * BOT_STYLES.length)
  for (let index = 0; index < count; index++) {
    const style = BOT_STYLES[(index + offset) % BOT_STYLES.length]
    let accepted: SquadState | null = null
    for (let attempt = 0; attempt < 60; attempt++) {
      const state = generateBotSquadState(pool, { style, random })
      const selection = [...state.selectedIds].sort().join(',')
      if (selections.has(selection)) continue
      const tooSimilar = candidates.some(c => state.selectedIds.filter(id => !c.state.selectedIds.includes(id)).length < 3)
      if (tooSimilar && attempt < 40) continue
      accepted = state
      selections.add(selection)
      break
    }
    if (!accepted) break
    const averageAge = accepted.selectedIds.reduce((sum, id) => sum + getAgeIn2030(pool.find(p => p.id === id)!.birthYear), 0) / MAX_SQUAD_SIZE
    candidates.push({ style, state: accepted, squadParam: encodeSquadToUrl(accepted), averageAge })
  }
  return { candidates, warnings: candidates.length < count ? ['Generated ' + candidates.length + ' of ' + count + ' distinct squads. Enable more players or request fewer examples.'] : [] }
}
