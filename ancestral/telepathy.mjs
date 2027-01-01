// Serialized by the existing family Durable Object. Each account can have
// one live match. Only the current round survives, separately from saves,
// chat, the family record, and movement traffic.
const store='telepathy:v1', minute=60000;
const respond=(body,status=200)=>Response.json(body,{status,headers:{
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'
}});
const fail=(error,status=400)=>respond({error},status);
const stale=()=>fail('The game changed. Check the latest round.',409);
const clues=[
  'Lachimolala','The dumpling incident','Who brought the mint chocolate?',
  'Run, bulletproof scouts!','A very expensive piece of broken equipment',
  'The last banana milk','Namjooning on a day off','Worldwide handsome',
  'The cook has locked the kitchen','The lost passport','A whale in the city',
  'The last train after the encore','A little bit of sunshine','The floor is lava',
  'Borahae','A secret practice at midnight','One umbrella, two people',
  'The group chat went quiet','The first snow','Seven chairs, eight guests',
  'One more take','The perfect place to say sorry','Meet me at 6:13',
  'An ARMY Bomb in the wild','We are out of snacks','The dog ate my photocard',
  'Dance break','The encore no one expected','One last photo before we go',
  'A purple ocean','The place we would go if nobody knew us'
];
const line=(value,limit)=>typeof value==='string'&&value.length<=limit&&
  !/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(value);
const name=(book,role)=>book.identities?.[role]?.name||book.players?.[role]?.profile?.name||
  role[0].toUpperCase()+role.slice(1);

// The same role may have an active assignment and a different legacy
// login. Never send one account the other account's invitation or choices.
function assignment(family,book,role){
  const cards=family.gameDevices(book,role);
  const current=book.identities?.[role]?.account;
  const card=cards.find(c=>c.account===current)||cards[0];
  if(!card?.account)return;
  const generation=card.account.startsWith('legacy-')?(book.seats[role]?.mailId||card.device):card.account;
  return {role,account:card.account,generation};
}
const signed=(family,book,game)=>game.book===book.id&&game.organizer===family.owner;
const same=(a,b)=>a&&b&&a.role===b.role&&a.account===b.account&&a.generation===b.generation;

async function games(family){
  // One cold read. The family lock protects both the cache and the durable
  // record. Do not rewrite the world or renew a match on each poll.
  return family.telepathyGames??=await family.db.get(store)||[];
}
async function save(family,list){
  await family.db.put(store,list);
  family.telepathyGames=list;
}

// This is the entire invitation signal on a normal family heartbeat.
// No game data, clue, device identifiers or account information.
export async function telepathyHint(family,book,as,account,now){
  const game=(await games(family)).find(g=>g.phase==='invite'&&g.guest.role===as&&
    g.guest.account===account&&g.expiresAt>now&&signed(family,book,g));
  if(game&&same(game.host,assignment(family,book,game.host.role))&&same(game.guest,assignment(family,book,as)))
    return {id:game.id,from:game.host.role,name:name(book,game.host.role)};
}

function view(g,side){
  if(!g)return null;
  const {id,phase,round,clue,played,matches,streak,expiresAt,picks,ready}=g;
  return {id,host:g.host.role,guest:g.guest.role,phase,round,clue,played,matches,streak,expiresAt,
    mine:picks[side],otherLocked:!!picks[1-side],other:phase==='reveal'?picks[1-side]:null,
    ready:ready[side],otherReady:ready[1-side]};
}

