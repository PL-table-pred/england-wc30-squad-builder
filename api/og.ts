import satori from 'satori'
import { Resvg } from '@resvg/resvg-js'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createElement as h, type CSSProperties, type ReactNode } from 'react'
import { previewMeta } from './squadMeta.js'

const require = createRequire(import.meta.url)
const font = readFileSync(require.resolve('@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff'))

function box(style: CSSProperties, ...children: ReactNode[]) {
  return h('div', { style: { display: 'flex', ...style } }, ...children)
}

function shorten(value: string, limit: number) {
  const chars = Array.from(value.trim())
  return chars.length <= limit ? value : chars.slice(0, limit - 1).join('') + '…'
}

export async function GET(request: Request) {
  const preview = await previewMeta(new URL(request.url).searchParams)
  const squad = preview.squad
  const title = squad ? `England · ${squad.formation}` : shorten(preview.title, 52)
  const subtitle = squad
    ? `${squad.playerCount}/26 players${squad.captainLabel ? '   ·   Captain ' + shorten(squad.captainLabel, 32) : ''}`
    : preview.path === '/' ? 'Pick 26 players, choose your starting XI and share your prediction.'
    : shorten(preview.description, 100)
  const detail = squad?.starterLabels.length
    ? shorten(squad.starterLabels.join('  ·  '), 77)
    : 'England  /  World Cup 2030'
  const flag = box({ width: 76, height: 50, backgroundColor: 'white', position: 'relative' },
    box({ position: 'absolute', top: 20, width: 76, height: 10, backgroundColor: '#ce1124' }),
    box({ position: 'absolute', left: 33, width: 10, height: 50, backgroundColor: '#ce1124' }),
  )
  const card = box({
    width: '100%', height: '100%', flexDirection: 'column', padding: '56px 72px',
    backgroundColor: '#0b1936', color: '#ffffff', borderTop: '14px solid #ce1124',
  },
    box({ alignItems: 'center', justifyContent: 'space-between', fontSize: 34 },
      box({ alignItems: 'center' }, flag, box({ marginLeft: 22, fontWeight: 700 }, 'LionXI')),
      box({ fontSize: 24, color: '#b7c8e8', letterSpacing: 4 }, 'ENGLAND 2030')),
    box({ flexDirection: 'column', flexGrow: 1, justifyContent: 'center' },
      box({ fontSize: title.length > 32 ? 57 : 74, fontWeight: 700, lineHeight: 1.1, lineClamp: 2 }, title),
      box({ fontSize: 34, color: '#dae6ff', marginTop: 24, lineClamp: 2 }, subtitle)),
    box({ borderTop: '2px solid #465775', paddingTop: 24, justifyContent: 'space-between', fontSize: 23 },
      box({ color: '#bfceed', maxWidth: 855, lineClamp: 1 }, detail), box({}, 'lionxi.co')),
  )
  const svg = await satori(card, {
    width: 1200, height: 630, fonts: [{ name: 'Noto Sans', data: font, weight: 400 }],
  })
  const png = new Resvg(svg, { font: { loadSystemFonts: false } }).render().asPng()
  return new Response(new Uint8Array(png), { headers: {
    'Content-Type': 'image/png',
    'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
  } })
}
