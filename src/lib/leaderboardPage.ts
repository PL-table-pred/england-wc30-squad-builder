import { getSupabase, type ReferenceSquadRow } from './supabase'
import { BOT_STYLES, type BotStyle } from './generateBotSquad'
import { isExampleCountry, type ExampleCountry } from './exampleTypes'
import { isFormation } from '../utils/squadRules'
import { decodeCompletePrediction } from '../utils/shareSquad'
import { calculateSquadScore, type SquadScoreBreakdown } from '../utils/squadScore'

export interface LeaderboardCursor { id: string; createdAt: string; score: number | null }
export interface BrowsingEntry {
  id: string; squad_param: string; created_at: string
  display_name: string | null
  selection_style: BotStyle | null; country_code: ExampleCountry | null
  formation: string; rank: number | null; total: number | null
  score: SquadScoreBreakdown | null
}
export interface LeaderboardPageResult {
  entries: BrowsingEntry[]; total: number; snapshot: number
  reference: ReferenceSquadRow | null; referenceVersion: string
  nextCursor: LeaderboardCursor | null
}
export async function fetchLeaderboardPage(input: {
  style?: BotStyle; formation?: string; after?: LeaderboardCursor | null
  snapshot?: number; referenceVersion?: string
} = {}): Promise<LeaderboardPageResult | { reset: true }> {
  const supabase = getSupabase()
  if (!supabase) throw new Error('Leaderboard unavailable')
  const { data, error } = await supabase.rpc('get_public_squads', {
    p_style: input.style ?? null, p_formation: input.formation ?? null,
    p_after: input.after ?? null, p_snapshot: input.snapshot ?? null,
    p_reference_version: input.referenceVersion ?? null, p_limit: 20,
  })
  if (error) throw new Error(error.message)
  if (data?.reset === true) return { reset: true }
  const invalid = () => { throw new Error('Could not read the leaderboard. Please retry.') }
  if (!data || !Array.isArray(data.entries) || !Number.isSafeInteger(data.total) || data.total < 0
    || !Number.isSafeInteger(data.snapshot) || typeof data.referenceVersion !== 'string'
    || !(data.nextCursor === null || (typeof data.nextCursor?.id === 'string'
      && typeof data.nextCursor?.createdAt === 'string'
      && (data.nextCursor.score === null || Number.isSafeInteger(data.nextCursor.score))))) return invalid()
  const reference = data.reference === null ? null : decodeCompletePrediction(data.reference?.squad_param)
  if (data.reference !== null && !reference) return invalid()
  const entries = data.entries.map((row: Omit<BrowsingEntry, 'score'>) => {
    if (!row || typeof row.id !== 'string' || typeof row.created_at !== 'string'
      || !(row.display_name === null || typeof row.display_name === 'string')
      || !(row.selection_style === null || BOT_STYLES.includes(row.selection_style))
      || !(row.country_code === null || isExampleCountry(row.country_code))
      || !isFormation(row.formation) || !(row.rank === null || Number.isSafeInteger(row.rank))) return invalid()
    const state = decodeCompletePrediction(row.squad_param)
    if (!state) return invalid()
    const score = reference ? calculateSquadScore(state, reference) : null
    if ((score?.total ?? null) !== row.total) return invalid()
    return { ...row, score }
  })
  return { entries, total: data.total, snapshot: data.snapshot, reference: data.reference,
    referenceVersion: data.referenceVersion, nextCursor: data.nextCursor }
}
