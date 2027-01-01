// Real SDK (including signature verification), local SQLite and an offline Stripe transport.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash, createHmac} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {billing} from './billing.mjs';

const origin = 'https://gostrokeyourself.com';
const now = () => Math.floor(Date.now()/1000);
function setup(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  for (const schema of ['schema.sql','billing.sql','billing.sql'])
    db.exec(readFileSync(new URL(schema, import.meta.url), 'utf8'));
  for (const user of ['a','b']) {
    db.prepare('INSERT INTO users VALUES (?,?,?,?)').run(user,user+'@example.org','unused',now());
    db.prepare('INSERT INTO auth_sessions VALUES(?,?,?)').run(
      createHash('sha256').update(user.repeat(64)).digest('hex'), user, now()+1000);
  }
  const env = {
    DB: {prepare(sql) {
      const stmt = db.prepare(sql);
      return {bind: (...args) => ({first: () => stmt.get(...args) ?? null, run: () => stmt.run(...args)})};
    }},
    STRIPE_SECRET_KEY: ['rk','test','fixture'].join('_'), STRIPE_WEBHOOK_SECRET: 'local-fixture'
  };
  const sessions = [], customers = new Map(), calls = [], subscriptions = [], payments = [];
  const send = body => Response.json(body, {headers: {'request-id': 'req_test'}});
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const {origin, pathname, searchParams} = new URL(url);
    assert.equal(origin, 'https://api.stripe.com');
    const headers = new Headers(options.headers);
    assert.equal(headers.get('stripe-version'), '2026-12-16.endive');
    const key = headers.get('idempotency-key');
    const body = Object.fromEntries(new URLSearchParams(options.body));
    calls.push({pathname, body, key});
    if (pathname === '/v1/customers') {
      if (!customers.has(key)) customers.set(key, {id: 'cus_' + customers.size, livemode: false});
      return send(customers.get(key));
    }
    if (pathname === '/v1/subscriptions')
      return send({data: subscriptions.filter(s => s.customer === searchParams.get('customer'))});
    if (pathname.startsWith('/v1/subscriptions/'))
      return send(subscriptions.find(s => pathname.endsWith('/'+s.id)));
    if (pathname === '/v1/invoice_payments') return send({data: payments});
    if (pathname === '/v1/checkout/sessions') {
      const found = sessions.find(s => s.key === key);
      if (found) return send(found);
      const id = 'cs_' + sessions.length;
      const session = {
        id, key, mode: body.mode, status: 'open', customer: body.customer, livemode: false,
        amount_subtotal: Number(body['line_items[0][price_data][unit_amount]']),
        currency: body['line_items[0][price_data][currency]'],
        metadata: {gsy_account: body['metadata[gsy_account]'], gsy_stage: body['metadata[gsy_stage]']},
        url: 'https://checkout.stripe.com/c/pay/' + id
      };
      sessions.push(session);
      return send(session);
    }
    if (pathname.startsWith('/v1/checkout/sessions/')) {
      const session = sessions.find(s => s.id === pathname.split('/')[4]);
      if (pathname.endsWith('/expire')) session.status = 'expired';
      return send(session);
    }
    if (pathname === '/v1/billing_portal/sessions') return send({url:'https://billing.stripe.com/p/session/abc'});
    if (pathname === '/v1/charges/ch_1') return send({customer:'cus_0'});
    return Response.json({error: {message: 'private provider error'}}, {status: 400});
  });
  const call = (route, data, user = 'a', from = origin) => billing(new Request(origin + '/api/billing/' + route, {
    method: data === undefined ? 'GET' : 'POST',
    headers: {'Content-Type': 'application/json', Origin: from, Cookie: '__Host-gsy=' + user.repeat(64)},
    body: JSON.stringify(data)
  }),env);
  const event = (data, timestamp = now(), key = env.STRIPE_WEBHOOK_SECRET) => {
    const payload = JSON.stringify({object:'event', livemode:false, created:now(), ...data});
    const hash = createHmac('sha256', key).update(timestamp + '.' + payload).digest('hex');
    return billing(new Request(origin + '/api/billing/webhook',{
      method:'POST', body:payload, headers:{'Stripe-Signature':'t='+timestamp+',v1='+hash}
    }), env);
  };
  return {env, db, calls, customers, sessions, subscriptions, payments, call, event};
}

