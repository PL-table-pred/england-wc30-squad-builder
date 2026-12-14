import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useSiteFeatures } from '../contexts/SiteFeaturesContext'
import { buildSquadUrl, decodeSquadFromUrl } from '../utils/shareSquad'
import { formatSquadSummaryLine } from '../lib/customPlayers'
import { formatScoreBreakdown } from '../utils/squadScore'
import { fetchLeaderboard } from '../lib/leaderboard'
import { isSupabaseConfigured, type LeaderboardEntry, type ReferenceSquadRow } from '../lib/supabase'

function squadSummary(squadParam: string): string {
  const state = decodeSquadFromUrl(squadParam)
  if (!state) return 'Invalid squad'
  return formatSquadSummaryLine(state)
}

interface LeaderboardProps {
  refreshKey?: number
}

export function Leaderboard({ refreshKey = 0 }: LeaderboardProps) {
  const { settings: siteSettings, loading: checking, failed: settingsFailed } = useSiteFeatures()
  const [entries, setEntries] = useState<LeaderboardEntry[]>([])
  const [reference, setReference] = useState<ReferenceSquadRow | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [examples, setExamples] = useState(false)
  const configured = isSupabaseConfigured()

  const latest = useRef(0)
  const load = useCallback(async () => {
    const request = ++latest.current
    if (!configured) {
      setLoading(false)
      return
    }
    setLoading(true)
    setFailed(false)
    try {
      const result = await fetchLeaderboard(15, examples)
      if (request !== latest.current) return
      setEntries(result.entries)
      setReference(result.reference)
    } catch {
      if (request !== latest.current) return
      setReference(null)
      setFailed(true)
    } finally {
      if (request === latest.current) setLoading(false)
    }
  }, [configured, examples])

  useEffect(() => {
    void load()
  }, [load, refreshKey])

  if (!configured) {
    return (
      <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-white p-4 text-sm text-slate-500">
        Community leaderboard requires Supabase. Add <code className="text-xs">VITE_SUPABASE_URL</code> and{' '}
        <code className="text-xs">VITE_SUPABASE_ANON_KEY</code> to your <code className="text-xs">.env</code> file.
      </div>
    )
  }

  return (
    <div id="leaderboard" className="scroll-mt-24 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-lg font-bold text-england-navy">Community Leaderboard</h3>
          <p className="text-sm text-slate-500">Compared with an administrator’s benchmark, not an official England selection.</p>
          {reference?.label && (
            <p className="mt-1 text-xs text-slate-400">Reference: {reference.label}</p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {siteSettings.stats_page_enabled && (
            <Link
              to="/stats"
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-england-navy hover:bg-slate-50"
            >
              Most picked →
            </Link>
          )}
          <button
            type="button"
            onClick={() => void load()}
            className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-england-navy hover:bg-slate-200"
          >
            Refresh
          </button>
        </div>
      </div>

      {!checking && !settingsFailed && siteSettings.submissions_locked && (
        <p role="status" className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          Leaderboard submissions are closed. You can still view the rankings.
        </p>
      )}
      <div className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">
        10 pts per matching starter · 5 pts per matching bench player · 30 pts for correct captain
      </div>
      <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={examples} onChange={event => setExamples(event.target.checked)} />Show generated examples instead of community predictions</label>

      {loading ? (
        <p className="mt-4 text-sm text-slate-400">Loading leaderboard…</p>
      ) : failed ? (
        <p role="alert">Could not load the complete leaderboard. Please try again.</p>
      ) : !reference ? (
        <p className="mt-4 text-sm text-slate-400">
          Reference squad not set yet — leaderboard scoring will begin once published.
        </p>
      ) : entries.length === 0 ? (
        <p className="mt-4 text-sm text-slate-400">
          {examples ? 'No eligible generated examples available.' : 'No community predictions yet. Build your squad and be the first to post yours!'}
        </p>
      ) : (
        <ol className="mt-4 space-y-2">
          {entries.map((row, index) => (
            <li key={row.id}>
              <a
                href={buildSquadUrl(row.squad_param)}
                className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 transition-colors hover:border-england-red/30 hover:bg-red-50/50"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-england-navy text-xs font-bold text-white">
                    {index + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-england-navy">
                      {row.submitter_name ?? row.bot_name ?? squadSummary(row.squad_param)}
                    </p>
                    {row.is_bot && <p className="text-xs font-semibold text-slate-600">Generated squad</p>}
                    {row.bot_name && (
                      <p className="truncate text-xs text-slate-500">{squadSummary(row.squad_param)}</p>
                    )}
                    <p className="text-xs text-slate-400">
                      {formatScoreBreakdown(row.score)} · Posted{' '}
                      {new Date(row.created_at).toLocaleDateString()}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 rounded-full bg-white px-3 py-1 text-xs font-bold text-england-red ring-1 ring-slate-200">
                  {row.score.total} pts
                </span>
              </a>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
