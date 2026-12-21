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
const { ENGLAND_PLAYERS: PLAYERS, PLAYERS_BY_ID } = await load('data/players')
const { generateBotSquadState } = await load('lib/generateBotSquad')
const { canAddPlayer, validateSquad, autoAssignStartingXI, FORMATIONS, FORMATION_SLOTS } = await load('utils/squadRules')
const { decodeCompletePrediction, decodeSquadFromUrl, encodeSquadToUrl } = await load('utils/shareSquad')
const { calculateSquadScore } = await load('utils/squadScore')
const { diffSquads } = await load('utils/squadCompare')
const keepers = PLAYERS.filter(p => p.position === 'GK')
const outfield = PLAYERS.filter(p => p.position !== 'GK')
const ref = generateBotSquadState(PLAYERS, { seed: 'prediction-fixture' })
const squad = ref.selectedIds.map(id => PLAYERS_BY_ID[id])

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
  assert.throws(() => generateBotSquadState([...keepers.slice(0, 2), ...outfield]), /goalkeepers/)
  assert.throws(() => generateBotSquadState([...keepers, ...outfield.slice(0, 22)]), /outfield/)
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

test('leaderboard and statistics each use one bounded request and propagate failures', async t => {
  const complete = encodeSquadToUrl(ref)
  const draft = encodeSquadToUrl({ ...ref, captainId: null })
  assert.ok(decodeSquadFromUrl(draft))
  assert.equal(decodeCompletePrediction(draft), null)
  let fail = false
  t.mock.method(globalThis, 'fetch', async input => {
    const url = new URL(input.url ?? input)
    if (fail) return Response.json({ message: 'page failed' }, { status: 400 })
    if (url.pathname.endsWith('/rpc/get_leaderboard')) {
      return Response.json({ reference: { squad_param: complete }, entries: [{ id: '1001', squad_param: complete }] })
    }
    assert.ok(url.pathname.endsWith('/rpc/get_pick_stats'))
    return Response.json({
      humanSubmissions: 1, botSubmissions: 2, formations: { '4-3-3': 1 },
      players: [{ key: 'name:test', label: ['Test', 'GK'], inSquad: 1, inXI: 0, asCaptain: 1 }],
    })
  })
  const { fetchLeaderboard } = await load('lib/leaderboard')
  const { fetchPickStats } = await load('lib/pickStats')
  const { entries } = await fetchLeaderboard()
  assert.equal(globalThis.fetch.mock.callCount(), 1)
  assert.deepEqual(entries.map(row => row.id), ['1001'])
  assert.equal(entries[0].score.total, 215)
  const stats = await fetchPickStats()
  assert.equal(globalThis.fetch.mock.callCount(), 2)
  assert.equal(stats.totalSubmissions, 1)
  assert.equal(stats.formations[0].share, 1)
  assert.equal(stats.topCaptains[0].displayName, 'Test')
  assert.equal(stats.players[0].onBench, 1)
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

test('draft recovery repairs stale IDs, custom roles, duplicate starters and captains', async () => {
  const { recoverDraft } = await load('utils/recoverDraft')
  const gk = keepers[0].id
  const cb = outfield[0].id
  const raw = {
    formation: 'old', selectedIds: [null, 'missing', 'constructor', gk, gk, cb, 'custom:a', 'custom:b'],
    customPlayers: { 'custom:a': { name: 'Example', position: 'MID' }, 'custom:b': { name: 7 } },
    startingXI: { gk, cb1: cb, cb2: cb, st: gk, old: 'missing' }, captainId: 'missing',
  }
  const { state, repaired } = recoverDraft(raw)
  assert.ok(repaired)
  assert.equal(state.formation, '4-3-3')
  assert.deepEqual(state.selectedIds, [gk, cb, 'custom:a'])
  assert.equal(state.customPlayers['custom:a'].subPosition, 'CM')
  assert.equal(state.startingXI.cb2, null)
  assert.equal(state.startingXI.st, null)
  assert.equal(state.captainId, null)
  assert.ok(decodeSquadFromUrl(encodeSquadToUrl(state)))
  assert.equal(recoverDraft(state).repaired, false)
  assert.deepEqual(recoverDraft({ startingXI: { gk } }).state.selectedIds, [gk])
  assert.throws(() => recoverDraft(null))
})


test('paginated leaderboard distinguishes benchmark resets, unscored pages and malformed scores', async t => {
  const complete = encodeSquadToUrl(ref)
  const row = { id: 'public-id', squad_param: complete, created_at: '2026-12-21T00:00:00Z',
    submitter_name: null, bot_name: 'Test Fan', bot_style: 'balanced', bot_country_code: 'GB',
    formation: ref.formation, rank: null, total: null }
  let response = { reset: false, reference: null, referenceVersion: 'none', snapshot: 1,
    total: 1, entries: [row], nextCursor: null }
  let calls = 0
  t.mock.method(globalThis, 'fetch', async input => {
    calls++
    assert.ok(new URL(input.url ?? input).pathname.endsWith('/rpc/get_leaderboard_page'))
    return Response.json(response)
  })
  const { fetchLeaderboardPage } = await load('lib/leaderboardPage')
  let page = await fetchLeaderboardPage()
  assert.ok(!('reset' in page))
  assert.equal(page.entries[0].score, null)
  assert.equal(calls, 1)
  response = { reset: true }
  assert.deepEqual(await fetchLeaderboardPage(), { reset: true })
  response = { reset: false, reference: { squad_param: complete }, referenceVersion: 'set', snapshot: 1,
    total: 1, entries: [{ ...row, rank: 1, total: 215 }], nextCursor: null }
  page = await fetchLeaderboardPage()
  assert.equal(page.entries[0].score.total, 215)
  response.entries[0].total = 999
  await assert.rejects(fetchLeaderboardPage(), /Could not read the leaderboard/)
})
