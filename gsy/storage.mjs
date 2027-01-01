// Node runs the route and SQL tests without a Workers module loader. In
// production the class always uses the Workers RPC base and bundled SQL files.
const workers = typeof globalThis.WebSocketPair === 'function';
const { DurableObject } = workers ? await import('cloudflare:workers') : { DurableObject: class {} };
const schema = workers ? [
  (await import('./schema.sql')).default,
  (await import('./billing.sql')).default
] : [];

function execute(sql, statement) {
  const { query, values, first } = statement;
  // Only app-generated, single parameterized statements can use this RPC.
  if (typeof query !== 'string' || query.length > 2048 || /;|--|\/\*/.test(query) ||
      !/^(?:SELECT|INSERT|UPDATE|DELETE)\s/i.test(query) ||
      !Array.isArray(values) || values.length > 16 ||
      values.some(v => v !== null && typeof v !== 'string' && !Number.isFinite(v))) {
    throw new Error('Invalid statement');
  }
  const rows = sql.exec(query, ...values).toArray();
  if (first) return rows[0] ?? null;
  // rowsWritten includes index maintenance. The auth code expects the number
  // of table rows affected by this particular statement.
  const changes = /^SELECT\s/i.test(query) ? 0 : sql.exec('SELECT changes() AS n').one().n;
  return { meta: { changes } };
}

export class GsyStore extends DurableObject {
  #storage;
  constructor(ctx, env) {
    super(ctx, env);
    this.#storage = ctx.storage;
    ctx.storage.transactionSync(() => {
      for (const source of schema) ctx.storage.sql.exec(source);
    });
  }

  // Private namespace RPC only. There is no HTTP handler or public SQL route.
  transact(statements) {
    if (!Array.isArray(statements) || !statements.length || statements.length > 8) {
      throw new Error('Invalid transaction');
    }
    return this.#storage.transactionSync(() => statements.map(s => execute(this.#storage.sql, s)));
  }
}

// Keep password derivation, cookies, request parsing and Stripe in the Worker.
// Only SQL and its scalar bindings cross this boundary.
export function database(namespace) {
  const stub = namespace.get(namespace.idFromName('accounts-v1'));
  const prepare = (query, values = []) => ({
    query, values,
    bind(...params) { return prepare(query, params); },
    async first() { return (await stub.transact([{ query, values, first: true }]))[0]; },
    async run() { return (await stub.transact([{ query, values }]))[0]; }
  });
  return {
    prepare,
    batch(statements) {
      return stub.transact(statements.map(({ query, values }) => ({ query, values })));
    }
  };
}
