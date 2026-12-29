import { PGlite } from '@electric-sql/pglite'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import test from 'node:test'

test('Private music, revisions, client isolation, single command claim and revocation', async () => {
  const db = await PGlite.create()
  try {
    const first = '00000000-0000-0000-0000-000000000001',
      other = '00000000-0000-0000-0000-000000000002'
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users(id uuid primary key);
      insert into auth.users values ('${first}'),('${other}');
      create function auth.jwt() returns jsonb language sql as $$ select current_setting('test.jwt')::jsonb $$;
      create function auth.uid() returns uuid language sql as $$ select (auth.jwt()->>'sub')::uuid $$;
      grant usage on schema auth to authenticated;
      create publication supabase_realtime;
    `)
    await db.exec(
      readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'),
    )
    const auth = async (sub, props = {}) =>
      db.exec(
        `set role authenticated; set test.jwt = '${JSON.stringify({ sub, ...props })}'`,
      )
    const n = async (table) =>
      (await db.query('select * from ' + table)).rows.length
    await auth(first)
    await db.exec(`insert into fr_documents(id,document) values('music','{"items":[]}');
      insert into fr_clients(client_id) values('my-assistant');
      insert into fr_preferences(key,value) values ('library','{}');`)
    const rev = (await db.query('select rev from fr_documents')).rows[0].rev
    const change = () =>
      db.query(
        'update fr_documents set rev=gen_random_uuid() where rev=$1 returning id',
        [rev],
      )
    assert.equal((await change()).rows.length, 1)
    assert.equal((await change()).rows.length, 0)
    assert.equal(await n('fr_versions'), 2)
    await auth(other)
    for (const t of [
      'fr_documents',
      'fr_preferences',
      'fr_versions',
      'fr_clients',
    ])
      assert.equal(await n(t), 0)
    await assert.rejects(
      db.exec(
        `insert into fr_documents(owner,id,document) values ('${first}','x','{"items":[]}')`,
      ),
    )
    await auth(first, { is_anonymous: true })
    assert.equal(await n('fr_documents'), 0)
    await auth(first, { client_id: 'my-assistant' })
    assert.equal(await n('fr_documents'), 0)
    const send = () =>
      db.exec(`insert into fr_commands(command) values ('{"tool":"list"}')`)
    await send()
    await auth(first, { client_id: 'another-client' })
    assert.equal(await n('fr_commands'), 0)
    await assert.rejects(send())
    await auth(first)
    const claim = () =>
      db.query(
        'update fr_commands set claimed=true where not claimed returning id',
      )
    assert.equal((await claim()).rows.length, 1)
    assert.equal((await claim()).rows.length, 0)
    await db.exec('delete from fr_clients')
    assert.equal(await n('fr_commands'), 0)
    await auth(first, { client_id: 'my-assistant' })
    await assert.rejects(send())
    await db.exec('set role anon')
    await assert.rejects(n('fr_documents'))
  } finally {
    await db.close()
  }
})
