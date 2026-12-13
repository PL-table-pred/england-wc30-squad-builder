import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

const server = await createServer({
  configFile: false, optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, watch: null },
  define: {
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://test.invalid'),
    'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('mock'),
  },
})
after(() => server.close())
const load = name => server.ssrLoadModule('/src/' + name + '.ts')
const { PLAYERS, PLAYERS_BY_ID } = await load('data/players')
const { generateBotSquadState } = await load('lib/generateBotSquad')
const { canAddPlayer, validateSquad, autoAssignStartingXI, FORMATIONS, FORMATION_SLOTS } = await load('utils/squadRules')
const { decodeCompletePrediction, decodeSquadFromUrl, encodeSquadToUrl } = await load('utils/shareSquad')
const { calculateSquadScore } = await load('utils/squadScore')
const { diffSquads } = await load('utils/squadCompare')
const keepers = PLAYERS.filter(p => p.position === 'GK')
const outfield = PLAYERS.filter(p => p.position !== 'GK')
const squad = [...keepers.slice(0, 3), ...outfield.slice(0, 23)]
const ref = generateBotSquadState(squad)

test('reserve three keeper places regardless of selection order', () => {
  for (let count = 0; count <= 3; count++) {
    const picked = [...keepers.slice(0, count), ...outfield.slice(0, 23)]
    assert.equal(canAddPlayer(outfield[23], picked).allowed, false)
    assert.equal(canAddPlayer(keepers[count], picked).allowed, count < 3)
  }
})

test('ineligible keeper positions fail completion and shared decoding', () => {
  const sub = squad.find(p => p.position !== 'GK' && !Object.values(ref.startingXI).includes(p.id))
  const spare = keepers.find(p => p.id !== ref.startingXI.gk)
  for (const patch of [{ gk: sub.id }, { cb1: spare.id }]) {
    const xi = { ...ref.startingXI, ...patch }
    assert.equal(validateSquad(squad, ref.captainId, ref.formation, xi).isComplete, false)
    assert.equal(decodeSquadFromUrl(encodeSquadToUrl({ ...ref, startingXI: xi })), null)
  }
})

test('1,000 bots have one starting keeper and complete squads, including restricted pools', () => {
  for (let i = 0; i < 1000; i++) {
    const state = generateBotSquadState(i % 2 ? squad : PLAYERS)
    assert.equal(PLAYERS_BY_ID[state.startingXI.gk].position, 'GK')
    assert.equal(Object.values(state.startingXI).filter(id => PLAYERS_BY_ID[id].position === 'GK').length, 1)
    assert.ok(decodeCompletePrediction(encodeSquadToUrl(state)))
  }
  assert.throws(() => generateBotSquadState(squad.slice(1)), /goalkeepers/)
  assert.throws(() => generateBotSquadState(squad.slice(0, -1)), /outfield/)
})

test('custom captain and substitute match catalogue players in either direction', () => {
  const captainId = ref.startingXI.gk
  const bench = squad.find(p => !Object.values(ref.startingXI).includes(p.id))
  const original = { ...ref, captainId }
  const customPlayers = {}
  const selectedIds = ref.selectedIds.map(id => {
    if (id !== captainId && id !== bench.id) return id
    const player = PLAYERS_BY_ID[id]
    const key = 'custom:' + id
    customPlayers[key] = { ...player, name: player.name.toUpperCase(), id: key, isCustom: true }
    assert.equal(canAddPlayer(customPlayers[key], [player]).allowed, false)
    return key
  })
  const copy = decodeCompletePrediction(encodeSquadToUrl({
    ...ref, selectedIds, customPlayers, captainId: 'custom:' + captainId,
    startingXI: { ...ref.startingXI, gk: 'custom:' + captainId },
  }))
  assert.ok(copy)
  const comparison = diffSquads(copy, original)
  assert.equal(comparison.shared.length, 26)
  assert.equal(comparison.sameCaptain, true)
  assert.equal(comparison.onlyA.length + comparison.onlyB.length, 0)
  assert.equal(calculateSquadScore(original, copy).total, 215)
  assert.equal(calculateSquadScore(copy, original).total, 215)
})

test('leaderboard requests one ranked page while stats paginate and reject partial fetches', async t => {
  const complete = encodeSquadToUrl(ref)
  const draft = encodeSquadToUrl({ ...ref, captainId: null })
  assert.ok(decodeSquadFromUrl(draft))
  assert.equal(decodeCompletePrediction(draft), null)
  const rows = Array.from({ length: 1002 }, (_, index) => ({
    id: String(index).padStart(4, '0'), created_at: new Date(2000000 - index * 1000).toISOString(),
    squad_param: index === 1001 ? complete : draft,
  }))
  let fail = false
  t.mock.method(globalThis, 'fetch', async input => {
    const url = new URL(input.url ?? input)
    if (url.pathname.endsWith('/rpc/get_leaderboard')) {
      if (fail) return Response.json({ message: 'page failed' }, { status: 400 })
      return Response.json({ reference: { squad_param: complete }, entries: [rows[1001]] })
    }
    const cursor = url.searchParams.get('id')
    if (cursor && fail) return Response.json({ message: 'page failed' }, { status: 400 })
    const from = cursor ? Number(cursor.slice(3)) + 1 : 0
    return Response.json(rows.slice(from, from + 300))
  })
  const { fetchLeaderboard } = await load('lib/leaderboard')
  const { fetchPickStats } = await load('lib/pickStats')
  const { entries } = await fetchLeaderboard()
  assert.equal(globalThis.fetch.mock.callCount(), 1)
  assert.deepEqual(entries.map(row => row.id), ['1001'])
  assert.equal(entries[0].score.total, 215)
  assert.equal((await fetchPickStats()).totalSubmissions, 1)
  fail = true
  await assert.rejects(fetchLeaderboard(), /page failed/)
  await assert.rejects(fetchPickStats(), /page failed/)
})

