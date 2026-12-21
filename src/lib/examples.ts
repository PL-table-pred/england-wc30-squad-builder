import { getSupabase } from './supabase'
import { BOT_STYLES, type BotStyle } from './generateBotSquad'
import { isExampleCountry, type ExamplePage } from './exampleTypes'
import { isFormation } from '../utils/squadRules'

export async function fetchExamplePage(input: {
  style?: BotStyle; formation?: string; after?: number; snapshot?: number
} = {}): Promise<ExamplePage> {
  const supabase = getSupabase()
  if (!supabase) throw new Error('Examples are unavailable. Please try again later.')
  const { data, error } = await supabase.rpc('get_example_squads', {
    p_style: input.style ?? null, p_formation: input.formation ?? null,
    p_after: input.after ?? 0, p_snapshot: input.snapshot ?? null, p_limit: 20,
  })
  if (error) throw new Error(error.message)
  if (!data || !Array.isArray(data.entries) || !Number.isSafeInteger(data.total) || !Number.isSafeInteger(data.libraryTotal)
    || !Number.isSafeInteger(data.snapshot) || !(data.nextCursor === null || Number.isSafeInteger(data.nextCursor))
    || !data.entries.every((entry: Record<string, unknown>) => entry && typeof entry.id === 'string'
      && typeof entry.squad_param === 'string' && typeof entry.bot_name === 'string'
      && BOT_STYLES.includes(entry.bot_style as BotStyle) && isExampleCountry(entry.bot_country_code)
      && typeof entry.bot_formation === 'string' && isFormation(entry.bot_formation) && Number.isSafeInteger(entry.example_order))) {
    throw new Error('Could not read the example library. Please retry.')
  }
  return data as ExamplePage
}
