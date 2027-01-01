'use strict';
/* Private, device-local state. Navigation never puts a user's text into a URL. */
const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const para = value => String(value || '').split(/\n\n/).map(p=>`<p>${esc(p).replace(/\n/g,'<br>')}</p>`).join('');
const safeURL = value => {try{let u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password ? esc(u.href) : ''}catch{return ''}};
const KEY = 'gsy.v1.';
let transient = false, noticeTimer;
function read(k, def){try{return JSON.parse(localStorage.getItem(KEY+k))??def}catch{return def}}
function write(k, val){
  try{localStorage.setItem(KEY+k,JSON.stringify(val));return true}
  catch{transient=true;notice('Storage is full or off. Changes only last while this screen is open.');return false}
}
function notice(txt){clearTimeout(noticeTimer);$('notice').textContent=txt;$('notice').hidden=false;noticeTimer=setTimeout(()=>$('notice').hidden=true,3200)}
const today=Math.floor((Date.now()-new Date().getTimezoneOffset()*60000)/86400000);
const state = {simple:true, big:false, saves:{}, questions:{}, progress:{}, log:[], goal:'', joke:0, ...read('state',{})};
const persist=()=>write('state',state);

const g=(easy,detail)=>state.simple?easy:detail;
const dayLabel=t=>new Date(t).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
const feedDate=t=>/^\d{4}-\d{2}-\d{2}$/.test(t)?dayLabel(t+'T12:00:00'):String(t||'');
const byId=(rows,id)=>rows.find(a=>a.id===id);
const article=id=>byId(ARTICLES,id);
const person=id=>byId(CONTACTS,id);
const paths={
  home:'M3 11 12 3l9 8v10h-6v-7H9v7H3Z', bookmark:'M6 3h12v18l-6-4-6 4Z',
  heart:'M12 21 3.5 12A5.6 5.6 0 0 1 12 4.8 5.6 5.6 0 0 1 20.5 12Z',
  help:'M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0ZM9 9a3 3 0 1 1 4 3c-1 .5-1 1-1 2M12 17h.01',
  update:'M20.5 10a8.6 8.6 0 0 0-15-4L3 9m0-6v6h6m-5.5 5a8.6 8.6 0 0 0 15 4l2.5-3m0 6v-6h-6',
  arrow:'M4 12h16m-7-7 7 7-7 7',next:'m9 5 7 7-7 7',back:'m15 5-7 7 7 7',
  listen:'M2 9h4l6-5v16l-6-5H2ZM16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14',
  play:'M7 4v16l13-8Z',stop:'M5 5h14v14H5Z',check:'m4 12 5 5L20 6',expand:'M7 17 17 7M8 7h9v9',
  type:'M1.5 19 7 5l5.5 14M4 14h6m5-5h7m-3.5-3.5v7',
  mail:'M2 5h20v14H2Zm0 1 10 8L22 6',copy:'M9 9h12v12H9ZM4 15H3V3h12v1',
  plus:'M12 4v16M4 12h16', book:'M2 5q5-2 10 1 5-3 10-1v15q-5-2-10 0-5-2-10 0Zm10 1v14',
  pin:'M12 22S4 14 4 9a8 8 0 0 1 16 0c0 5-8 13-8 13Zm3-13a3 3 0 1 0-6 0 3 3 0 1 0 6 0',
  pen:'M4 16 17 3l4 4-13 13-5 1Zm10-10 4 4'
};
const ico=(key,filled=false)=>`<svg class="i" aria-hidden="true" viewBox="0 0 24 24" fill="${filled?'currentColor':'none'}" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[key]}"/></svg>`;
function drawing(kind){
  const art={
    steps:`<path fill="#fff9eb" d="m17 13 13 2 2 10 21 9q9 2 7 13l-45 1Q9 42 13 32Z"/><path fill="#fb633e" d="M17 13q5 5 13 2l2 10-12 15-8-2Z"/><path d="M12 40q30 4 47-2M35 26l-4 5m10-2-4 5m10-3-4 5M3 16h8M2 23h7M1 31h5M18 52h32"/><path fill="#fff9eb" d="M47 5v14m-7-7h14"/>`,
    brain:`<path fill="#ff997d" d="M27 51c-9 0-13-6-13-11C2 37 3 23 11 20c-1-9 8-14 14-11 2-6 12-6 15 0 8-3 15 4 14 11 9 5 8 17-2 20-2 10-11 13-20 8Z"/><path d="M32 13v35M11 20q7 0 7 6m7-17q-5 7 0 11m15-11q5 4 0 10M14 40q0-9 10-9m28 9q-9 1-9-7m11-13q-6 0-6 5M32 27q6-5 10 0M32 44q-4-6-10-3M2 10l4 3m47-9-2 3M61 42l-3 4"/>`,
    chat:`<path fill="#ffbf32" d="M33 19q26-3 26 14 0 7-7 11l2 9-12-6q-16 1-20-11Z"/><path fill="#fffaf0" d="M4 21C4 0 46 0 46 20q0 16-21 16L12 45l2-11Q4 32 4 21Z"/><path d="M15 20h.5m9 0h.5m9 0h.5" stroke-width="5"/>`,
    laughs:`<g transform="rotate(-14 30 30)"><circle cx="30" cy="30" r="24" fill="#ffcd40"/><path fill="#1c2520" d="M14 30q17 5 32 0-2 15-16 15T14 30Z"/><path fill="#fc704b" d="M22 42q9-10 17 0-8 7-17 0Z"/><path d="M14 24q4-8 10 0m10 0q5-8 10 0"/></g><path d="m51 8 3-5m2 11 6-3M5 6l4 5"/>`
  };
  return `<svg class="drawing" viewBox="0 0 64 58" stroke="currentColor" stroke-width="3.1" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true">${art[kind]}</svg>`;
}
const btn=(label,act,css='',more='')=>`<button type="button" class="btn ${css}" data-act="${esc(act)}" ${more}>${label}</button>`;
const go=(label,path,css='')=>`<a class="btn ${css}" href="#${esc(path)}">${label}</a>`;
const ext=(label,url,css='')=>safeURL(url)?`<a href="${safeURL(url)}" class="btn ${css}" rel="noreferrer noopener" target="_blank">${label} ${ico('expand')}</a>`:'';
const row=(path,title,sub='',top='',accent='')=>`<a class="row ${accent}" href="#${esc(path)}"><div>${top?`<small>${esc(top)}</small>`:''}<strong>${esc(title)}</strong>${sub?`<span>${esc(sub)}</span>`:''}</div>${ico('next')}</a>`;
const head=(kicker,title,intro='')=>`<div class="title"><span class="tag">${esc(kicker)}</span><h1>${esc(title)}</h1>${para(intro)}</div>`;
const chip=(path,label,on)=>go(esc(label),path,'chip'+(on?' selected':''));
const grid=content=>`<div class="list">${content}</div>`;
const choose=(title,copy,path,icon,clr)=>`<a class="tile ${clr}" href="#${path}"><div>${drawing(icon)}${ico('arrow')}</div><strong>${esc(title)}</strong><span>${esc(copy)}</span></a>`;
const clips=[
  ['The full special at 14:54','It’s Bad for Ya! · 2008','https://www.youtube.com/watch?v=OxmiSRD0ZqU&t=894s'],
  ['Just the audio','People Refuse to Be Realistic','https://www.youtube.com/watch?v=fbkumw8ywHI'],
  ['Carlin’s official clip','The stroke bit starts at 8:52','https://www.youtube.com/watch?v=g8BFRuKt6t0&t=532s'],
  ['Stuff','George Carlin · 1984','https://www.youtube.com/watch?v=4rhVQCzF3r0'],
  ['Cars and Driving','George Carlin · 1984','https://www.youtube.com/watch?v=j1i8KVIZf1s'],
  ['Airline Announcements','George Carlin · 1992','https://www.youtube.com/watch?v=G1kK-_o_-tY'],
  ['Little Things We Share','George Carlin · 1992','https://www.youtube.com/watch?v=Nk9h7r5NXew']
];
// House material. Carlin's own routines are linked separately below.
const jokes=[
  'They gave me a folder called “Life After Stroke.” I thought, well, there’s usually a little guilt, some Kleenex, and then I make a sandwich.',
  'My son put a button on here that says “Stroke Bigger.” First time in my life a pop-up like that actually delivered.',
  'The nurse said, “Do you have any trouble dressing after a stroke?” I said, “Usually I just zip up and go back to work.”',
  'My wife caught me Googling “how many strokes is too many.” We were both relieved when she saw I was on the Mayo Clinic website.',
  'I asked my wife if she wanted to try a little role-play. She said, “Sure. You’re a grown man, and this time you put the sock in the hamper.”',
  '“What do you do immediately after a stroke?” Depends. Did anybody hear the garage door go up?',
  'They told me to write down the date, time and length of every stroke. I said, “Jesus Christ, you want me to keep a pencil in the shower?”',
  'I told the therapist my goal was to use both hands again. She said, “For what?” I said, “Well, now I’m just bragging.”',
  'After all this talk about stroke prevention, I finally found something that works. My mother-in-law moved in.',
  'My phone says I’ve spent forty minutes in Go Stroke Yourself today. I’d appreciate it if we could all agree I was reading.',
  '“Have you noticed any changes in your sex life?” Yeah. Suddenly there’s a whole room full of people asking about it.',
  'They asked if I had a family history of strokes. I said, “We were raised to knock.”',
  'My wife says I never finish anything I start. I said, “You’ve clearly never looked in the wastebasket beside my computer.”',
  'My son offered to help me set up Go Stroke Yourself. I told him the last time I needed help with that I paid for dinner first.',
  'I got a questionnaire in the mail. “How often do you need help in the shower?” I wrote, “Need is a pretty strong word.”',
  'I thought “stroke awareness” meant knowing which floorboards in the hallway squeak.',
  'I told the guy at the hardware store I needed something to make my grip a little better. He said, “For your tool?” We both just stood there.',
  'My wife asked if the app works. I said, “Well, I hit Stroke Bigger once and now I can see the damn thing without my glasses.”',
  'My wife said, “You never take me anywhere expensive anymore.” So I took her to the pharmacy.',
  'My therapist asked what I wanted to do with my right hand. Apparently we’re doing the clean answers first.',
  'Bought a self-help book. It arrived with the last chapter missing. Had to write it my damn self.',
  'I told the doctor I wanted a second opinion. He said, “Fine. Your haircut’s a little fucked up, too.”',
  'We tried talking dirty in bed last night. We got as far as “the ceiling fan.”',
  'My insurance company says laughter is the best medicine. Funny how it’s also the only one they cover in full.',
  'I asked the hardware guy for a screw. He said, “What length?” I said, “Hell, I’ve got all afternoon.”',
  'I finally got the fitted sheet folded. You can’t tell because it looks exactly like a wadded-up fitted sheet.',
  'There’s a very fine line between a hobby and spending $600 at the hardware store to save $12.',
  'My neighbor asked if I was working hard or hardly working. I shut the garage door. That’s the work I got done today.',
  'What’s the difference between a good night and a great night? On a great night, the dog sleeps in his own goddamn bed.',
  'My wife asked if I was in the mood for a little role play. I said, “Sure. I’ll be the guy who calls back with your test results.”'
];
if(state.day!==today){state.joke=state.day===undefined?0:(state.joke+1)%jokes.length;state.day=today;persist()}
function poster(){
  return `<section class="poster">
    <div class="bill"><div class="sun"></div><div class="dots"></div>
      <h1 aria-label="Go Stroke Yourself"><span>Go<span aria-hidden="true" class="speed"></span></span><span>Stroke</span><span>Yourself</span></h1>
      <img class="george" src="./carlin.jpg" alt="George Carlin pulling a face onstage in 2008">
      <svg class="sparks" aria-hidden="true" viewBox="0 0 400 226" fill="#182620"><path d="m203 15 3 12 12 3-12 3-3 12-3-12-12-3 12-3zM366 47l2 8 8 2-8 2-2 8-2-8-8-2 8-2z"/><path fill="none" stroke="#182620" stroke-linecap="round" stroke-width="4.5" d="m336 40 12-13m-4 21 14-5m-29-12 4-14"/></svg>
    </div>
    <a class="watch" href="${esc(clips[2][2])}" rel="noopener noreferrer" target="_blank"><b>${ico('play',true)}</b><span><strong>Play Carlin’s bit</strong><span>It’s Bad for Ya! · 2008</span></span>${ico('expand')}</a>
  </section>`;
}
function home(){
  return '<p class="motto"><i>Making the inevitability of death a little funnier since 2027.</i></p>'+poster()+`<div class="greet"><h2>Hey, Dad.</h2><a class="letter" href="#letter">${ico('mail')} A note for you</a></div>
    <div class="tiles">
    ${choose('Try one thing','Start with what you miss','try','steps','sky')}
    ${choose('Find people','Local help & trials','people','chat','mint')}
    ${choose('Read up','Brains, sex & rehab','read','brain','peach')}
    ${choose('Have a laugh','Dick jokes & Carlin','laugh','laughs','yellow')}
    </div>
    <div class="block">${row('live/news','Fresh off the press','News, research and open studies','', 'paper')}
    ${row('article/rewire','Your brain still learns','A quick read about neuroplasticity.','Start here')}
    ${row('theology','Theological Questions','For when a higher power strokes you.')}
    ${go('About this app & photo credits','about','link')}</div>`;
}
function letter(){
 return head('A note from your son','Hey, Dad.')+`<article class="sheet handwritten">
   <p>Remember how Mom and I went to see George Carlin in Roanoke, your old college town?</p>
   <p>All these years later I finally figured out what to do with that one minute of his act.</p>
   <p>I made you an app called <b>Go Stroke Yourself</b>. If you hate the name, you should’ve raised me better.</p>
   <p>I know you’d rather be out doing something than reading about doing something. So I put some people in here who might help you get back to the things you miss. I even wrote the damn emails.</p>
   <p>And if all we do today is sit here and laugh at George, that’s a pretty good day with my dad.</p>
   <p>You don’t have to be cheerful for me. I love you on the shitty days, too.</p>
   <p><strong>Love you, Dad. ${ico('heart',true)}</strong></p>
   </article>${go('Let’s find something fun '+ico('arrow'),'try','solid wide')}`;
}
function theology(){
 return head('An official statement','Theological Questions')+`<div class="reading">
 <p>The founders of <strong>Go Stroke Yourself, Inc. © ® ™</strong> do not in any way endorse any particular theological opinion.</p>
 <p>We do, however, recognize that when you’re stroking yourself, or getting stroked by a Higher Power, certain questions of life and death can come up.</p>
 <p>We’ve therefore included the following material to assist our users in the transition from the pre-stroke to the post-stroke period of life.</p>
 <p><i>We now yield the floor to Mr. Carlin.</i></p></div>
 <article class="sheet yellow"><small>It’s Bad for Ya! · 2008</small><h2>Parents in Heaven</h2>
 ${ext(ico('play',true)+' Play the bit','https://ld0.org/go-stroke-yourself/parents','solid wide')}
 ${ext('Full special at 17:27','https://www.youtube.com/watch?v=OxmiSRD0ZqU&t=1047s','link')}
 </article>${go('Back to dick jokes','laugh')}`;
}


