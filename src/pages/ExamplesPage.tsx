import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Header } from '../components/Header'
import { SiteFooter } from '../components/SiteFooter'
import { CountryLabel } from '../components/CountryLabel'
import { BOT_STYLES, BOT_STYLE_LABELS, type BotStyle } from '../lib/generateBotSquad'
import { fetchExamplePage } from '../lib/examples'
import type { ExampleEntry } from '../lib/exampleTypes'
import { FORMATIONS, isFormation } from '../utils/squadRules'
import { buildSquadUrl, decodeSquadFromUrl } from '../utils/shareSquad'
import { PLAYERS_BY_ID } from '../data/players'

export function ExamplesPage() {
  const [params, setParams] = useSearchParams()
  const rawStyle = params.get('style')
  const style = BOT_STYLES.includes(rawStyle as BotStyle) ? rawStyle as BotStyle : undefined
  const rawFormation = params.get('formation')
  const formation = rawFormation && isFormation(rawFormation) ? rawFormation : undefined
  const [entries, setEntries] = useState<ExampleEntry[]>([])
  const [total, setTotal] = useState<number | null>(null)
  const [cursor, setCursor] = useState<number | null>(null)
  const [snapshot, setSnapshot] = useState<number | undefined>()
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)
  const latest = useRef(0)
  const morePending = useRef(false)

  useEffect(() => {
    const request = ++latest.current
    morePending.current = false
    setEntries([]); setTotal(null); setCursor(null); setSnapshot(undefined); setBusy(true); setError(null)
    void fetchExamplePage({ style, formation }).then(page => {
      if (request !== latest.current) return
      setEntries(page.entries); setTotal(page.total); setCursor(page.nextCursor); setSnapshot(page.snapshot)
    }).catch(() => {
      if (request === latest.current) setError('Could not load examples. Please retry.')
    }).finally(() => { if (request === latest.current) setBusy(false) })
    return () => { latest.current++ }
  }, [style, formation, retry])

  async function loadMore() {
    if (busy || morePending.current || cursor === null) return
    morePending.current = true
    const request = ++latest.current
    setBusy(true); setError(null)
    try {
      const page = await fetchExamplePage({ style, formation, after: cursor, snapshot })
      if (request !== latest.current) return
      setEntries(current => [...current, ...page.entries.filter(entry => !current.some(row => row.id === entry.id))])
      setTotal(page.total); setCursor(page.nextCursor); setSnapshot(page.snapshot)
    } catch { if (request === latest.current) setError('Could not load more examples. Your current results are kept.') }
    finally { if (request === latest.current) { setBusy(false); morePending.current = false } }
  }
  function filter(key: string, value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value); else next.delete(key)
    setParams(next)
  }
  return <div className="flex min-h-screen flex-col bg-slate-50">
    <Header />
    <main className="mx-auto w-full max-w-5xl flex-1 space-y-6 px-4 py-8 sm:px-6">
      <div>
        <h2 className="text-3xl font-extrabold text-england-navy">Explore example squads</h2>
        <p className="mt-2 max-w-3xl text-slate-600">Discover different takes on England’s 2030 squad. These generated examples use fictional personas and show balanced, youth-focused, and experienced selections.</p>
        <div className="mt-4 flex flex-wrap gap-4 text-sm font-semibold">
          <Link to="/#builder" className="text-england-red underline">Build your own squad</Link>
          <Link to="/leaderboard" className="text-england-navy underline">Community leaderboard</Link>
        </div>
      </div>
      <div className="flex flex-wrap gap-4 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-1 flex-col gap-1 text-sm font-semibold text-england-navy">
          <label htmlFor="example-style">Selection style</label>
          <select id="example-style" className="min-w-40 rounded-lg border border-slate-300 bg-white p-2" value={style ?? ''} onChange={event => filter('style', event.target.value)}>
            <option value="">All styles</option>
            {BOT_STYLES.map(value => <option key={value} value={value}>{BOT_STYLE_LABELS[value]}</option>)}
          </select>
        </div>
        <div className="flex flex-1 flex-col gap-1 text-sm font-semibold text-england-navy">
          <label htmlFor="example-formation">Formation</label>
          <select id="example-formation" className="min-w-40 rounded-lg border border-slate-300 bg-white p-2" value={formation ?? ''} onChange={event => filter('formation', event.target.value)}>
            <option value="">All formations</option>
            {FORMATIONS.map(value => <option key={value}>{value}</option>)}
          </select>
        </div>
      </div>
      <p role="status" aria-live="polite" className="text-sm text-slate-600">
        {total === null ? (busy ? 'Loading examples…' : 'Examples unavailable') : 'Showing ' + entries.length + ' of ' + total + ' matching examples'}
      </p>
      {error && <div role="alert" className="rounded-lg border border-rose-200 bg-white p-4 text-sm text-rose-800">
        {error}{' '}<button disabled={busy} className="font-semibold underline" onClick={() => entries.length ? void loadMore() : setRetry(value => value + 1)}>Retry examples</button>
      </div>}
      {!busy && total === 0 && <p className="rounded-xl bg-white p-6 text-slate-600">No examples match these filters. Try another style or formation.</p>}
      <ul className="grid gap-4 sm:grid-cols-2" aria-label="Example squads" aria-busy={busy}>
        {entries.map(entry => {
          const state = decodeSquadFromUrl(entry.squad_param)
          const captain = state?.captainId ? PLAYERS_BY_ID[state.captainId]?.name : null
          return <li key={entry.id} data-example-id={entry.id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-full bg-violet-50 px-2.5 py-1 text-xs font-semibold text-violet-800">Generated example</span>
              <span className="text-sm font-bold text-england-navy">{entry.bot_formation}</span>
            </div>
            <h3 className="mt-3 text-lg font-bold text-england-navy">{entry.bot_name}</h3>
            <div className="mt-1 text-sm text-slate-600"><CountryLabel code={entry.bot_country_code} /></div>
            <p className="mt-3 text-sm font-semibold text-slate-700">{BOT_STYLE_LABELS[entry.bot_style]}</p>
            <p className="mt-1 text-sm text-slate-500">26 players{captain ? ' · Captain: ' + captain : ''}</p>
            <a href={buildSquadUrl(entry.squad_param)} className="mt-4 inline-block rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-england-red hover:bg-red-50">View {entry.bot_name}’s squad</a>
          </li>
        })}
      </ul>
      {cursor !== null && <div className="text-center"><button type="button" disabled={busy} onClick={() => void loadMore()}
        className="rounded-lg bg-england-navy px-6 py-3 font-semibold text-white disabled:opacity-50">{busy ? 'Loading more…' : 'Load more'}</button></div>}
    </main>
    <SiteFooter />
  </div>
}
