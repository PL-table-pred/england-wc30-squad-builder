import { scrollToSection } from '../utils/scroll'
import { Link, useLocation } from 'react-router-dom'
import { useEffect, useRef } from 'react'
import { recordLaunchEvent } from '../lib/launchMetrics'
import { useSquad } from '../hooks/useSquad'
import { trackSquadViewFromUrl } from '../lib/leaderboard'
import { Header } from '../components/Header'
import { SiteFooter } from '../components/SiteFooter'
import { LandingHero } from '../components/LandingHero'
import { SquadBuilder } from '../components/SquadBuilder'

export function HomePage({ shareParam }: { shareParam: string | null }) {
  const location = useLocation()
  const squad = useSquad({ shareParam, initialState: location.state?.savedSquad })
  const counted = useRef(false)
  useEffect(() => {
    if (!squad.isPreview && squad.validation.isComplete && !counted.current) {
      counted.current = true
      recordLaunchEvent('squad_complete')
    }
  }, [squad.isPreview, squad.validation.isComplete])

  useEffect(() => {
    if (squad.isPreview) void trackSquadViewFromUrl()
  }, [squad.isPreview])

  if (shareParam !== null && !squad.isPreview) {
    return (
      <main className="mx-auto max-w-lg p-8 text-england-navy">
        <h1 className="text-xl font-bold">This squad link is invalid</h1>
        <p className="my-4">Your saved squad is unchanged. Ask for a new link or return to your draft.</p>
        <Link className="font-semibold underline" to="/#builder" replace>Open my squad</Link>
      </main>
    )
  }

  const scrollToBuilder = () => {
    scrollToSection(document.getElementById('builder'))
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <Header />
      <LandingHero onStart={scrollToBuilder} />
      <SquadBuilder squad={squad} />
      <SiteFooter />
    </div>
  )
}
