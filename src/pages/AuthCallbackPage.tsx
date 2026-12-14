import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { getSupabase } from '../lib/supabase'

export function AuthCallbackPage() {
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const supabase = getSupabase()
    if (!supabase) {
      setError('Supabase is not configured.')
      return
    }

    let cancelled = false
    let finished = false
    const params = new URLSearchParams(window.location.search)
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''))
    const isRecovery = params.get('type') === 'recovery' || hashParams.get('type') === 'recovery'

    const finish = (path: string) => {
      if (cancelled || finished) return
      finished = true
      navigate(path, { replace: true })
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        finish('/reset-password')
        return
      }
      if (session && (event === 'SIGNED_IN' || event === 'INITIAL_SESSION')) {
        finish(isRecovery ? '/reset-password' : '/')
      }
    })

    void (async () => {
      // detectSessionInUrl exchanges PKCE codes during client initialization.
      // getSession waits for it; exchanging the same code again races the client.
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession()

      if (sessionError) {
        if (!cancelled) {
          setError(sessionError.message)
        }
        return
      }

      if (session) {
        finish(isRecovery ? '/reset-password' : '/')
        return
      }

      if (!cancelled) {
        setError('Could not complete sign-in. Try logging in with your email and password.')
      }
    })()

    return () => {
      cancelled = true
      subscription.unsubscribe()
    }
  }, [navigate])

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        {error ? (
          <>
            <h1 className="text-lg font-bold text-england-navy">Sign-in problem</h1>
            <p className="mt-2 text-sm text-rose-600">{error}</p>
            <Link
              to="/login"
              className="mt-4 inline-block text-sm font-semibold text-england-red hover:underline"
            >
              Go to log in
            </Link>
          </>
        ) : (
          <>
            <h1 className="text-lg font-bold text-england-navy">Confirming your account…</h1>
            <p className="mt-2 text-sm text-slate-500">You will be redirected shortly.</p>
          </>
        )}
      </div>
    </div>
  )
}
