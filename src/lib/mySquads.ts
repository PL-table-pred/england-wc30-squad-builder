import { getSupabase } from './supabase'

export interface MySquads {
  draft: { squad_param: string; updated_at: string } | null
  predictions: Array<{ squad_param: string; created_at: string }>
}

export async function fetchMySquads(): Promise<MySquads> {
  const client = getSupabase()
  if (!client) throw new Error('Accounts are unavailable')
  const { data, error } = await client.rpc('get_my_squads')
  if (error) throw new Error(error.message)
  return data as MySquads
}

export async function saveMySquad(encoded: string): Promise<void> {
  const client = getSupabase()
  if (!client) throw new Error('Accounts are unavailable')
  const { error } = await client.rpc('save_my_squad', { p_squad_param: encoded })
  if (error) throw new Error(error.message)
}
