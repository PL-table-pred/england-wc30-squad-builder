import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { Header } from '../components/Header'
import { SiteFooter } from '../components/SiteFooter'
import { useAuth } from '../contexts/AuthContext'
import { fetchMySquads, type MySquads } from '../lib/mySquads'
import { buildSquadUrl, decodeSquadFromUrl } from '../utils/shareSquad'

export function MySquadsPage() {
  const { user, loading } = useAuth()
  const [data, setData] = useState<MySquads | null>(null)
  const [error, setError] = useState('')
  const navigate = useNavigate()
  useEffect(() => {
    let active = true
    setData(null)
    setError('')
    if (user) void fetchMySquads().then(result => { if (active) setData(result) })
      .catch(() => { if (active) setError('Could not load your squads. Reload to try again.') })
    return () => { active = false }
  }, [user?.id])
  if (!loading && !user) return <Navigate to="/login?redirect=%2Fmy-squads" replace />
  function restore() {
    const state = data?.draft && decodeSquadFromUrl(data.draft.squad_param)
    if (!state) { setError('This saved draft cannot be opened. Your current draft is unchanged.'); return }
    if (window.confirm('Replace the draft on this device with your account draft?')) {
      navigate('/#builder', { state: { savedSquad: state } })
    }
  }
  return <div className="min-h-screen bg-slate-50"><Header />
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-8 text-england-navy">
      <h1 className="text-3xl font-bold">My squads</h1>
      <p>Your account draft is saved when you select “Save to account” in the builder. Your device draft saves automatically.</p>
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p role="status">Loading your squads…</p>}
      {data && <>
        <section className="rounded-xl bg-white p-5 shadow-sm"><h2 className="text-xl font-bold">Account draft</h2>
          {data.draft ? <><p className="my-3">Saved {new Date(data.draft.updated_at).toLocaleString()}</p>
            <button type="button" className="rounded-lg bg-england-red px-4 py-2 font-semibold text-white" onClick={restore}>Load account draft</button></>
            : <p className="mt-3">No account draft yet. <Link className="underline" to="/#builder">Build a squad and save it.</Link></p>}
        </section>
        <section><h2 className="text-xl font-bold">Your public predictions</h2>
          <p className="my-3 text-sm">Up to 5 different submissions per 24 hours. Identical squads share one public leaderboard entry.</p>
          {data.predictions.length ? <ul className="space-y-3">{data.predictions.map(row => <li key={row.squad_param}>
            <a className="block rounded-lg bg-white p-4 underline" href={buildSquadUrl(row.squad_param)}>View prediction · {new Date(row.created_at).toLocaleString()}</a>
          </li>)}</ul> : <p>You haven’t posted a prediction yet.</p>}
        </section>
      </>}
    </main><SiteFooter /></div>
}
