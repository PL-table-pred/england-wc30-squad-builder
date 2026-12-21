import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { useSiteFeatures } from '../contexts/SiteFeaturesContext'
import { resolveAdminSecret } from '../lib/adminAccess'
import { PLAYERS_BY_ID } from '../data/players'
import { BOT_STYLE_LABELS } from '../lib/generateBotSquad'
import { formatSquadSummaryLine } from '../lib/customPlayers'
import { decodeSquadFromUrl } from '../utils/shareSquad'
import { deleteAllQaBots, fetchQaBots, previewQaBots, publishQaBots, type BotPreview, type SeedQaBotsResult } from '../lib/qaBots'
import type { QaBotRow } from '../lib/supabase'
import { BotSquadEditor } from './admin/BotSquadEditor'
import { CountryLabel } from './CountryLabel'

interface AdminBotMakerProps { onBotsChanged?: () => void; embedded?: boolean }
export function AdminBotMaker({ onBotsChanged, embedded = false }: AdminBotMakerProps) {
  const { isProfileAdmin } = useAuth()
  const { availablePlayers, loading: settingsLoading, failed: settingsFailed } = useSiteFeatures()
  const [secret, setSecret] = useState('')
  const [createCount, setCreateCount] = useState('10')
  const [bots, setBots] = useState<QaBotRow[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [preview, setPreview] = useState<BotPreview | null>(null)
  const [receipt, setReceipt] = useState<SeedQaBotsResult | null>(null)
  const [dirty, setDirty] = useState(false)
  const locked = useRef(false)
  const loadBots = useCallback(async () => {
    setLoading(true)
    try {
      const rows = await fetchQaBots()
      setBots(rows)
      setSelectedId(current => current && rows.some(b => b.id === current) ? current : null)
      setLoadError(null)
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Could not load examples.')
    } finally { setLoading(false) }
  }, [])
  useEffect(() => { void loadBots() }, [loadBots])
  const selectedBot = bots.find(b => b.id === selectedId) ?? null
  const onDirtyChange = useCallback((value: boolean) => setDirty(value), [])
  function adminSecretArg() { return isProfileAdmin ? undefined : resolveAdminSecret(secret) }

  async function runMutation(action: () => Promise<void>) {
    if (locked.current) return
    if (!isProfileAdmin && !resolveAdminSecret(secret)) { setStatus('Enter the admin secret first.'); return }
    locked.current = true
    setBusy(true)
    try { await action() }
    catch (error) { setStatus(error instanceof Error ? error.message : 'Action failed. Please retry.') }
    finally { locked.current = false; setBusy(false) }
  }
  function selectBot(id: string) {
    if (busy || (id !== selectedId && dirty && !window.confirm('Discard unsaved changes to this example?'))) return
    setSelectedId(id)
  }
  function handlePreview() {
    void runMutation(async () => {
      if (preview && !receipt && !window.confirm('Replace this unpublished preview? If publishing was interrupted, retry it first to confirm the result.')) return
      setStatus('Generating preview…')
      const next = await previewQaBots(Number(createCount), bots.map(b => b.bot_name))
      setPreview(next)
      setReceipt(null)
      setStatus(next.candidates.length ? 'Preview ready. Review the squads before publishing.' : 'No distinct squads could be generated.')
    })
  }
  function handlePublish() {
    if (!preview || receipt) return
    void runMutation(async () => {
      setStatus('Publishing preview…')
      const result = await publishQaBots(preview, adminSecretArg())
      if (!result.ok || !result.result) {
        setStatus((result.error ?? 'Publishing could not be confirmed.') + ' Retry this same preview to confirm its result.')
        return
      }
      setReceipt(result.result)
      setStatus('Created ' + result.result.created + ' of ' + preview.candidates.length + ' examples.')
      await loadBots()
      onBotsChanged?.()
    })
  }
  function handleDeleteAll() {
    if (!window.confirm('Delete all generated examples? Real user submissions are preserved. This cannot be undone.')) return
    void runMutation(async () => {
      const result = await deleteAllQaBots(adminSecretArg())
      if (!result.ok) throw new Error(result.error ?? 'Failed to delete examples.')
      setStatus('Deleted ' + result.deleted + ' generated examples.')
      setSelectedId(null)
      await loadBots()
      onBotsChanged?.()
    })
  }
  return (
    <div className={embedded ? 'space-y-4' : 'space-y-4 rounded-xl border border-violet-200 bg-violet-50 p-4'}>
      {!embedded && <div>
        <h3 className="text-lg font-bold text-england-navy">Generated examples</h3>
        <p className="text-sm text-slate-600">Create a mix of balanced, youth-focused, and experienced predictions. Public examples are labelled and kept separate from community entries.</p>
      </div>}
      {!isProfileAdmin && !resolveAdminSecret() && <label className="block text-sm">Admin secret
        <input type="password" value={secret} onChange={e => setSecret(e.target.value)} className="ml-2 rounded border bg-white p-2" />
      </label>}
      {status && <p role="status" className="whitespace-pre-wrap rounded-lg border border-violet-200 bg-white p-3 text-sm">{status}</p>}
      <div className="flex flex-wrap gap-6 text-sm">
        <p>Saved examples: <strong>{loading ? 'Loading…' : loadError ? 'Unavailable' : bots.length}</strong></p>
        <p>Enabled player pool: <strong>{settingsLoading ? 'Loading…' : settingsFailed ? 'Unavailable' : availablePlayers.length}</strong></p>
      </div>
      {loadError && <div role="alert" className="rounded border border-rose-200 bg-white p-3 text-sm">
        Could not load examples: {loadError}{' '}
        <button type="button" disabled={busy || loading} onClick={() => void loadBots()} className="font-semibold underline">Retry loading examples</button>
      </div>}
      <div className="rounded-lg border border-violet-200 bg-white p-4">
        <h4 className="font-semibold">Create examples</h4>
        <p className="mt-1 text-sm text-slate-500">Choose 1–50. Generation creates a preview; publishing adds the displayed squads.</p>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="text-sm">Count
            <input type="number" min={1} max={50} step={1} value={createCount} disabled={busy} onChange={e => setCreateCount(e.target.value)} className="ml-2 w-20 rounded border p-2" />
          </label>
          <button type="button" disabled={busy || loading || !!loadError || settingsLoading || settingsFailed} onClick={handlePreview} className="rounded-lg bg-england-navy px-4 py-2 font-semibold text-white disabled:opacity-50">
            {preview ? 'Regenerate preview' : 'Generate preview'}
          </button>
          <button type="button" disabled={busy || !bots.length || !!loadError} onClick={handleDeleteAll} className="rounded-lg border border-red-300 px-3 py-2 text-red-800 disabled:opacity-50">Delete all bots</button>
        </div>
      </div>
      {preview && <section aria-label="Example preview" className="space-y-3 rounded-lg border border-violet-200 bg-white p-4">
        <h4 className="font-semibold">Preview: {preview.candidates.length} examples</h4>
        <p className="text-sm text-slate-500">Generated from {preview.poolIds.length} enabled players. Ages are for 2030.</p>
        {preview.warnings.map(w => <p role="alert" key={w} className="text-sm text-amber-900">{w}</p>)}
        {preview.candidates.map((candidate, index) => {
          const outcome = receipt?.outcomes.find(o => o.index === index)
          const starters = new Set(Object.values(candidate.state.startingXI))
          return <details key={candidate.squadParam} className="rounded border border-slate-200 p-3">
            <summary className="cursor-pointer text-sm font-semibold">
              {candidate.displayName} · <CountryLabel code={candidate.countryCode} /> · {BOT_STYLE_LABELS[candidate.style]} · {candidate.state.formation} · Average age {candidate.averageAge.toFixed(1)}
              {outcome && <span> · {outcome.status}{outcome.error ? ': ' + outcome.error : ''}</span>}
            </summary>
            <p className="mt-2 text-sm">Captain: {PLAYERS_BY_ID[candidate.state.captainId!]?.name}</p>
            <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
              {Object.entries(candidate.state.startingXI).map(([slot, id]) => <li key={slot}>{slot.toUpperCase()}: {PLAYERS_BY_ID[id!]?.name}</li>)}
            </ul>
            <p className="mt-3 text-sm"><strong>Bench:</strong> {candidate.state.selectedIds.filter(id => !starters.has(id)).map(id => PLAYERS_BY_ID[id]?.name).join(', ')}</p>
          </details>
        })}
        <button type="button" disabled={busy || !!receipt || !preview.candidates.length} onClick={handlePublish} className="rounded-lg bg-england-red px-4 py-2 font-semibold text-white disabled:opacity-50">
          {receipt ? 'Publishing confirmed' : 'Publish preview'}
        </button>
        {receipt?.errors.map((error, index) => <p key={index} className="text-sm text-amber-900">{error}</p>)}
      </section>}
      <div className="grid gap-4 xl:grid-cols-[260px_1fr]">
        <div className="rounded-lg border border-violet-200 bg-white p-2">
          <h4 className="p-2 text-sm font-semibold">Saved examples</h4>
          {!loading && !loadError && bots.length === 0 && <p className="p-2 text-sm text-slate-500">No bots yet. Generate a preview above.</p>}
          <ul className="max-h-[50vh] overflow-y-auto">{bots.map(bot => {
            const state = decodeSquadFromUrl(bot.squad_param)
            return <li key={bot.id}><button type="button" disabled={busy} onClick={() => selectBot(bot.id)}
              className={'w-full rounded p-2 text-left text-sm disabled:opacity-50 ' + (selectedId === bot.id ? 'bg-violet-100' : 'hover:bg-violet-50')}>
              <span className="block font-semibold">{bot.bot_name}</span>
              <span className="block text-xs text-slate-600"><CountryLabel code={bot.bot_country_code} />{bot.bot_style ? ' · ' + BOT_STYLE_LABELS[bot.bot_style] : ''}</span>
              <span className="text-xs text-slate-500">{state ? formatSquadSummaryLine(state) : 'Invalid squad'}</span>
            </button></li>
          })}</ul>
        </div>
        <div className="min-w-0 rounded-lg border border-violet-200 bg-white p-4">
          {selectedBot ? <BotSquadEditor key={selectedBot.id} bot={selectedBot} adminSecret={adminSecretArg()}
            mutationBusy={busy} runMutation={runMutation} onDirtyChange={onDirtyChange}
            onSaved={async () => { setStatus('Example saved.'); await loadBots(); onBotsChanged?.() }}
            onDeleted={async () => { setSelectedId(null); setStatus('Example deleted.'); await loadBots(); onBotsChanged?.() }} />
            : <p className="text-sm text-slate-500">Select a saved example to edit its squad.</p>}
        </div>
      </div>
    </div>
  )
}
