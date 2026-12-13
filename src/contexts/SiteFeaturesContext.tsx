import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useRef,
  type ReactNode,
} from 'react'
import { fetchContestSettings, isSiteSettings, type SiteSettings } from '../lib/admin'
import { DEFAULT_SITE_SETTINGS, filterPlayersBySettings } from '../lib/playerPool'
import { isSupabaseConfigured } from '../lib/supabase'
import type { Player } from '../types/player'

interface SiteFeaturesContextValue {
  settings: SiteSettings
  loading: boolean
  failed: boolean
  applySettings: (value: SiteSettings | undefined) => void
  availablePlayers: Player[]
  refresh: () => Promise<void>
}

const SiteFeaturesContext = createContext<SiteFeaturesContextValue | null>(null)

const unavailable: SiteSettings = {
  submissions_locked: true,
  youth_u21_enabled: false,
  youth_u18_enabled: false,
  stats_page_enabled: false,
  blog_enabled: false,
  disabled_player_ids: [],
}

export function SiteFeaturesProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<SiteSettings | null>(
    isSupabaseConfigured() ? null : DEFAULT_SITE_SETTINGS,
  )
  const [failed, setFailed] = useState(false)
  const latest = useRef(0)
  const settings = snapshot ?? unavailable
  const loading = !snapshot && !failed

  const refresh = useCallback(async () => {
    if (!isSupabaseConfigured()) return
    const request = ++latest.current
    try {
      const result = await fetchContestSettings()
      if (request !== latest.current) return
      setSnapshot(result)
      setFailed(false)
    } catch {
      if (request === latest.current) setFailed(true)
    }
  }, [])

  const applySettings = useCallback((value: SiteSettings | undefined) => {
    // A read started before the admin save must not undo the confirmed change.
    latest.current++
    if (isSiteSettings(value)) {
      setSnapshot(value)
      setFailed(false)
    } else {
      setFailed(true)
      void refresh()
    }
  }, [refresh])

  useEffect(() => {
    void refresh()
    const onFocus = () => { void refresh() }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [refresh])

  const availablePlayers = useMemo(() => snapshot ? filterPlayersBySettings(snapshot) : [], [snapshot])

  const value = useMemo(
    () => ({ settings, loading, failed, availablePlayers, refresh, applySettings }),
    [settings, loading, failed, availablePlayers, refresh, applySettings],
  )

  return (
    <SiteFeaturesContext.Provider value={value}>
      {failed && (
        <div role="alert" className="bg-amber-50 p-3 text-center text-sm text-amber-950">
          Could not refresh site settings. Posting is paused.{' '}
          <button type="button" className="font-semibold underline" onClick={() => void refresh()}>Retry</button>
        </div>
      )}
      {children}
    </SiteFeaturesContext.Provider>
  )
}

export function useSiteFeatures(): SiteFeaturesContextValue {
  const ctx = useContext(SiteFeaturesContext)
  if (!ctx) {
    return {
      settings: DEFAULT_SITE_SETTINGS,
      loading: false,
      failed: false,
      applySettings: () => undefined,
      availablePlayers: filterPlayersBySettings(DEFAULT_SITE_SETTINGS),
      refresh: async () => undefined,
    }
  }
  return ctx
}
