// Optional Ancestral flight upgrades. A dedicated Durable Object per wallet,
// separate from the family, inbox, invitations and the history.dog press.
// A client supplies a product key only. Never accept a price, redirect URL,
// Stripe session ID, balance or successful payment assertion from a save.
const goods={
  nap:{amount:50,title:'Ancestral · Cabin Nap',detail:'One fictional in-game nap. Skip one flight. No physical product.'},
  pass:{amount:500,title:'Ancestral · Forever Flyer',detail:'Skip any flight in Ancestral. One payment, no renewal.'}
};
const prefix='https://thedynamiclinker.com/yhwh/ios/ancestral/api/air-return';
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const bad=(error,status=400)=>json({error},status);
const walletKey=/^[a-f0-9]{64}$/,hex=/^[a-f0-9]{32}$/;
const mode=key=>/^rk_(live|test)_[a-zA-Z0-9]{12,}$/.exec(key||'')?.[1];

export function airReturn(){
  return new Response('<!doctype html><meta name="viewport" content="width=device-width"><title>Ancestral</title><body style="background:#213948;color:#ffefbc;font:20px/1.5 system-ui;margin:12vh auto;padding:20px;max-width:26em"><h1>Back to the cabin</h1><p>Close this tab and return to Ancestral. Open Flights and choose Finish checkout. The game checks your payment with Stripe before applying an upgrade.</p><p>Your free flight timer keeps running.</p>',{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'"}});
}
export async function airRoute(env,data,digest){
  if(!walletKey.test(data.key)||!['air-status','air-create','air-cancel','air-use','air-restore'].includes(data.op))return bad('Invalid flight request.');
  const stage=mode(env.ANCESTRAL_STRIPE_KEY);
  if(!stage)return data.op==='air-status'?json({enabled:false}):bad('Checkout is not configured. Your flight is free.',503);
  // A randomly generated 256-bit recovery key is held only by the player.
  const token=await digest('air:'+stage+':'+data.key);
  const target=env.ANCESTRAL_PORCH.getByName('air:'+token);
  const {op,product,flightId}=data;
  return target.fetch('https://porch.local/air',{method:'POST',body:JSON.stringify({op,product,flightId,token})});
}

export class Air {
  constructor(ctx,key,send=fetch){this.ctx=ctx;this.db=ctx.storage;this.key=key;this.send=send;}
  async stripe(path,params,unique){
    const headers={Authorization:'Bearer '+this.key,'Stripe-Version':'2026-12-16.endive'};
    if(params)Object.assign(headers,{'Content-Type':'application/x-www-form-urlencoded','Idempotency-Key':'air-'+unique});
    const res=await this.send('https://api.stripe.com/v1/checkout/sessions'+path,{
      headers,method:params?'POST':'GET',body:params?new URLSearchParams(params):undefined,
      redirect:'error',signal:AbortSignal.timeout(7500)
    });
    if(!res.ok)throw Error('Checkout unavailable');
    return res.json();
  }
  async checkout(order){
    const g=goods[order.product],ref=order.ref;
    const fields={
      mode:'payment','payment_method_types[0]':'card',success_url:prefix,cancel_url:prefix,
      client_reference_id:ref,'metadata[ancestral_order]':ref,'metadata[upgrade]':order.product,
      'line_items[0][price_data][currency]':'usd','line_items[0][price_data][unit_amount]':String(g.amount),
      'line_items[0][price_data][product_data][name]':g.title,'line_items[0][price_data][product_data][description]':g.detail,
      'line_items[0][quantity]':'1',integration_identifier:'ancestral_'+order.tag,
      'adaptive_pricing[enabled]':'false'
    };
    const session=await this.stripe('',fields,ref);
    if(!/^cs_(test|live)_[a-zA-Z0-9]+$/.test(session.id)||session.client_reference_id!==ref||
       session.livemode!==(order.stage==='live'))throw Error('Wrong session');
    // Save the server-selected ID before handing the checkout to the player.
    order.session=session.id;
    await this.db.put('air',this.state);
    return session;
  }
  async sync(cancel=false){
    const s=this.state,o=s.pending;
    if(!o)return;
    if(o.stage!==mode(this.key))throw Error('Wrong mode');
    let v=o.session?await this.stripe('/'+o.session):await this.checkout(o);
    if(cancel&&v.status==='open')v=await this.stripe('/'+o.session+'/expire',{},'cancel-'+o.ref);
    if(v.id!==o.session||v.client_reference_id!==o.ref||v.livemode!==(o.stage==='live')||
       v.mode!=='payment'||v.metadata?.ancestral_order!==o.ref||v.metadata?.upgrade!==o.product)
      throw Error('Invalid reference');
    if(v.status==='expired')delete s.pending;
    else if(v.status==='complete'&&v.payment_status==='paid'){
      if(v.currency!=='usd'||v.amount_total!==goods[o.product].amount)throw Error('Incorrect amount');
      // Save the entitlement and remove the pending session in one write.
      if(o.product==='pass')s.pass=true;
      else s.nap=true;
      s.lastReceipt={id:o.session,product:o.product,at:Date.now()};
      delete s.pending;
    }else if(v.status==='open'&&typeof v.url==='string'&&/^https:\/\/checkout\.stripe\.com\/c\/pay\/[a-zA-Z0-9_-]+(?:[?#].*)?$/.test(v.url)){
      this.link=v.url;
    }
    await this.db.put('air',s);
    // A closed app cannot strand a payment. Check again on return and also
    // independently via an alarm. Card-only, no delayed payment methods.
    if(s.pending)await this.db.setAlarm(Date.now()+Math.min(3600000,120000+Math.max(0,Date.now()-o.started)));
    else await this.db.deleteAlarm();
  }
  async run(data){
    // Private status query. No checkout creation, payment reconciliation or nap use.
    if(data.op==='air-entitlements'){
      const record=await this.db.get('air');
      return json({allPermanent:record?.stage==='live'&&record.pass===true});
    }
    if(!mode(this.key))return bad('The shop is closed.',503);
    const stage=mode(this.key),stored=await this.db.get('air');
    this.state=stored||{stage};
    const s=this.state;
    if(s.stage!==stage)return bad('This receipt belongs to another shop.',403);
    if(data.op==='air-restore'&&!stored)return bad('No flight wallet found.',404);
    if(data.op==='air-create'){
      if(!Object.hasOwn(goods,data.product)||typeof data.product!=='string')return bad('Unknown item.');
      if(!s.pending&&!s.pass&&!(data.product==='nap'&&s.nap)){
        if(s.lastCreate&&Date.now()-s.lastCreate<15000)return bad('Please wait a moment before opening another checkout.',429);
        s.lastCreate=Date.now();
        s.pending={stage,started:s.lastCreate,product:data.product,ref:crypto.randomUUID(),
          tag:Array.from(crypto.getRandomValues(new Uint8Array(8)),v=>String.fromCharCode(97+v%26)).join('')};
        await this.db.put('air',s);
      }
    }
    if(s.pending){
      if(data.op==='air-cancel'&&!s.pending.session){
        delete s.pending;
        await this.db.put('air',s);
      }else await this.sync(data.op==='air-cancel');
    }
    if(data.op==='air-use'){
      if(typeof data.flightId!=='string'||!hex.test(data.flightId))return bad('Invalid flight.');
      if(!s.pass&&s.used!==data.flightId){
        if(!s.nap)return bad('No unused nap.',409);
        s.nap=false;s.used=data.flightId;
        await this.db.put('air',s);
      }
    }
    const known=s.used&&s.used===data.flightId;
    return json({enabled:true,test:stage==='test',pass:!!s.pass,nap:!!s.nap,used:!!known,
      pending:s.pending?.product||null,checkout:this.link||null});
  }
  async handle(data){
    try{return await this.run(data);}
    catch{return bad('Stripe could not confirm this request. Check again before buying.',503);}
  }
  async reconcile(){
    const s=await this.db.get('air');
    if(!s?.pending)return false;
    if(s.stage!==mode(this.key))return true;
    this.state=s;
    try{await this.sync();}
    catch{await this.db.setAlarm(Date.now()+1800000);}
    return true;
  }
}