function comedy(){
 const watch=i=>`<a class="row" target="_blank" rel="noopener noreferrer" href="${esc(clips[i][2])}"><div><strong>${clips[i][0]}</strong><span>${clips[i][1]}</span></div>${ico('play',true)}</a>`;
 return head('The dirty thirty','Have a laugh')+`<article class="sheet yellow"><span class="tag">Stroke of genius · ${state.joke+1} / ${jokes.length}</span><p class="joke">${esc(jokes[state.joke])}</p>${btn('Stroke again '+ico('update'),'joke','solid')}</article>
 ${row('theology','Theological Questions','George Carlin on parents in heaven.','', 'sky')}<h2>George Carlin</h2>${grid([0,1,2,3,4,5,6].map(watch).join(''))}<p class="muted">Video links open YouTube. In the full special, go to 14:54. The jokes up top are ours to answer for.</p>`;
}

function pages(items,number,base,renderItem){
 const n=Math.ceil(items.length/5),p=Math.min(Math.max(Number(number)||1,1),n||1);
 return grid(items.slice((p-1)*5,p*5).map(renderItem).join(''))+(n>1?`<div class="pager">${p>1?go(ico('back')+' Prev',base+'/'+(p-1)):'<span></span>'}<b>${p} / ${n}</b>${p<n?go('Next '+ico('next'),base+'/'+(p+1),'solid'):'<span></span>'}</div>`:'');
}
const arRow=a=>row('article/'+a.id,a.title,a.dek,a.category);
const peRow=p=>row('contact/'+p.id,p.headline,p.name+' · '+p.place,(state.progress[p.id]||p.kind));
function saveButton(id){
 const on=!!state.saves[id];
 return btn(ico('bookmark',on)+(on?'Saved':'Save this'),'save:'+id,on?'mint':'',`aria-pressed="${on}"`);
}
const qBtn=(id)=>btn(ico(state.questions[id]?'check':'plus')+(state.questions[id]?'On my list':'Keep this question'),'question:'+id,'',`aria-pressed="${!!state.questions[id]}"`);
function library(cat='All',page=1){
 const groups=['All','Brain','Daily life','Research','Money','Mood'];
 const set=ARTICLES.filter(a=>cat==='All'||a.category===cat);
 return head('The good stuff','Read up',g('Short answers. Real sources. Pick a subject.','Practical guides and research, with sources and questions for your next appointment.'))+
 row('live/news','What’s new?','Headlines, papers & trials','', 'sky')+
 `<div class="filters">${groups.map(c=>chip('read/'+encodeURIComponent(c),c,c===cat)).join('')}</div>`+
 pages(set,page,'read/'+encodeURIComponent(cat),arRow);
}
const moreLike={rewire:'porch',porch:'baseball',shirt:'ncatp','rough-day':'ewell',mirror:'tr2',energy:'neurofit',company:'novant',bedroom:'energy',wrist:'tr2','study-bill':'restore',medicare:'ncatp',vns:'mirror',voice:'restore',focus:'dopamine',dopamine:'focus','stroke-signs':'rewire'};
function readArticle(a){
 const next=moreLike[a.id];
 return head(a.category,a.title)+
 (a.id==='stroke-signs'?call911():a.id==='rough-day'?go('Get help now','help','danger wide'):'')+
 `<article class="reading">${para(g(a.simple,a.standard))}</article>
 <div class="actions">${saveButton(a.id)}${ext(esc(a.source)+(a.date?' · '+a.date:''),a.url,'link')}</div>
 <article class="sheet yellow"><small>Ask at my next visit</small>${para(a.ask)}${qBtn(a.id)}</article>
 <h2>Worth a look</h2>${person(next)?peRow(person(next)):arRow(article(next))}`;
}
function people(type='all',page=1){
 const groups={all:'All',local:'Wilmington',online:'Online',research:'Studies'};
 const rows=CONTACTS.filter(p=>type==='all'||(type==='research'&&/Study|Research/.test(p.kind))||(type==='local'&&p.place.includes('Wilmington'))||(type==='online'&&/Online|Video/.test(p.place)));
 return head('Wilmington & beyond','People to ask',g('Pick one. Your email is already written. You decide whether to send it.','See costs, participation requirements and a draft message before you open your email app.'))+
 `<div class="filters">${Object.entries(groups).map(([k,v])=>chip('people/'+k,v,type===k)).join('')}</div>`+
 pages(rows,page,'people/'+type,peRow)+row('live/trials','Look for new studies','Check the latest registry listings.','','mint')+
 `<p class="muted">Contacts checked January 1, 2027. Confirm openings, costs and eligibility with the team before you travel.</p>`;
}
function tracking(id){
 const prev=state.progress[id]||'';
 return `<section class="sheet"><h2>Where I left off</h2><p>Tap a status to keep track. Tap it again to clear it.</p><div class="filters">${['Interested','I wrote them','Heard back'].map((s,i)=>btn(s,'mark:'+id+':'+i,'chip '+(prev===s?'selected':''),`aria-pressed="${prev===s}"`)).join('')}</div></section>`;
}
function showContact(p){
 return head(p.kind+' · '+p.place,p.name)+`<h2>${esc(p.headline)}</h2>${para(g(p.summary,p.details))}
 <div class="sheet yellow"><small>What it costs</small>${para(p.cost)}</div>
 ${go(ico('mail')+' Read the email','draft/'+p.id,'solid wide')}
 <div class="actions">${saveButton(p.id)}<a class="btn" href="tel:+1${p.phone.replace(/\D/g,'')}">Call ${esc(p.phone)}</a></div>
 <div class="actions">${ext('Official page',p.url,'link')}${ext('More details',p.source,'link')}</div>`+
 (p.kind==='Study'||p.kind==='Research'?`<p class="muted">Ask about previous strokes, surgery, implants and your medicines in a secure screening. Check with your stroke team before joining. A study may have risks, and may not help you.</p>`:'')+tracking(p.id);
}
function isMail(s){return /^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(s)}
const mailURL=(to,sub,body)=>`mailto:${to}?subject=${encodeURIComponent(sub)}&body=${encodeURIComponent(body.replace(/\r?\n/g,'\r\n'))}`;
function draftFor(id){
 const p=person(id);
 if(p)return p;
 const study=findRecord(id);
 if(study&&/^NCT\d{8}$/.test(id)&&isMail(study.email))return {id,name:id,email:study.email,subject:'Study inquiry — '+id,body:`Dear study team,\n\nI’m a stroke survivor interested in your study (${id}). Are you still recruiting? Do you consider participants who have had more than one stroke?\n\nCould you tell me which visits can happen from home, how much travel is required, and what costs or reimbursements to expect? Please let me know how to share any medical history securely for screening.\n\nThank you for your help.`};
}
function draft(p){
 if(!p||!isMail(p.email))return missing();
 return head('Review before sending',p.name)+`<div class="sheet paper">
 <small>To</small><p class="address">${esc(p.email)}</p>
 <small>Subject</small><p><b>${esc(p.subject)}</b></p><hr>${para(p.body)}</div>
 <p>Review the address, add your name and change anything you like in your mail app. Only you can send it.</p>
 <a href="${esc(mailURL(p.email,p.subject,p.body))}" class="btn solid wide">${ico('mail')} Open my email app</a>
 <p class="muted">Nothing opened? Set up an account in Mail or Gmail, or copy the message below. Keep records and private medical details out of ordinary email.</p>
 <div class="actions">${btn(ico('copy')+' Copy email address','address:'+p.id)}${btn(ico('copy')+' Copy message','copy:'+p.id)}</div>${tracking(p.id)}`;
}
const plans=[
 ['porch','Sit outside','Tell your therapist exactly where you want to go. The porch, the yard, the spot where you can see what the neighbor’s building.','Show them a photo of the route. Ask which part to work on with them first.','porch','baseball'],
 ['shirt','Get my shirt on','Pick out a shirt you actually like wearing.','Bring it to your next session. Ask for a way to get it on and off safely that works with your shoulder and your grip.','shirt','ncatp'],
 ['hand','Hand jobs','Think of one job for that hand. Turning a page? Holding a nut while you tighten a bolt?','Tell your therapist which part is the pain in the ass. Ask them to set up a safe version with the tools you use.','mirror','tr2'],
 ['group','Get moving with people','Watching a class first counts as checking the place out.','Ask to sit in on a session online. Have your care team help pick a safe starting point before you join in.','energy','neurofit'],
 ['friends','Get out of the house','It doesn’t have to be a whole afternoon. Ask a friend to take you somewhere you like.','Decide ahead of time who will help you get there and back, and that you can call it a day whenever you like.','company','novant'],
 ['quiet','Screw it. I need a break.','Some days you don’t need someone telling you to try harder.','Pick a song. Or a bit of stand-up. Let somebody know if the exhaustion or low mood is sticking around.','rough-day','ewell']
];
function ideas(){
 return head('No pants required','What do you miss?',g('Pick something you actually give a damn about.','Choose a goal to discuss with your rehab team.'))+
 grid(plans.map(([id,title])=>row('plan/'+id,title,'',state.goal===id?'My pick':'')).join(''))+
 row('wins','Something else?','Write it in your notebook.','','yellow');
}
function planPage(a){
 const [id,title,what,how,readId,contact]=a,on=state.goal===id;
 return head('One thing at a time',title,what)+`<section class="sheet sky"><small>A place to start</small>${para(how)}${btn((on?ico('check'):'')+(on?'My pick · Clear':'Make this my pick'),'goal:'+id,'solid')}</section>`+
 grid(arRow(article(readId))+peRow(person(contact))+row('wins','Write down a win','Any size. No scorekeeping.'));
}
function notebook(){
 const options=['I asked for help','I tried something','I got a laugh','I took a break'];
 return head('Just for me','Little wins','One tap is enough. There’s no streak to lose.')+`<div class="filters">${options.map((s,i)=>btn(ico('plus')+s,'win:'+i)).join('')}</div>
 <label for="memo">Or write your own</label>
 <textarea rows="3" maxlength="450" id="memo" placeholder="Today I…">${esc(read('memo',''))}</textarea>
 ${btn('Save my note','win:4','solid wide')}<p class="muted">Saved on this device in this app. Clearing app data will erase your notes.</p>
 ${state.log.length?'<h2>Looking back</h2>':''}
 ${state.log.map(([t,m])=>`<article class="sheet paper"><small>${dayLabel(t)}</small>${para(m)}${btn('Remove','delete:'+t,'link')}</article>`).join('')}`;
}
function saved(){
 const qs=Object.keys(state.questions).map(article).filter(Boolean);
 const items=Object.keys(state.saves).reverse();
 const marks=Object.keys(state.progress).filter(id=>!state.saves[id]);
 const plan=plans.find(a=>a[0]===state.goal);
 return head('On this device','My stuff')+(plan?row('plan/'+plan[0],plan[1],'','My pick','sky'):'')+
 row('wins','Little wins',state.log[0]?.[1]||'Keep a little record of good days and hard ones.','', 'yellow')+
 `<h2>My questions</h2>${qs.length?qs.map(a=>`<article class="sheet"><p>${esc(a.ask)}</p>${btn('Remove','question:'+a.id,'link')}</article>`).join('')+btn(ico('copy')+' Copy questions','copyqs') : row('read','Make a list for my visit','Keep a question at the end of any short read.')}
 <h2>Saved & contacted</h2>`+
 (items.length+marks.length?grid([...items,...marks].map(id=>article(id)?arRow(article(id)):person(id)?peRow(person(id)):recordRow(findRecord(id))).join('')):row('people','Find someone to ask','Save a contact, story or study and it’ll be here.'))+
 `<p class="muted">Only this app on this device has your list. Nobody is notified when you mark a contact.</p>`;
}


