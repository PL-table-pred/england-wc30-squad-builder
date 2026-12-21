import { PLAYERS_BY_ID } from '../data/players'
import type { Position } from '../types/player'
import type { PickAggregationResult } from '../utils/aggregatePicks'
import { getSupabase } from './supabase'

interface PickSummary {
  humanSubmissions: number
  botSubmissions: number
  formations: Record<string, number>
  players: Array<{
    key: string
    label: [string, Position] | null
    inSquad: number
    inXI: number
    asCaptain: number
  }>
}

export type PublicPickStats = Omit<PickAggregationResult, 'humanSubmissions' | 'botSubmissions'>

export async function fetchPublicPickStats(): Promise<PublicPickStats> {
  const supabase = getSupabase()
  if (!supabase) throw new Error('Statistics unavailable')
  const { data, error } = await supabase.rpc('get_public_pick_stats')
  if (error) throw new Error(error.message)
  return mapPickStats(data, data.totalSubmissions)
}

export async function fetchPickStats(options?: {
  includeBots?: boolean
}): Promise<PickAggregationResult> {
  const supabase = getSupabase()
  if (!supabase) throw new Error('Statistics unavailable')
  const includeBots = options?.includeBots ?? false
  const { data, error } = await supabase.rpc('get_pick_stats', { p_include_bots: includeBots })
  if (error) throw new Error(error.message)
  const summary = data as PickSummary
  const { humanSubmissions, botSubmissions } = summary
  const totalSubmissions = humanSubmissions + (includeBots ? botSubmissions : 0)
  return { ...mapPickStats(summary, totalSubmissions), humanSubmissions, botSubmissions }
}

function mapPickStats(summary: Pick<PickSummary, 'players' | 'formations'>, totalSubmissions: number): PublicPickStats {
  const players = summary.players.map(({ key, label, inSquad, inXI, asCaptain }) => ({
    key, inSquad, inXI, asCaptain, onBench: inSquad - inXI,
    displayName: PLAYERS_BY_ID[key]?.name ?? label?.[0] ?? key,
    position: PLAYERS_BY_ID[key]?.position ?? label?.[1] ?? 'MID',
    isCustom: key.startsWith('name:'),
  }))
  const formations = Object.entries(summary.formations)
    .map(([formation, count]) => ({ formation, count, share: totalSubmissions ? count / totalSubmissions : 0 }))
    .sort((a, b) => b.count - a.count)
  const topCaptains = players.filter(p => p.asCaptain > 0).sort((a, b) => b.asCaptain - a.asCaptain)
  return { totalSubmissions, players, formations, topCaptains }
}
