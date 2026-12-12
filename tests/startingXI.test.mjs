import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, watch: null } })
after(() => server.close())
const { FORMATIONS, FORMATION_SLOTS, validateSquad } = await server.ssrLoadModule('/src/utils/squadRules.ts')
const players = Array.from({ length: 26 }, (_, i) => ({
  id: String(i), position: i < 3 ? 'GK' : 'MID',
}))

for (const formation of FORMATIONS) {
  test(`Only a full, distinct starting XI completes ${formation}`, () => {
    const slots = FORMATION_SLOTS[formation]
    const xi = Object.fromEntries(slots.map(({ id }, i) => [id, i === 0 ? '0' : String(i + 2)]))
    const check = lineup => validateSquad(players, '0', formation, lineup)
    assert.equal(check({}).isComplete, false)
    assert.equal(check(xi).isComplete, true)
    for (const replacement of [null, xi[slots[1].id], 'unknown']) {
      const result = check({ ...xi, [slots[0].id]: replacement, extra: '0' })
      assert.equal(result.isComplete, false)
      assert.match(result.messages.join(' '), /10\/11/)
    }
  })
}

test('formation changes leave incompatible players on the bench', async () => {
  const { autoAssignStartingXI } = await server.ssrLoadModule('/src/utils/squadRules.ts')
  const players = [
    { id: 'keeper', subPosition: 'GK' },
    { id: 'wingback', subPosition: 'LB' },
    { id: 'striker', subPosition: 'ST' },
    { id: 'second', subPosition: 'ST' },
  ]
  const previous = { gk: 'keeper', lwb: 'wingback', st: 'striker', cb1: 'second' }
  const xi = autoAssignStartingXI('4-3-3', players, previous)
  assert.equal(xi.gk, 'keeper')
  assert.equal(xi.lb, 'wingback')
  assert.equal(xi.st, 'striker')
  assert.equal(xi.cb1, null)
  assert.equal(Object.values(xi).filter(Boolean).length, 3)
})

test('selection prevents duplicates, a fourth keeper and a 27th player', async () => {
  const { canAddPlayer } = await server.ssrLoadModule('/src/utils/squadRules.ts')
  const extra = { id: 'extra', position: 'GK' }
  assert.equal(canAddPlayer(extra, players.slice(0, 2)).allowed, true)
  assert.equal(canAddPlayer(extra, players.slice(0, 3)).allowed, false)
  assert.equal(canAddPlayer(players[0], players.slice(0, 1)).allowed, false)
  assert.equal(canAddPlayer({ ...extra, position: 'DEF' }, players).allowed, false)
})

test('scoring distinguishes starting XI, bench and captain points', async () => {
  const { calculateSquadScore } = await server.ssrLoadModule('/src/utils/squadScore.ts')
  const selectedIds = players.map(p => p.id)
  const startingXI = Object.fromEntries(FORMATION_SLOTS['4-3-3'].map((slot, i) =>
    [slot.id, selectedIds[i === 0 ? 0 : i + 2]]))
  const ref = { formation: '4-3-3', selectedIds, startingXI, captainId: '0' }
  assert.equal(calculateSquadScore(ref, ref).total, 215)
  const swapped = { ...ref, startingXI: { ...startingXI, gk: '1' }, captainId: '1' }
  assert.deepEqual(calculateSquadScore(swapped, ref), {
    xiMatches: 10, benchMatches: 14, captainMatch: false,
    xiPoints: 100, benchPoints: 70, captainPoints: 0, total: 170,
  })
  assert.equal(calculateSquadScore({ selectedIds: [], startingXI: {}, captainId: null }, ref).total, 0)
})