test('free by default, including without keys. Reject cross-site or unauthenticated requests and altered prices', async t => {
  const {call, calls, env} = setup(t);
  assert.equal((await call('status',undefined,'f')).status,401);
  assert.equal((await call('checkout',{stage:0},'a','https://example.org')).status,403);
  assert.equal((await call('portal')).status,405);
  assert.equal((await call('portal',{})).status,409);
  assert.equal((await (await call('status?paid=true')).json()).plan,'free');
  for (const data of [null, {}, {stage:'2'}, {stage:4}, {stage:-1}, {stage:0.1}, {stage:0, amount:1}, {stage:3}, {stage:3,expectedCents:1250}, {stage:3,expectedCents:2000,extra:1}])
    assert.equal((await call('checkout',data)).status,400);
  delete env.STRIPE_SECRET_KEY;
  const status = await (await call('status')).json();
  assert.equal(status.ready,false);
  assert.equal(status.paid,false);
  assert.equal((await call('checkout',{stage:0})).status,503);
  assert.equal(calls.length,0);
});

test('only one open monthly Checkout, including double clicks, retries, and switching offers', async t => {
  const {call, customers, sessions, calls} = setup(t);
  const results = await Promise.all([call('checkout',{stage:0}), call('checkout',{stage:0})]);
  assert.ok(results.some(r => r.status === 200));
  assert.ok(results.every(r => [200,409].includes(r.status)));
  assert.equal(customers.size,1);
  assert.equal(sessions.length,1);
  for (const stage of [0,1,2,3]) {
    const result = await call('checkout',{stage,expectedCents:[10000,5000,2500,2000][stage]});
    assert.equal(result.status,200);
    assert.equal((await result.json()).url,sessions[stage].url);
    assert.equal(sessions.filter(s => s.status === 'open').length,1);
  }
  assert.deepEqual(sessions.map(s => s.amount_subtotal),[10000,5000,2500,2000]);
  assert.equal(sessions.length,4);
  for (const {body, key} of calls.filter(c => c.pathname === '/v1/checkout/sessions')) {
    assert.equal(body.mode,'subscription');
    assert.equal(body['line_items[0][price_data][recurring][interval]'],'month');
    assert.equal(body['line_items[0][price_data][currency]'],'usd');
    assert.equal(body['line_items[0][price_data][product_data][name]'],'A Nice Big Stroke');
    assert.equal(body['subscription_data[metadata][gsy_account]'],body['metadata[gsy_account]']);
    assert.equal(body.success_url,origin+'/#billing');
    assert.equal(body.cancel_url,origin+'/#billing');
    assert.match(key,/^gsy\/checkout\//);
    assert.match(body.integration_identifier,/_([a-z]{8})$/);
  }
  assert.doesNotMatch(JSON.stringify(calls),/@example.org/);
});

test('paid status requires current account, active plan and settled charge, even with no webhook', async t => {
  const {call, sessions, subscriptions, payments, env, calls} = setup(t);
  delete env.STRIPE_WEBHOOK_SECRET;
  await call('checkout',{stage:3,expectedCents:2000});
  const session = sessions[0];
  const state = async () => (await call('status')).json();
  session.status = 'complete';
  session.subscription = 'sub_1';
  const invoice = {id:'in_1',customer:session.customer,currency:'usd',status:'open',amount_paid:0};
  const sub = {
    id:'sub_1',customer:session.customer,livemode:false,status:'active',metadata:session.metadata,
    items:{data:[{quantity:1,current_period_end:now()+1000,price:{
      unit_amount:1250,currency:'usd',recurring:{interval:'month',interval_count:1}
    }}]}, latest_invoice:invoice, cancel_at_period_end:true
  };
  subscriptions.push(sub);
  assert.equal((await state()).paid,false);
  invoice.status='paid'; invoice.amount_paid=1250;
  assert.equal((await state()).paid,false);
  const charge = {paid:true,customer:session.customer,livemode:false};
  payments.push({payment:{payment_intent:{latest_charge:charge}}});
  const paid = await state();
  assert.equal(paid.paid,true);
  assert.equal(paid.amount,1250); // Subscribers keep the terms they chose.
  sub.items.data[0].price.unit_amount = invoice.amount_paid = 2000;
  assert.equal((await state()).amount,2000);
  assert.equal((await state()).paid,true);
  assert.equal(paid.cancelAt,sub.items.data[0].current_period_end);
  assert.equal((await call('checkout',{stage:3,expectedCents:2000})).status,409);
  assert.equal((await (await call('status',undefined,'b')).json()).paid,false);
  assert.equal((await call('portal',{customer:session.customer},'b')).status,409);
  assert.equal((await call('portal',{customer:'cus_other'})).status,200);
  assert.equal(calls.at(-1).body.customer,session.customer);
  charge.refunded=true;
  assert.equal((await state()).paid,false);
  charge.refunded=false; charge.disputed=true;
  assert.equal((await state()).paid,false);
  charge.disputed=false;
  sub.metadata={...session.metadata,gsy_account:'another'};
  assert.equal((await state()).paid,false);
  sub.metadata=session.metadata;
  for (sub.status of ['incomplete','past_due','unpaid','paused']) {
    assert.equal((await state()).paid,false);
    assert.equal((await call('checkout',{stage:0})).status,409);
  }
  sub.status='canceled';
  assert.equal((await state()).paid,false);
  assert.equal((await call('checkout',{stage:2})).status,200);
});

test('verify raw signed webhooks, ignore replay and unrelated customers, flag risk events', async t => {
  const {event, db, call} = setup(t);
  await call('checkout',{stage:0});
  const rows = () => db.prepare('SELECT * FROM gsy_billing_events ORDER BY event_id').all();
  const invoice = {id:'evt_1',type:'invoice.paid',data:{object:{customer:'cus_0'}}};
  assert.equal((await event(invoice,now(),'wrong')).status,400);
  assert.equal((await event(invoice,now()-350)).status,400);
  assert.equal((await event({...invoice,data:{object:{customer:'cus_other'}}})).status,200);
  assert.equal(rows().length,0);
  assert.equal((await event(invoice)).status,200);
  assert.equal((await event(invoice)).status,200);
  assert.equal(rows().length,1);
  assert.equal(rows()[0].outcome,'free'); // out-of-order notifications do not grant membership
  assert.equal((await event({id:'evt_2',type:'charge.dispute.created',
    data:{object:{object:'dispute',charge:'ch_1'}}})).status,200);
  assert.equal(rows()[1].review,1);
});

test('live Payment Links require an explicit switch, a signed-in user and one of four stages', async t => {
  const {env, call, calls, event} = setup(t);
  env.GSY_SUPPORT = 'live-links';
  // A test key, even with the switch on, must never enter the live path.
  assert.equal((await (await call('status')).json()).live, false);
  delete env.STRIPE_SECRET_KEY;
  const status = await (await call('status')).json();
  assert.ok(status.hosted && status.live && status.ready && !status.paid);
  const ids = ['7sY28rbNF43Xe1HfsEew800','dRm8wPg3V7g93n3eoAew801','dRmeVdeZR7g9bTza8kew802','6oU9AT191dEx9Lra8kew804'];
  for (const [stage,id] of ids.entries()) {
    const result = await call('checkout',{stage,expectedCents:[10000,5000,2500,2000][stage]});
    assert.equal(result.status,200);
    assert.equal((await result.json()).url,'https://buy.stripe.com/'+id);
    assert.match(result.headers.get('cache-control'),/no-store/);
  }
  assert.equal((await (await call('portal',{})).json()).url,'https://billing.stripe.com/p/login/7sY28rbNF43Xe1HfsEew800');
  assert.equal((await (await call('status?paid=true')).json()).paid,false);
  for (const data of [null, {}, {stage:'2'}, {stage:4}, {stage:-1}, {stage:0.1}, {stage:0, amount:1}, {stage:3}, {stage:3,expectedCents:1250}, {stage:3,expectedCents:2000,extra:1}])
    assert.equal((await call('checkout',data)).status,400);
  assert.equal((await call('checkout',{stage:1},'c')).status,401);
  assert.equal((await call('portal',{},'a','https://elsewhere.invalid')).status,403);
  assert.equal((await event({})).status,503);
  assert.equal(calls.length,0);
});
