import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { after, test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { createServer } from 'vite'

const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, watch: null } })
after(() => server.close())
const { ENGLAND_PLAYERS, PLAYERS_BY_ID } = await server.ssrLoadModule('/src/data/players.ts')
const { generateBotSquadState } = await server.ssrLoadModule('/src/lib/generateBotSquad.ts')
const { encodeSquadToUrl, decodeSquadFromUrl } = await server.ssrLoadModule('/src/utils/shareSquad.ts')
const { canAddPlayer } = await server.ssrLoadModule('/src/utils/squadRules.ts')

test('new picks exclude other national teams while historical links still decode', () => {
  for (const id of ['fwd-broja','def-wan-bissaka']) {
    assert.ok(!ENGLAND_PLAYERS.some(p => p.id === id))
    assert.equal(canAddPlayer(PLAYERS_BY_ID[id], []).allowed, false)
    assert.equal(canAddPlayer({ ...PLAYERS_BY_ID[id], id:'custom:alias', isCustom:true }, []).allowed, false)
    assert.ok(decodeSquadFromUrl(encodeSquadToUrl({ formation:'4-3-3',selectedIds:[id],startingXI:{},captainId:null })))
  }
})

test('account ownership, draft isolation, posting quotas and public filtering are enforced in PostgreSQL', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  const first = '00000000-0000-0000-0000-000000000001'
  const second = '00000000-0000-0000-0000-000000000002'
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,raw_user_meta_data jsonb);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS
      $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT,INSERT,UPDATE ON TABLES TO anon,authenticated;`)
  for (const file of readdirSync('supabase/migrations').filter(f => f.endsWith('.sql')).sort()) {
    await db.exec(readFileSync('supabase/migrations/'+file,'utf8'))
  }
  await db.query('INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES ($1,$2,$3),($4,$5,$6)',
    [first,'first@test.invalid',JSON.stringify({display_name:'First Fan'}),second,'second@test.invalid','{}'])
  const state = generateBotSquadState(ENGLAND_PLAYERS)
  const encoded = encodeSquadToUrl(state)
  const submit = value => db.query('SELECT public.submit_squad_prediction($1) AS id',[value])
  const asUser = async id => { await db.exec('RESET ROLE'); await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[id]); await db.exec('SET ROLE authenticated') }
  await db.exec('SET ROLE anon')
  await assert.rejects(submit(encoded), /permission denied/)
  await asUser(first)
  const draft = encodeSquadToUrl({ ...state,selectedIds:[],startingXI:{},captainId:null,customPlayers:{} })
  await db.query('SELECT save_my_squad($1)',[draft])
  assert.equal((await db.query('SELECT get_my_squads() AS data')).rows[0].data.draft.squad_param,draft)
  await assert.rejects(db.query('INSERT INTO saved_squads(user_id,squad_param) VALUES ($1,$2)',[second,draft]),/permission denied/)
  const id = (await submit(encoded)).rows[0].id
  assert.equal((await submit(encoded)).rows[0].id,id)
  await asUser(second)
  assert.equal((await db.query('SELECT get_my_squads() AS data')).rows[0].data.draft,null)
  assert.equal((await db.query('SELECT * FROM saved_squads')).rows.length,0)
  assert.equal((await submit(encoded)).rows[0].id,id)
  assert.equal((await db.query('SELECT get_my_squads() AS data')).rows[0].data.predictions.length,1)
  await asUser(first)
  const different = state.selectedIds.filter(id => id !== state.captainId)
  for (const c of different.slice(0,4)) await submit(encodeSquadToUrl({...state,captainId:c}))
  await assert.rejects(submit(encodeSquadToUrl({...state,captainId:different[4]})),/5 different squads/)
  assert.equal((await submit(encoded)).rows[0].id,id)
  await db.exec('RESET ROLE')
  await db.query("UPDATE user_predictions SET created_at=now()-interval '25 hours' WHERE user_id=$1",[first])
  await asUser(first)
  await submit(encodeSquadToUrl({...state,captainId:different[4]}))
  await db.exec('RESET ROLE')
  const blocked = state.selectedIds.find(id => PLAYERS_BY_ID[id].position !== 'GK' && !Object.values(state.startingXI).includes(id))
  const invalid = encodeSquadToUrl({...state,selectedIds:state.selectedIds.map(id => id===blocked?'fwd-broja':id)})
  await db.query("INSERT INTO squad_predictions(squad_param,is_bot,bot_name) VALUES($1,true,'Old example')",[invalid])
  await db.query("INSERT INTO reference_squad(id,squad_param,label) VALUES (1,$1,'Starter benchmark')",[encoded])
  await asUser(first)
  await assert.rejects(submit(invalid),/another national team/)
  await db.query('SELECT save_my_squad($1)',[encodeSquadToUrl(state)])
  await db.exec('RESET ROLE; SET ROLE anon')
  const board = (await db.query('SELECT get_leaderboard(20,false) AS data')).rows[0].data
  assert.equal(board.entries.length,6)
  assert.ok(board.entries.every(row => !row.is_bot && row.submitter_name === 'First Fan'))
  assert.equal((await db.query('SELECT get_leaderboard(20,true) AS data')).rows[0].data.entries.length,0)
  assert.equal((await db.query('SELECT get_pick_stats(true) AS data')).rows[0].data.botSubmissions,0)
  await assert.rejects(db.query("SELECT account_exists_for_email('first@test.invalid')"),/permission denied/)
  await db.query("SELECT record_launch_event('share_link')")
  await db.query("SELECT record_launch_event('not-a-valid-event')")
  await assert.rejects(db.query('SELECT * FROM launch_event_counts'),/permission denied/)
  await assert.rejects(db.query('SELECT admin_launch_metrics()'),/Admin access required/)
  await db.exec('RESET ROLE')
  assert.equal((await db.query('SELECT count(*)::int AS n FROM launch_event_counts')).rows[0].n,1)
  assert.equal((await db.query('SELECT count FROM launch_event_counts')).rows[0].count,1)
})
