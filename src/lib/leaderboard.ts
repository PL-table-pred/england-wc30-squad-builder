import { decodeCompletePrediction } from '../utils/shareSquad'
import { calculateSquadScore } from '../utils/squadScore'
import {
  getSupabase,
  isSupabaseConfigured,
  type LeaderboardEntry,
  type ReferenceSquadRow,
  type SquadPredictionRow,
} from './supabase'

export async function fetchReferenceSquad(): Promise<ReferenceSquadRow | null> {
  const supabase = getSupabase()
  if (!supabase) return null

  const { data, error } = await supabase
    .from('reference_squad')
    .select('id, squad_param, label, updated_at')
    .eq('id', 1)
    .maybeSingle()

  if (error) throw new Error(error.message)

  return data
}

export async function fetchAllPredictions(): Promise<SquadPredictionRow[]> {
  const supabase = getSupabase()
  if (!supabase) return []

  // A server-side row cap may be lower than our requested page size.
  // Use the immutable primary key as a cursor until the server returns no rows.
  const rows: SquadPredictionRow[] = []
  let after: string | undefined
  while (true) {
    const query = supabase.from('squad_predictions')
      .select('id, squad_param, view_count, created_at, is_bot, bot_name')
      .order('id').limit(500)
    if (after) query.gt('id', after)
    const { data, error } = await query
    if (error) throw new Error(error.message)
    if (!data?.length) break
    rows.push(...data)
    after = data[data.length - 1].id
  }
  return rows.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
}

export async function fetchLeaderboard(limit = 20, includeExamples = false): Promise<{
  entries: LeaderboardEntry[]
  reference: ReferenceSquadRow | null
}> {
  const supabase = getSupabase()
  if (!supabase) return { entries: [], reference: null }

  const { data, error } = await supabase.rpc('get_leaderboard', { p_limit: limit, p_include_examples: includeExamples })
  if (error) throw new Error(error.message)
  const { reference, entries: predictions } = data as {
    reference: ReferenceSquadRow | null
    entries: SquadPredictionRow[]
  }

  if (!reference) {
    return { entries: [], reference: null }
  }

  const referenceState = decodeCompletePrediction(reference.squad_param)
  if (!referenceState) {
    throw new Error('The reference squad is incomplete')
  }

  const entries: LeaderboardEntry[] = []

  for (const row of predictions) {
    const predictionState = decodeCompletePrediction(row.squad_param)
    if (!predictionState) continue

    entries.push({
      ...row,
      score: calculateSquadScore(predictionState, referenceState),
    })
  }

  return { entries, reference }
}

export async function submitSquadPrediction(squadParam: string): Promise<{ ok: boolean; error?: string }> {
  const supabase = getSupabase()
  if (!supabase) {
    return { ok: false, error: 'Leaderboard is not configured.' }
  }

  const { error } = await supabase.rpc('submit_squad_prediction', {
    p_squad_param: squadParam,
  })

  if (error) {
    return { ok: false, error: error.message }
  }

  return { ok: true }
}

export async function setReferenceSquad(
  squadParam: string,
  adminSecret?: string,
  label?: string,
): Promise<{ ok: boolean; error?: string }> {
  const supabase = getSupabase()
  if (!supabase) {
    return { ok: false, error: 'Supabase is not configured.' }
  }

  const { error } = await supabase.rpc('set_reference_squad', {
    p_squad_param: squadParam,
    p_admin_secret: adminSecret ?? null,
    p_label: label ?? null,
  })

  if (error) {
    return { ok: false, error: error.message }
  }

  return { ok: true }
}

export async function incrementSquadViews(squadParam: string): Promise<void> {
  const supabase = getSupabase()
  if (!supabase) return

  const { error } = await supabase.rpc('increment_squad_views', {
    p_squad_param: squadParam,
  })

  if (error) throw new Error(error.message)
}

const pendingViews = new Set<string>()

export async function trackSquadViewFromUrl(): Promise<void> {
  if (!isSupabaseConfigured()) return
  const squadParam = new URLSearchParams(window.location.search).get('s')
  if (!squadParam || pendingViews.has(squadParam)) return

  pendingViews.add(squadParam)
  try {
    // Hash the full payload so similar squads have distinct keys without storing names.
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(squadParam))
    const key = 'squad-viewed:' + btoa(String.fromCharCode(...new Uint8Array(digest)))
    if (sessionStorage.getItem(key)) return
    await incrementSquadViews(squadParam)
    sessionStorage.setItem(key, '1')
  } catch {
    // Analytics are optional. A failed request can be retried on the next visit.
  } finally {
    pendingViews.delete(squadParam)
  }
}
