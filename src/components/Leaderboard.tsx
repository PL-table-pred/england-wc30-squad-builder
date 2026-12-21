import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useSiteFeatures } from '../contexts/SiteFeaturesContext'
import { buildSquadUrl, decodeSquadFromUrl } from '../utils/shareSquad'
import { formatSquadSummaryLine } from '../lib/customPlayers'
import { formatScoreBreakdown } from '../utils/squadScore'
import { fetchLeaderboardPage, type LeaderboardPageResult } from '../lib/leaderboardPage'
import { isSupabaseConfigured } from '../lib/supabase'
import { BOT_STYLES, BOT_STYLE_LABELS, type BotStyle } from '../lib/generateBotSquad'
import { FORMATIONS, isFormation } from '../utils/squadRules'
import { CountryLabel } from './CountryLabel'

export function Leaderboard({ refreshKey = 0 }: { refreshKey?: number }) {
  const { settings, loading: checking, failed: settingsFailed } = useSiteFeatures()
  const [params, setParams] = useSearchParams()
  const rawStyle = params.get('style')
  const style = BOT_STYLES.includes(rawStyle as BotStyle) ? rawStyle as BotStyle : undefined
  const rawFormation = params.get('formation')
  const formation = rawFormation && isFormation(rawFormation) ? rawFormation : undefined
  const [page, setPage] = useState<LeaderboardPageResult | null>(null)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [refresh, setRefresh] = useState(0)
  const latest = useRef(0)
  const pending = useRef(false)
  const configured = isSupabaseConfigured()

  useEffect(() => {
    const request = ++latest.current
    pending.current = false
    setPage(null); setBusy(configured); setError(null)
    if (!configured) return
    void fetchLeaderboardPage({ style, formation }).then(result => {
      if (request === latest.current && !('reset' in result)) setPage(result)
    }).catch(() => {
      if (request === latest.current) setError('Could not load the leaderboard. Please retry.')
    }).finally(() => { if (request === latest.current) setBusy(false) })
    return () => { latest.current++ }
  }, [configured, style, formation, refresh, refreshKey])

  async function loadMore() {
    if (busy || pending.current || !page?.nextCursor) return
    pending.current = true
    const request = ++latest.current
    setBusy(true); setError(null)
    try {
      const result = await fetchLeaderboardPage({ style, formation, after: page.nextCursor,
        snapshot: page.snapshot, referenceVersion: page.referenceVersion })
      if (request !== latest.current) return
      if ('reset' in result) { setRefresh(value => value + 1); return }
      setPage(current => current ? { ...result, entries: [...current.entries,
        ...result.entries.filter(row => !current.entries.some(entry => entry.id === row.id))] } : result)
    } catch { if (request === latest.current) setError('Could not load more squads. Your current results are kept.') }
    finally { if (request === latest.current) { setBusy(false); pending.current = false } }
  }
  function filter(key: string, value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value); else next.delete(key)
    setParams(next)
  }
  if (!configured) return <p className="p-4 text-sm text-slate-500">Leaderboard unavailable. Please try again later.</p>

  return <section id="leaderboard" className="scroll-mt-24 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-xl font-bold text-england-navy">Community Leaderboard</h2>
      <div className="flex flex-wrap gap-2">
        {settings.stats_page_enabled && <Link to="/stats" className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-england-navy">Most picked →</Link>}
        <button type="button" onClick={() => setRefresh(value => value + 1)} className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-semibold text-england-navy">Refresh</button>
      </div>
    </div>
    {!checking && !settingsFailed && settings.submissions_locked && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Leaderboard submissions are closed. You can still browse squads.</p>}
    {page && <div className="mt-3 text-sm text-slate-500">
      {page.reference ? <>
        <p>Compared with an administrator’s benchmark, not an official England selection.</p>
        <p className="mt-1 text-xs">10 pts per matching starter · 5 pts per matching bench player · 30 pts for correct captain</p>
      </> : <p>Newest squads first. Scoring will begin once a benchmark is published.</p>}
    </div>}
    <div className="mt-4 flex flex-wrap gap-4">
      <div className="flex min-w-40 flex-1 flex-col gap-1 text-sm font-semibold text-england-navy">
        <label htmlFor="leaderboard-style">Selection style</label>
        <select id="leaderboard-style" className="min-w-40 rounded-lg border border-slate-300 bg-white p-2" value={style ?? ''} onChange={event => filter('style', event.target.value)}>
          <option value="">All styles</option>
          {BOT_STYLES.map(value => <option key={value} value={value}>{BOT_STYLE_LABELS[value]}</option>)}
        </select>
      </div>
      <div className="flex min-w-40 flex-1 flex-col gap-1 text-sm font-semibold text-england-navy">
        <label htmlFor="leaderboard-formation">Formation</label>
        <select id="leaderboard-formation" className="min-w-40 rounded-lg border border-slate-300 bg-white p-2" value={formation ?? ''} onChange={event => filter('formation', event.target.value)}>
          <option value="">All formations</option>
          {FORMATIONS.map(value => <option key={value}>{value}</option>)}
        </select>
      </div>
    </div>
    <p role="status" aria-live="polite" className="mt-4 text-sm text-slate-600">{page ? `Showing ${page.entries.length} of ${page.total} matching squads` : busy ? 'Loading leaderboard…' : 'Leaderboard unavailable'}</p>
    {error && <div role="alert" className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}{' '}
      <button disabled={busy} className="font-semibold underline" onClick={() => page ? void loadMore() : setRefresh(value => value + 1)}>Retry leaderboard</button>
    </div>}
    {page?.total === 0 && <p className="mt-4 text-sm text-slate-500">No squads match these filters. Try another style or formation.</p>}
    <ol aria-label="Leaderboard squads" aria-busy={busy} className="mt-4 space-y-3">
      {page?.entries.map(row => {
        const state = decodeSquadFromUrl(row.squad_param)
        const name = row.submitter_name ?? row.bot_name ?? 'Fan prediction'
        return <li key={row.id} data-prediction-id={row.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <div className="flex items-start gap-3">
            {row.rank !== null && <span aria-label={`Overall rank ${row.rank}`} className="flex h-8 min-w-8 shrink-0 items-center justify-center rounded-full bg-england-navy px-1 text-xs font-bold text-white">{row.rank}</span>}
            <div className="min-w-0 flex-1">
              <h3 className="break-words text-base font-bold text-england-navy">{name}</h3>
              {row.bot_country_code && <div className="mt-1 text-xs text-slate-600"><CountryLabel code={row.bot_country_code} /></div>}
              <p className="mt-2 text-sm font-semibold text-slate-700">{row.formation}{row.bot_style ? ' · ' + BOT_STYLE_LABELS[row.bot_style] : ''}</p>
              {state && <p className="mt-1 text-xs text-slate-500">{formatSquadSummaryLine(state)}</p>}
              <p className="mt-1 text-xs text-slate-500">{row.score ? formatScoreBreakdown(row.score) + ' · ' : ''}Posted {new Date(row.created_at).toLocaleDateString()}</p>
            </div>
            {row.score && <span className="shrink-0 rounded-full bg-white px-2 py-1 text-xs font-bold text-england-red">{row.score.total} pts</span>}
          </div>
          <a href={buildSquadUrl(row.squad_param)} className="mt-3 inline-block rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-england-red hover:bg-red-50">View {name}’s squad</a>
        </li>
      })}
    </ol>
    {page?.nextCursor && <div className="mt-5 text-center"><button type="button" disabled={busy} onClick={() => void loadMore()} className="rounded-lg bg-england-navy px-6 py-3 font-semibold text-white disabled:opacity-50">{busy ? 'Loading more…' : 'Load more'}</button></div>}
  </section>
}
