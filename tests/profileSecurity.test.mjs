import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'

test('profile writes cannot grant admin access, while trusted role management still works', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  const user = '00000000-0000-0000-0000-000000000001'
  const other = '00000000-0000-0000-0000-000000000002'
  const admin = '00000000-0000-0000-0000-000000000003'
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS
      $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public
      GRANT SELECT, INSERT, UPDATE ON TABLES TO anon, authenticated;
  `)
  for (const file of readdirSync('supabase/migrations').filter(f => f.endsWith('.sql')).sort()) {
    await db.exec(readFileSync('supabase/migrations/' + file, 'utf8'))
  }
  await db.query('INSERT INTO auth.users(id,email) VALUES ($1,$2),($3,$4),($5,$6)',
    [user, 'user@test.invalid', other, 'other@test.invalid', admin, 'admin@test.invalid'])
  await db.query("UPDATE profiles SET role='admin' WHERE id=$1", [admin])
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user])
  await db.exec('SET ROLE authenticated')
  assert.equal((await db.query('SELECT is_admin() AS value')).rows[0].value, false)
  await assert.rejects(db.query("UPDATE profiles SET role='admin' WHERE id=$1", [user]), /permission denied/)
  await assert.rejects(db.query("INSERT INTO profiles(id,role) VALUES ($1,'admin')", [user]), /permission denied/)
  await assert.rejects(db.query("UPDATE profiles SET email='forged@test.invalid' WHERE id=$1", [user]), /permission denied/)
  await db.query("UPDATE profiles SET display_name='Fan',audience_type='journalist',publication='Example' WHERE id=$1", [user])
  assert.equal((await db.query('SELECT display_name FROM profiles WHERE id=$1', [user])).rows[0].display_name, 'Fan')
  assert.equal((await db.query("UPDATE profiles SET display_name='Changed' WHERE id=$1 RETURNING id", [other])).rows.length, 0)
  await assert.rejects(db.query('SELECT admin_set_user_role($1,$2)', [other, 'admin']), /Admin/)
  await db.exec('RESET ROLE')
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [admin])
  await db.exec('SET ROLE authenticated')
  await db.query('SELECT admin_set_user_role($1,$2)', [other, 'admin'])
  assert.equal((await db.query('SELECT role FROM profiles WHERE id=$1', [other])).rows[0].role, 'admin')
  await db.query('SELECT admin_set_user_role($1,$2)', [other, 'user'])
  assert.equal((await db.query('SELECT role FROM profiles WHERE id=$1', [other])).rows[0].role, 'user')
})
