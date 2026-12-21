import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { readFileSync, readdirSync } from 'node:fs'
import { createServer } from 'vite'
import { PGlite } from '@electric-sql/pglite'

const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, watch: null },
  define: { 'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://test.invalid'),
    'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('mock') } })
after(() => server.close())
const load = name => server.ssrLoadModule('/src/' + name + '.ts')
const { ENGLAND_PLAYERS: pool, PLAYERS_BY_ID } = await load('data/players')
const { generateBotSquadState: generate, generateBotBatch, getBotPoolReadiness, BOT_STYLES } = await load('lib/generateBotSquad')
const { FORMATIONS, FORMATION_SLOTS } = await load('utils/squadRules')
const { encodeSquadToUrl, decodeCompletePrediction } = await load('utils/shareSquad')
const { DEFAULT_SITE_SETTINGS } = await load('lib/playerPool')

test('all styles and formations have role fits, reserve cover and reproducible valid squads', () => {
  for (const style of BOT_STYLES) for (const formation of FORMATIONS) {
    const state = generate(pool, { style, formation, seed: style + formation })
    assert.deepEqual(state, generate([...pool].reverse(), { style, formation, seed: style + formation }))
    assert.ok(decodeCompletePrediction(encodeSquadToUrl(state)))
    assert.ok(Object.values(state.startingXI).includes(state.captainId))
    const bench = state.selectedIds.filter(id => !Object.values(state.startingXI).includes(id)).map(id => PLAYERS_BY_ID[id])
    assert.equal(bench.filter(p => p.position === 'GK').length, 2)
    for (const slot of FORMATION_SLOTS[formation]) {
      assert.ok(slot.subPositions.includes(PLAYERS_BY_ID[state.startingXI[slot.id]].subPosition))
      assert.ok(bench.some(p => slot.subPositions.includes(p.subPosition)), 'bench cover for ' + slot.id)
    }
  }
})

test('styles produce distinct age distributions without banning veterans', () => {
  const averages = {}
  for (const style of BOT_STYLES) {
    let ages = 0
    const selections = new Set()
    for (let i = 0; i < 150; i++) {
      const state = generate(pool, { style, seed: 'age-' + i })
      state.selectedIds.forEach(id => selections.add(id))
      ages += state.selectedIds.reduce((sum, id) => sum + 2030 - PLAYERS_BY_ID[id].birthYear, 0) / 26
    }
    averages[style] = ages / 150
    assert.ok([...selections].some(id => 2030 - PLAYERS_BY_ID[id].birthYear >= 35))
  }
  assert.ok(averages.youth + 1 < averages.balanced, JSON.stringify(averages))
  assert.ok(averages.balanced + 0.5 < averages.experienced, JSON.stringify(averages))
  console.log('Mean age in 2030:', averages)
})

test('restricted pools reject missing roles and batches stop when variety runs out', () => {
  const noCB = pool.filter(p => p.subPosition !== 'CB')
  assert.match(getBotPoolReadiness(noCB).error, /position coverage/)
  assert.throws(() => generate(noCB), /position coverage/)
  const state = generate(pool, { seed: 'restricted' })
  const exact = state.selectedIds.map(id => PLAYERS_BY_ID[id])
  const batch = generateBotBatch(exact, 3, 'limited')
  assert.equal(batch.candidates.length, 1)
  assert.match(batch.warnings[0], /1 of 3/)
  assert.throws(() => generateBotBatch(pool, 1.5, 'count'), /whole number/)
  const big = generateBotBatch(pool, 50, 'full-batch')
  assert.equal(big.candidates.length, 50)
  assert.equal(new Set(big.candidates.map(c => [...c.state.selectedIds].sort().join(','))).size, 50)
  const counts = BOT_STYLES.map(style => big.candidates.filter(c => c.style === style).length)
  assert.ok(Math.max(...counts) - Math.min(...counts) <= 1)
  assert.deepEqual(big, generateBotBatch(pool, 50, 'full-batch'))
})

test('preview does not publish; publishing retries preserve the exact batch and list failures propagate', async t => {
  const published = []
  let failList = false
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const url = new URL(input.url ?? input)
    if (url.pathname.endsWith('/get_contest_settings')) return Response.json(DEFAULT_SITE_SETTINGS)
    if (url.pathname.endsWith('/publish_qa_bot_batch')) {
      published.push(JSON.parse(init?.body ?? await input.text()))
      return Response.json({ created: 0, errors: ['duplicate'], outcomes: [{ index: 0, status: 'duplicate' }] })
    }
    if (failList) return Response.json({ message: 'List unavailable' }, { status: 500 })
    return Response.json([])
  })
  const { previewQaBots, publishQaBots, fetchQaBots } = await load('lib/qaBots')
  const preview = await previewQaBots(3)
  assert.equal(published.length, 0)
  assert.equal(preview.candidates.length, 3)
  const first = await publishQaBots(preview, 'test-secret')
  const second = await publishQaBots(preview, 'test-secret')
  assert.deepEqual(first, second)
  assert.deepEqual(published[0], published[1])
  assert.equal(first.result.created, 0)
  assert.equal(first.result.outcomes[0].status, 'duplicate')
  failList = true
  await assert.rejects(fetchQaBots(), /List unavailable/)
})

