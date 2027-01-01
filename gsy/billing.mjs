import Stripe from 'stripe';
import {currentUser, publicOrigin} from './auth.mjs';

const PRICES = [10000, 5000, 2500, 2000]; // USD cents per month
const PLAN = 'A Nice Big Stroke';
const CLOSED = new Set(['canceled', 'incomplete_expired']);
const EVENTS = new Set([
  'checkout.session.completed', 'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed', 'invoice.paid', 'invoice.payment_failed',
  'customer.subscription.created', 'customer.subscription.updated',
  'customer.subscription.deleted', 'customer.subscription.paused', 'customer.subscription.resumed'
]);
const REVIEW = new Set([
  'charge.refunded', 'charge.dispute.created', 'charge.dispute.closed',
  'radar.early_fraud_warning.created'
]);

const reply = (data, status = 200) => Response.json(data, {
  status, headers: {'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff'}
});
const error = (status, message) => reply({error: message}, status);
const id = value => typeof value === 'string' ? value : value?.id;
const free = {paid: false, plan: 'free', amount: null, cancelAt: null, status: 'free'};
const account = (db, userId, live) => db.prepare(
  'SELECT * FROM gsy_billing WHERE user_id=? AND live=?'
).bind(userId, live).first();

// These are public Payment Links for the same product. No free account
// identifiers, notes or email addresses go to Stripe. Only enable this
// explicit mode where the owner has approved real recurring subscriptions.
const supportLinks = new Map([
  [10000, 'https://buy.stripe.com/7sY28rbNF43Xe1HfsEew800'],
  [ 5000, 'https://buy.stripe.com/dRm8wPg3V7g93n3eoAew801'],
  [ 2500, 'https://buy.stripe.com/dRmeVdeZR7g9bTza8kew802'],
  [ 2000, 'https://buy.stripe.com/6oU9AT191dEx9Lra8kew804']
]);
const supportPortal = 'https://billing.stripe.com/p/login/7sY28rbNF43Xe1HfsEew800';
export const hostedSupport = env => env.GSY_SUPPORT === 'live-links' && !env.STRIPE_SECRET_KEY;
async function readStage(request) {
  const body = await request.json().catch(() => null);
  const stage = body?.stage;
  if (!Number.isInteger(stage) || !PRICES[stage]) return null;
  // Phones with the previous price must never open a more expensive checkout.
  // A client can confirm the displayed amount but cannot set the charge.
  if (Object.keys(body).length === 1 && stage !== 3) return stage;
  return Object.keys(body).length === 2 && body.expectedCents === PRICES[stage] ? stage : null;
}

// A fresh opaque customer per account. Never search Stripe by email, accept
// caller-supplied customer IDs, or reuse customers from other applications.
async function customerFor(db, stripe, userId, live) {
  await db.prepare('INSERT OR IGNORE INTO gsy_billing(user_id,live,account_ref) VALUES(?,?,?)')
    .bind(userId, live, crypto.randomUUID()).run();
  const row = await account(db, userId, live);
  if (row.customer) return row;
  const customer = await stripe.customers.create(
    {metadata: {gsy_account: row.account_ref}},
    {idempotencyKey: 'gsy/customer/' + row.account_ref}
  );
  if (customer.livemode !== !!live) throw new Error('Mode mismatch');
  await db.prepare('UPDATE gsy_billing SET customer=? WHERE account_ref=? AND customer IS NULL')
    .bind(customer.id, row.account_ref).run();
  return account(db, userId, live);
}

async function subscription(stripe, row) {
  // Keep incomplete, paused and delinquent subscriptions out of a second checkout.
  const list = await stripe.subscriptions.list({
    customer: row.customer, status: 'all', limit: 100, expand: ['data.latest_invoice']
  });
  const open = list.data.find(s => !CLOSED.has(s.status));
  if (!open && list.has_more) throw new Error('Check subscriptions before retrying');
  return open;
}

