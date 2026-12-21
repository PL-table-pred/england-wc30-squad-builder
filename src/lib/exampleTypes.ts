import type { BotStyle } from './generateBotSquad'

export const EXAMPLE_COUNTRIES = {
  GB: 'United Kingdom', BG: 'Bulgaria', IE: 'Ireland', DE: 'Germany',
  FR: 'France', ES: 'Spain', NL: 'Netherlands', IT: 'Italy', PT: 'Portugal',
  US: 'United States', CA: 'Canada', AU: 'Australia',
} as const
export type ExampleCountry = keyof typeof EXAMPLE_COUNTRIES
export function isExampleCountry(value: unknown): value is ExampleCountry {
  return typeof value === 'string' && Object.hasOwn(EXAMPLE_COUNTRIES, value)
}
export interface ExampleEntry {
  id: string
  squad_param: string
  bot_name: string
  bot_style: BotStyle
  bot_country_code: ExampleCountry
  bot_formation: string
  example_order: number
}
export interface ExamplePage {
  entries: ExampleEntry[]
  total: number
  libraryTotal: number
  nextCursor: number | null
  snapshot: number
}