/* Refresh each public section independently. Never submit local state or search terms. */
const sections={news:'News',papers:'Papers',trials:'Studies'};
const latest=read('feed',{news:[],papers:[],trials:[],at:{},checked:0,unavailable:[]});
let loading=false, failed=false, inView={};
const recent=()=>[...latest.news,...latest.papers,...latest.trials];
function findRecord(id){return inView[id]||byId(recent(),id)||state.saves[id]?.record}
const isTrial=id=>/^NCT\d{8}$/.test(id);
function recordRow(r){return r?row('record/'+r.id,r.title,r.place||feedDate(r.date),state.progress[r.id]||r.source):''}
async function refresh(force=false){
 const age=Date.now()-latest.checked;
 if(loading||(!force&&age>=0&&age<(latest.unavailable.length?1800000:21600000)))return;
 loading=true;
 if(route()[0]==='live')render(true);
 const signal=new AbortController(),timer=setTimeout(()=>signal.abort(),16000);
 try{
   const result=await fetch('https://ld0.org/api/go-stroke-yourself/feed',{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:signal.signal});
   if(!result.ok)throw Error();
   const data=await result.json();
   if(!Object.keys(sections).every(k=>Array.isArray(data[k]))||!Number.isFinite(Date.parse(data.updated)))throw Error();
   latest.unavailable=Array.isArray(data.unavailable)?data.unavailable:[];
   for(const k of Object.keys(sections)){
     const rows=data[k].filter(v=>v&&/^(NCT\d{8}|(?:news|pmid)-[a-z0-9_.-]+)$/i.test(v.id)&&safeURL(v.url)&&typeof v.title==='string').slice(0,10);
     if(rows.length||!latest.unavailable.includes(k)){latest[k]=rows;latest.at[k]=data.updated}
   }
   latest.checked=Date.now();write('feed',latest);failed=false;
 }catch{failed=true}
 finally{
   clearTimeout(timer);loading=false;
   if(route()[0]==='live'&&!speaking)render(true);
   if(force) notice(failed?'Couldn’t reach the feed. Try again later.':latest.unavailable.length?'Some sources are slow. Kept what’s available.':'Checked for new items.');
 }
}
function live(section='news',page=1){
 if(!Object.hasOwn(sections,section))section='news';
 const rows=latest[section],at=latest.at[section];
 const issue=failed||latest.unavailable.includes(section);
 const stamp=at?'Last fetched '+dayLabel(at)+' at '+new Date(at).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'})+'.':'';
 const fallback={news:['wrist','rewire','company'],papers:['dopamine','mirror','focus'],trials:['ewell','tr2','pc3','restoration']};
 return head('Fresh off the press',sections[section],section==='trials'?'Carolina sites and U.S. studies that may include home visits. Ask if they’re still open and how far you’d have to travel.':g('Interesting things to ask about. One headline doesn’t settle a damn thing.','New reports and studies. Discuss any treatment changes with your care team.'))+
 `<div class="filters">${Object.entries(sections).map(([k,t])=>chip('live/'+k,t,k===section)).join('')}</div>
 <div class="refresh"><span role="status" class="muted">${esc([loading?'Checking sources…':issue?'Some sources couldn’t update.':'',stamp].filter(Boolean).join(' '))}</span>${btn(ico('update')+' Refresh','refresh','link',loading?'disabled':'')}</div>`+
 (rows.length?pages(rows,page,'live/'+section,recordRow):`<h2>From the built-in guide</h2>${para(!loading&&!issue?'No matching items came back on this check.':'')}${grid(fallback[section].map(id=>article(id)?arRow(article(id)):peRow(person(id))).join(''))}`)+
 `<p class="muted">Checks when you open the app and every six hours while it’s open. Saved copies can get out of date.</p>${go('All short reads','read')}`;
}
function record(r){
 if(!r)return missing();
 inView[r.id]=r;
 const trial=isTrial(r.id);
 const details=trial?`<p><strong>${esc(r.place)}</strong></p><p>Confirm current openings, time since stroke, prior surgery, travel costs and in-person visits. Only the team can screen you.</p>${isMail(r.email)?go(ico('mail')+' Review a draft','draft/'+r.id,'solid wide'):'<p>See the registry’s Contacts and Locations section to reach this team.</p>'}`:'';
 return head(r.source,r.title)+`<p class="muted">${trial?'Registry update · '+esc(r.id)+' · ':''}${esc(feedDate(r.date))}</p>${para(r.summary)}${details}<div class="actions">${ext(trial?'Check the registry':'Read the source',r.url,trial?'':'solid')}${saveButton(r.id)}</div>`+
 (trial?tracking(r.id)+arRow(article('study-bill')):'<p class="muted">A report can describe an early experiment. Talk to your care team before trying a new treatment.</p>');
}
const call911=()=>'<a class="btn danger wide" href="tel:911">Call 911 now</a>';
function help(){
 return head('Help in the U.S.','Sudden changes?')+`<p>Sudden trouble with balance, vision or speech? Face drooping, new weakness, numbness, confusion or a severe unexplained headache?</p>
 ${call911()}<p><b>Even if it passes.</b> Say “possible stroke.” Get an ambulance. Don’t drive. Note the time if you can.</p>
 ${ext('American Stroke Association','https://www.stroke.org/en/about-stroke/stroke-symptoms','link')}
 <article class="sheet sky"><h2>Need somebody now?</h2>
 <p>If you’re thinking about suicide or feeling overwhelmed, you can call or text the 988 Suicide & Crisis Lifeline. For immediate danger, call 911 and ask someone to stay with you.</p>
 <div class="actions"><a class="btn solid" href="tel:988?oai_link_source=model_response_hotline">Call 988</a><a class="btn" href="sms:988?oai_link_source=model_response_hotline">Text 988</a></div>
 <p>You can show someone this, too.</p><blockquote>“I’m having a hard time. Can you stay with me and help me tell my doctor today?”</blockquote></article>
 ${arRow(article('rough-day'))}${peRow(person('novant'))}
 <h2>Using this app</h2><p>Grug gives you the short version. Switch it off for more detail. Stroke Bigger enlarges the words. Listen reads the screen out loud.</p>
 ${go('About this app & privacy','about')}`;
}
function about(){
 return head('Version 1.0.0','Go Stroke Yourself','For Dad, with love and a questionable sense of humor.')+
 `<h2>What stays here</h2>
 <p>Notes, questions and saved items stay in this app on this device. No account or location permission. Removing the app or clearing its data can erase them. Web and installed copies have separate storage.</p>
 <p>The app requests a shared public feed from LD0 and checks for app updates. Links open other sites or apps. Your device’s reading voice may use a network. Only use Listen for words you’re comfortable hearing aloud.</p>
 <h2>What to double-check</h2><p>The built-in guide was gathered January 1, 2027. Confirm fees and enrollment directly. Your own care team can help decide what’s safe. This app provides information and can’t diagnose or monitor you.</p>
 <h2>Photo & type</h2><p>“Carlin Does Trenton” by Bonnie, April 2008. Cropped and shown in black and white. Image and its treatment licensed under CC BY-SA 2.0. No endorsement implied.</p>
 <div class="actions">${ext('Original photo','https://commons.wikimedia.org/wiki/File:Carlin_does_Trenton.jpg','link')}${ext('CC BY-SA 2.0','https://creativecommons.org/licenses/by-sa/2.0/','link')}</div>
 <p>Atkinson Hyperlegible and Anton, bundled under the SIL Open Font License.</p>${go('Check for updates','updates','solid')}`;
}
const ios=window.webkit?.messageHandlers;
const native=window.AndroidUpdates||ios?.gsyUpdates;
let upd={step:'checking',current:'1.0.0',next:''},sw=null,webStep='idle';
const updateMessages={
 checking:'Checking the download page…',current:'You’re up to date.',ready:'Your update is ready. Your notes stay put.',
 permission:'Just once, let this app install its updates. Turn on “Allow from this source,” then come back here.',
 downloading:'Getting your update…',publishing:'A new version is on its way. Check again in a few minutes.',
 metered:'Waiting for Wi-Fi. You can also use mobile data.',failed:'Couldn’t check or verify the update. Try again online.'
};
const offer=()=>['permission','ready','metered'].includes(upd.step)||webStep==='waiting';
window.FarmUpdates={
 reply(step,current,next){
   upd={step,current:current||upd.current,next};
   if(route()[0]==='updates')render(true);else nav();
 },
 resume(){if(upd.step==='permission')window.AndroidUpdates?.check(false)}
};
function updateView(){
 const heading=head('Go Stroke Yourself','App updates');
 if(window.AndroidUpdates){
   const {step,current,next}=upd;
   return heading+`<article class="sheet mint"><small>On this phone · ${esc(current)}</small>${next?`<h2>Version ${esc(next)}</h2>`:''}<p role="status">${esc(updateMessages[step]||updateMessages.failed)}</p>${['downloading','checking'].includes(step)?'':btn(step==='permission'?'Open settings':step==='ready'?'Install update':step==='metered'?'Use mobile data':'Check again','android','solid wide')}</article><p>On Wi-Fi, we’ll get new versions ready when you open the app. Android will ask before it installs anything.</p>`+ext('Android downloads','https://ld0.org/yhwh/android/mobile/#go-stroke-yourself','link');
 }
 if(ios?.gsyUpdates)return heading+para('The app checks when you open it. Keep it installed so your notes stay put.')+btn('Check for updates','ios','solid wide');
 const msg={idle:'This web app checks for a new version when it opens.',checking:'Checking for an update…',waiting:'A new version is ready.',offline:'Couldn’t check just now. Try again online.',current:'You have the latest web app.',cached:'Ready to use offline.'};
 return heading+para(msg[webStep])+btn(webStep==='waiting'?'Use the new version':'Check for updates','web','solid wide')+
 `<h2>Keep it handy</h2><p>On iPhone, open in Safari, tap Share, then Add to Home Screen. On Android, use Install app or Add to Home screen in your browser menu.</p>${ext('Android downloads','https://ld0.org/yhwh/android/mobile/#go-stroke-yourself','link')}${ext('iPhone & iPad','https://ld0.org/yhwh/ios/#go-stroke-yourself','link')}`;
}
function webStatus(s){webStep=s;if(route()[0]==='updates')render(true);else nav()}
async function setupWeb(){
 if(native||!('serviceWorker' in navigator))return;
 try{
   sw=await navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'});
   function watch(){
     const worker=sw.installing;if(!worker)return;
     worker.addEventListener('statechange',()=>{if(worker.state==='installed')webStatus(navigator.serviceWorker.controller?'waiting':'cached')});
   }
   if(sw.waiting)webStatus('waiting');
   sw.addEventListener('updatefound',watch);watch();
   navigator.serviceWorker.addEventListener('controllerchange',()=>{if(webStep==='waiting')location.reload()});
 }catch{webStatus('offline')}
}


