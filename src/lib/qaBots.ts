import { generateBotBatch, type BotCandidate } from './generateBotSquad'
import { filterPlayersBySettings } from './playerPool'
import { pickUniqueQaPersonas } from './qaDisplayNames'
import { fetchContestSettings } from './admin'
import { getSupabase, type QaBotRow } from './supabase'
import type { ExampleCountry } from './exampleTypes'

export type SeedQaBotsResult = {
  created: number
  errors: string[]
  outcomes: { index: number; status: 'created' | 'duplicate' | 'invalid'; id?: string; error?: string }[]
}

export type BotPreview = {
  batchId: string
  poolIds: string[]
  candidates: (BotCandidate & { displayName: string; countryCode: ExampleCountry })[]
  warnings: string[]
}

export async function fetchQaBots(): Promise<QaBotRow[]> {
  const supabase = getSupabase()
  if (!supabase) throw new Error('Supabase is not configured.')

  const { data, error } = await supabase
    .from('squad_predictions')
    .select('id, squad_param, view_count, created_at, is_bot, bot_name, bot_style, bot_country_code, bot_formation')
    .eq('is_bot', true)
    .order('created_at', { ascending: false })

  if (error) {
    throw new Error(error.message)
  }

  return (data ?? []) as QaBotRow[]
}

export async function previewQaBots(count: number, existingNames: string[] = []): Promise<BotPreview> {
  const pool = filterPlayersBySettings(await fetchContestSettings())
  const batchId = crypto.randomUUID()
  const { candidates, warnings } = generateBotBatch(pool, count, batchId)
  const used = new Set(existingNames)
  const personas = pickUniqueQaPersonas(candidates.length)
  return {
    batchId, poolIds: pool.map(p => p.id).sort(), warnings,
    candidates: candidates.map((candidate, index) => {
      const base = personas[index].displayName
      let displayName = base
      let suffix = 2
      while (used.has(displayName)) displayName = `${base} ${suffix++}`
      used.add(displayName)
      return { ...candidate, displayName, countryCode: personas[index].countryCode }
    }),
  }
}

export async function publishQaBots(
  preview: BotPreview,
  adminSecret?: string,
): Promise<{ ok: boolean; result?: SeedQaBotsResult; error?: string }> {
  const supabase = getSupabase()
  if (!supabase) {
    return { ok: false, error: 'Supabase is not configured.' }
  }

  // Keep the exact payload and identity on every retry. The server checks current settings
  // only on first processing; later retries return its original receipt.
  const { data, error } = await supabase.rpc('publish_qa_bot_batch', {
    p_admin_secret: adminSecret ?? null,
    p_batch_id: preview.batchId,
    p_bots: preview.candidates.map(c => ({ bot_name: c.displayName, squad_param: c.squadParam,
      bot_style: c.style, bot_country_code: c.countryCode })),
  })

  if (error) {
    return { ok: false, error: error.message }
  }

  if (!data || !Array.isArray(data.outcomes) || !Array.isArray(data.errors) || !Number.isInteger(data.created)) {
    return { ok: false, error: 'Could not confirm publishing. Retry this same preview to check its result.' }
  }
  return { ok: true, result: data as SeedQaBotsResult }
}

export async function deleteAllQaBots(
  adminSecret?: string,
): Promise<{ ok: boolean; deleted?: number; error?: string }> {
  const supabase = getSupabase()
  if (!supabase) {
    return { ok: false, error: 'Supabase is not configured.' }
  }

  const { data, error } = await supabase.rpc('delete_all_qa_bots', {
    p_admin_secret: adminSecret ?? null,
  })

  if (error) {
    return { ok: false, error: error.message }
  }

  return { ok: true, deleted: data as number }
}

export async function updateQaBot(input: {
  id: string
  squadParam: string
  botName?: string
  adminSecret?: string
}): Promise<{ ok: boolean; error?: string }> {
  const supabase = getSupabase()
  if (!supabase) {
    return { ok: false, error: 'Supabase is not configured.' }
  }

  const { data, error } = await supabase.rpc('update_qa_bot', {
    p_id: input.id,
    p_squad_param: input.squadParam,
    p_bot_name: input.botName ?? null,
    p_admin_secret: input.adminSecret ?? null,
  })

  if (error) {
    return { ok: false, error: error.message }
  }

  if (!data) {
    return { ok: false, error: 'Bot not found.' }
  }

  return { ok: true }
}

export async function deleteQaBot(
  id: string,
  adminSecret?: string,
): Promise<{ ok: boolean; error?: string }> {
  const supabase = getSupabase()
  if (!supabase) {
    return { ok: false, error: 'Supabase is not configured.' }
  }

  const { data, error } = await supabase.rpc('delete_qa_bot', {
    p_id: id,
    p_admin_secret: adminSecret ?? null,
  })

  if (error) {
    return { ok: false, error: error.message }
  }

  if (!data) {
    return { ok: false, error: 'Bot not found or already deleted.' }
  }

  return { ok: true }
}
