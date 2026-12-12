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
  if (customById.has(id)) return customById.get(id)!
  if (id.startsWith('custom:')) return 'Custom pick'
  const slug = id.split('-').pop() ?? id
  return slug.charAt(0).toUpperCase() + slug.slice(1)
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}