async function stateOf(stripe, row) {
  if (!row?.customer) return free;
  const sub = await subscription(stripe, row);
  if (!sub) return free;
  const item = sub.items?.data?.[0], price = item?.price;
  const amount = price?.unit_amount;
  if (id(sub.customer) !== row.customer || sub.livemode !== !!row.live ||
      sub.metadata?.gsy_account !== row.account_ref ||
      sub.items?.data?.length !== 1 || item.quantity !== 1 ||
      price?.currency !== 'usd' || price.recurring?.interval !== 'month' ||
      price.recurring.interval_count !== 1 ||
      !(PRICES[Number(sub.metadata.gsy_stage)] === amount && PRICES.includes(amount) ||
        (sub.metadata.gsy_stage === '3' && amount === 1250))) {
    return {...free, status: 'review'};
  }
  const cancelAt = sub.cancel_at ?? (sub.cancel_at_period_end ? item.current_period_end : null);
  const state = {...free, amount, cancelAt, status: sub.status};
  const invoice = sub.latest_invoice;
  if (sub.status !== 'active' || sub.pause_collection || (cancelAt && cancelAt <= Date.now()/1000))
    return {...state, status: sub.pause_collection ? 'paused' : sub.status};
  if (invoice?.status !== 'paid' || id(invoice.customer) !== row.customer ||
      invoice.currency !== 'usd' || !(invoice.amount_paid > 0))
    return {...state, status: 'pending'};

  // A paid invoice stays paid after a refund. Inspect its underlying payment too.
  const payments = await stripe.invoicePayments.list({
    invoice: invoice.id, status: 'paid',
    expand: ['data.payment.payment_intent.latest_charge', 'data.payment.charge']
  });
  const settled = payments.data.some(({payment}) => {
    const charge = payment.payment_intent?.latest_charge ?? payment.charge;
    return charge?.paid && !charge.refunded && !charge.disputed &&
      id(charge.customer) === row.customer && charge.livemode === !!row.live;
  });
  return settled ? {...state, plan: 'paid', paid: true} : {...state, status: 'review'};
}

// Persist the operation *before* talking to Stripe. Even after a process crash,
// every tab retries the same parameters and the same Stripe idempotency key.
async function getSession(db, stripe, row, returnURL) {
  if (row.session_id) return stripe.checkout.sessions.retrieve(row.session_id);
  const metadata = {gsy_account: row.account_ref, gsy_stage: String(row.stage)};
  const amount = PRICES[row.stage];
  const session = await stripe.checkout.sessions.create({
    mode: 'subscription', customer: row.customer,
    integration_identifier: 'gsy_monthly_' + row.attempt.slice(-8),
    success_url: returnURL, cancel_url: returnURL,
    adaptive_pricing: {enabled: false},
    line_items: [{quantity: 1, price_data: {
      currency: 'usd', unit_amount: amount, recurring: {interval: 'month'},
      product_data: {name: PLAN, description: 'Monthly support for Go Stroke Yourself.'}
    }}],
    subscription_data: {metadata}, metadata,
    custom_text: {submit: {message: 'Renews monthly until canceled. Manage or cancel in Billing.'}}
  }, {idempotencyKey: 'gsy/checkout/' + row.attempt});
  await db.prepare('UPDATE gsy_billing SET session_id=? WHERE account_ref=? AND attempt=?')
    .bind(session.id, row.account_ref, row.attempt).run();
  return session;
}

function hosted(url, hostname) {
  return typeof url === 'string' && new URL(url).origin === 'https://' + hostname;
}

async function checkout(db, stripe, row, stage, returnURL) {
  const busy = () => error(409, 'A payment is already in progress. Check Billing before trying again.');
  // One pass for a previous session and one for the new offer.
  for (let pass = 0; pass < 2; pass++) {
    if (await subscription(stripe, row))
      return error(409, 'You already have a subscription. Open Billing to manage it.');
    if (!row.attempt) {
      const suffix = Array.from(crypto.getRandomValues(new Uint8Array(8)),
        byte => String.fromCharCode(97 + byte % 26)).join('');
      row = await db.prepare(
        'UPDATE gsy_billing SET attempt=?,stage=? WHERE account_ref=? AND attempt IS NULL RETURNING *'
      ).bind(crypto.randomUUID() + '-' + suffix, stage, row.account_ref).first();
      if (!row) return busy();
    }
    const s = await getSession(db, stripe, row, returnURL);
    if (s.livemode !== !!row.live || id(s.customer) !== row.customer || s.mode !== 'subscription' ||
        s.metadata?.gsy_account !== row.account_ref) throw new Error('Session mismatch');
    if (s.status === 'open' && row.stage === stage && s.amount_subtotal === PRICES[stage]) {
      if (!hosted(s.url, 'checkout.stripe.com') ||
          s.currency !== 'usd') throw new Error('Checkout mismatch');
      return reply({url: s.url});
    }
    if (s.status === 'open') {
      // A link to the old price must stop working before we issue another one.
      const expired = await stripe.checkout.sessions.expire(s.id);
      if (expired.status !== 'expired') return busy();
    } else if (s.status === 'complete') {
      // Do not race Checkout if subscriptions.list has not caught up yet.
      if (!s.subscription) return busy();
      const prior = await stripe.subscriptions.retrieve(id(s.subscription));
      if (id(prior.customer) !== row.customer || !CLOSED.has(prior.status)) return busy();
    } else if (s.status !== 'expired') return busy();
    row = await db.prepare(
      'UPDATE gsy_billing SET attempt=NULL, stage=NULL, session_id=NULL WHERE account_ref=? AND attempt=? RETURNING *'
    ).bind(row.account_ref, row.attempt).first();
    if (!row) return busy();
  }
  return busy();
}

