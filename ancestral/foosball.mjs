// A table belongs to two authenticated sessions. The match ID in a link
// identifies an offer, never a player, and cannot be used as a credential.
const reply=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}});
const fail=(error,status=409)=>reply({error},status);
const random=n=>Array.from(crypto.getRandomValues(new Uint8Array(n)),v=>v.toString(16).padStart(2,'0')).join('');
// Picture Race shares invitation ownership and leases with the table.
// The server draws the cards and serializes answers across both transports.
function deal(m,side=-1){
  const last=m.quiz,score=last?.score||[0,0];
  if(side>=0)score[side]++;
  const cards=Array.from({length:12},(_,i)=>i);
  const draw=list=>list.splice(Math.floor(Math.random()*list.length),1)[0];
  const choices=[draw(cards),draw(cards),draw(cards)];
  const target=draw(choices.filter(i=>i!==last?.target));
  const done=score.includes(5);
  m.quiz={r:(last?.r||0)+1,score,side,choices,target,done};
  m.ready=Date.now()+(last?1000:1800);
}
const atTable=p=>p?.place==='rabbit'?Math.hypot(p.x-227,p.y-288)<=32:
  p?.place==='food-pine-valley'&&Math.hypot(p.x-36,p.y-220)<=32;
const same=(a,b)=>a&&b&&a.device===b.device&&a.tab===b.tab;
const away='Sorry, they walked away. Maybe next time.';
const storageKey='foos:offers';
const int=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
// Presence already includes the household's year offset. Use the same
// cabinet, era and shop hours for invitations and subsequent movement.
const atTilt=p=>p?.place==='food-games'&&Math.hypot(p.x-170,p.y-151)<=36&&
  int(p.day,19980824,20050814)&&int(p.minutes,600,1259)&&[3,5,8,15].includes(p.age);
const atGame=(game,p)=>game==='tilt'?atTilt(p):atTable(p);
const vector=(v,n,min,max)=>Array.isArray(v)&&v.length===n&&v.every(x=>int(x,min,max));
function valid(f,host){
  if(!f||!int(f.n,1,1e9)||!vector(f.r,host?8:4,-100,100))return false;
  if(!host)return f.t==='i'&&Object.keys(f).length===4&&vector(f.k,4,0,1e9);
  return f.t==='s'&&Object.keys(f).length===8&&vector(f.p,4,-4000,4000)&&vector(f.k,8,0,400)&&
    vector(f.a,2,0,5)&&int(f.d,0,3000)&&int(f.w,0,2);
}

