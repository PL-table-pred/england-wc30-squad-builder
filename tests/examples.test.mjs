import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { after, test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { createServer } from 'vite'

const directory = 'supabase/seeds/lionxi-examples-v1'
const manifest = JSON.parse(readFileSync(directory + '/manifest.json','utf8'))
const batches = manifest.batches.map(batch => ({ ...batch, bots: JSON.parse(readFileSync(directory + '/' + batch.file,'utf8')) }))
const bots = batches.flatMap(batch => batch.bots)
const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, watch: null } })
after(() => server.close())
const load = name => server.ssrLoadModule('/src/' + name + '.ts')
const { decodeCompletePrediction } = await load('utils/shareSquad')
const { FORMATION_SLOTS } = await load('utils/squadRules')
const { PLAYERS_BY_ID } = await load('data/players')
const { EXAMPLE_COUNTRIES } = await load('lib/exampleTypes')

test('release has 150 valid, distinct examples with exact style/country counts and local flags', () => {
  assert.equal(bots.length,150)
  assert.equal(new Set(bots.map(b => b.bot_name)).size,150)
  const rosters = new Set()
  for (const bot of bots) {
    const state = decodeCompletePrediction(bot.squad_param)
    assert.ok(state)
    rosters.add([...state.selectedIds].sort().join(','))
    for (const slot of FORMATION_SLOTS[state.formation]) {
      assert.ok(slot.subPositions.includes(PLAYERS_BY_ID[state.startingXI[slot.id]].subPosition))
    }
    assert.ok(EXAMPLE_COUNTRIES[bot.bot_country_code])
    const svg = readFileSync('public/flags/' + bot.bot_country_code.toLowerCase() + '.svg','utf8')
    assert.match(svg, /<svg/)
    assert.doesNotMatch(svg, /<script|onload=|javascript:/i)
  }
  assert.equal(rosters.size,150)
  for (const style of ['balanced','youth','experienced']) assert.equal(bots.filter(b => b.bot_style===style).length,50)
  assert.equal(bots.filter(b => b.bot_country_code==='GB').length,135)
  assert.equal(bots.filter(b => b.bot_country_code==='BG').length,5)
  assert.equal(new Set(bots.map(b => b.bot_country_code)).size,12)
})

test('public library filters before pagination, validates metadata, and never labels human submissions as examples', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,raw_user_meta_data jsonb);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS
      $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT,INSERT,UPDATE ON TABLES TO anon,authenticated;`)
  for (const file of readdirSync('supabase/migrations').filter(f => f.endsWith('.sql')).sort()) await db.exec(readFileSync('supabase/migrations/'+file,'utf8'))
  await db.exec("UPDATE app_settings SET value='library-test' WHERE key='admin_secret'; SET ROLE anon")
  const publish = batch => db.query('SELECT publish_qa_bot_batch($1,$2,$3) AS data',[batch.batchId,JSON.stringify(batch.bots),'library-test'])
  for (const batch of batches) {
    const first = (await publish(batch)).rows[0].data
    assert.equal(first.created,50)
    assert.deepEqual(first,(await publish(batch)).rows[0].data)
  }
  const page = async (style=null,formation=null,after=0,snapshot=null,limit=20) =>
    (await db.query('SELECT get_example_squads($1,$2,$3,$4,$5) AS data',[style,formation,after,snapshot,limit])).rows[0].data
  let data = await page()
  assert.equal(data.total,150)
  assert.equal(data.entries.length,20)
  const rows = [...data.entries]
  const snapshot = data.snapshot
  while (data.nextCursor !== null) {
    data = await page(null,null,data.nextCursor,snapshot)
    rows.push(...data.entries)
  }
  assert.equal(rows.length,150)
  assert.equal(new Set(rows.map(row => row.id)).size,150)
  assert.ok(new Set(rows.slice(0,20).map(row => row.bot_style)).size===3)
  for (const style of ['balanced','youth','experienced']) {
    const result = await page(style)
    assert.equal(result.total,50)
    assert.ok(result.entries.every(row => row.bot_style===style))
    for (const formation of Object.keys(FORMATION_SLOTS)) {
      const expected = bots.filter(b => b.bot_style===style && decodeCompletePrediction(b.squad_param).formation===formation)
      const filtered = await page(style,formation)
      assert.equal(filtered.total,expected.length)
      assert.ok(filtered.entries.every(row => row.bot_formation===formation && row.bot_style===style))
    }
  }
  assert.equal((await page(null,null,0,snapshot,50)).entries.length,50)
  await assert.rejects(page('invented'),/Invalid example style/)
  await assert.rejects(page(null,'bad'),/Invalid formation/)
  await assert.rejects(page(null,null,0,null,1000),/Invalid example page/)
  await assert.rejects(db.query('UPDATE squad_predictions SET bot_country_code=\'BG\''),/permission denied/)
  const invalid = {batchId:'01f3da07-0453-464c-9a9c-9ee9e92df113',bots:[{...bots[0],bot_style:'invented',bot_country_code:'ZZ'}]}
  assert.equal((await publish(invalid)).rows[0].data.created,0)
  const user = '00000000-0000-0000-0000-000000000311'
  await db.exec('RESET ROLE')
  await db.query("INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES($1,'fan@test.invalid','{}')",[user])
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[user])
  await db.exec('SET ROLE authenticated')
  await db.query('SELECT submit_squad_prediction($1)',[bots[0].squad_param])
  assert.equal((await page()).total,149)
  await db.exec('RESET ROLE')
  const converted = (await db.query('SELECT is_bot,bot_name,bot_style,bot_country_code,bot_formation FROM squad_predictions WHERE squad_param=$1',[bots[0].squad_param])).rows[0]
  assert.deepEqual(converted,{is_bot:false,bot_name:null,bot_style:null,bot_country_code:null,bot_formation:null})
  const settings = (await db.query('SELECT get_pick_stats(false) AS data')).rows[0].data
  assert.equal(settings.humanSubmissions,1)
  assert.equal(Object.values(settings.formations).reduce((sum,value) => sum + value,0),1)
})
