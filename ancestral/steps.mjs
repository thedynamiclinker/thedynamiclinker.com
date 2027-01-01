// A short-lived transport for footsteps. Only an authenticated HTTP request
// can grant or renew a seat, change its map and date, or hand it to another tab.
// Neither a ping nor a move touches storage, the clock lease or the yard.
const token=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');
const maxHandshake=5000, maxPending=6, burst=15;

export class Steps {
  constructor(position){
    this.position=position;
    this.seats=new Map();
    this.pending=new Set();
  }
  drop(role){
    const seat=this.seats.get(role);
    if(!seat)return;
    this.seats.delete(role);
    if(seat.line)this.end(seat.line);
  }
  clear(){
    for(const role of this.seats.keys())this.drop(role);
    for(const line of this.pending)this.end(line);
  }
  observe(role,device,data,p,until,canShare){
    const now=Date.now(),tab=data.session;
    let seat=this.seats.get(role);
    if(!p||typeof tab!=='string'||!/^[a-f0-9]{24}$/.test(tab)||!Number.isSafeInteger(data.tick)||until<=now){
      this.drop(role);return;
    }
    if(seat&&(seat.tab!==tab||seat.device!==device||seat.until<=now||data.op==='take')){
      this.drop(role);seat=null;
    }
    const offer=data.wantMotion===true&&data.op==='sync';
    if(!seat&&!offer)return;
    if(!seat){
      seat={role,tab,device};
      this.seats.set(role,seat);
    }
    if(seat.place!==p.place||seat.day!==p.day)delete seat.ticket;
    Object.assign(seat,{place:p.place,day:p.day,until,canShare});
    if(offer){
      seat.ticket=token();
      seat.expiry=Math.min(now+maxHandshake,until);
      return seat.ticket;
    }
  }
  live(line,now){
    const seat=line.seat;
    return seat&&seat.line===line&&this.seats.get(seat.role)===seat&&seat.until>now;
  }
  end(line){
    if(line.closed)return;
    line.closed=true;
    this.pending.delete(line);clearTimeout(line.timer);
    const wasLive=line.seat?.line===line;
    if(wasLive)delete line.seat.line;
    try{line.ws.close(1000,'Reconnect through the game.');}catch{}
    if(wasLive)this.announce();
  }
  send(line,message){
    if(line.ws.bufferedAmount>8192)return this.end(line);
    try{line.ws.send(JSON.stringify(message));}catch{this.end(line);}
  }
  announce(joining){
    const now=Date.now();
    for(const {line} of this.seats.values()){
      if(!line||!this.live(line,now))continue;
      const peers=[];
      for(const {role,line:peer} of this.seats.values())
        if(peer&&peer!==line&&this.live(peer,now))peers.push(role);
      this.send(line,line===joining?{ready:true,peers}:{peers});
    }
  }
  // A browser opens the socket with the public room address only. No key,
  // phone number, or even the ephemeral ticket goes in the URL or logs.
  upgrade(){
    const now=Date.now();
    if(this.pending.size>=maxPending||![...this.seats.values()].some(s=>s.ticket&&s.expiry>now))
      return new Response(null,{status:403,headers:{'Cache-Control':'no-store'}});
    const [client,server]=Object.values(new WebSocketPair());
    server.accept();
    this.attach(server);
    return new Response(null,{status:101,webSocket:client});
  }
  attach(ws){
    const now=Date.now(),line={ws,deadline:now+maxHandshake,last:now,credit:burst};
    this.pending.add(line);
    const expire=()=>{
      const left=(line.seat?.until??line.deadline)-Date.now();
      if(left<=0)return this.end(line);
      line.timer=setTimeout(expire,left);
    };
    expire();
    ws.addEventListener('close',()=>this.end(line));
    ws.addEventListener('error',()=>this.end(line));
    ws.addEventListener('message',event=>this.receive(line,event.data));
  }
  receive(line,raw){
    if(line.closed)return;
    const now=Date.now();
    line.credit=Math.min(burst,line.credit+(now-line.last)*.03);
    line.last=now;
    const limit=line.seat?1536:512;
    if(line.credit<1||typeof raw!=='string'||raw.length>limit)
      return this.end(line);
    const size=new TextEncoder().encode(raw).length;
    if(size>limit)return this.end(line);
    line.credit--;
    let msg;
    try{msg=JSON.parse(raw);}catch{return this.end(line);}
    if(!msg||typeof msg!=='object'||Array.isArray(msg)||Object.keys(msg).length!==1)return this.end(line);
    if(!line.seat){
      if(now>=line.deadline||typeof msg.ticket!=='string')return this.end(line);
      const seat=[...this.seats.values()].find(s=>s.ticket===msg.ticket&&s.expiry>now&&s.until>now);
      if(!seat)return this.end(line);
      delete seat.ticket;
      this.pending.delete(line);
      const previous=seat.line;
      seat.line=line;line.seat=seat;
      if(previous)this.end(previous);
      this.announce(line);
      return;
    }
    if(!this.live(line,now))return this.end(line);
    if(msg.foos){
      this.foos.frame(line.seat.role,line.seat,msg.foos);
      return;
    }
    if(size>512)return this.end(line);
    if(Number.isFinite(msg.ping))return this.send(line,{pong:msg.ping});
    const p=this.position(msg.position),{role,place,day}=line.seat;
    if(!p)return this.end(line);
    // An in-flight step can cross a doorway before or after the HTTP sync.
    if(p.place!==place||p.day!==day)return;
    // A house can close between two authorized HTTP steps.
    if(line.seat.canShare&&!line.seat.canShare(p,now))return;
    this.foos.observe(role,{...line.seat,position:p},true);
    for(const seat of this.seats.values()){
      const peer=seat.line;
      if(!peer||peer===line||seat.place!==place||seat.day!==day||!this.live(peer,now))continue;
      if(seat.canShare&&!seat.canShare(p,now))continue;
      this.send(peer,{role,position:p});
    }
  }
}
