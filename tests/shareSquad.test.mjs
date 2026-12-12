import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

const server = await createServer({
  configFile: false, optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, watch: null },
})
after(() => server.close())
const load = path => server.ssrLoadModule(path)
const { decodeSquadFromUrl: decode, encodeSquadToUrl } = await load('/src/utils/shareSquad.ts')
const { decodeSquadParam: meta } = await load('/api/squadMeta.ts')
const { PLAYERS } = await load('/src/data/players.ts')
const { FORMATIONS, createEmptyStartingXI } = await load('/src/utils/squadRules.ts')
const keepers = PLAYERS.filter(p => p.position === 'GK').map(p => p.id)
const outfield = PLAYERS.filter(p => p.position !== 'GK').map(p => p.id)
const [gk] = keepers
const custom = { i: 'custom:abc', n: 'José Test', p: 'MID', sp: 'CM' }
const base = { f: '4-3-3', s: [gk, custom.i], xi: { gk }, c: custom.i, cp: [custom] }
const encode = obj => Buffer.from(JSON.stringify(obj)).toString('base64')

test('partial drafts and Unicode custom picks work in both previews', () => {
  const state = decode(encode(base))
  assert.equal(state.startingXI.gk, gk)
  assert.equal(state.startingXI.lb, null)
  assert.deepEqual(decode(encodeSquadToUrl(state)), state)
  assert.equal(meta(encode(base)).captainLabel, custom.n)
  assert.ok(decode(encode({ f: base.f, s: [] })))
})

test('full squads round-trip in all formations', () => {
  const selectedIds = [...keepers.slice(0, 3), ...outfield.slice(0, 23)]
  for (const formation of FORMATIONS) {
    const startingXI = createEmptyStartingXI(formation)
    Object.keys(startingXI).forEach((key, index) => {
      startingXI[key] = index ? outfield[index - 1] : gk
    })
    const state = { formation, startingXI, selectedIds, captainId: gk }
    assert.deepEqual(decode(encodeSquadToUrl(state)), state)
    assert.equal(meta(encodeSquadToUrl(state)).starterLabels.length, 11)
  }
})

test('both previews reject malformed links, rosters, lineups and custom data', () => {
  const invalid = [
    { f: 'unknown' }, { s: [gk, gk, custom.i] }, { s: [...base.s, 1] },
    { s: [...base.s, 'constructor'] }, { s: [...base.s, 'unknown'] },
    { s: [...base.s, ...outfield.slice(0, 25)] }, { s: [...keepers.slice(0, 4), custom.i] },
    { c: outfield[0] }, { xi: { gk, lb: gk } }, { xi: { bad: null } },
    { xi: { gk: keepers[1] } }, { xi: [] }, { xi: null },
    { cp: [] }, { cp: [custom, custom] }, { cp: null },
    { cp: [{ ...custom, i: gk }] }, { cp: [{ ...custom, n: ' ' }] },
    { cp: [{ ...custom, sp: 'GK' }] }, { cp: [{ ...custom, p: 'FWD', sp: 'X' }] },
  ]
  for (const value of ['!', 'A'.repeat(8193), encode(null), ...invalid.map(p => encode({ ...base, ...p }))]) {
    assert.equal(decode(value), null)
    assert.equal(meta(value), null)
  }
})
