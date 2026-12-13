import { decodeCompletePrediction } from '../utils/shareSquad'
import { aggregateSquads, type PickAggregationResult } from '../utils/aggregatePicks'
import type { SquadState } from '../types/player'
import { fetchAllPredictions } from './leaderboard'

export async function fetchPickStats(options?: {
  includeBots?: boolean
}): Promise<PickAggregationResult> {
  const rows = await fetchAllPredictions()
  const squads: (SquadState & { _isBot?: boolean })[] = []

  for (const row of rows) {
    const state = decodeCompletePrediction(row.squad_param)
    if (!state) continue
    squads.push({ ...state, _isBot: row.is_bot })
  }

  return aggregateSquads(squads, { includeBots: options?.includeBots ?? false })
}
