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
  catch{transient=true;notice(g('Can’t save here. Changes may be lost when you leave.','Storage is full or disabled. Changes will only last for this session.'));return false}
}
function notice(txt){clearTimeout(noticeTimer);$('notice').textContent=txt;$('notice').hidden=false;noticeTimer=setTimeout(()=>$('notice').hidden=true,3200)}
const today=Math.floor((Date.now()-new Date().getTimezoneOffset()*60000)/86400000);
const state = {simple:true, big:false, saves:{}, questions:{}, progress:{}, log:[], goal:'', joke:0, ...read('state',{})};
const persist=()=>write('state',state);

// Pick words at render time. URLs, saved IDs and progress keys stay the same.
const g=(simple,standard)=>state.simple?simple:standard;
const words=pair=>Array.isArray(pair)?g(...pair):pair;
const categories={
 All:['All','All'],Brain:['My brain','Brain & recovery'],'Daily life':['My day','Daily life'],
 Research:['What they tested','Research'],Money:['What I pay','Costs & coverage'],Mood:['How I feel','Mood & support']
};
const kinds={
 Movement:['Get moving','Exercise classes'],Research:['Find a study','Research registry'],
 'Meet people':['Meet people','Support group'],Study:['Join a study','Clinical study'],
 Equipment:['Try a tool','Assistive equipment'],'Get outside':['Go out','Recreation']
};
const statuses={'Interested':['I’m curious','Interested'],'I wrote them':['I wrote to them','Message sent'],'Heard back':['I heard back','Reply received']};
const progressLabel=id=>statuses[state.progress[id]]?words(statuses[state.progress[id]]):'';
const dayLabel=t=>new Date(t).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
const feedDate=t=>/^\d{4}-\d{2}-\d{2}$/.test(t)?dayLabel(t+'T12:00:00'):String(t||'');
const byId=(rows,id)=>rows.find(a=>a.id===id);
const article=id=>byId(ARTICLES,id);
const person=id=>byId(CONTACTS,id);
const paths={
  home:'M3 11 12 3l9 8v10h-6v-7H9v7H3Z', bookmark:'M6 3h12v18l-6-4-6 4Z',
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
    <a class="watch" href="${esc(clips[2][2])}" rel="noopener noreferrer" target="_blank"><b>${ico('play',true)}</b><span><strong>${g('Watch Carlin','Play Carlin’s bit')}</strong><span>It’s Bad for Ya! · 2008</span></span>${ico('expand')}</a>
  </section>`;
}
function home(){
 const first=article('rewire');
 return '<p class="motto"><i>Making the inevitability of death a little funnier since 2027.</i></p>'+poster()+`<div class="greet"><h2>${g('What sounds good?','Where to start')}</h2></div>
 <div class="tiles">
 ${choose(g('Try one thing','Set a goal'),g('Zip a jacket. Sit on the porch.','Choose a rehab activity.'),'try','steps','sky')}
 ${choose(g('Find help','Find support'),g('Who can I ask? What will it cost?','Classes, groups and studies.'),'people','chat','mint')}
 ${choose(g('Read up','Guides'),g('Why am I so tired? What about sex?','Daily life, fatigue and sex.'),'read','brain','peach')}
 ${choose(g('Get a laugh','Comedy'),g('Dick jokes and George Carlin.','Dick jokes and Carlin clips.'),'laugh','laughs','yellow')}
 </div>
 <div class="block">${row('live/news',g('What’s new?', 'News & research'),g('See what people are trying now.','Recent headlines, papers and clinical trials.'),'', 'paper')}
 ${row('article/rewire',words(first.title),words(first.dek),g('Start here','Featured guide'))}
 ${row('theology','Theological Questions',g('Do your folks watch you from heaven?','For when a higher power strokes you.'))}
 ${go(g('About the app & photo','About this app & photo credits'),'about','link')}</div>`;
}
function theology(){
 return head(g('A word from us','An official statement'),'Theological Questions')+`<div class="reading">
 <p>The founders of <strong>Go Stroke Yourself, Inc. © ® ™</strong> do not in any way endorse any particular theological opinion.</p>
 <p>We do, however, recognize that when you’re stroking yourself, or getting stroked by a Higher Power, certain questions of life and death can come up.</p>
 <p>We’ve therefore included the following material to assist our users in the transition from the pre-stroke to the post-stroke period of life.</p>
 <p><i>We now yield the floor to Mr. Carlin.</i></p></div>
 <article class="sheet yellow"><small>It’s Bad for Ya! · 2008</small><h2>Parents in Heaven</h2>
 ${ext(ico('play',true)+' '+g('Watch Carlin','Play the excerpt'),'https://ld0.org/go-stroke-yourself/parents','solid wide')}
 ${ext(g('Start at 17:27 on YouTube','Full special at 17:27'),'https://www.youtube.com/watch?v=OxmiSRD0ZqU&t=1047s','link')}
 </article>${go(g('More dick jokes','Back to comedy'),'laugh')}`;
}


function comedy(){
 const watch=i=>`<a class="row" target="_blank" rel="noopener noreferrer" href="${esc(clips[i][2])}"><div><strong>${clips[i][0]}</strong><span>${clips[i][1]}</span></div>${ico('play',true)}</a>`;
 return head(g('Pick a joke or a clip','The dirty thirty'),g('Get a laugh','Comedy'))+`<article class="sheet yellow"><span class="tag">${g('Joke','Stroke of genius')} · ${state.joke+1} / ${jokes.length}</span><p class="joke">${esc(jokes[state.joke])}</p>${btn(g('Next joke','Stroke again')+' '+ico('update'),'joke','solid')}</article>
 ${row('theology','Theological Questions',g('Can Mom see what I’m doing?','George Carlin on parents in heaven.'),'', 'sky')}<h2>George Carlin</h2>${grid([0,1,2,3,4,5,6].map(watch).join(''))}<p class="muted">${g('These open on YouTube. Start at 14:54 for the stroke bit. The jokes above are ours.','The clips open on YouTube. The stroke routine starts at 14:54 in the full special. The jokes up top are ours to answer for.')}</p>`;
}

function pages(items,number,base,renderItem){
 const n=Math.ceil(items.length/5),p=Math.min(Math.max(Number(number)||1,1),n||1);
 return grid(items.slice((p-1)*5,p*5).map(renderItem).join(''))+(n>1?`<div class="pager">${p>1?go(ico('back')+' Prev',base+'/'+(p-1)):'<span></span>'}<b>${p} / ${n}</b>${p<n?go('Next '+ico('next'),base+'/'+(p+1),'solid'):'<span></span>'}</div>`:'');
}
const arRow=a=>row('article/'+a.id,words(a.title),words(a.dek),words(categories[a.category]));
const peRow=p=>row('contact/'+p.id,words(p.headline),p.name+' · '+p.place,progressLabel(p.id)||words(kinds[p.kind]));
function saveButton(id){
 const on=!!state.saves[id];
 return btn(ico('bookmark',on)+(on?'Saved':g('Save this','Save')), 'save:'+id,on?'mint':'',`aria-pressed="${on}"`);
}
const qBtn=id=>btn(ico(state.questions[id]?'check':'plus')+(state.questions[id]?g('On my list','Question saved'):g('Keep this question','Save for my visit')),'question:'+id,'',`aria-pressed="${!!state.questions[id]}"`);
function library(cat='All',page=1){
 const set=ARTICLES.filter(a=>cat==='All'||a.category===cat);
 return head(g('Pick a topic','Life after stroke'),g('What’s on your mind?','Recovery guides'),g('Pick a topic. At the end of each story, you can save a question to ask your doctor.','Each guide includes a source and a question you can save for your next appointment.'))+
 row('live/news',g('What’s new?','News & research'),g('See what people are trying.','Headlines, papers and clinical trials.'),'', 'sky')+
 `<div class="filters">${Object.entries(categories).map(([c,label])=>chip('read/'+encodeURIComponent(c),words(label),c===cat)).join('')}</div>`+
 pages(set,page,'read/'+encodeURIComponent(cat),arRow);
}
const moreLike={rewire:'porch',porch:'baseball',shirt:'ncatp','rough-day':'ewell',mirror:'tr2',energy:'neurofit',company:'novant',bedroom:'energy',wrist:'tr2','study-bill':'restore',medicare:'ncatp',vns:'mirror',voice:'restore',focus:'dopamine',dopamine:'focus','stroke-signs':'rewire'};
function readArticle(a){
 const next=moreLike[a.id];
 return head(words(categories[a.category]),words(a.title))+
 (a.id==='stroke-signs'?call911():a.id==='rough-day'?go('Get help now','help','danger wide'):'')+
 `<article class="reading">${para(g(a.simple,a.standard))}</article>
 <div class="actions">${saveButton(a.id)}${ext(esc(a.source)+(a.date?' · '+a.date:''),a.url,'link')}</div>
 <article class="sheet yellow"><small>${g('I can ask','Question for my next visit')}</small>${para(words(a.ask))}${qBtn(a.id)}</article>
 <h2>${g('Try this next','Related reading & support')}</h2>${person(next)?peRow(person(next)):arRow(article(next))}`;
}
function people(type='all',page=1){
 const groups={all:'All',local:'Wilmington',online:g('From home','Online'),research:g('Studies','Research')};
 const rows=CONTACTS.filter(p=>type==='all'||(type==='research'&&/Study|Research/.test(p.kind))||(type==='local'&&p.place.includes('Wilmington'))||(type==='online'&&/Online|Video/.test(p.place)));
 return head(g('Here or from home','Wilmington & beyond'),g('Who can help?','Groups, services & studies'),g('Tap a name to see the cost. We wrote an email you can use. You decide whether to send it.','Compare programs, costs and participation requirements. You can review a draft before opening your email app.'))+
 `<div class="filters">${Object.entries(groups).map(([k,v])=>chip('people/'+k,v,type===k)).join('')}</div>`+
 pages(rows,page,'people/'+type,peRow)+row('live/trials',g('Who else needs people?','More clinical trials'),g('See what’s open now.','Check the latest study listings.'),'','mint')+
 `<p class="muted">${g('We checked these names on January 1, 2027. Before you go, ask “Is there room for me? Can I join? What will I pay?”','Contacts checked January 1, 2027. Confirm openings, eligibility and costs with the team before you travel.')}</p>`;
}
function tracking(id){
 const prev=state.progress[id]||'';
 return `<section class="sheet"><h2>${g('Where I left off','Contact history')}</h2>
 <p>${g('Tap one to remember it. Tap again to clear it. This stays here.','Choose a status for your records. Select it again to clear it. The team won’t be notified.')}</p>
 <div class="filters">${Object.entries(statuses).map(([s,label],i)=>btn(words(label),'mark:'+id+':'+i,'chip '+(prev===s?'selected':''),`aria-pressed="${prev===s}"`)).join('')}</div></section>`;
}
function showContact(p){
 return head(words(kinds[p.kind])+' · '+p.place,p.name)+`<h2>${esc(words(p.headline))}</h2>${para(g(p.summary,p.details))}
 <div class="sheet yellow"><small>${g('What will I pay?','Costs & assistance')}</small>${para(words(p.cost))}</div>
 ${go(ico('mail')+' '+g('See the email','Review email draft'),'draft/'+p.id,'solid wide')}
 <div class="actions">${saveButton(p.id)}<a class="btn" href="tel:+1${p.phone.replace(/\D/g,'')}">Call ${esc(p.phone)}</a></div>
 <div class="actions">${ext(g('Their website','Official page'),p.url,'link')}${ext(g('Learn more','More details'),p.source,'link')}</div>`+
 (p.kind==='Study'||p.kind==='Research'?`<p class="muted">${g('Ask your stroke team first. A study can have risks. It may not help you. Ask the researchers how to tell them privately about past strokes, surgery, implants and medicines.','Check with your stroke team before joining. A study may have risks and may offer no personal benefit. Discuss prior strokes, surgery, implants and medications during a secure screening.')}</p>`:'')+tracking(p.id);
}
function isMail(s){return /^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(s)}
const mailURL=(to,sub,body)=>`mailto:${to}?subject=${encodeURIComponent(sub)}&body=${encodeURIComponent(body.replace(/\r?\n/g,'\r\n'))}`;
function draftFor(id){
 const p=person(id);
 if(p)return p;
 const study=findRecord(id);
 if(study&&/^NCT\d{8}$/.test(id)&&isMail(study.email))return {id,name:id,email:study.email,subject:'Study inquiry — '+id,body:`Dear study team,\n\nI’m a stroke survivor interested in your study (${id}). Are you still recruiting? Do you consider participants who have had more than one stroke?\n\nCould you tell me which visits can happen from home, how much travel is required, and what costs or reimbursements to expect? Please let me know how to share any medical history securely for screening.\n\nThank you for your help.`};
}
// The preview, copy button and email app always use the same reviewed letter.
function draft(p){
 if(!p||!isMail(p.email))return missing();
 return head(g('Nothing has been sent','Review before sending'),p.name,g('Read this first. You can change it in your email app.','Check the recipient, subject and message before continuing to your email app.'))+`<div class="sheet paper">
 <small>To</small><p class="address">${esc(p.email)}</p>
 <small>Subject</small><p><b>${esc(p.subject)}</b></p><hr>${para(p.body)}</div>
 <p>${g('Check the address. Add your name. You choose when to send it.','Add your name and make any edits in your mail app. Only you can send this message.')}</p>
 <a href="${esc(mailURL(p.email,p.subject,p.body))}" class="btn solid wide">${ico('mail')} ${g('Open my email','Continue to email app')}</a>
 <p class="muted">${g('Nothing opened? Set up Mail or Gmail, or copy the text below. Keep medical records and private details out of regular email.','If your email app doesn’t open, set up an account or copy the draft below. Use a secure channel for medical records and private details.')}</p>
 <div class="actions">${btn(ico('copy')+' '+g('Copy address','Copy email address'),'address:'+p.id)}${btn(ico('copy')+' '+g('Copy message','Copy draft'),'copy:'+p.id)}</div>${tracking(p.id)}`;
}
// Each goal has the same destination and saved ID in both modes.
const plans=[
 {id:'porch',read:'porch',contact:'baseball',
  title:['Sit on my porch','Get outside safely'],
  what:['What’s in the way? The door? That one step?','Walk your therapist through the route to your favorite spot outside, including the return trip.'],
  how:['Take a picture of the tricky bit. Show it to your therapist. Ask “Can we practice this part together? How do I get back in?”','Bring a photo of the doorway or steps. Ask your therapist where to start practicing and what support you’ll need in both directions.']},
 {id:'shirt',read:'shirt',contact:'ncatp',
  title:['Get my shirt on','Get dressed on my own'],
  what:['Grab a shirt you like. Where do you get stuck?','Think about which part of dressing is hardest on your shoulder or your grip.'],
  how:['Take the shirt to your next visit. Point to the sleeve, button or zipper that gives you hell. Ask “Can you show me a safe way to do this?”','Bring that shirt to your next session. Ask your therapist to demonstrate a safe way to put it on and take it off, including any fasteners that give you trouble.']},
 {id:'hand',read:'mirror',contact:'tr2',
  title:['Use this hand','Make a hand task easier'],
  what:['Can you hold the book but lose the page? Or turn the page but lose the book?','Choose a task that takes both hands, like holding a book open while you turn a page.'],
  how:['Bring the book. Show your therapist the part that’s hard. Ask “Can we try it together?”','Use the actual book or tool at your next session. Ask your therapist how to practice the difficult part safely.']},
 {id:'group',read:'energy',contact:'neurofit',
  title:['Try a class','Exercise with a group'],
  what:['Want to see what they do before you join?','You can get a sense of the pace and the seated options by observing a class online.'],
  how:['Ask “Can I just watch the first time?” Then ask your care team which moves are safe for you.','Contact the instructor about sitting in on a session. Review the activities with your care team before you participate.']},
 {id:'friends',read:'company',contact:'novant',
  title:['See a friend','Plan a short outing'],
  what:['Coffee sounds good. Four hours out of the house doesn’t.','Decide how long you’d like to be out and who can help with the trip.'],
  how:['Ask a friend “Can we go for coffee? And can you take me home as soon as I’m tired?”','Agree on a ride both ways and a way to cut the visit short. A quick coffee with a friend counts.']},
 {id:'quiet',read:'rough-day',contact:'ewell',
  title:['I need a break','Make time for a rest'],
  what:['Ever get tired of being told to try harder?','On a low-energy day, it’s reasonable to plan a break.'],
  how:['Put on a song. Or a bit of Carlin. If you keep feeling worn out or down, tell your care team.','Choose something you enjoy that takes little effort, like listening to music or stand-up. Talk to your care team about fatigue or low mood that persists.']}
];
function ideas(){
 return head(g('One thing at a time','Everyday goals'),g('What do you miss?','Choose a recovery goal'),g('Pick something you give a damn about.','Start with an activity you’d like to work on with your rehab team.'))+
 grid(plans.map(p=>row('plan/'+p.id,words(p.title),'',state.goal===p.id?g('My pick','Current goal'):'')).join(''))+
 row('wins',g('Something else?','Have another goal?'),g('Jot it down here.','Write it in your notebook.'),'','yellow');
}
function planPage(p){
 const on=state.goal===p.id;
 return head(p.id==='hand'?'Hand jobs':g('One thing to try','Recovery goal'),words(p.title),words(p.what))+`<section class="sheet sky"><small>${g('Start here','A first step')}</small>${para(words(p.how))}${btn((on?ico('check'):'')+(on?g('Clear my pick','Remove goal'):g('Pick this one','Set as my goal')),'goal:'+p.id,'solid')}</section>`+
 grid(arRow(article(p.read))+peRow(person(p.contact))+row('wins',g('How did it go?','Record your progress'),g('A few words will do.','Add a note to your notebook.')));
}
const wins=[
 ['I asked for help','I reached out for support'],['I tried something','I tried an activity'],
 ['I got a laugh','I had a good laugh'],['I took a break','I made time to rest']
];
// Store the action ID for quick entries. Older notes and anything typed stay verbatim.
const noteText=entry=>entry[2]!==undefined&&wins[entry[2]]?words(wins[entry[2]]):entry[1];
let memo=read('memo','');
function notebook(){
 return head(g('Just for me','Personal notes'),g('How did today go?','My notebook'),g('Tap one to keep it. A rough day counts, too.','Record an activity or add a note in your own words.'))+`<div class="filters">${wins.map((pair,i)=>btn(ico('plus')+words(pair),'win:'+i)).join('')}</div>
 <label for="memo">${g('Or write it here','Add a note')}</label>
 <textarea rows="3" maxlength="450" id="memo" placeholder="${g('Today I…','What would you like to remember?')}">${esc(memo)}</textarea>
 ${btn(g('Keep my note','Save note'),'win:4','solid wide')}<p class="muted">${g('Your notes stay here. If you clear the app’s data, you lose them.','Notes are stored on this device only. Clearing app data will erase them.')}</p>
 ${state.log.length?`<h2>${g('Past days','Previous entries')}</h2>`:''}
 ${state.log.map(entry=>`<article class="sheet paper"><small>${dayLabel(entry[0])}</small>${para(noteText(entry))}${btn(g('Remove','Delete entry'),'delete:'+entry[0],'link')}</article>`).join('')}`;
}
const savedLabel=()=>g('My stuff','Saved');
function saved(){
 const qs=Object.keys(state.questions).map(article).filter(Boolean);
 const items=Object.keys(state.saves).reverse();
 const marks=Object.keys(state.progress).filter(id=>!state.saves[id]);
 const plan=plans.find(p=>p.id===state.goal);
 return head(g('Just for me','On this device'),savedLabel())+(plan?row('plan/'+plan.id,words(plan.title),'',g('My pick','Current goal'),'sky'):'')+
 row('wins',g('My notes','My notebook'),state.log.length?noteText(state.log[0]):g('What went well? What was hard?','Record a goal, an activity or a difficult day.'),'', 'yellow')+
 `<h2>${g('Things to ask','Questions for my visit')}</h2>${qs.length?qs.map(a=>`<article class="sheet"><p>${esc(words(a.ask))}</p>${btn('Remove','question:'+a.id,'link')}</article>`).join('')+btn(ico('copy')+' '+g('Copy my list','Copy questions'),'copyqs') : row('read',g('What do I want to ask?','Prepare for a visit'),g('At the end of a guide, tap “Keep this question.”','Save the question at the end of any guide to add it here.'))}
 <h2>${g('People and things I saved','Bookmarks & contacts')}</h2>`+
 (items.length+marks.length?grid([...items,...marks].map(id=>article(id)?arRow(article(id)):person(id)?peRow(person(id)):recordRow(findRecord(id))).join('')):row('people',g('Find someone to ask','Browse contacts'),g('Save a name, story or study. It’ll show up here.','Saved contacts, articles and studies will appear here.')))+
 `<p class="muted">${g('Your list stays here. Checking a name won’t send anyone a message.','Your list is stored on this device. Changing a contact’s status doesn’t notify them.')}</p>`;
}
/* Refresh each public section independently. Never submit local state or search terms. */
const sections={news:['News','News'],papers:['What they found','Research papers'],trials:['Can I join?','Clinical trials']};
const latest=read('feed',{news:[],papers:[],trials:[],at:{},checked:0,unavailable:[]});
let loading=false, failed=false, inView={};
const recent=()=>[...latest.news,...latest.papers,...latest.trials];
function findRecord(id){return inView[id]||byId(recent(),id)||state.saves[id]?.record}
const isTrial=id=>/^NCT\d{8}$/.test(id);
const recordTitle=r=>g(r.simpleTitle||r.title,r.title);
const recordPlace=r=>g(r.place?.replace(' · Recruiting',' · Looking for people').replace(' · Ask about travel',' · Ask if you need to go there'),r.place);
function recordRow(r){return r?row('record/'+r.id,recordTitle(r),recordPlace(r)||feedDate(r.date),progressLabel(r.id)||r.source):''}
async function refresh(force=false){
 const age=Date.now()-latest.checked;
 if(loading||(!force&&latest.edition===3&&age>=0&&age<(latest.unavailable.length?1800000:21600000)))return;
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
   latest.checked=Date.now();latest.edition=3;write('feed',latest);failed=false;
 }catch{failed=true}
 finally{
   clearTimeout(timer);loading=false;
   if(route()[0]==='live'&&!speaking)render(true);
   if(force) notice(failed?g('Can’t get the news. Try again later.','Couldn’t refresh the feed. Please try again later.'):latest.unavailable.length?g('Some sites didn’t answer. We kept the rest.','Some sources couldn’t refresh. Showing what’s available.'):g('We checked for new stories.','Refresh complete.'));
 }
}
function live(section='news',page=1){
 if(!Object.hasOwn(sections,section))section='news';
 const rows=latest[section],at=latest.at[section];
 const issue=failed||latest.unavailable.includes(section);
 const stamp=at?g('Last check ','Last updated ')+dayLabel(at)+' at '+new Date(at).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'})+'.':'';
 const fallback={news:['wrist','rewire','company'],papers:['dopamine','mirror','focus'],trials:['ewell','tr2','pc3','restoration']};
 const intro={
   news:g('Saw a headline that sounds promising? Show it to your care team before you try anything.','Recent reporting on stroke recovery. Discuss any treatment changes with your care team.'),
   papers:g('Who tried it? Did it help them do something they cared about?','Research on stroke rehabilitation. Look at who took part and how the team measured the results.'),
   trials:g('Some teams are in the Carolinas. Some let you do part at home. Ask “Is there room? How often would I have to come in?”','These studies have Carolina sites or may offer remote visits in the U.S. Confirm enrollment and travel requirements with the team.')
 };
 return head(g('What’s new?', 'News & research'),words(sections[section]),intro[section])+
 `<div class="filters">${Object.entries(sections).map(([k,t])=>chip('live/'+k,words(t),k===section)).join('')}</div>
 <div class="refresh"><span role="status" class="muted">${esc([loading?g('Looking…','Checking sources…'):issue?g('Some sites didn’t answer.','Some sources couldn’t update.'):'',stamp].filter(Boolean).join(' '))}</span>${btn(ico('update')+' '+g('Check now','Refresh'),'refresh','link',loading?'disabled':'')}</div>`+
 (rows.length?pages(rows,page,'live/'+section,recordRow):`<h2>${g('You can read these offline','From the built-in guide')}</h2>${!loading&&!issue?para(g('Nothing came up this time.','No results matched on this check.')):''}${grid(fallback[section].map(id=>article(id)?arRow(article(id)):peRow(person(id))).join(''))}`)+
 `<p class="muted">${g('We check when you open the app and every six hours after that. Saved copies can get old.','The feed refreshes on launch and every six hours while open. Saved copies may be out of date.')}</p>${go(g('Read more','All recovery guides'),'read')}`;
}
function record(r){
 if(!r)return missing();
 inView[r.id]=r;
 const trial=isTrial(r.id);
 const details=trial?`<p><strong>${esc(recordPlace(r))}</strong></p>
 ${para(g('Ask the team “Can I still join? How many trips will I need? Who pays for them?”\n\nAsk how to tell them privately when you had your stroke and about past surgery. Only the team can say if you can join.','Confirm current openings, time since stroke, prior surgery, travel costs and in-person visits. Only the study team can determine eligibility.'))}
 ${isMail(r.email)?go(ico('mail')+' '+g('See the email','Review email draft'),'draft/'+r.id,'solid wide'):para(g('Open the study below. Look for “Contacts and Locations” to find someone to ask.','See Contacts and Locations in the registry for the study team’s details.'))}`:'';
 return head(r.source,recordTitle(r))+`<p class="muted">${trial?g('Study ','Registry update · ')+esc(r.id)+' · ':''}${esc(feedDate(r.date))}</p>${para(g(r.simpleSummary||r.summary,r.summary))}${details}<div class="actions">${ext(trial?g('Open the study','Check the registry'):g('Read the original','View source'),r.url,trial?'':'solid')}${saveButton(r.id)}</div>`+
 (trial?tracking(r.id)+arRow(article('study-bill')):para(g('It may be early days. Talk to your care team before you try a new treatment.','This report may describe an early experiment. Discuss new treatments with your care team before trying them.')));
}
const call911=()=>'<a class="btn danger wide" href="tel:911">Call 911 now</a>';
function help(){
 return head(g('U.S. help','Emergency help in the U.S.'),g('Sudden change?','Possible stroke?'))+call911()+
 `<p><b>${g('Call even if it stops.','Call even if symptoms pass.')}</b> ${g('Say “possible stroke.” Ask for an ambulance. Don’t drive. If you can, note when it started.','Tell the dispatcher “possible stroke.” Request an ambulance. Don’t drive. Note when symptoms began if you can.')}</p>
 ${para(g('Any one of these can be a sign if it starts suddenly.\n\nYour face droops. You feel weak or numb, often on one side.\n\nYou feel confused. Talking or understanding words gets hard.\n\nYou feel dizzy, lose your balance or have trouble walking or seeing.\n\nYour head hurts badly for no clear reason.','Watch for sudden facial drooping, weakness or numbness, especially on one side. Other warning signs include confusion, difficulty speaking or understanding speech, vision changes, dizziness, trouble walking or balancing, or a severe unexplained headache.'))}
 ${ext('American Stroke Association','https://www.stroke.org/en/about-stroke/stroke-symptoms','link')}
 <article class="sheet sky"><h2>${g('Need someone to talk to?','Crisis support')}</h2>
 <p>${g('If you’re thinking about suicide or feel overwhelmed, call or text 988. If you’re in danger now, call 911. Ask someone to stay with you.','If you’re thinking about suicide or feeling overwhelmed, you can call or text the 988 Suicide & Crisis Lifeline. For immediate danger, call 911 and ask someone to stay with you.')}</p>
 <div class="actions"><a class="btn solid" href="tel:988?oai_link_source=model_response_hotline">Call 988</a><a class="btn" href="sms:988?oai_link_source=model_response_hotline">Text 988</a></div>
 <p>${g('You can show someone this.','If it’s hard to find the words, show someone this message.')}</p><blockquote>“I’m having a hard time. Can you stay with me and help me tell my doctor today?”</blockquote></article>
 ${arRow(article('rough-day'))}${peRow(person('novant'))}
 <h2>${g('Reading this app','Reading controls')}</h2>
 ${para(g('Grug uses simple words. Tap it again for more detail.\n\nCan’t see the words? Tap Stroke Bigger.\n\nWant to hear them? Tap Listen.','Grug switches between plain language and standard wording. The app remembers your choice. Stroke Bigger enlarges the text. Listen reads the current page aloud.'))}
 ${go(g('Who can see my notes?','About this app & privacy'),'about')}`;
}
const version='1.1.0';
function about(){
 return head('Version '+version,'Go Stroke Yourself')+
 `<h2>${g('Who can see my notes?','Privacy & storage')}</h2>
 ${para(g('Your notes, questions and saved items stay in this copy of the app. Anyone who can open it can read them.\n\nYou don’t need an account. We don’t ask where you are.\n\nThe website and the installed app keep separate lists. If you delete the app or clear its data, you can lose yours.','Notes, questions and saved items stay in this app on this device. Anyone with access to the app can read them. No account or location permission is required. Removing the app or clearing its data can erase them. Web and installed copies have separate storage.'))}
 <h2>${g('What goes online?','Network connections')}</h2>
 ${para(g('The app goes online to check for news and updates. Links can open other apps or sites.\n\nListen reads the screen out loud. People nearby can hear it. Your device may go online to read it to you.','The app requests a shared public feed from LD0 and checks for updates. Links open other sites or apps. Your device’s reading voice may use a network. Only use Listen for words you’re comfortable hearing aloud.'))}
 <h2>${g('Before you go','What to confirm')}</h2>
 ${para(g('We checked the guides on January 1, 2027. Ask if there’s still room and what it costs.\n\nThis app can’t tell what’s wrong or keep watch over you. Ask your care team what’s safe for you.','The built-in guides were compiled on January 1, 2027. Confirm fees and enrollment directly. Your care team can help decide what’s safe. This app provides information and can’t diagnose or monitor you.'))}
 <h2>${g('The photo and the letters','Photo & type credits')}</h2><p>“Carlin Does Trenton” by Bonnie, April 2008. Cropped and shown in black and white. Image and its treatment licensed under CC BY-SA 2.0. No endorsement implied.</p>
 <div class="actions">${ext('Original photo','https://commons.wikimedia.org/wiki/File:Carlin_does_Trenton.jpg','link')}${ext('CC BY-SA 2.0','https://creativecommons.org/licenses/by-sa/2.0/','link')}</div>
 <p>Atkinson Hyperlegible and Anton, bundled under the SIL Open Font License.</p>${go(g('Look for an update','Check for updates'),'updates','solid')}`;
}
const ios=window.webkit?.messageHandlers;
const native=window.AndroidUpdates||ios?.gsyUpdates;
let upd={step:'checking',current:version,next:''},sw=null,webStep='idle';
const updateMessages={
 checking:['Looking for an update…','Checking for updates…'],
 current:['You have the newest version.','You’re up to date.'],
 ready:['It’s ready. Your notes stay put.','Update downloaded. Installing it will keep your notes.'],
 permission:['Tap Open settings. Turn on “Allow from this source.” Then come back here.','To install updates, enable “Allow from this source” in settings and return to the app.'],
 downloading:['Getting your update…','Downloading the latest version…'],
 publishing:['It’s on the way. Try again in a few minutes.','A new release is being published. Check back in a few minutes.'],
 metered:['We’re waiting for Wi-Fi. You can use mobile data now if you like.','The download is paused until Wi-Fi is available. You can also use mobile data.'],
 failed:['We couldn’t check the update. Go online and try again.','Couldn’t check or verify the update. Try again when connected.']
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
 const heading=head('Go Stroke Yourself',g('Is there an update?','App updates'));
 const check=g('Check now','Check for updates');
 if(window.AndroidUpdates){
   const {step,current,next}=upd;
   const action=step==='permission'?'Open settings':step==='ready'?g('Install now','Install update'):step==='metered'?'Use mobile data':check;
   return heading+`<article class="sheet mint"><small>${g('On my phone','Installed version')} · ${esc(current)}</small>${next?`<h2>Version ${esc(next)}</h2>`:''}<p role="status">${esc(words(updateMessages[step]||updateMessages.failed))}</p>${['downloading','checking'].includes(step)?'':btn(action,'android','solid wide')}</article>`+
   para(g('Open the app on Wi-Fi. We’ll get the update ready. Your phone asks before it installs anything.','The app downloads updates over Wi-Fi when you open it. Android asks for confirmation before installation.'))+
   ext('Android downloads','https://ld0.org/yhwh/android/mobile/#go-stroke-yourself','link');
 }
 if(ios?.gsyUpdates)return heading+para(g('We check each time you open the app. Keep it on your phone or iPad so you keep your notes.','Updates are checked when the app opens. Install over your current copy to preserve your notes.'))+btn(check,'ios','solid wide');
 const msg={
   idle:g('We check when you open the app.','This web app checks for updates on launch.'),
   checking:g('Looking…','Checking for an update…'),waiting:g('It’s ready.','A new version is ready.'),
   offline:g('We couldn’t check. Try again online.','Couldn’t check for an update. Reconnect and try again.'),
   current:g('You have the newest version.','Your web app is up to date.'),cached:g('You can read without the internet now.','Ready for offline reading.')
 };
 return heading+para(msg[webStep])+btn(webStep==='waiting'?g('Use it now','Use the new version'):check,'web','solid wide')+
 `<h2>${g('Put it on my phone','Add to your home screen')}</h2>`+
 para(g('On iPhone, open this page in Safari. Tap Share. Tap Add to Home Screen.\n\nOn Android, open the browser menu. Tap Install app or Add to Home screen.','On iPhone, choose Share and then Add to Home Screen in Safari. On Android, use Install app or Add to Home screen in your browser menu.'))+
 ext('Android downloads','https://ld0.org/yhwh/android/mobile/#go-stroke-yourself','link')+ext('iPhone & iPad','https://ld0.org/yhwh/ios/#go-stroke-yourself','link');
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
 // Retired bookmarks open the home screen.
 if(location.hash==='#letter')return ['home'];
 try{return (location.hash.slice(1)||'home').split('/').map(decodeURIComponent)}catch{return ['home']}
}
function missing(){return head(g('This item is gone','No longer listed'),g('Try a newer story','Browse current listings'))+go(g('See what’s new','Open news & research'),'live/news','solid')}
function screen(){
 const [k,id,p]=route();
 switch(k){
   case 'home':return home();
   case 'laugh':return comedy();
   case 'theology':return theology();
   case 'try':return ideas();
   case 'plan':return planPage(plans.find(p=>p.id===id)||plans[0]);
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
 $('nav').innerHTML=`<div class="bar">${[['home','Home','home'],['saved',savedLabel(),'bookmark'],['updates','Updates','update'],['help','Help','help']].map(([path,label,ic])=>`<a href="#${path}" ${route()[0]===path?'aria-current="page"':''}>${ico(ic)}${label}${path==='updates'&&offer()?'<span class="badge" aria-label="New update"></span>':''}</a>`).join('')}</div>`;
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
 if(!window.speechSynthesis){endSpeech();notice(g('I can’t read out loud here. Try your phone’s screen reader.','Speech is unavailable in this browser. Try your device’s screen reader.'));return}
 const chunks=text.match(/.{1,140}(?:\s|$)|.{1,140}/g)||[],token=++readingToken;
 function speakNext(){
   if(token!==readingToken)return;
   if(!chunks.length){endSpeech();return}
   const u=new SpeechSynthesisUtterance(chunks.shift());
   u.lang='en-US';u.rate=.92;u.onend=speakNext;
   u.onerror=()=>{if(token===readingToken){endSpeech();notice(g('Can’t read out loud. Check the voice settings.','Voice unavailable. Check your device’s speech settings.'))}};
   window.speechSynthesis.speak(u);
 }
 speakNext();
}
// A different paragraph length should not send someone reading a question back into the story.
const landmarks='#page .title,#page .reading,#page .sheet,#page .row,#page .tile,#page .actions,#page .filters,#page .pager,#page > h2,#memo';
function readingPlace(){
 if(!window.scrollY)return;
 const top=$('tools').getBoundingClientRect().bottom;
 const center=(top+Math.min(window.innerHeight,$('nav').getBoundingClientRect().top))/2;
 const items=document.querySelectorAll(landmarks);
 for(let index=0;index<items.length;index++){
   const box=items[index].getBoundingClientRect();
   if(box.bottom<=center)continue;
   const offset=box.top-center;
   return {index,center,offset,fraction:offset<0?-offset/box.height:0};
 }
}
const positions=new Map();
let lastRoute=location.hash,depth=history.state?.gsyDepth||0;
function render(keep=false,scroll=0,place){
 const y=keep?window.scrollY:scroll;
 const active=document.activeElement?.dataset.act;
 document.documentElement.classList.toggle('big',state.big);
 toolbar();nav();
 $('page').innerHTML=(route()[0]==='home'?'':btn(ico('back')+' Back','back','link back'))+screen();
 if(!keep)$('page').focus({preventScroll:true});
 else if(active) Array.from(document.querySelectorAll('[data-act]')).find(el=>el.dataset.act===active)?.focus({preventScroll:true});
 const anchor=place&&document.querySelectorAll(landmarks)[place.index];
 if(anchor){
   const box=anchor.getBoundingClientRect();
   const offset=place.fraction?-place.fraction*box.height:place.offset;
   window.scrollBy(0,box.top-place.center-offset);
 }else window.scrollTo(0,y);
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
document.addEventListener('input',e=>{if(e.target.id==='memo'){memo=e.target.value;write('memo',memo)}});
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
 const place=act==='simple'?readingPlace():null;
 stop();
 switch(act){
   case 'back':window.gsyBack();return;
   case 'simple':state.simple=!state.simple;notice(state.simple?'Grug on · Simple words':'Grug off · Standard wording');break;
   case 'big':state.big=!state.big;
     if(['home','laugh','try','wins','saved'].includes(route()[0]))notice(state.big?'Holy shit. It actually gets bigger.':'It was cold in here anyway.');
     break;
   case 'joke':state.joke=(state.joke+1)%jokes.length;break;
   case 'goal':state.goal=state.goal===id?'':id;notice(state.goal?g('Your pick is in My stuff.','Goal added to Saved.'):g('Pick cleared.','Goal removed.'));break;
   case 'save':if(state.saves[id])delete state.saves[id];else{state.saves[id]={};keepRecord(id)}notice(state.saves[id]?g('It’s in My stuff.','Added to Saved.'):g('Taken off your list.','Removed from Saved.'));break;
   case 'mark':{
     const selection=Object.keys(statuses)[num];
     if(state.progress[id]===selection)delete state.progress[id];else{state.progress[id]=selection;keepRecord(id)}
     notice(g('Your list changed. Nothing was sent.','Contact status updated. No message sent.'));break;
   }
   case 'question':if(state.questions[id])delete state.questions[id];else state.questions[id]=true;
     notice(state.questions[id]?g('Your question is in My stuff.','Question added to Saved.'):g('Taken off your list.','Question removed.'));break;
   case 'address':return copyText(draftFor(id).email);
   case 'copy':return copyText(draftFor(id).subject+'\n\n'+draftFor(id).body);
   case 'copyqs':return copyText(Object.keys(state.questions).map(article).filter(Boolean).map(a=>words(a.ask)).join('\n\n'));
   case 'win':{
     const message=id==='4'?$('memo').value.trim():button.textContent.trim();
     if(!message){$('memo').focus();notice(g('Write a note or tap a choice above.','Enter a note or select an activity.'));return}
     if(id==='4'){state.log.unshift([Date.now(),message]);memo='';write('memo',memo)}
     else state.log.unshift([Date.now(),message,Number(id)]);
     notice(g('It’s in your notes.','Notebook entry saved.'));break;
   }
   case 'delete':{
     const old=state.log.find(([t])=>t===Number(id));if(!old)return;
     state.log=state.log.filter(a=>a!==old);persist();render(true);
     notice(g('Note removed.','Entry deleted.'));const undo=document.createElement('button');undo.textContent='Undo';undo.onclick=()=>{state.log.push(old);state.log.sort((a,b)=>b[0]-a[0]);persist();render(true);$('notice').hidden=true};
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
 persist();render(true,0,place);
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