test('publishing receipts, current pool validation and scoped deletion work in PostgreSQL', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,raw_user_meta_data jsonb);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS
      $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT,INSERT,UPDATE ON TABLES TO anon,authenticated;`)
  for (const file of readdirSync('supabase/migrations').filter(f => f.endsWith('.sql')).sort()) {
    await db.exec(readFileSync('supabase/migrations/' + file, 'utf8'))
  }
  await db.exec("UPDATE app_settings SET value='test-secret' WHERE key='admin_secret'; SET ROLE anon")
  const candidate = generate(pool, { seed: 'database' })
  const encoded = encodeSquadToUrl(candidate)
  const batchId = '00000000-0000-0000-0000-000000000101'
  const payload = JSON.stringify([{ bot_name: 'Example A', squad_param: encoded },
    { bot_name: 'Duplicate A', squad_param: encoded },
    { bot_name: '', squad_param: encoded }])
  const publish = (id, value = payload, secret = 'test-secret') => db.query('SELECT publish_qa_bot_batch($1,$2,$3) AS data', [id, value, secret])
  await assert.rejects(publish(batchId, payload, null), /Admin access required/)
  await assert.rejects(db.query('SELECT * FROM qa_bot_batches'), /permission denied/)
  const receipt = (await publish(batchId)).rows[0].data
  assert.equal(receipt.created, 1)
  assert.deepEqual(receipt.outcomes.map(o => o.status), ['created', 'duplicate', 'invalid'])
  assert.deepEqual((await publish(batchId)).rows[0].data, receipt)
  await assert.rejects(publish(batchId, '[]'), /1 and 50/)
  await assert.rejects(publish(batchId, JSON.stringify([{ bot_name: 'Changed', squad_param: encoded }])), /different preview/)
  await db.exec('RESET ROLE')
  await db.query("INSERT INTO app_settings(key,value) VALUES('disabled_player_ids',$1) ON CONFLICT(key) DO UPDATE SET value=excluded.value", [JSON.stringify([candidate.selectedIds[0]])])
  await db.exec('SET ROLE anon')
  assert.deepEqual((await publish(batchId)).rows[0].data, receipt, 'receipt survives later settings changes')
  await assert.rejects(publish('00000000-0000-0000-0000-000000000102'), /pool changed/)
  await db.exec('RESET ROLE')
  await db.exec("UPDATE app_settings SET value='[]' WHERE key='disabled_player_ids'")
  const xi = { ...candidate.startingXI }
  const keeper = xi.gk
  const defenderSlot = Object.keys(xi).find(key => PLAYERS_BY_ID[xi[key]].subPosition === 'CB')
  ;[xi.gk, xi[defenderSlot]] = [xi[defenderSlot], keeper]
  await assert.rejects(publish('00000000-0000-0000-0000-000000000103', JSON.stringify([{bot_name:'Bad roles',squad_param:encodeSquadToUrl({...candidate,startingXI:xi})}])) , /position coverage/)
  const user = '00000000-0000-0000-0000-000000000201'
  await db.query("INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES($1,'fan@test.invalid','{}')", [user])
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user])
  await db.exec('SET ROLE authenticated')
  await db.query('SELECT submit_squad_prediction($1)', [encoded])
  await db.exec('RESET ROLE')
  // Defensive preservation even with a stale bot flag.
  await db.exec('UPDATE squad_predictions SET is_bot=true')
  await db.exec('SET ROLE anon')
  assert.equal((await db.query("SELECT delete_all_qa_bots('test-secret') AS n")).rows[0].n, 0)
  await db.exec('RESET ROLE')
  assert.equal((await db.query('SELECT count(*)::int AS n FROM user_predictions')).rows[0].n, 1)
  await db.exec('UPDATE squad_predictions SET is_bot=false; SET ROLE anon')
  const other = generate(pool, { seed: 'another' })
  await publish('00000000-0000-0000-0000-000000000104', JSON.stringify([{bot_name:'Disposable',squad_param:encodeSquadToUrl(other)}]))
  assert.equal((await db.query("SELECT delete_all_qa_bots('test-secret') AS n")).rows[0].n, 1)
  assert.deepEqual((await publish('00000000-0000-0000-0000-000000000104', JSON.stringify([{bot_name:'Disposable',squad_param:encodeSquadToUrl(other)}]))).rows[0].data.created, 1)
  await db.exec('RESET ROLE')
  assert.equal((await db.query('SELECT count(*)::int AS n FROM squad_predictions')).rows[0].n, 1, 'retry after deletion does not recreate old examples')
})