function route(){
 try{return (location.hash.slice(1)||'home').split('/').map(decodeURIComponent)}catch{return ['home']}
}
function missing(){return head('No longer in this list','Let’s try the latest')+go('Open the feed','live/news','solid')}
function screen(){
 const [k,id,p]=route();
 switch(k){
   case 'home':return home();
   case 'letter':return letter();
   case 'laugh':return comedy();
   case 'theology':return theology();
   case 'try':return ideas();
   case 'plan':return planPage(plans.find(a=>a[0]===id)||plans[0]);
   case 'wins':return notebook();
   case 'read':return library(id,p);
   case 'people':return people(id,p);
   case 'article':return article(id)?readArticle(article(id)):missing();
   case 'contact':return person(id)?showContact(person(id)):missing();
   case 'draft':return draft(draftFor(id));
   case 'saved':return saved();
   case 'live':return live(id,p);
   case 'record':return record(findRecord(id));
   case 'updates':return updateView();
   case 'help':return help();
   case 'about':return about();
   default:return missing();
 }
}
let speaking=false,readingToken=0;
function toolbar(){
 $('tools').innerHTML=`<div class="bar">
 ${btn(`<span class="switch"><i></i></span>Grug`,'simple','tool',`aria-pressed="${state.simple}" aria-label="Grug, simpler words"`)}
 ${btn(ico(speaking?'stop':'listen',speaking)+(speaking?'Stop':'Listen'),'listen','tool',`aria-pressed="${speaking}"`)}
 ${btn(ico('type')+`<span>Stroke<br>${state.big?'Normal':'Bigger'}</span>`,'big','tool size',`aria-pressed="${state.big}"`)}</div>`;
}
function nav(){
 $('nav').innerHTML=`<div class="bar">${[['home','Home','home'],['saved','My stuff','bookmark'],['updates','Updates','update'],['help','Help','help']].map(([path,label,ic])=>`<a href="#${path}" ${route()[0]===path?'aria-current="page"':''}>${ico(ic)}${label}${path==='updates'&&offer()?'<span class="badge" aria-label="New update"></span>':''}</a>`).join('')}</div>`;
}
function endSpeech(){speaking=false;toolbar()}
window.gsySpeechEnd=endSpeech;
function stop(){
 if(!speaking)return;
 readingToken++;
 window.AndroidSpeech?.stop();ios?.gsySpeech?.postMessage('');
 window.speechSynthesis?.cancel();endSpeech();
}
function listen(){
 if(speaking){stop();return}
 const text=$('page').innerText.replace(/^Back\s*/i,'').replace(/ *\n+ */g,'. ').replace(/[.?!]\./g,s=>s[0]);
 speaking=true;toolbar();
 if(window.AndroidSpeech){window.AndroidSpeech.speak(text);return}
 if(ios?.gsySpeech){ios.gsySpeech.postMessage(text);return}
 if(!window.speechSynthesis){endSpeech();notice('This browser has no voice. Try your phone’s screen reader.');return}
 const chunks=text.match(/.{1,140}(?:\s|$)|.{1,140}/g)||[],token=++readingToken;
 function speakNext(){
   if(token!==readingToken)return;
   if(!chunks.length){endSpeech();return}
   const u=new SpeechSynthesisUtterance(chunks.shift());
   u.lang='en-US';u.rate=.92;u.onend=speakNext;
   u.onerror=()=>{if(token===readingToken){endSpeech();notice('Voice unavailable. Check your device’s speech settings.')}};
   window.speechSynthesis.speak(u);
 }
 speakNext();
}
const positions=new Map();
let lastRoute=location.hash,depth=history.state?.gsyDepth||0;
function render(keep=false,scroll=0){
 const y=keep?window.scrollY:scroll;
 const active=document.activeElement?.dataset.act;
 document.documentElement.classList.toggle('big',state.big);
 toolbar();nav();
 $('page').innerHTML=(route()[0]==='home'?'':btn(ico('back')+' Back','back','link back'))+screen();
 if(!keep)$('page').focus({preventScroll:true});
 else if(active) Array.from(document.querySelectorAll('[data-act]')).find(el=>el.dataset.act===active)?.focus({preventScroll:true});
 window.scrollTo(0,y);
}
if('scrollRestoration' in history)history.scrollRestoration='manual';
function setDepth(){
 try{history.replaceState({gsyDepth:depth},'')}catch{}
}
setDepth();
window.addEventListener('hashchange',()=>{
 stop();
 positions.set(depth+':'+lastRoute,window.scrollY);
 const restoring=history.state?.gsyDepth!==undefined;
 depth=restoring?history.state.gsyDepth:depth+1;lastRoute=location.hash;
 setDepth();render(false,restoring?positions.get(depth+':'+lastRoute)||0:0);
});
window.gsyBack=()=>{
 if(route()[0]==='home')return false;
 if(depth>0)history.back();else location.replace('#home');return true;
};
async function copyText(value){
 try{await navigator.clipboard.writeText(value);notice('Copied. Nothing was sent.')}
 catch{
   const field=document.createElement('textarea');field.value=value;
   $('page').appendChild(field);field.select();
   if(document.execCommand('copy')){field.remove();notice('Copied. Nothing was sent.')}
   else notice('Press and hold the selected text to copy it.');
 }
}
function keepRecord(id){
 const r=findRecord(id);
 if(r)state.saves[id]={record:r};
}
document.addEventListener('input',e=>{if(e.target.id==='memo')write('memo',e.target.value)});
document.addEventListener('click',async e=>{
 const link=e.target.closest('a');
 if(link){
   if(link.getAttribute('href')===location.hash){e.preventDefault();window.scrollTo(0,0)}
   if(!link.getAttribute('href').startsWith('#'))stop();
   return;
 }
 const button=e.target.closest('button[data-act]');if(!button)return;
 const [act,id,num]=button.dataset.act.split(':');
 if(act==='listen'){listen();return}
 stop();
 switch(act){
   case 'back':window.gsyBack();return;
   case 'simple':state.simple=!state.simple;notice(state.simple?'Grug on · Simple words':'Grug off · More detail');break;
   case 'big':state.big=!state.big;
     if(['home','laugh','try','wins','saved'].includes(route()[0]))notice(state.big?'Holy shit. It actually gets bigger.':'It was cold in here anyway.');
     break;
   case 'joke':state.joke=(state.joke+1)%jokes.length;break;
   case 'goal':state.goal=state.goal===id?'':id;notice(state.goal?'Added to My stuff.':'Pick cleared.');break;
   case 'save':if(state.saves[id])delete state.saves[id];else{state.saves[id]={};keepRecord(id)}notice(state.saves[id]?'Saved in My stuff.':'Removed from saved items.');break;
   case 'mark':{
     const selection=['Interested','I wrote them','Heard back'][num];
     if(state.progress[id]===selection)delete state.progress[id];else{state.progress[id]=selection;keepRecord(id)}
     notice('Updated your list. No message sent.');break;
   }
   case 'question':if(state.questions[id])delete state.questions[id];else state.questions[id]=true;
     notice(state.questions[id]?'Question saved in My stuff.':'Removed from your questions.');break;
   case 'address':return copyText(draftFor(id).email);
   case 'copy':return copyText(draftFor(id).subject+'\n\n'+draftFor(id).body);
   case 'copyqs':return copyText(Object.keys(state.questions).map(id=>article(id)?.ask).filter(Boolean).join('\n\n'));
   case 'win':{
     const message=id==='4'?$('memo').value.trim():button.textContent.trim();
     if(!message){$('memo').focus();notice('Write a note or tap one of the choices.');return}
     state.log.unshift([Date.now(),message]);if(id==='4')write('memo','');
     notice('That’s one for the stroke log.');break;
   }
   case 'delete':{
     const old=state.log.find(([t])=>t===Number(id));if(!old)return;
     state.log=state.log.filter(a=>a!==old);persist();render(true);
     notice('Note removed.');const undo=document.createElement('button');undo.textContent='Undo';undo.onclick=()=>{state.log.push(old);state.log.sort((a,b)=>b[0]-a[0]);persist();render(true);$('notice').hidden=true};
     $('notice').append(undo);return;
   }
   case 'refresh':return refresh(true);
   case 'android':if(['permission','ready'].includes(upd.step)){window.AndroidUpdates.install()}else{window.AndroidUpdates.check(true)}
     upd.step='checking';render(true);return;
   case 'ios':ios.gsyUpdates.postMessage('check');return;
   case 'web':
     if(sw?.waiting){sw.waiting.postMessage('activate');return}
     webStatus('checking');
     try{if(!sw)await setupWeb();if(!sw)throw Error();await sw.update();if(!sw.installing&&!sw.waiting)webStatus('current')}
     catch{webStatus('offline')}return;
   default:return;
 }
 persist();render(true);
});
render();
refresh();
setupWeb();
window.AndroidUpdates?.check(false);
window.addEventListener('online',()=>refresh());
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){stop();return}
 refresh();window.AndroidUpdates?.check(false);
 if(sw)sw.update().catch(()=>{});
});
setInterval(()=>{if(!document.hidden)refresh()},1000*60*15);