test('custom names and catalogue aliases cannot be selected or shared twice', () => {
  const first = { ...keepers[0], id: 'custom:one', isCustom: true, name: "José O'Neil" }
  const second = { ...first, id: 'custom:two', name: 'JOSE   O’NEIL' }
  assert.equal(canAddPlayer(second, [first]).allowed, false)
  const alias = { ...second, name: keepers[0].name }
  for (const [a, b] of [[first, second], [keepers[0], alias]]) {
    const encoded = encodeSquadToUrl({
      formation: '4-3-3', startingXI: {}, captainId: null, selectedIds: [a.id, b.id],
      customPlayers: { [a.id]: a, [b.id]: b },
    })
    assert.equal(decodeSquadFromUrl(encoded), null)
  }
})

test('excluding bots changes the denominator and all pick counts', async () => {
  const { aggregateSquads } = await load('utils/aggregatePicks')
  const bot = { ...ref, _isBot: true, formation: ref.formation === '4-3-3' ? '4-4-2' : '4-3-3' }
  const all = aggregateSquads([ref, bot], { includeBots: true })
  assert.equal(all.totalSubmissions, 2)
  assert.equal(all.formations[0].share, 0.5)
  const human = aggregateSquads([ref, bot], { includeBots: false })
  assert.equal(human.totalSubmissions, 1)
  assert.equal(human.formations.length, 1)
  assert.equal(human.formations[0].share, 1)
  assert.equal(human.topCaptains[0].asCaptain, 1)
  assert.ok(human.players.every(p => p.inSquad === 1))
  assert.equal(aggregateSquads([bot]).totalSubmissions, 0)
})

test('failed reference requests differ from a missing reference', async t => {
  const { fetchLeaderboard } = await load('lib/leaderboard')
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ message: 'unavailable' }, { status: 400 }))
  await assert.rejects(fetchLeaderboard(), /unavailable/)
  fetch.mock.mockImplementation(async () => Response.json({ reference: null, entries: [] }))
  assert.deepEqual(await fetchLeaderboard(), { entries: [], reference: null })
})

test('view tracking distinguishes similar squads, retries failures and deduplicates concurrent visits', async t => {
  const { trackSquadViewFromUrl } = await load('lib/leaderboard')
  const a = encodeSquadToUrl(ref)
  const b = encodeSquadToUrl({ ...ref, captainId: ref.selectedIds.find(id => id !== ref.captainId) })
  assert.equal(a.slice(0, 64), b.slice(0, 64))
  const storage = new Map()
  const visit = param => {
    globalThis.window.location.search = '?' + new URLSearchParams({ s: param })
    return trackSquadViewFromUrl()
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  t.after(() => {
    delete globalThis.window
    if (original) Object.defineProperty(globalThis, 'sessionStorage', original)
    else delete globalThis.sessionStorage
  })
  globalThis.window = { location: {} }
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true, value: { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage) },
  })
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    calls++
    return calls === 1 ? Response.json({ message: 'retry' }, { status: 400 }) : new Response(null, { status: 204 })
  })
  await visit(a)
  assert.equal(storage.size, 0)
  await Promise.all([visit(a), visit(a)])
  await visit(a)
  await visit(b)
  assert.equal(calls, 3)
  assert.equal(storage.size, 2)
})

test('formation changes move a flexible midfielder to keep all three starters', () => {
  const mids = ['CM', 'CAM', 'CDM'].map(sp => PLAYERS.find(p => p.subPosition === sp))
  const xi = autoAssignStartingXI('3-5-2', mids, { cm1: mids[0].id, cm2: mids[1].id })
  assert.deepEqual(new Set([xi.cm1, xi.cm2, xi.cm3]), new Set(mids.map(p => p.id)))
  for (const formation of FORMATIONS) {
    const slots = FORMATION_SLOTS[formation]
    const players = slots.map(({ subPositions }, i) => ({ id: String(i), subPosition: subPositions[0] }))
    const result = autoAssignStartingXI(formation, players.reverse())
    assert.equal(new Set(Object.values(result)).size, 11)
    assert.ok(Object.values(result).every(Boolean))
    assert.deepEqual(autoAssignStartingXI(formation, players, result), result)
  }
})

test('custom names fit a full share link even with escaped or multibyte characters', async () => {
  const { createCustomPlayer } = await load('lib/customPlayers')
  for (const name of ['x'.repeat(65), '⚽'.repeat(22), '"'.repeat(33)]) {
    assert.equal(canAddPlayer(createCustomPlayer(name, 'MID', 'CM'), []).allowed, false)
  }
  const players = squad.map((p, index) => createCustomPlayer(String(index).padStart(2, '0') + 'x'.repeat(62), p.position, p.subPosition))
  assert.ok(players.every((p, i) => canAddPlayer(p, players.slice(0, i)).allowed))
  const state = {
    ...ref, selectedIds: players.map(p => p.id), captainId: players[0].id,
    customPlayers: Object.fromEntries(players.map(p => [p.id, p])),
    startingXI: Object.fromEntries(Object.entries(ref.startingXI).map(([k, id]) =>
      [k, players[squad.findIndex(p => p.id === id)].id])),
  }
  assert.ok(decodeCompletePrediction(encodeSquadToUrl(state)))
})
