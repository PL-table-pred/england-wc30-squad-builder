import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { createServer } from 'vite'

const sql = file => readFileSync('supabase/migrations/' + file + '.sql', 'utf8')
// Historical ranking/validation coverage; account posting and quotas are tested
// separately against the complete migration chain in launchAccounts.test.mjs.
const migrations = readdirSync('supabase/migrations').filter(name => name.endsWith('.sql') && !name.includes('_launch_accounts') && !name.includes('_launch_metrics')).sort()

test('leaderboard writes enforce the builder rules in PostgreSQL', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  const server = await createServer({
    configFile: false, optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, hmr: false, watch: null },
  })
  t.after(() => server.close())
  const { ENGLAND_PLAYERS: PLAYERS, PLAYERS: CATALOG } = await server.ssrLoadModule('/src/data/players.ts')
  const { FORMATION_SLOTS } = await server.ssrLoadModule('/src/utils/squadRules.ts')
  const { encodeSquadToUrl } = await server.ssrLoadModule('/src/utils/shareSquad.ts')
  const catalog = Object.fromEntries(CATALOG.map(p => [p.id, p.position]))
  // Stub only Supabase's platform objects. Replay the entire application schema.
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS 'SELECT NULL::uuid';
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE ON TABLES TO anon, authenticated;
  `)
  const ids = pos => PLAYERS.filter(p => (p.position === 'GK') === pos).map(p => p.id)
  const s = [...ids(true).slice(0, 3), ...ids(false).slice(0, 23)]
  const submit = async param => (await db.query('SELECT public.submit_squad_prediction($1) AS id', [param])).rows[0].id
  const encode = obj => Buffer.from(JSON.stringify(obj)).toString('base64')
  const f = '4-3-3'
  const xiBefore = Object.fromEntries(FORMATION_SLOTS[f].map(({ id }, i) => [id, i ? s[i+2] : s[0]]))
  const original = { f, xi: xiBefore, s, c: s[0] }
  const reordered = encode({ ...original, s: [...s].reverse() })
  let retained
  for (const file of migrations) {
    if (file.endsWith('_validate_predictions.sql')) {
      retained = await submit(encode(original))
      await db.query('INSERT INTO squad_predictions(squad_param,is_bot,view_count) VALUES ($1,true,3), ($2,false,0)',
        [reordered, 'invalid'])
    }
    await db.exec(sql(file.slice(0, -4)))
  }
  assert.equal((await db.query('SELECT retained_id FROM prediction_duplicate_archive')).rows[0].retained_id, retained)
  assert.equal((await db.query('SELECT count(*)::int AS n FROM squad_predictions WHERE prediction_key IS NULL')).rows[0].n, 1)
  await db.exec("UPDATE app_settings SET value='test-secret' WHERE key='admin_secret'; SET ROLE anon")
  assert.equal(await submit(reordered), retained)
  await db.query('SELECT increment_squad_views($1)', [reordered])
  assert.equal((await db.query('SELECT view_count FROM squad_predictions WHERE id=$1', [retained])).rows[0].view_count, 4)
  assert.notEqual(await submit(encode({ ...original, c: s[1] })), retained)
  const swapped = { ...xiBefore, cb1: xiBefore.cb2, cb2: xiBefore.cb1 }
  assert.notEqual(await submit(encode({ ...original, xi: swapped })), retained)
  const seed = bots => db.query("SELECT seed_qa_bot_squads('test-secret', $1::jsonb) AS result", [JSON.stringify(bots)])
  const seeded = await seed([{ squad_param: reordered, bot_name: 'Duplicate' },
    { squad_param: encode({ ...original, c: s[2] }), bot_name: 'New' }])
  assert.equal(seeded.rows[0].result.created, 1)
  assert.match(seeded.rows[0].result.errors[0], /duplicate/)
  await assert.rejects(db.query('SELECT * FROM prediction_duplicate_archive'), /permission denied/)
  const rules = (await db.query('SELECT public.prediction_catalog() AS rules')).rows[0].rules
  assert.deepEqual(rules.positions, catalog)
  const shapes = rules.slots
  assert.deepEqual(shapes, Object.fromEntries(Object.entries(FORMATION_SLOTS).map(([f, slots]) =>
    [f, slots.map(slot => slot.id)])))
  let base
  for (const [f, slots] of Object.entries(shapes)) {
    const xi = Object.fromEntries(slots.map((slot, i) => [slot, i ? s[i+2] : s[0]]))
    base = { f, s, xi, c: s[0] }
    const param = encodeSquadToUrl({ formation: f, selectedIds: s, startingXI: xi, captainId: s[0] })
    assert.equal(await submit(param), await submit(param))
  }
  const cp = [{ i: 'custom:test', n: 'José Test', p: 'GK', sp: 'GK' }]
  const custom = { ...base, cp, s: s.with(1, cp[0].i) }
  const customId = await submit(encode(custom))
  const replacement = { ...cp[0], i: 'custom:another', n: 'JOSE TEST' }
  assert.equal(await submit(encode({ ...custom, s: s.with(1, replacement.i), cp: [replacement] })), customId)
  const { createCustomPlayer } = await server.ssrLoadModule('/src/lib/customPlayers.ts')
  const large = s.map((_, i) => createCustomPlayer('Example Footballer ' + i,
    i < 3 ? 'GK' : 'MID', i < 3 ? 'GK' : 'CM'))
  const longParam = encodeSquadToUrl({
    formation: base.f, selectedIds: large.map(p => p.id), captainId: large[0].id,
    startingXI: Object.fromEntries(Object.entries(base.xi).map(([slot, id]) => [slot, large[s.indexOf(id)].id])),
    customPlayers: Object.fromEntries(large.map(p => [p.id, p])),
  })
  assert.ok(longParam.length > 5000 && longParam.length <= 8192)
  assert.equal(await submit(longParam), await submit(longParam))
  const alias = PLAYERS.find(player => player.id === s[0]).name.toUpperCase()
  await assert.rejects(submit(encode({ ...custom, cp: [{ ...cp[0], n: alias }] })), /duplicate/)
  const pair = { ...base, s: s.with(1, cp[0].i).with(2, 'custom:two'),
    cp: [...cp, { ...cp[0], i: 'custom:two', n: 'JOSE   TEST' }] }
  await assert.rejects(submit(encode(pair)), /duplicate/)
  const leaderboard = async limit => (await db.query('SELECT get_leaderboard($1) AS result', [limit])).rows[0].result
  assert.deepEqual(await leaderboard(20), { reference: null, entries: [] })
  const publish = param => db.query("SELECT set_reference_squad($1, 'test-secret', 'England')", [param])
  await publish(longParam)
  assert.equal((await leaderboard(1)).entries[0].squad_param, longParam)
  await publish(encode(original))
  const { calculateSquadScore } = await server.ssrLoadModule('/src/utils/squadScore.ts')
  const { decodeCompletePrediction } = await server.ssrLoadModule('/src/utils/shareSquad.ts')
  const ranked = await leaderboard(100)
  const scores = ranked.entries.map(row => calculateSquadScore(
    decodeCompletePrediction(row.squad_param), decodeCompletePrediction(ranked.reference.squad_param),
  ).total)
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a))
  assert.equal(scores[0], 215)
  assert.equal((await leaderboard(2)).entries.length, 2)
  assert.deepEqual((await leaderboard(0)).entries, [])
  const stats = async bots => (await db.query('SELECT get_pick_stats($1) AS result', [bots])).rows[0].result
  const { aggregateSquads } = await server.ssrLoadModule('/src/utils/aggregatePicks.ts')
  for (const includeBots of [false, true]) {
    const expected = aggregateSquads(ranked.entries.map(row => ({
      ...decodeCompletePrediction(row.squad_param), _isBot: row.is_bot,
    })), { includeBots })
    const summary = await stats(includeBots)
    assert.equal(summary.humanSubmissions, expected.humanSubmissions)
    assert.equal(summary.botSubmissions, 1)
    assert.equal(summary.formations['4-3-3'], expected.formations.find(f => f.formation === '4-3-3').count)
    for (const pick of summary.players) {
      const match = expected.players.find(p => p.key === pick.key)
      assert.equal(pick.inSquad, match.inSquad)
      assert.equal(pick.inXI, match.inXI)
      assert.equal(pick.asCaptain, match.asCaptain)
      if (match.isCustom) assert.deepEqual(pick.label, [match.displayName, match.position])
    }
  }
  const { xi } = base
  for (const [patch, error] of [
    [{ s: s.slice(1) }, /26 different/],
    [{ s: s.with(1, s[0]) }, /26 different/],
    [{ s: s.with(1, ids(false)[23]) }, /three goalkeepers/],
    [{ s: s.with(1, 'gk-unknown') }, /Unknown player/],
    [{ c: null }, /captain/], [{ c: 'unknown' }, /captain/],
    [{ f: 'unknown' }, /formation/], [{ xi: {} }, /11 positions/],
    [{ xi: { ...xi, gk: s[3] } }, /11 positions/],
    [{ xi: { ...xi, gk: 'unknown' } }, /11 positions/],
    [{ xi: { ...xi, gk: s[13] } }, /one goalkeeper/],
    [{ xi: { ...xi, [Object.keys(xi)[1]]: s[1] } }, /one goalkeeper/],
    [{ xi: { ...xi, extra: s[1] } }, /11 positions/],
    [{ ...custom, cp: [...cp, ...cp] }, /custom player/],
    [{ ...custom, cp: [{ ...cp[0], sp: 'CB' }] }, /custom player/],
  ]) await assert.rejects(submit(encode({ ...base, ...patch })), error)
  await assert.rejects(submit('!'), /encoding/)
  await assert.rejects(db.query('INSERT INTO public.squad_predictions(squad_param) VALUES ($1)', [encode(base)]), /permission denied/)
  // The best older predictions must survive a table larger than PostgREST's default row cap.
  await db.exec('RESET ROLE')
  const batch = Array.from({ length: 1001 }, (_, i) => {
    const keeper = { i: 'custom:keeper', n: 'Extra keeper ' + i, p: 'GK', sp: 'GK' }
    return encode({
      ...original, cp: [keeper], s: s.with(0, keeper.i), c: s[1],
      xi: { ...original.xi, gk: keeper.i },
    })
  })
  await db.query('INSERT INTO squad_predictions(squad_param) SELECT unnest($1::text[])', [batch])
  await db.exec('SET ROLE anon')
  const bulkStats = await stats(true)
  assert.ok(bulkStats.humanSubmissions > 1000)
  assert.ok(bulkStats.players.length <= 85)
  assert.ok(bulkStats.players.some(p => p.inSquad > 1000))
  const top = await leaderboard(15)
  assert.equal(top.entries.length, 15)
  assert.ok(top.entries.some(e => e.id === retained))
  assert.equal((await leaderboard(1000)).entries.length, 100)
  await db.exec("RESET ROLE; INSERT INTO app_settings VALUES ('submissions_locked','true') ON CONFLICT (key) DO UPDATE SET value = 'true'; SET ROLE authenticated;")
  await assert.rejects(submit(encode(base)), /closed/)
  await db.exec('RESET ROLE; UPDATE squad_predictions SET view_count = view_count + 1')
  await assert.rejects(db.query('UPDATE squad_predictions SET squad_param = $1', [encode({ ...base, xi: {} })]), /11 positions/)
})
