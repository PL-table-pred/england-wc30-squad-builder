import { useSiteFeatures } from '../contexts/SiteFeaturesContext'
import { useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { submitSquadPrediction } from '../lib/leaderboard'
import { isSupabaseConfigured } from '../lib/supabase'
import { buildSquadUrl, decodeSquadFromUrl, encodeSquadToUrl } from '../utils/shareSquad'
import { STORAGE_KEY } from '../utils/squadRules'
import { downloadSquadImage } from '../utils/exportSquadImage'
import type { UseSquadReturn } from '../hooks/useSquad'
import { SquadExportCard } from './SquadExportCard'
import { useAuth } from '../contexts/AuthContext'
import { saveMySquad } from '../lib/mySquads'
import { recordLaunchEvent } from '../lib/launchMetrics'

interface ShareBarProps {
  squad: UseSquadReturn
  onLeaderboardSubmit?: () => void
}

export function ShareBar({ squad, onLeaderboardSubmit }: ShareBarProps) {
  const { user } = useAuth()
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState<string | null>(null)
  const [saveError, setSaveError] = useState('')
  const navigate = useNavigate()
  const { settings, loading, failed, refresh } = useSiteFeatures()
  const locked = settings.submissions_locked
  const exportRef = useRef<HTMLDivElement>(null)
  const [copied, setCopied] = useState(false)
  const [shareUrl, setShareUrl] = useState('')
  const [confirmReset, setConfirmReset] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const prediction = useMemo(() => encodeSquadToUrl(squad.state), [squad.state])
  const accountPrediction = `${user?.id ?? 'guest'}:${prediction}`
  const [posted, setPosted] = useState<string | null>(null)
  const [failure, setFailure] = useState<{ prediction: string; message: string } | null>(null)
  const submitted = posted === accountPrediction
  const canPost = !loading && !failed && !locked && !squad.isPreview && squad.validation.isComplete && !submitting && !submitted

  const useAsMySquad = () => {
    if (!window.confirm('Replace your saved squad with this squad, including any edits?')) return
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(squad.state))
    } catch {
      window.alert('Could not save this squad. Copy the share link to keep your changes.')
      return
    }
    navigate('/#builder', { replace: true })
  }

  const handleCopyLink = async () => {
    if (!decodeSquadFromUrl(prediction)) {
      window.alert('Cannot create a valid link. Check for duplicate players or long custom names.')
      return
    }
    const url = buildSquadUrl(prediction)
    setShareUrl(url)
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      recordLaunchEvent('share_link')
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  const handleExport = async () => {
    if (!exportRef.current || squad.selectedPlayers.length === 0) return
    setExporting(true)
    try {
      await downloadSquadImage(exportRef.current)
      recordLaunchEvent('png_download')
    } catch {
      window.alert('Could not generate image. Try again.')
    } finally {
      setExporting(false)
    }
  }

  const handleSubmitLeaderboard = async () => {
    if (!canPost) return
    if (!user) { navigate('/login?redirect=%2F%23builder'); return }
    setSubmitting(true)
    setFailure(null)
    try {
      const result = await submitSquadPrediction(prediction)
      if (!result.ok) {
        if (result.error?.includes('Submissions are currently closed')) void refresh()
        setFailure({ prediction: accountPrediction, message: result.error ?? 'Failed to submit' })
        return
      }
      setPosted(accountPrediction)
      recordLaunchEvent('submission')
    } catch {
      setFailure({ prediction: accountPrediction, message: 'Could not post your squad. Please try again.' })
      return
    } finally {
      setSubmitting(false)
    }
    onLeaderboardSubmit?.()
  }

  const handleReset = () => {
    if (!confirmReset) {
      setConfirmReset(true)
      return
    }
    squad.resetSquad()
    setConfirmReset(false)
    setPosted(null)
    setFailure(null)
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div>
          {squad.isPreview ? (
            <>
              <p className="text-sm font-semibold text-england-navy">Shared squad preview</p>
              <p className="mt-1 text-sm text-slate-600">
                Your own squad is safe. Preview edits disappear when you leave or refresh.
              </p>
              <div className="my-3 flex flex-wrap items-center gap-4 text-sm font-semibold">
                <button
                  type="button"
                  onClick={useAsMySquad}
                  disabled={!squad.selectedPlayers.length}
                  className="rounded-lg bg-england-navy px-4 py-2 text-white disabled:opacity-50"
                >
                  Use as my squad
                </button>
                <Link to="/#builder" className="text-england-navy underline">
                  Back to my squad
                </Link>
              </div>
            </>
          ) : squad.repairedDraft && !squad.storageFailed ? (
            <p role="status" className="text-sm font-semibold text-amber-900">
              We repaired your saved squad. Review the picks before editing. Your next edit will save the repaired version.
            </p>
          ) : squad.storageFailed ? (
            <p role="alert" className="text-sm font-semibold text-rose-700">
              Browser storage failed. Copy the share link before leaving to keep your changes.
            </p>
          ) : (
            <p className="text-sm font-semibold text-england-navy">Your draft is auto-saved on this device</p>
          )}
          <p role="status" className={locked ? 'mt-2 text-sm font-semibold text-amber-900' : 'text-xs text-slate-600'}>
            {loading ? 'Checking submission status…'
              : failed ? 'Posting is unavailable. You can still share and download your squad.'
              : locked
              ? 'Leaderboard submissions are closed. You can still edit, share and download your squad.'
              : squad.isPreview
              ? 'Select “Use as my squad” before posting to the leaderboard.'
              : squad.validation.isComplete
              ? 'Copy the link for rich previews on Twitter/WhatsApp — or download a PNG. Post to the leaderboard when ready.'
              : 'Complete your 26-man squad, fill the starting XI and pick a captain to post to the leaderboard.'}
          </p>
          {!locked && failure?.prediction === accountPrediction && <p role="alert" className="mt-1 text-xs text-rose-600">{failure.message}</p>}
          {saveError && <p role="alert" className="mt-1 text-xs text-rose-600">{saveError}</p>}
          {shareUrl === buildSquadUrl(prediction) && <div className="mt-3 max-w-lg text-sm">
            <label className="block font-semibold" htmlFor="share-url">Your share link</label>
            <input id="share-url" readOnly value={shareUrl} onFocus={event => event.currentTarget.select()} className="mt-1 w-full rounded border border-slate-300 p-2" />
            <p className="mt-1">{copied ? 'Copied to clipboard.' : 'Select and copy the link if clipboard access is blocked.'} <a className="font-semibold underline" href={shareUrl} target="_blank" rel="noopener noreferrer">Open shared squad</a></p>
          </div>}
          {user && saved === accountPrediction && <p role="status" className="mt-1 text-sm text-green-700">Saved to your account. Open My squads on any device.</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {user && !squad.isPreview && <button type="button" disabled={saving || saved === accountPrediction}
            className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold disabled:opacity-50"
            onClick={() => {
              setSaving(true); setSaveError('')
              void saveMySquad(prediction).then(() => setSaved(accountPrediction))
                .catch(() => setSaveError('Could not save to your account. Your device draft is unchanged. Please try again.'))
                .finally(() => setSaving(false))
            }}>{saving ? 'Saving…' : saved === accountPrediction ? 'Saved to account' : 'Save to account'}</button>}
          <button
            type="button"
            onClick={squad.undo}
            disabled={!squad.canUndo}
            title="Undo (Ctrl+Z)"
            className="rounded-lg bg-slate-100 px-3 py-2 text-sm font-semibold text-england-navy transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Undo
          </button>
          <button
            type="button"
            onClick={squad.redo}
            disabled={!squad.canRedo}
            title="Redo (Ctrl+Y)"
            className="rounded-lg bg-slate-100 px-3 py-2 text-sm font-semibold text-england-navy transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Redo
          </button>
          <button
            type="button"
            onClick={handleExport}
            disabled={squad.selectedPlayers.length === 0 || exporting}
            className="rounded-lg bg-slate-100 px-4 py-2 text-sm font-semibold text-england-navy transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {exporting ? 'Generating…' : 'Download PNG'}
          </button>
          <button
            type="button"
            onClick={handleCopyLink}
            disabled={squad.selectedPlayers.length === 0}
            className="rounded-lg bg-england-red px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {copied ? 'Link copied!' : 'Copy share link'}
          </button>
          {!squad.isPreview && isSupabaseConfigured() && (
            <button
              type="button"
              onClick={handleSubmitLeaderboard}
              disabled={!canPost}
              className="rounded-lg bg-england-navy px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading ? 'Checking…' : failed ? 'Posting unavailable' : locked ? 'Submissions closed' : submitted ? 'Posted!' : submitting ? 'Posting…' : user ? 'Post to leaderboard' : 'Sign in to post'}
            </button>
          )}
          <button
            type="button"
            onClick={handleReset}
            className={[
              'rounded-lg px-4 py-2 text-sm font-semibold transition-colors',
              confirmReset
                ? 'bg-england-red text-white hover:bg-red-700'
                : 'bg-slate-100 text-england-navy hover:bg-slate-200',
            ].join(' ')}
          >
            {confirmReset ? 'Confirm reset' : squad.isPreview ? 'Clear preview' : 'Reset squad'}
          </button>
        </div>
      </div>

      <div className="pointer-events-none fixed left-[-9999px] top-0" aria-hidden="true">
        <div ref={exportRef}>
          <SquadExportCard squad={squad} />
        </div>
      </div>
    </>
  )
}
