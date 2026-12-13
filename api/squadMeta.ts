import { PLAYERS_BY_ID } from '../src/data/players'
import { decodeSquadFromUrl } from '../src/utils/shareSquad'

export interface SquadShareMeta {
  formation: string
  playerCount: number
  captainLabel: string | null
  starterLabels: string[]
}

export function decodeSquadParam(encoded: string): SquadShareMeta | null {
  const state = decodeSquadFromUrl(encoded)
  if (!state) return null
  const customById = new Map(
    Object.values(state.customPlayers ?? {}).map(player => [player.id, player.name]),
  )
  return {
    formation: state.formation,
    playerCount: state.selectedIds.length,
    captainLabel: state.captainId ? labelForId(state.captainId, customById) : null,
    starterLabels: Object.values(state.startingXI)
      .filter((id): id is string => id !== null)
      .map(id => labelForId(id, customById)),
  }
}

function labelForId(id: string, customById: Map<string, string>): string {
  return customById.get(id) ?? PLAYERS_BY_ID[id]?.name ?? 'Custom pick'
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

const pages = new Map([
  ['leaderboard', ['Squad leaderboard', 'Compare England squad predictions and see how fans rank.']],
  ['stats', ['Most picked players', 'See which England players fans pick most often for 2030.']],
  ['blog', ['LionXI blog', 'Read about England players and World Cup squad predictions.']],
  ['about', ['About LionXI', 'Learn how the England 2030 squad builder works.']],
  ['contact', ['Contact LionXI', 'Send feedback or report a problem with the squad builder.']],
  ['privacy', ['Privacy policy', 'How LionXI handles your data and saved predictions.']],
  ['terms', ['Terms of use', 'Read the terms for using LionXI and sharing predictions.']],
])

// Vercel Edge exposes configured environment variables through process.env.
declare const process: { env: { VITE_SUPABASE_URL?: string; VITE_SUPABASE_ANON_KEY?: string } }

async function publishedPost(slug: string) {
  const url = process.env.VITE_SUPABASE_URL
  const key = process.env.VITE_SUPABASE_ANON_KEY
  if (!url || !key) return null
  try {
    const signal = AbortSignal.timeout(2000)
    const settings = await fetch(url + '/rest/v1/rpc/get_contest_settings', {
      method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' },
      body: '{}', signal,
    })
    if (!settings.ok || (await settings.json())?.blog_enabled !== true) return null
    const response = await fetch(url + '/rest/v1/rpc/get_published_blog_post', {
      method: 'POST',
      headers: { apikey: key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_slug: slug }),
      signal,
    })
    if (!response.ok) return null
    const post = await response.json()
    if (post?.published === true && post.slug === slug && typeof post.title === 'string') {
      return { title: post.title, excerpt: typeof post.excerpt === 'string' ? post.excerpt : '' }
    }
  } catch {
    // Keep the blog preview available when the content service is offline.
  }
  return null
}

export async function previewMeta(params: URLSearchParams) {
  const page = params.get('page') ?? ''
  const entry = pages.get(page)
  if (entry) {
    const slug = params.get('slug') ?? ''
    const article = page === 'blog' && slug.length <= 200 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)
    const post = article ? await publishedPost(slug) : null
    return {
      title: post?.title || entry[0],
      description: post?.excerpt || entry[1],
      path: '/' + page + (article ? '/' + slug : ''),
      imageQuery: '?page=' + page + (article ? '&slug=' + slug : ''),
      type: post ? 'article' : 'website',
      squad: null,
    }
  }

  const encoded = params.get('s')
  const squad = encoded ? decodeSquadParam(encoded) : null
  const query = squad && encoded ? '?s=' + encodeURIComponent(encoded) : ''
  return {
    title: squad
      ? `England WC '30 squad · ${squad.formation}${squad.captainLabel ? ' · C: ' + squad.captainLabel : ''}`
      : "England WC '30 Squad Builder",
    description: squad
      ? `${squad.playerCount}/26 players selected for England at the 2030 World Cup. View this squad on LionXI.`
      : 'Build your predicted England squad for the 2030 FIFA World Cup. Pick 26 players, set your XI, and share.',
    path: '/' + query,
    imageQuery: query,
    type: 'website',
    squad,
  }
}
