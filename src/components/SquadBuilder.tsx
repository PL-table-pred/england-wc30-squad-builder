import { lazy, Suspense, useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { isAdminMode } from '../lib/adminAccess'
import type { UseSquadReturn } from '../hooks/useSquad'
import { FormationPicker } from './FormationPicker'
import { FormationPitch } from './FormationPitch'
import { SelectedSquad } from './SelectedSquad'
import { ShareBar } from './ShareBar'
import { SquadCompare } from './SquadCompare'

const AdminBotMaker = lazy(() => import('./AdminBotMaker').then(m => ({ default: m.AdminBotMaker })))
const AdminReferenceSquad = lazy(() => import('./AdminReferenceSquad').then(m => ({ default: m.AdminReferenceSquad })))
const AdminSecretGate = lazy(() => import('./admin/AdminSecretGate').then(m => ({ default: m.AdminSecretGate })))

type MobileTab = 'pitch' | 'squad'

interface SquadBuilderProps {
  squad: UseSquadReturn
}

export function SquadBuilder({ squad }: SquadBuilderProps) {
  const { isAdmin, isProfileAdmin, loading, profileLoading } = useAuth()
  const [mobileTab, setMobileTab] = useState<MobileTab>('pitch')

  const showAdminSection = isAdminMode() && isAdmin
  const needsAdminUnlock = isAdminMode() && !isAdmin && !loading && !profileLoading

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return
      const target = e.target as HTMLElement
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') {
        return
      }
      if (e.key === 'z' && !e.shiftKey) {
        e.preventDefault()
        squad.undo()
      } else if (e.key === 'y' || (e.key === 'z' && e.shiftKey)) {
        e.preventDefault()
        squad.redo()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [squad])

  const tabs: { id: MobileTab; label: string }[] = [
    { id: 'pitch', label: 'Pitch' },
    { id: 'squad', label: 'Squad' },
  ]

  return (
    <section id="builder" className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <div className="mb-6">
        <FormationPicker squad={squad} />
      </div>

      {needsAdminUnlock && (
        <div className="mb-6">
          <Suspense fallback={<p>Loading admin tools…</p>}>
            <AdminSecretGate />
          </Suspense>
        </div>
      )}

      {showAdminSection && (
        <div className="mb-6 space-y-4">
          <Suspense fallback={<p>Loading reference squad…</p>}>
            <AdminReferenceSquad squad={squad} embedded />
          </Suspense>
          <div className="rounded-xl border border-violet-200 bg-violet-50 p-4 shadow-sm">
            <Suspense fallback={<p>Loading bots…</p>}>
              <AdminBotMaker embedded />
            </Suspense>
          </div>
          {!isProfileAdmin && (
            <p className="text-center text-xs text-slate-500">
              Admin tools unlocked with secret for this browser session.
            </p>
          )}
        </div>
      )}

      <ShareBar squad={squad} />
      <SquadCompare squad={squad} />

      <div className="mt-4 lg:hidden">
        <div className="flex rounded-lg bg-slate-100 p-1">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              aria-pressed={mobileTab === tab.id}
              type="button"
              onClick={() => setMobileTab(tab.id)}
              className={[
                'flex-1 rounded-md py-2 text-sm font-semibold transition-colors',
                mobileTab === tab.id
                  ? 'bg-white text-england-red shadow-sm'
                  : 'text-slate-600',
              ].join(' ')}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:mt-6 lg:grid-cols-[1.4fr_1fr] lg:gap-6">
        <div className={`min-h-[480px] lg:block ${mobileTab === 'pitch' ? 'block' : 'hidden'}`}>
          <FormationPitch squad={squad} />
        </div>
        <div className={`min-h-[480px] lg:block ${mobileTab === 'squad' ? 'block' : 'hidden'}`}>
          <SelectedSquad squad={squad} />
        </div>
      </div>
    </section>
  )
}