async function webhook(request, env, stripe, live) {
  if (!env.STRIPE_WEBHOOK_SECRET) return error(503, 'Webhook unavailable.');
  let event;
  try {
    const signature = request.headers.get('Stripe-Signature');
    const timestamp = Number(signature?.match(/(?:^|,)t=(\d+)/)?.[1]);
    if (!Number.isFinite(timestamp) || Math.abs(Date.now()/1000 - timestamp) > 300)
      return error(400, 'Invalid signature.');
    event = await stripe.webhooks.constructEventAsync(
      await request.text(), signature, env.STRIPE_WEBHOOK_SECRET, 300, Stripe.createSubtleCryptoProvider()
    );
  } catch { return error(400, 'Invalid signature.'); }
  const ack = () => reply({received: true});
  const review = REVIEW.has(event.type);
  if (event.livemode !== !!live || event.account || (!review && !EVENTS.has(event.type))) return ack();
  const db = env.DB;
  if (await db.prepare('SELECT 1 FROM gsy_billing_events WHERE event_id=?').bind(event.id).first()) return ack();
  let object = event.data.object;
  if (review && object.object !== 'charge') object = await stripe.charges.retrieve(id(object.charge));
  const customer = id(object.customer);
  if (!customer) return ack();
  const row = await db.prepare('SELECT * FROM gsy_billing WHERE customer=? AND live=?').bind(customer, live).first();
  if (!row) return ack(); // e.g. an unrelated purchase on the same Stripe account
  const current = await stateOf(stripe, row);
  await db.prepare(
    'INSERT OR IGNORE INTO gsy_billing_events(event_id,account_ref,created,kind,outcome,review) VALUES(?,?,?,?,?,?)'
  ).bind(event.id, row.account_ref, event.created, event.type,
    current.paid ? 'paid' : current.status, Number(review)).run();
  return ack();
}

export async function billing(request, env) {
  const ORIGIN = publicOrigin(env);
  const returnURL = request.headers.get('X-GSY-Public-Host') === 'gostrokeyourself.com'
    ? 'https://gostrokeyourself.com/#billing' : ORIGIN + '/#billing';
  const url = new URL(request.url);
  const action = url.pathname.slice('/api/billing/'.length);
  if (url.origin !== ORIGIN || !['status', 'checkout', 'portal', 'webhook'].includes(action))
    return error(404, 'Not found.');
  if (request.method !== (action === 'status' ? 'GET' : 'POST'))
    return error(405, 'Method not allowed.');
  if (action !== 'webhook' && request.method === 'POST' &&
      (request.headers.get('Origin') !== ORIGIN ||
       request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json'))
    return error(403, 'Use Billing on this site.');
  try {
    const user = action === 'webhook' ? null : await currentUser(request, env);
    if (!user && action !== 'webhook') return error(401, 'Sign in first.');
    const mode = env.STRIPE_SECRET_KEY?.match(/^(?:sk|rk)_(test|live)_/)?.[1];
    if (hostedSupport(env) && action !== 'webhook') {
      // A checkout visit cannot establish payment or ownership of a Stripe account.
      if (action === 'status') return reply({...free, ready:true, live:true, hosted:true,
        canManage:true, webhookReady:false});
      if (action === 'portal') return reply({url:supportPortal});
      const stage = await readStage(request);
      return stage === null ? error(400, 'Choose one of the four monthly prices.')
        : reply({url:supportLinks.get(PRICES[stage])});
    }
    const ready = !!mode && !!env.DB;
    const flags = {ready, webhookReady: !!env.STRIPE_WEBHOOK_SECRET, live: mode === 'live'};
    if (!ready) return action === 'status'
      ? reply({...free, ...flags, canManage: false}) : error(503, 'Billing isn’t set up yet.');
    const stripe = new Stripe(env.STRIPE_SECRET_KEY, {
      apiVersion: '2026-12-16.endive', httpClient: Stripe.createFetchHttpClient(fetch),
      maxNetworkRetries: 1, timeout: 10000
    });
    const live = Number(flags.live);
    if (action === 'webhook') return await webhook(request, env, stripe, live);
    if (action === 'checkout') {
      const stage = await readStage(request);
      if (stage === null)
        return error(400, 'Choose one of the four monthly prices.');
      const row = await customerFor(env.DB, stripe, user.id, live);
      return await checkout(env.DB, stripe, row, stage, returnURL);
    }
    const row = await account(env.DB, user.id, live);
    if (action === 'status')
      return reply({...await stateOf(stripe, row), ...flags, canManage: !!row?.customer});
    if (!row?.customer) return error(409, 'There’s no billing account yet.');
    const session = await stripe.billingPortal.sessions.create({
      customer: row.customer, return_url: returnURL,
      ...(env.STRIPE_PORTAL_CONFIGURATION ? {configuration: env.STRIPE_PORTAL_CONFIGURATION} : {})
    });
    if (!hosted(session.url, 'billing.stripe.com')) throw new Error('Invalid portal');
    return reply({url: session.url});
  } catch {
    return error(502, 'Couldn’t confirm billing with Stripe. Check Billing before trying again.');
  }
}
