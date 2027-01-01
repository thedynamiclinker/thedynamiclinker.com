import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { GsyStore, database } from './storage.mjs';
import worker from './worker.mjs';

function fixture(t) {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  for (const file of ['schema.sql', 'billing.sql']) {
    sqlite.exec(readFileSync(new URL(file, import.meta.url), 'utf8'));
  }
  const storage = {
    sql: {
      exec(query, ...params) {
        const rows = sqlite.prepare(query).all(...params);
        return { toArray: () => rows, one: () => rows[0] };
      }
    },
    transactionSync(fn) {
      sqlite.exec('BEGIN');
      try {
        const result = fn();
        sqlite.exec('COMMIT');
        return result;
      } catch (e) {
        sqlite.exec('ROLLBACK');
        throw e;
      }
    }
  };
  const store = new GsyStore({ storage }, {});
  const GSY_STORE = {
    idFromName(name) {
      assert.equal(name, 'accounts-v1');
      return 'fixed-id';
    },
    get(key) {
      assert.equal(key, 'fixed-id');
      return { async transact(statements) {
        return structuredClone(store.transact(structuredClone(statements)));
      }};
    }
  };
  return { GSY_STORE, db: database(GSY_STORE), store };
}

test('one private store, atomic writes and SQL bindings for accounts and billing', async t => {
  const { db, GSY_STORE } = fixture(t);
  const add = db.prepare('INSERT INTO users VALUES(?,?,?,?) ON CONFLICT(email) DO NOTHING');
  const insert = add.bind('1', "o'neil@example.org", 'fixture', 5);
  assert.equal((await insert.run()).meta.changes, 1);
  assert.equal((await insert.run()).meta.changes, 0);
  const billing = db.prepare('INSERT INTO gsy_billing(user_id,live,account_ref) VALUES(?,?,?)');
  await assert.rejects(db.batch([
    billing.bind('1', 0, 'first'),
    billing.bind('missing', 0, 'second')
  ]), /FOREIGN KEY/);
  assert.equal(await db.prepare('SELECT * FROM gsy_billing').first(), null);
  const result = await db.batch([billing.bind('1', 0, 'first'), billing.bind('1', 1, 'second')]);
  assert.deepEqual(result.map(r => r.meta.changes), [1, 1]);
  const same = database(GSY_STORE);
  const query = same.prepare('UPDATE gsy_billing SET stage=? WHERE account_ref=? AND stage IS NULL RETURNING stage');
  assert.deepEqual(await query.bind(2, 'first').first(), { stage: 2 });
  assert.equal(await query.bind(3, 'first').first(), null);
});

test('no HTTP SQL endpoint, multi-statement scripts or SQL transaction commands', async t => {
  const { db, store, GSY_STORE } = fixture(t);
  assert.equal(typeof store.fetch, 'undefined');
  for (const query of ['BEGIN', 'DROP TABLE users', 'SELECT 1; DELETE FROM users', 'PRAGMA table_info(users)']) {
    await assert.rejects(db.prepare(query).run(), /Invalid statement/);
  }
  const req = new Request('https://gostrokeyourself.com/api/storage', {
    method: 'POST', body: JSON.stringify({ query: 'SELECT * FROM users' })
  });
  assert.equal((await worker.fetch(req, { GSY_STORE })).status, 404);
});

test('Worker routes use the same durable SQLite identity for signup, billing, logout and login', async t => {
  const { GSY_STORE } = fixture(t);
  const origin = 'https://gostrokeyourself.com';
  let cookie = '';
  async function call(path, body) {
    const res = await worker.fetch(new Request(origin + '/api/' + path, {
      method: body ? 'POST' : 'GET', headers: { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined
    }), { GSY_STORE });
    assert.equal(res.status, 200);
    if (res.headers.has('Set-Cookie')) cookie = res.headers.get('Set-Cookie').split(';')[0];
    return res.json();
  }
  const credentials = { email: 'pat@example.org', password: 'x' };
  assert.equal((await call('config')).accounts, true);
  const registered = await call('account/register', credentials);
  assert.equal(registered.user.email, credentials.email);
  assert.deepEqual(await call('account/me'), registered);
  assert.equal((await call('billing/status')).paid, false);
  assert.deepEqual(await call('account/logout', {}), { user: null });
  assert.deepEqual(await call('account/me'), { user: null });
  assert.deepEqual(await call('account/login', credentials), registered);
});
