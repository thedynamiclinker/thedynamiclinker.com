import test from 'node:test';
import assert from 'node:assert/strict';
import {Air,airReturn,airRoute} from '../ancestral/air.mjs';
import {porch} from '../ancestral/porch.mjs';

const testKey=['rk','test','simulatedrestrictedkey'].join('_'), flightId='e'.repeat(32);
function mock(){
  let now,record,n=0,alarm,calls=[];
  const ctx={storage:{
    get:async k=>structuredClone(record),put:async(k,v)=>{record=structuredClone(v);},
    setAlarm:async at=>alarm=at,deleteAlarm:async()=>alarm=null
  }};
  const send=async(url,options)=>{
    assert.equal(new URL(url).origin,'https://api.stripe.com');
    assert.equal(options.headers.Authorization,'Bearer '+testKey);
    calls.push(url);
    if(url.endsWith('/sessions')){
      const p=options.body;
      assert.equal(p.get('mode'),'payment');assert.equal(p.get('payment_method_types[0]'),'card');
      assert.match(p.get('success_url'),/^https:\/\/thedynamiclinker.com\//);
      assert.equal(p.get('line_items[0][quantity]'),'1');
      const ref=p.get('client_reference_id');
      assert.equal(options.headers['Idempotency-Key'],'air-'+ref);
      now={id:'cs_test_simulated'+(++n),mode:'payment',livemode:false,client_reference_id:ref,
        status:'open',payment_status:'unpaid',url:'https://checkout.stripe.com/c/pay/example#mock',
        currency:p.get('line_items[0][price_data][currency]'),amount_total:+p.get('line_items[0][price_data][unit_amount]'),
        metadata:{ancestral_order:p.get('metadata[ancestral_order]'),upgrade:p.get('metadata[upgrade]')}};
    }else if(url.endsWith('/expire'))now.status='expired';
    else assert.ok(url.endsWith('/sessions/'+now.id));
    return Response.json(now);
  };
  const call=async(op,extra={},status=200)=>{
    const res=await new Air(ctx,testKey,send).handle({op,flightId,...extra});
    const json=await res.json();assert.equal(res.status,status,JSON.stringify(json));return json;
  };
  return {ctx,send,call,get n(){return n;},get paid(){return record;},get alarm(){return alarm;},
    change:attrs=>Object.assign(now,attrs),paidSession:()=>Object.assign(now,{status:'complete',payment_status:'paid'})};
}

test('Unconfigured Worker never creates a payment and never crosses family object routes',async()=>{
  const key='a'.repeat(64),id='b'.repeat(32);
  const request=op=>new Request('https://test/',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key,id,op,air:true,family:true})});
  const st=await porch(request('air-status'),{});
  assert.deepEqual(await st.json(),{enabled:false});
  assert.equal((await porch(request('air-create'),{})).status,503);
  assert.equal((await porch(request('invite'),{})).status,400);
  const targets=[];
  const env={ANCESTRAL_STRIPE_KEY:testKey,ANCESTRAL_PORCH:{getByName:name=>({fetch:(u,data)=>{
    targets.push(name);assert.equal(new URL(u).pathname,'/air');assert.ok(!JSON.parse(data.body).key);return Response.json({});
  }})}};
  await porch(request('air-status'),env);
  await porch(request('air-use'),env);
  assert.equal(targets[0],targets[1]);assert.match(targets[0],/^air:[a-f0-9]{64}$/);
  assert.match(await airReturn().text(),/checks your payment/);
});
test('No duplicate charges. A nap is credited once and consumed for exactly one flight.',async()=>{
  const m=mock(),call=m.call;
  await call('air-restore',{},404);
  await call('air-create',{product:'constructor'},400);
  const p=await call('air-create',{product:'nap',amount:1,success_url:'foo',pass:true});
  assert.equal(p.pass,false);assert.equal(p.nap,false);assert.ok(p.checkout);
  await call('air-create',{product:'nap'});assert.equal(m.n,1);
  await call('air-use',{paid:true},409);
  m.paidSession();m.change({amount_total:1});
  await call('air-status',{},503);
  m.change({amount_total:50,livemode:true});await call('air-status',{},503);
  m.change({livemode:false});assert.ok(m.alarm);
  await new Air(m.ctx,testKey,m.send).reconcile();
  assert.equal(m.alarm,null);
  assert.equal((await call('air-status')).nap,true);
  assert.equal((await call('air-use')).used,true);
  assert.equal((await call('air-use')).used,true);
  await call('air-use',{flightId:'d'.repeat(32)},409);
  assert.equal((await call('air-restore')).nap,false);
});
test('Cancel expires open orders. A paid pass survives restart and cannot be bought twice.',async()=>{
  const a=mock();
  await a.call('air-create',{product:'nap'});assert.equal((await a.call('air-cancel')).pending,null);
  const b=mock();
  await b.call('air-create',{product:'pass'});b.paidSession();
  assert.equal((await b.call('air-cancel')).pass,true);
  assert.equal((await b.call('air-restore')).pass,true);
  assert.equal((await b.call('air-create',{product:'pass'})).pass,true);
  assert.equal(b.n,1);
});
