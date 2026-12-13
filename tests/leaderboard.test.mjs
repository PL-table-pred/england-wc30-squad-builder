import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { createServer } from 'vite'

const sql = file => readFileSync('supabase/migrations/' + file + '.sql', 'utf8')
const schema = sql('20260530170000_england30_complete_schema')
const migration = readdirSync('supabase/migrations')
  .filter(name => name.endsWith('_prediction_catalog.sql') || name.endsWith('_validate_predictions.sql'))
  .sort().map(name => sql(name.slice(0, -4))).join('\n')

test('leaderboard writes enforce the builder rules in PostgreSQL', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  const server = await createServer({
    configFile: false, optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, hmr: false, watch: null },
  })
  t.after(() => server.close())
  const { PLAYERS } = await server.ssrLoadModule('/src/data/players.ts')
  const { FORMATION_SLOTS } = await server.ssrLoadModule('/src/utils/squadRules.ts')
  const { encodeSquadToUrl } = await server.ssrLoadModule('/src/utils/shareSquad.ts')
  const catalog = Object.fromEntries(PLAYERS.map(p => [p.id, p.position]))
  // Load the actual table, policies and submission RPC without Supabase Auth.
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE TABLE public.app_settings(key text, value text);
    ${schema.match(/CREATE TABLE public\.squad_predictions [\s\S]*?8192\);/)[0]}
    GRANT INSERT, UPDATE ON public.squad_predictions TO anon, authenticated;
    ${schema.match(/CREATE OR REPLACE FUNCTION public\.submit_squad_prediction[\s\S]*?END;\s*\$\$;/)[0]}
    ${migration}
    SET ROLE anon;
  `)
  const rules = (await db.query('SELECT public.prediction_catalog() AS rules')).rows[0].rules
  assert.deepEqual(rules.positions, catalog)
  const shapes = rules.slots
  assert.deepEqual(shapes, Object.fromEntries(Object.entries(FORMATION_SLOTS).map(([f, slots]) =>
    [f, slots.map(slot => slot.id)])))
  const ids = pos => PLAYERS.filter(p => (p.position === 'GK') === pos).map(p => p.id)
  const s = [...ids(true).slice(0, 3), ...ids(false).slice(0, 23)]
  const submit = async param => (await db.query('SELECT public.submit_squad_prediction($1) AS id', [param])).rows[0].id
  const encode = obj => Buffer.from(JSON.stringify(obj)).toString('base64')
  let base
  for (const [f, slots] of Object.entries(shapes)) {
    const xi = Object.fromEntries(slots.map((slot, i) => [slot, i ? s[i+2] : s[0]]))
    base = { f, s, xi, c: s[0] }
    const param = encodeSquadToUrl({ formation: f, selectedIds: s, startingXI: xi, captainId: s[0] })
    assert.equal(await submit(param), await submit(param))
  }
  const cp = [{ i: 'custom:test', n: 'José Test', p: 'GK', sp: 'GK' }]
  const custom = { ...base, cp, s: s.with(1, cp[0].i) }
  assert.ok(await submit(encode(custom)))
  const alias = PLAYERS.find(player => player.id === s[0]).name.toUpperCase()
  await assert.rejects(submit(encode({ ...custom, cp: [{ ...cp[0], n: alias }] })), /duplicate/)
  const pair = { ...base, s: s.with(1, cp[0].i).with(2, 'custom:two'),
    cp: [...cp, { ...cp[0], i: 'custom:two', n: 'JOSE   TEST' }] }
  await assert.rejects(submit(encode(pair)), /duplicate/)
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
  await db.exec("RESET ROLE; INSERT INTO app_settings VALUES ('submissions_locked','true'); SET ROLE authenticated;")
  await assert.rejects(submit(encode(base)), /closed/)
  await db.exec('RESET ROLE; UPDATE squad_predictions SET view_count = view_count + 1')
  await assert.rejects(db.query('UPDATE squad_predictions SET squad_param = $1', [encode({ ...base, xi: {} })]), /11 positions/)
})