export async function telepathy(family,book,as,account,roster,data,now){
  const {action,clue='',reason='',place}=data;
  if(!account||(data.as!==undefined&&data.as!==as)||(data.me!==undefined&&data.me!==as)||
    (data.role!==undefined&&data.role!==as)||(data.accountId!==undefined&&data.accountId!==account))
    return fail('Use the player signed in on this phone.',403);
  if(action==='inbox')return respond({telepathy:await telepathyHint(family,book,as,account,now)||null});
  const members=roster.map(role=>assignment(family,book,role)).filter(Boolean);
  const member=role=>members.find(m=>m.role===role);
  const me=member(as);
  if(me?.account!==account)return fail('Reopen Telepathy with your current player.',403);
  const players=members.filter(m=>m!==me).map(({role,account})=>{
    const v=family.online[role];
    const online=v?.until>now&&family.gameCard(book,v.device)?.account===account;
    return {role,name:name(book,role),online:!!online};
  });
  const old=await games(family);
  const live=old.filter(g=>signed(family,book,g)&&g.expiresAt>now&&
    same(g.host,member(g.host.role))&&same(g.guest,member(g.guest.role)));
  const playing=(g,role)=>g.host.role===role||g.guest.role===role;
  const found=live.find(g=>playing(g,as));
  const side=found?.guest.role===as?1:0;
  const send=g=>respond({me:as,players,game:view(g,side)});
  // Never mutate the cached state before an action is fully validated and
  // saved. A rejected, stale or repeated action cannot advance the score.
  const commit=async g=>{
    const list=live.filter(m=>m!==found);
    if(g)list.push(g);
    await save(family,list);
    return send(g);
  };
  if(action==='status'){
    if(live.length!==old.length)await save(family,live);
    return send(found);
  }
  if(!line(clue,80))return fail('Use one line of up to 80 characters for the clue.');
  if(action==='invite'){
    const guest=member(data.other);
    if(!guest||guest===me)return fail('Choose another linked player.');
    if(found){
      if(found.phase==='invite'&&playing(found,guest.role))return send(found);
      return stale();
    }
    if(live.some(g=>playing(g,guest.role)))return fail('That player is already in a game.',409);
    return commit({id:crypto.randomUUID().replaceAll('-',''),book:book.id,organizer:family.owner,
      host:me,guest,phase:'invite',round:1,clue:clue.trim()||'Sulking',matches:0,played:0,streak:0,
      picks:[null,null],ready:[false,false],expiresAt:now+15*minute});
  }
  if(!found||found.id!==data.game)return stale();
  const g=structuredClone(found);
  if(action==='leave')return commit(null);
  if(action==='cancel'||action==='decline'){
    if(g.phase!=='invite'||side!==(action==='decline'?1:0))return stale();
    return commit(null);
  }
  g.expiresAt=now+24*60*minute;
  if(action==='accept'){
    if(!side||g.phase!=='invite')return stale();
    g.phase='pick';
    return commit(g);
  }
  if(g.phase==='invite'||data.round!==g.round)return stale();
  if(action==='pick'){
    if(!Number.isInteger(place)||place<0||place>6)return fail('Pick one of the seven places.');
    if(!line(reason,140))return fail('Use one line of up to 140 characters for your reason.');
    const locked=g.picks[side];
    if(locked)return locked.place===place&&locked.reason===reason.trim()?send(found):stale();
    g.picks[side]={place,reason:reason.trim()};
    if(g.picks[1-side]){
      g.phase='reveal';
      g.played++;
      if(g.picks[1-side].place===place){g.matches++;g.streak++;}
      else g.streak=0;
    }
    return commit(g);
  }
  if(action==='next'){
    if(g.phase!=='reveal')return stale();
    if(g.ready[side])return send(found);
    g.ready[side]=true;
    if(!g.nextClue&&clue.trim())g.nextClue=clue.trim();
    if(g.ready[1-side]){
      // No default repeats until the pair exhausts its deck.
      if(!g.nextClue){
        if(!g.deck?.length)g.deck=clues.filter(c=>c!==g.clue);
        g.nextClue=g.deck.splice(Math.floor(Math.random()*g.deck.length),1)[0];
      }
      g.phase='pick';g.round++;g.clue=g.nextClue;delete g.nextClue;
      g.picks=[null,null];g.ready=[false,false];
    }
    return commit(g);
  }
  return fail('Choose a Telepathy action.');
}
