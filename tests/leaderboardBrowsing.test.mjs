import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { createServer } from 'vite'

const release = directory => {
  const manifest = JSON.parse(readFileSync(directory+'/manifest.json','utf8'))
  return manifest.batches.map(batch => ({...batch,bots:JSON.parse(readFileSync(directory+'/'+batch.file,'utf8'))}))
}
const batches = [...release('supabase/seeds/lionxi-examples-v1'),...release('supabase/seeds/lionxi-personas-v2')]
const bots = batches.flatMap(batch => batch.bots)

test('combined leaderboard pages all 173, preserves scoring, supports no benchmark and isolates ownership', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  const server = await createServer({configFile:false,optimizeDeps:{noDiscovery:true},server:{middlewareMode:true,hmr:false,watch:null}})
  t.after(() => server.close())
  const {decodeCompletePrediction} = await server.ssrLoadModule('/src/utils/shareSquad.ts')
  const {calculateSquadScore} = await server.ssrLoadModule('/src/utils/squadScore.ts')
  const {FORMATION_SLOTS} = await server.ssrLoadModule('/src/utils/squadRules.ts')
  const {PLAYERS_BY_ID} = await server.ssrLoadModule('/src/data/players.ts')
  assert.equal(new Set(bots.map(b=>b.bot_name)).size,173)
  assert.equal(new Set(bots.map(b=>[...decodeCompletePrediction(b.squad_param).selectedIds].sort().join(','))).size,173)
  for (const bot of bots) {
    const state=decodeCompletePrediction(bot.squad_param)
    assert.ok(state)
    for (const slot of FORMATION_SLOTS[state.formation]) assert.ok(slot.subPositions.includes(PLAYERS_BY_ID[state.startingXI[slot.id]].subPosition))
  }
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,raw_user_meta_data jsonb);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT,INSERT,UPDATE ON TABLES TO anon,authenticated;`)
  for (const file of readdirSync('supabase/migrations').filter(f=>f.endsWith('.sql')).sort()) await db.exec(readFileSync('supabase/migrations/'+file,'utf8'))
  await db.exec("UPDATE app_settings SET value='browse-test' WHERE key='admin_secret'; SET ROLE anon")
  const publish=batch=>db.query('SELECT publish_qa_bot_batch($1,$2,$3) AS data',[batch.batchId,JSON.stringify(batch.bots),'browse-test'])
  for (const batch of batches) {
    const result=(await publish(batch)).rows[0].data
    assert.equal(result.created,batch.bots.length)
    assert.deepEqual(result.errors,[])
    assert.deepEqual((await publish(batch)).rows[0].data,result)
  }
  await db.query('SELECT set_reference_squad($1,$2,$3)',[bots[0].squad_param,'browse-test','Test benchmark'])
  const page=async (input={})=>(await db.query('SELECT get_leaderboard_page($1,$2,$3,$4,$5,$6) AS data',[
    input.style??null,input.formation??null,input.after?JSON.stringify(input.after):null,input.snapshot??null,input.version??null,input.limit??20])).rows[0].data
  const all=async(input={})=>{
    let data=await page(input);const rows=[...data.entries],snapshot=data.snapshot,version=data.referenceVersion
    while(data.nextCursor){data=await page({...input,after:data.nextCursor,snapshot,version});rows.push(...data.entries)}
    assert.equal(rows.length,data.total);assert.equal(new Set(rows.map(r=>r.id)).size,rows.length)
    return rows
  }
  let first=await page()
  assert.equal(first.total,173)
  let rows=await all()
  const reference=decodeCompletePrediction(first.reference.squad_param)
  rows.forEach((row,index)=>{
    assert.equal(row.rank,index+1)
    assert.equal(row.total,calculateSquadScore(decodeCompletePrediction(row.squad_param),reference).total)
    if(index)assert.ok(rows[index-1].total>=row.total)
  })
  assert.equal(rows.filter(r=>r.bot_country_code==='GB').length,156)
  assert.equal(rows.filter(r=>r.bot_country_code==='BG').length,6)
  const recentPage=async(input={})=>(await db.query('SELECT get_recent_squads($1,$2,$3,$4,$5,$6)',[
    null,input.formation??null,input.after?JSON.stringify(input.after):null,input.snapshot??null,input.version??null,20])).rows[0].get_recent_squads
  let recent=await recentPage()
  assert.equal(recent.total,173)
  assert.equal(recent.reference,null)
  const chronological=[...recent.entries],recentSnapshot=recent.snapshot
  while(recent.nextCursor){recent=await recentPage({after:recent.nextCursor,snapshot:recentSnapshot,version:recent.referenceVersion});chronological.push(...recent.entries)}
  assert.equal(new Set(chronological.map(r=>r.id)).size,173)
  assert.ok(chronological.every(r=>r.total===null&&r.rank===null))
  const expected=[...rows].sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)||a.id.localeCompare(b.id))
  assert.deepEqual(chronological.map(r=>r.id),expected.map(r=>r.id))
  const shape=chronological[0].formation
  assert.equal((await recentPage({formation:shape})).total,rows.filter(r=>r.formation===shape).length)
  let neutral=(await db.query('SELECT get_public_squads() AS data')).rows[0].data
  const neutralRows=[...neutral.entries],neutralSnapshot=neutral.snapshot
  while(neutral.nextCursor){neutral=(await db.query('SELECT get_public_squads(NULL,NULL,$1,$2,$3,20) AS data',[
    JSON.stringify(neutral.nextCursor),neutralSnapshot,neutral.referenceVersion])).rows[0].data;neutralRows.push(...neutral.entries)}
  assert.deepEqual(neutralRows.map(r=>r.id),chronological.map(r=>r.id))
  for(const entry of neutralRows){
    assert.ok(Object.keys(entry).every(key=>!key.includes('bot')))
    const stored=chronological.find(row=>row.id===entry.id)
    assert.equal(entry.display_name,stored.bot_name)
    assert.equal(entry.country_code,stored.bot_country_code)
    assert.equal(entry.selection_style,stored.bot_style)
  }
  const publicStats=(await db.query('SELECT get_public_pick_stats() AS data')).rows[0].data
  assert.equal(publicStats.totalSubmissions,173)
  assert.deepEqual(Object.keys(publicStats).sort(),['formations','players','totalSubmissions'])
  for(const style of ['balanced','youth','experienced']){
    const filtered=await all({style});assert.equal(filtered.length,style==='experienced'?57:58)
    assert.ok(filtered.every(row=>row.bot_style===style&&row.rank===rows.find(r=>r.id===row.id).rank))
    for(const formation of Object.keys(FORMATION_SLOTS)){
      assert.equal((await all({style,formation})).length,rows.filter(r=>r.bot_style===style&&r.formation===formation).length)
    }
  }
  await assert.rejects(page({style:'invented'}),/Invalid selection style/)
  await assert.rejects(page({formation:'bad'}),/Invalid formation/)
  await assert.rejects(page({limit:1000}),/Invalid leaderboard page/)
  await assert.rejects(db.exec("UPDATE squad_predictions SET is_bot=false"),/permission denied/)
  await db.exec('RESET ROLE; DELETE FROM reference_squad; SET ROLE anon')
  assert.deepEqual(await page({after:first.nextCursor,snapshot:first.snapshot,version:first.referenceVersion}),{reset:true})
  rows=await all();assert.equal(rows.length,173);assert.ok(rows.every(r=>r.total===null&&r.rank===null))
  for(let i=1;i<rows.length;i++)assert.ok(Date.parse(rows[i-1].created_at)>=Date.parse(rows[i].created_at))
  first=await page()
  // Deleting an earlier entry cannot make the keyset cursor skip later entries.
  await db.exec('RESET ROLE')
  await db.query('DELETE FROM squad_predictions WHERE id=$1',[first.entries[0].id])
  await db.exec('SET ROLE anon')
  const second=await page({after:first.nextCursor,snapshot:first.snapshot,version:first.referenceVersion})
  assert.equal(second.entries[0].id,rows[20].id)
  await db.exec('RESET ROLE')
  const uid='00000000-0000-0000-0000-000000000398'
  await db.query("INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES($1,'browse@test.invalid','{}')",[uid])
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[uid])
  await db.exec('SET ROLE authenticated')
  const human=rows[1]
  await db.query('SELECT submit_squad_prediction($1)',[human.squad_param])
  const afterConversion=await all()
  const converted=afterConversion.find(r=>r.id===human.id)
  assert.equal(converted.bot_style,null);assert.equal(converted.bot_country_code,null)
  const publicHuman=(await db.query('SELECT get_public_squads(NULL,$1,NULL,NULL,NULL,50) AS data',[human.formation])).rows[0].data.entries.find(r=>r.id===human.id)
  assert.ok(publicHuman);assert.equal(publicHuman.display_name,converted.submitter_name);assert.equal(publicHuman.country_code,null)
  assert.ok((await all({formation:human.formation})).some(r=>r.id===human.id))
  assert.ok(!(await all({style:human.bot_style})).some(r=>r.id===human.id))
  const stats=(await db.query('SELECT get_pick_stats(false) AS data')).rows[0].data
  assert.equal(stats.humanSubmissions,1)
  assert.equal(Object.values(stats.formations).reduce((a,b)=>a+b,0),1)
  assert.equal((await db.query("SELECT prosecdef FROM pg_proc WHERE proname='get_leaderboard_page'")).rows[0].prosecdef,false)
})