export class Foosball {
  constructor(ctx,steps,push){
    this.ctx=ctx;this.db=ctx.storage;this.steps=steps;this.push=push;
    this.matches=new Map();this.last=new Map();this.offers={};
  }
  // Save a small receipt for each unanswered invitation. A cold start loses
  // all live sessions, so a stale invite can only resolve to a cancellation.
  async restore(){
    this.offers=await this.db.get(storageKey)||{};
    for(const offer of Object.values(this.offers)){
      if(offer.pending)this.cancel(offer);
    }
  }
  save(){
    for(const [role,o] of Object.entries(this.offers))if(o.until<=Date.now()&&!o.pending)delete this.offers[role];
    this.db.put(storageKey,this.offers);
  }
  clear(){
    for(const m of this.matches.values())clearTimeout(m.timer);
    this.matches.clear();this.offers={};this.last.clear();
  }
  retire(role){
    const m=this.matches.get(role);
    if(m)this.end(m,m.host===role);
    if(this.offers[role]){delete this.offers[role];this.save();}
    this.last.delete(role);
  }
  async unregister(device,token){
    const key='foos:bell:'+device,sub=await this.db.get(key);
    if(!sub||token&&sub.token!==token)return;
    const index='foos:endpoint:'+sub.id;
    if(await this.db.get(index)===device)await this.db.delete(index);
    await this.db.delete('foos:read:'+sub.token);
    await this.db.delete(key);
  }
  // Only an empty wake-up leaves the server. A scoped, revocable capability
  // lets the service worker read this device's alert without its play key.
  async alerts(data,member,lookup,pair){
    const {op,endpoint}=data;
    let me=lookup(member);
    if(op==='foosball-alert'){
      if(!me){
        const auth=await this.db.get('foos:read:'+member);
        if(auth){
          const current=lookup(auth.device);
          if(current?.role===auth.role&&current.account===auth.account)me=current;
        }
      }
      if(!me)return fail('Sign in to check invitations.',403);
      const offer=this.view(me.role,me.account);
      if(!offer||offer.guest!==me.role||offer.stage==='playing')return reply({alert:null});
      const {id,host,guest,name,stage}=offer;
      return reply({alert:{id,host,guest,name,...(offer.game?{game:offer.game}:{}),kind:stage==='pending'?'invite':'cancel'}});
    }
    if(!me)return fail('Sign in to receive invitations.',403);
    if(op==='foosball-bell-key')return this.push.key();
    if(endpoint===null){await this.unregister(member);return reply({bell:false});}
    if(!this.push.pushAddress(endpoint))return fail('Check this browser’s notification subscription.',400);
    const legacy=!!pair&&pair.public===data.public;
    if(!legacy&&data.public!==(await (await this.push.key()).json()).public)
      return fail('The browser notification key changed. Reconnect notifications.');
    const alertKey=random(32),token=await this.push.digest(alertKey),id=await this.push.digest(new URL(endpoint).href);
    const previous=await this.db.get('foos:endpoint:'+id);
    if(previous&&previous!==member)await this.unregister(previous);
    await this.unregister(member);
    await this.db.put('foos:read:'+token,{device:member,role:me.role,account:me.account});
    await this.db.put('foos:bell:'+member,{endpoint,id,legacy,token,role:me.role,account:me.account});
    await this.db.put('foos:endpoint:'+id,member);
    return reply({bell:true,alertKey});
  }
  wake(o){
    this.ctx.waitUntil(this.push.targets(o.guest).then(cards=>Promise.allSettled(cards.map(async({device,account})=>{
      if(!o.accounts.includes(account))return;
      const sub=await this.db.get('foos:bell:'+device);
      if(!sub||sub.role!==o.guest||sub.account!==account)return;
      const code=await this.push.wake(sub.endpoint,sub.legacy);
      if(code===404||code===410)await this.ctx.blockConcurrencyWhile(()=>this.unregister(device,sub.token));
    }))).catch(()=>{}));
  }
  cancel(o){
    o.pending=false;o.until=Date.now()+86400000;
    this.save();this.wake(o);
  }
  end(m,cancel=false){
    clearTimeout(m.timer);
    this.matches.delete(m.host);this.matches.delete(m.guest);
    if(cancel){this.offers[m.guest]=m.offer;this.cancel(m.offer);}
    else if(this.offers[m.guest]){delete this.offers[m.guest];this.save();}
  }
  // Renewals are exclusively ordinary ordered presence syncs. Even a
  // continuous stream of game packets cannot keep an abandoned table alive.
  check(m){
    if(!m)return;
    const now=Date.now();
    if(m.h.until<=now||(!m.g&&m.inviteUntil<=now)){this.end(m,true);return;}
    if(m.g?.until<=now){this.end(m);return;}
    return m;
  }
  timer(m){
    clearTimeout(m.timer);
    const due=Math.min(m.h.until,m.g?.until??m.inviteUntil??Infinity);
    m.timer=setTimeout(()=>{if(this.check(m))this.timer(m);},Math.max(1,due-Date.now()));
  }
  observe(role,seat,step=false){
    const m=this.check(this.matches.get(role));
    if(!m)return;
    const host=role===m.host,side=host?m.h:m.g;
    if(!side)return; // An invited guest can be anywhere until they accept.
    if(!same(side,seat)||seat.until<=Date.now())return this.end(m,host);
    const p=seat.position;
    if(m.offer.game!=='abc'&&(!atGame(m.offer.game,p)||p.place!==m.position.place||p.day!==m.position.day)){
      if(host||side.arrived)this.end(m,host);
      return;
    }
    if(!step){
      side.until=seat.until;side.arrived=true;
      if(host&&m.offer.game!=='abc')m.position=p;
    }
  }
  view(role,account){
    const m=this.check(this.matches.get(role));
    const o=m?.offer||this.offers[role];
    if(!o||(!m&&o.until<=Date.now()))return null;
    const {id,host,guest,name}=o;
    if(role===guest&&!o.accounts.includes(account))return null;
    if(role===host&&m?.h.account!==account)return null;
    const extra=o.game?{game:o.game,...(m?.quiz?{quiz:m.quiz}:{})}:{};
    return {id,host,guest,name,...extra,stage:m?m.g?'playing':'pending':'cancelled',position:m?.position};
  }
  action(data,me,seat,targets){
    const {op,match,session}=data,{role,account,device}=me,now=Date.now();
    const m=this.check(this.matches.get(role));
    const ok=()=>reply({foos:this.view(role,account)});
    if(op==='foosball-decline'&&!m&&this.offers[role]?.id===match&&this.view(role,account)){
      delete this.offers[role];this.save();return ok();
    }
    if(!same(seat,{tab:session,device})||seat.until<=now||typeof session!=='string'||!/^[0-9a-f]{24}$/.test(session))
      return fail('Reconnect to shared play first.');
    if(op==='foosball-invite'){
      const guest=data.other,abc=data.game==='abc',tilt=data.game==='tilt';
      if(data.game!=null&&!abc&&!tilt)return fail('Unknown game.',400);
      if(!abc&&!atGame(data.game,seat.position))
        return fail(tilt?'Stand beside the dance machine at Tilt first.':'Stand beside the foosball table first.');
      if(!targets?.length||guest===role)return fail('Choose another linked player.',400);
      if(m?.host===role&&m.guest===guest&&!m.g&&m.offer.game===data.game)return ok();
      if(m||this.check(this.matches.get(guest)))return fail('A game is already waiting.');
      if(now-this.last.get(role)<3000)return fail('Wait a moment before inviting again.',429);
      this.last.set(role,now);
      const id=random(16),name=me.name||role[0].toUpperCase()+role.slice(1);
      const accounts=[...new Set(targets.map(c=>c.account))];
      const offer={id,host:role,guest,name,accounts,pending:true};
      if(abc||tilt)offer.game=data.game;
      const game={host:role,guest,offer,position:abc?undefined:seat.position,h:{tab:session,device,account,until:seat.until}};
      // A player can keep walking nearby indefinitely. The Tilt invitation
      // still expires three minutes after it was issued.
      if(tilt)game.inviteUntil=now+180000;
      this.matches.set(role,game);this.matches.set(guest,game);this.timer(game);
      delete this.offers[role];this.offers[guest]=offer;this.save();this.wake(offer);
      return ok();
    }
    if(!m||m.offer.id!==match||!this.view(role,account))return fail(away,410);
    const host=m.host===role;
    if(op==='foosball-accept'&&!host){
      // Older clients assume all table invitations lead to Pine Valley.
      if(data.game!==m.offer.game||data.game==='tilt'&&data.cabinet!=='dance'||
        m.position?.place==='rabbit'&&data.table!=='rabbit')
        return fail('Update Ancestral to join this game.');
      if(!m.g){
        m.g={tab:session,device,account,until:now+10000};
        if(m.offer.game==='abc'){m.g.arrived=true;deal(m);}
        delete this.offers[role];this.save();this.timer(m);
      }
      return ok();
    }
    if(op==='foosball-leave'||op==='foosball-decline'&&!host&&!m.g){
      this.end(m,host&&!m.g);return ok();
    }
    if(op==='foosball-answer'&&m.quiz){
      const side=host?m.h:m.g, q=m.quiz;
      if(!same(side,seat)||!int(data.choice,0,11)||!int(data.round,1,10))return fail('Check the picture.',400);
      // Late taps return the current result. A point is awarded once,
      // only for a correct choice from the current, visible round.
      if(!q.done&&q.r===data.round&&now>=m.ready&&(side.retry||0)<=now){
        if(q.target===data.choice){
          deal(m,host?0:1);
          for(const [role,s] of [[m.host,m.h],[m.guest,m.g]]){
            const peer=this.steps.seats.get(role);
            if(same(peer,s)&&peer.line&&this.steps.live(peer.line,now))
              this.steps.send(peer.line,{foos:{id:match,quiz:m.quiz}});
          }
        }else side.retry=now+450;
      }
      return ok();
    }
    if(op==='foosball-frame'){
      const result=this.frame(role,seat,{id:match,frame:data.frame});
      return result?reply(result):fail('Check the game packet.',400);
    }
    return fail('This game action is unavailable.',400);
  }
  // One bounded snapshot per side, only in memory. HTTP and WebSocket
  // share the sequence watermark so transport changes cannot rewind play.
  frame(role,seat,packet){
    const m=this.check(this.matches.get(role));
    if(!m?.g||m.offer.game||packet?.id!==m.offer.id)return;
    const host=role===m.host,side=host?m.h:m.g,other=host?m.g:m.h;
    const {id,frame}=packet;
    if(!same(side,seat)||!valid(frame,host))return;
    if(!m.g.arrived)return {frame:null};
    if(!side.frame||frame.n>side.frame.n){
      side.frame=frame;
      const peer=this.steps.seats.get(host?m.guest:m.host);
      if(same(peer,other)&&peer.line&&this.steps.live(peer.line,Date.now()))
        this.steps.send(peer.line,{foos:{id,frame}});
    }
    return {frame:other.frame||null};
  }
}
