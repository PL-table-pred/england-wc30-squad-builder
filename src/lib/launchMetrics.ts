import { getSupabase } from './supabase'

type LaunchEvent = 'squad_complete' | 'share_link' | 'png_download' | 'submission' | 'client_error'
const sent = new Map<LaunchEvent, number>()

// Aggregate counts only: no payloads, names, email, URLs, IPs or persistent IDs.
export function recordLaunchEvent(event: LaunchEvent): void {
  const count = sent.get(event) ?? 0
  if (count >= 20) return
  sent.set(event, count + 1)
  try { void getSupabase()?.rpc('record_launch_event', { p_event: event }).then(() => {}, () => {}) } catch { /* Optional metrics never interrupt editing. */ }
}

export function installErrorReporting(): void {
  window.addEventListener('error', () => recordLaunchEvent('client_error'))
  window.addEventListener('unhandledrejection', () => recordLaunchEvent('client_error'))
}
