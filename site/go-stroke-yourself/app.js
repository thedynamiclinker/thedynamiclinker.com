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
const state = {simple:true, swear:true, big:false, showHelp:false, favorites:[], saves:{}, questions:{}, progress:{}, log:[], goal:'', joke:0, ...read('state',{})};
delete state.narrator; // Discard the old picker setting without disturbing notes or preferences.
const persist=()=>write('state',state);

// Pick words at render time. URLs, saved IDs and progress keys stay the same.
const tone=(original,clean)=>state.swear?original:clean;
// Edit only app copy. Leave notes, destinations, email drafts and stored text untouched.
const cleanPhrases=[
 ['Your brain still learns, dumb ass.','Your brain still learns.'],['asshole','guy'],['gives you hell','gives you trouble'],
 ['give you hell','give you trouble'],['give the neighbors hell','keep an eye on the neighbors'],
 ['one damn step','one step'],['That damn zipper','That stubborn zipper'],
 ['How the hell','How'],['how the hell','how'],['Hell if I know','Beats me'],
 ['a pain in the ass','a pain in the neck'],['the hell alone','alone'],
 ['the damn email','the email'],['Dick jokes','Jokes'],['More dick jokes','More jokes'],
 ['Jesus Christ, you','You'],['the damn thing','the thing'],['my damn self','myself'],
 ['fucked up','crooked'],['Hell, I’ve','I’ve'],['his own goddamn bed','his own bed']
];
function wording(text){
 if(state.swear||typeof text!=='string')return text;
 for(const [original,clean] of cleanPhrases)text=text.replaceAll(original,clean);
 return text;
}
const g=(simple,standard)=>wording(state.simple?simple:standard);
const words=pair=>Array.isArray(pair)?g(...pair):wording(pair);
const helpLabel=()=>tone('Depressing Shit','Serious Stuff');
const categories={
 All:['All','All'],Brain:['My brain','Brain & learning'],'Daily life':['My day','Daily life'],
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
  mail:'M2 5h20v14H2Zm0 1 10 8L22 6',copy:'M9 9h12v12H9ZM4 15H3V3h12v1',
  plus:'M12 4v16M4 12h16', book:'M2 5q5-2 10 1 5-3 10-1v15q-5-2-10 0-5-2-10 0Zm10 1v14',
  pin:'M12 22S4 14 4 9a8 8 0 0 1 16 0c0 5-8 13-8 13Zm3-13a3 3 0 1 0-6 0 3 3 0 1 0 6 0',
  pen:'M4 16 17 3l4 4-13 13-5 1Zm10-10 4 4'
};
const ico=(key,filled=false)=>`<svg class="i" aria-hidden="true" viewBox="0 0 24 24" fill="${filled?'currentColor':'none'}" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[key]}"/></svg>`;
function drawing(kind){
  const art={
    stick:`<path fill="#fb7456" d="M17 38h30l10 11-4 6H10l-3-6z"/><path fill="#fff8e6" d="M25 25h12l3 18H22z"/><path d="M17 47h28"/><circle cx="31" cy="18" r="15" fill="#fff8e6"/><path d="M24 11v14m7-14v14m7-14v14M24 18h14" stroke-width="2.5"/><path d="m50 12 6-3m-5 10 9 1M11 15l-6-2"/>`,
    friends:`<path fill="#ffb39e" d="M27 49v-8c0-16 30-15 32 0v8Z"/><circle fill="#fff5d3" cx="42" cy="20" r="12"/><path d="M39 23q4 4 7-1M34 16q7 1 9-5 2 6 10 6"/><path fill="#67bdad" d="M4 53v-9c1-18 34-18 35 0v9Z"/><circle fill="#ffdc8d" cx="21" cy="22" r="13"/><path d="M9 21q5-1 9-7 6 6 15 5M17 25q5 6 9 0m-12 14 7 5 7-5M44 5l3-3M55 9l6-2"/>`,
    press:`<g transform="rotate(-7 30 30)"><path fill="#fff9ec" d="M6 5h45v12h8v29q0 7-7 7H13q-7 0-7-7Z"/><path d="M50 17v29q0 6 5 6M14 14h29m-29 6h29"/><path fill="#f16d4c" d="M14 27h13v16H14Z"/><path d="M34 28h9m-9 7h9m-9 7h9"/></g>`,
    halo:`<ellipse fill="#ffd049" cx="30" cy="9" rx="21" ry="6"/><ellipse fill="#fff7df" cx="30" cy="9" rx="13" ry="2" stroke-width="1.5"/><path fill="#fff9ec" d="M13 51C-3 51 2 30 14 34c3-19 32-19 35 0 16-4 16 17 2 17Z"/><path d="M26 33c0-7 12-7 12 0 0 5-6 4-6 8m0 5h.1M6 23l-3-3m51 3 5-5"/>`,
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
const row=(path,title,sub='',top='',accent='',aside='')=>`<a class="row ${accent}" href="#${esc(path)}"><div>${top?`<small>${esc(top)}</small>`:''}<strong>${esc(title)}</strong>${aside?`<em class="aside">${esc(aside)}</em>`:''}${sub?`<span>${esc(sub)}</span>`:''}</div>${ico('next')}</a>`;
const head=(kicker,title,intro='')=>`<div class="title"><span class="tag">${esc(kicker)}</span><h1>${esc(title)}</h1>${para(intro)}</div>`;
const chip=(path,label,on)=>go(esc(label),path,'chip'+(on?' selected':''));
const grid=content=>`<div class="list">${content}</div>`;
const choose=(title,copy,path,icon,clr)=>`<a class="tile ${clr}" href="#${path}"><div>${drawing(icon)}${ico('arrow')}</div><strong>${esc(title)}</strong><span>${esc(copy)}</span></a>`;
// Only the clips on the program can create a player. Load YouTube once the reader chooses one.
const screenings = new Map([
 ['stroke',['g8BFRuKt6t0',532,'People Refuse to Be Realistic']],
 ['parents',['OxmiSRD0ZqU',1047,'Parents in Heaven',1270]],
 ['bible',['n4AtS21fJhE',0,'Swearing on the Bible']],
 ['again',['-ca-V_kiYN8',0,'Again!']],
 ['death',['NEDNibWuM6Y',0,'The Death Experience']],
 ['aging',['XB1fAMmpo-g',0,'Benefits of Aging']],
 ['planet',['UTPlKwkryEk',0,'The Planet Is Fine']],
 ['little',['Nk9h7r5NXew',0,'Little Things We Share']]
]);
function carlinClip(key,source){
 const title=screenings.get(key)[2];
 return `<a class="row" href="#watch/${key}"><div><strong>${esc(title)}</strong><span>${esc(source)}</span></div>${ico('play',true)}</a>`;
}
function nativeScreening(key){
 const film=screenings.get(key);
 if(!film)return false;
 const [id,start]=film;
 try{
   if(window.AndroidVideo?.play)window.AndroidVideo.play(id,start);
   else if(ios?.gsyVideo)ios.gsyVideo.postMessage({id,start});
   else return false;
   return true;
 }catch{return false}
}
function screening(key){
 const film=screenings.get(key);
 if(!film)return missing();
 const [id,start,title,end]=film;
 const src='https://www.youtube-nocookie.com/embed/'+id+
   '?autoplay=1&playsinline=1&rel=0'+(start?'&start='+start:'')+(end?'&end='+end:'');
 const external='https://www.youtube.com/watch?v='+id+(start?'&t='+start+'s':'');
 const time=start?' · '+Math.floor(start/60)+':'+String(start%60).padStart(2,'0'):'';
 return `<article class="screening">
 <div class="film-heading"><span class="tag">George Carlin${time}</span><h1>${esc(title)}</h1></div>
 ${native?btn(ico('play',true)+' Play','film:'+key,'solid wide'):`<iframe src="${esc(src)}" title="${esc('George Carlin · '+title)}" referrerpolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>`}
 <div class="film-options">
 ${ext(g('Open in YouTube','Watch on YouTube'),external,'link')}
 ${btn('Done','back','solid')}</div>
 </article>`;
}
// House material. Carlin's own routines are linked separately below.
const jokes=[
  'They gave me a folder called “Life After a Stroke.” I thought, well, it’s usually a little guilt, some Kleenex, and then I put my pants back on and make a sandwich.',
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
  return `<a class="poster" href="#watch/stroke">
    <div class="bill"><div class="sun"></div><div class="dots"></div>
      <h1 aria-label="Go Stroke Yourself"><span>Go<span aria-hidden="true" class="speed"></span></span><span>Stroke</span><span>Yourself</span></h1>
      <img class="george" src="./carlin.jpg" alt="George Carlin pulling a face onstage in 2008">
      <svg class="sparks" aria-hidden="true" viewBox="0 0 400 226" fill="#182620"><path d="m203 15 3 12 12 3-12 3-3 12-3-12-12-3 12-3zM366 47l2 8 8 2-8 2-2 8-2-8-8-2 8-2z"/><path fill="none" stroke="#182620" stroke-linecap="round" stroke-width="4.5" d="m336 40 12-13m-4 21 14-5m-29-12 4-14"/></svg>
    </div>
    <div class="watch"><b>${ico('play',true)}</b><span><strong>${g('Watch Carlin','Play Carlin’s bit')}</strong><span>It’s Bad for Ya! · 2008</span></span>${ico('next')}</div>
  </a>`;
}
function feature(path,icon,title,copy,tag=''){
 return `<a class="row feature ${icon}" href="#${path}">${drawing(icon)}<div>
 ${tag?`<small>${esc(tag)}</small>`:''}<strong>${esc(title)}</strong><span>${esc(copy)}</span>
 </div>${ico('next')}</a>`;
}
function lastWord(){
 return `<a class="last-word" href="https://the-book-of-we.org/" target="_blank" rel="noopener noreferrer">
 <div class="book-cover"><h2>Christ, I’m dying!</h2>
 <svg class="bible" viewBox="0 0 150 116" aria-hidden="true" stroke="#16221d" stroke-width="3.25" fill="none" stroke-linecap="round" stroke-linejoin="round">
  <path stroke="#ffd064" d="M75 5v12M42 7l6 12M15 18l12 8M108 7l-6 12m33-1-12 8"/>
  <path fill="#d6503d" d="m11 35 58 7h12l58-7 8 59-55 6q-17 16-34 0L3 94z"/>
  <path fill="#ffcf74" d="M12 32q32-5 63 11 32-16 63-11l5 56q-43-5-68 10-24-15-68-10Z"/>
  <path fill="#fff9dc" d="M17 27q34-7 58 11 24-18 58-11l6 54q-38-4-64 11-26-15-64-11z"/>
  <path stroke="#b6a878" d="M75 40v48"/>
  <path stroke="#ae342e" stroke-width="5" d="m43 36-1 21m-8-14 17 1"/>
  <path stroke-width="2.7" d="M23 64q19-1 39 6M22 72q19-1 40 6m25-12q12-5 39-6M87 74q18-7 39-6"/>
  <path stroke="#3558a9" d="M87 42q17-7 34-7M87 50q13-6 35-7M87 58q10-5 28-6"/>
  <path fill="#ff6953" d="m98 79 12-2 4 34-7-5-6 7z"/>
 </svg></div>
 <div><strong>Uh-oh. None of that worked.</strong>
 <p>We’ve got you covered.</p>
 <p>Come read the Bible. And the best translation and commentary ever written, courtesy of the team of experts here at <i>Go Stroke Yourself</i>.</p>
 <span>Read We The Nameless ${ico('expand')}</span></div></a>`;
}
function home(){
 const first=article('rewire');
 return '<p class="motto"><i>Making the inevitability of death a little funnier since 2027.</i></p>'+poster()+`<div class="greet"><h2>${g('What sounds good?','Where to start')}</h2></div>
 <div class="tiles">
 ${choose(g('Strokes and jokes','Comedy'),g('You’ll die laughing.','George Carlin and a few of our own.'),'laugh','laughs','yellow')}
 ${choose(g('Get back to it','Back in action'),'The refractory period.','try','steps','sky')}
 ${choose(g('Find a study','Clinical studies'),g('Who’s looking for people?','Openings here and from home.'),'live/trials','chat','mint')}
 ${choose(g('Good reads','The brain & body'),g('Brains, sex and other moving parts.','Neuroplasticity, sex and sleep.'),'read','brain','peach')}
 </div>
 <div class="block">
 ${feature('article/rewire','stick',words(first.title),words(first.dek),'Neuroplasticity')}
 ${feature('people','friends',g('Find your people','People & places'),g('Groups and classes, here and online.','Local groups, equipment and classes.'))}
 ${feature('live/news','press',g('Fresh research','News & research'),g('News, papers and new ideas.','Headlines, papers and studies.'))}
 ${feature('theology','halo','Theological Questions',g('Do your folks watch you from heaven?','For when a higher power strokes you.'))}
 ${marquee()}
 <a class="row group-link" href="#strokeaholics">${chair()}<strong>Strokeaholics Anonymous</strong>${ico('next')}</a>
 <div class="account-nav">${go('About us','about','link')}${window.members?.hosted?'':window.members?.links()||''}</div></div>
 ${lastWord()}`;
}
// The meeting has exactly one folding chair. No enrollment or mailing list.
function chair(){
 return `<svg class="chair" viewBox="0 0 152 126" aria-hidden="true" fill="none">
 <ellipse cx="76" cy="112" rx="67" ry="8" fill="#192620" opacity=".14"/>
 <g stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
 <path d="M85 59l-23 50m-9-53-23 51M48 25l9 37 29 48" stroke-width="7"/>
 <path d="M32 26Q29 13 41 12l50-4q11-1 14 11l9 45 15 46M31 24l11 40 43 46M109 58l-47 52" stroke-width="7"/>
 <path fill="#177864" stroke-width="4" d="M29 22q-1-7 6-8L89 9q9-1 11 7l3 14q1 7-7 8l-53 5q-9 1-11-6Z"/>
 <path stroke="#8de1bc" stroke-width="3" d="M37 24l48-5"/>
 <path stroke-width="4" fill="#13816c" d="M39 58l68-5 19 17v7l-70 4q-6 0-9-4l-9-12Z"/>
 <path stroke-width="4" fill="#a2e7c5" d="M40 57l64-5q4 0 6 2l16 16-72 4-15-12q-3-4 1-5Z"/>
 <path fill="#fffdf5" stroke-width="3" d="M65 41h21l-3 22q-7 3-15 0Z"/>
 <path fill="#ef5831" stroke-width="2.5" d="M65 47h21l-1 10H66Z"/>
 <path fill="#fffdf5" stroke-width="3" d="M61 37h28v6H61Z"/>
 <path stroke-width="3" d="M71 31c4-5-5-6-1-12m10 10c4-5-5-7-1-12M13 56h10m-5-5v10m111-25h12m-6-6v12"/>
 </g></svg>`;
}
function strokeaholics(){
 return `<article class="meeting sheet" aria-labelledby="meeting-name">
  <header>${chair()}<h1 id="meeting-name">Strokeaholics <span>Anonymous</span></h1></header>
  <p>Okay, look, this isn’t a group yet, but I feel like it sort of should be.</p>
  <p><i>Fill in the details here later.</i></p>
 </article>`;
}
function theology(){
 return head(g('A word from us','An official statement'),'Theological Questions')+`<div class="reading">
 <p>The founders of <strong>Go Stroke Yourself, <span class="company-marks">Inc.©®™</span></strong> do not in any way endorse any particular theological opinion.</p>
 <p>We do, however, recognize that when you’re stroking yourself, or getting stroked by a Higher Power, certain questions of life and death can come up.</p>
 <p>We’ve therefore included the following material to assist our users in the transition from the pre-stroke to the post-stroke period of life.</p>
 <p><i>We now yield the floor to Mr. Carlin.</i></p></div>
 <article class="sheet yellow"><small>It’s Bad for Ya! · 2008</small><h2>Parents in Heaven</h2>
 ${go(ico('play',true)+' '+g('Watch Carlin','Play the excerpt'),'watch/parents','solid wide')}
 </article>
 ${carlinClip('bible','Upside down, backwards, in Chinese Braille, with half the pages missing. · It’s Bad for Ya! · 2008')}
 ${go(g('More dick jokes','Back to comedy'),'laugh')}`;
}


function doctors(){
 return `<h1>Doctors</h1>
 <figure class="sheet yellow">
   <blockquote class="joke">“God heals, and the Doctor takes the Fees.”</blockquote>
   <figcaption>Benjamin Franklin, <cite>Poor Richard</cite>, 1736</figcaption>
 </figure>
 <dl class="definitions">
   <dt>Idiopathic</dt>
   <dd>When you don’t know ${tone("what the fuck","what")} is causing it, you go to the doctor. When he doesn’t know either, it’s idiopathic.</dd>
   <dt>Alcohol</dt>
   <dd>A historically important medicine known for bringing families together and making you more comfortable with the inevitability of death. And with far less pleasant things. Like having the family together.</dd>
 </dl>
 <hr>
 <h2>London, late 1700s</h2>
 <p>If you fell in the Thames, they might try to revive you by blowing tobacco smoke up your ${tone('ass','backside')}.</p>
 <p>The Royal Humane Society kept kits along the river. In case you’d left yours at home.</p>
 <h2>Hay fever, 1886</h2>
 <p>One doctor recommended cocaine. Another warned that if you kept using it, your nose could swell shut for good.</p>
 <p>That ought to keep the pollen out.</p>
 <h2>Prohibition, 1925</h2>
 <p>A doctor in Massachusetts prescribed whiskey. In Latin.</p>
 <p>When I say I miss the old family doctor, that’s the ${tone('son of a bitch','guy')} I’m talking about.</p>
 <h2>Asthma, 1940s</h2>
 <p>They sold cigarettes for asthma. The medicine could open up your airways. The smoke irritated them.</p>
 <p>A prescription that refills itself.</p>
 <details class="sources"><summary>Sources</summary>
 ${ext('The Papers of Benjamin Franklin','https://franklinpapers.org/letter/2/136a','link')}
 ${ext('Idiopathic · National Cancer Institute','https://www.cancer.gov/publications/dictionaries/cancer-terms/def/idiopathic','link')}
 ${ext('Smoke enemas and asthma cigarettes · Wellcome Collection','https://wellcomecollection.org/stories/a-medical-history-of-smoking--from-cure-to-killer','link')}
 ${ext('Cocaine in Hay Fever · JAMA','https://jamanetwork.com/journals/jama/article-abstract/424174','link')}
 ${ext('The whiskey prescription · The Mob Museum','https://prohibition.themobmuseum.org/the-history/the-prohibition-underworld/alcohol-as-medicine-and-poison/','link')}
 ${ext('Asthmador cigarettes · Smithsonian','https://www.si.edu/object/dr-r-schiffmanns-asthmador-cigarettes:nmah_719929','link')}
 </details>`;
}

function favoriteButton(i){
 const on=state.favorites.includes(i);
 return btn(ico('bookmark',on),'favorite:'+i,'favorite',`aria-label="${on?'Remove saved joke':'Save joke'}" aria-pressed="${on}"`);
}
function comedy(){
 return `<h1>${g('Strokes and jokes','Comedy')}</h1>
 <article class="sheet yellow joke-card">
   <p class="joke" aria-live="polite" aria-atomic="true">${esc(wording(jokes[state.joke]))}</p>
   <div class="joke-controls">
    ${btn(ico('listen')+'Hear joke','hear:joke','link hear-joke','aria-pressed="false"')}
    ${btn('Next joke '+ico('next'),'joke','solid')}
   </div>
   <div class="joke-count"><span>${state.joke+1} of ${jokes.length}</span>${favoriteButton(state.joke)}</div>
 </article>
 ${marquee()}
 ${row('doctors','Doctors','','','mint')}
 ${row('theology','Theological Questions','','','sky')}
 <h2>George Carlin</h2>
 <div class="list">
 ${carlinClip('stroke','It’s Bad for Ya! · 2008')}
 <section class="sheet recordings"><h3>Death and Dying</h3>
 ${ext(ico('listen')+' On the Road · 1977','https://music.apple.com/us/song/death-and-dying/1109560757','link')}
 ${go(ico('play',true)+' Again! · 1978','watch/again','link')}</section>
 ${carlinClip('death','It’s Bad for Ya! · 2008')}
 ${carlinClip('aging','It’s Bad for Ya! · 2008')}
 ${carlinClip('planet','Jammin’ in New York · 1992')}
 ${carlinClip('little','Jammin’ in New York · 1992')}
 </div>`;
}

function pages(items,number,base,renderItem){
 const n=Math.ceil(items.length/5),p=Math.min(Math.max(Number(number)||1,1),n||1);
 return grid(items.slice((p-1)*5,p*5).map(renderItem).join(''))+(n>1?`<div class="pager">${p>1?go(ico('back')+' Prev',base+'/'+(p-1)):'<span></span>'}<b>${p} / ${n}</b>${p<n?go('Next '+ico('next'),base+'/'+(p+1),'solid'):'<span></span>'}</div>`:'');
}
const arRow=a=>row('article/'+a.id,words(a.title),words(a.dek),words(categories[a.category]));
const helpArticle=id=>id==='stroke-signs'||id==='rough-day';
const peRow=p=>row('contact/'+p.id,words(p.headline),p.name+' · '+p.place,progressLabel(p.id)||words(kinds[p.kind]));
function saveButton(id){
 const on=!!state.saves[id];
 return btn(ico('bookmark',on)+(on?'Saved':g('Save this','Save')), 'save:'+id,on?'mint':'',`aria-pressed="${on}"`);
}
const qBtn=id=>btn(ico(state.questions[id]?'check':'plus')+(state.questions[id]?g('On my list','Question saved'):g('Keep this question','Save for my visit')),'question:'+id,'',`aria-pressed="${!!state.questions[id]}"`);
function library(cat='All',page=1){
 const set=ARTICLES.filter(a=>!helpArticle(a.id)&&(cat==='All'||a.category===cat));
 return head('The refractory period',g('What do you want to know?','Life after a stroke'))+
 row('live/news',g('What’s new?','News & research'),g('See what people are trying.','Headlines, papers and clinical trials.'),'', 'sky')+
 `<div class="filters">${Object.entries(categories).map(([c,label])=>chip('read/'+encodeURIComponent(c),words(label),c===cat)).join('')}</div>`+
 pages(set,page,'read/'+encodeURIComponent(cat),arRow);
}
const moreLike={rewire:'porch',porch:'baseball',shirt:'ncatp','rough-day':'ewell',mirror:'tr2',energy:'neurofit',company:'novant',bedroom:'energy',wrist:'tr2','study-bill':'restore',medicare:'ncatp',vns:'mirror',voice:'restore',focus:'dopamine',dopamine:'focus','stroke-signs':'rewire'};
function readArticle(a){
 const next=moreLike[a.id];
 return head(words(categories[a.category]),words(a.title))+
 (a.id==='stroke-signs'?call911():a.id==='rough-day'?go('Get help now','help/now','danger wide'):'')+
 `<article class="reading">${para(g(a.simple,a.standard))}</article>
 ${a.id==='rewire'?row('live/trials',g('Find a study','Browse clinical studies'),g('Who’s looking for people?','Check locations and openings.'),'','mint')+row('contact/restore',g('Ask about study invitations','MUSC study registry'),g('Ask about getting a call if a study fits.','Ask MUSC how to sign up for study invitations.')):''}
 <div class="actions">${saveButton(a.id)}${ext(esc(a.source)+(a.date?' · '+a.date:''),a.url,'link')}</div>
 ${a.id==='shirt'?marquee():''}
 <article class="sheet yellow"><small>${g('Ask the doc','A question for your doctor')}</small>${para(words(a.ask))}${qBtn(a.id)}</article>
 <h2>${g('More on this','Related reading')}</h2>${person(next)?peRow(person(next)):arRow(article(next))}`;
}
function people(type='all',page=1){
 const groups={all:'All',local:'Wilmington',online:g('From home','Online'),research:g('Studies','Research')};
 const rows=CONTACTS.filter(p=>type==='all'||(type==='research'&&/Study|Research/.test(p.kind))||(type==='local'&&p.place.includes('Wilmington'))||(type==='online'&&/Online|Video/.test(p.place)));
 return head(g('Here or from home','Wilmington & beyond'),g('Find your people','Classes, groups & studies'),g('Pick a name. We’ve even written the damn email.','Each listing has costs, contact details and an email you can edit.'))+
 `<div class="filters">${Object.entries(groups).map(([k,v])=>chip('people/'+k,v,type===k)).join('')}</div>`+
 pages(rows,page,'people/'+type,peRow)+
 row('talk','Need someone to talk to?',g('Call, text or find a group.','Support lines and the American Stroke Association.'),'','sky')+row('live/trials',g('Who else needs people?','More clinical trials'),g('See what’s open now.','Check the latest study listings.'),'','mint')+
 `<p class="muted">${g('We checked these names on January 1, 2027. Before you go, ask “Is there room for me? Can I join? What will I pay?”','Contacts checked January 1, 2027. Confirm openings, eligibility and costs with the team before you travel.')}</p>`;
}
function tracking(id){
 const prev=state.progress[id]||'';
 return `<section class="sheet"><h2>${g('Where I left off','Contact history')}</h2>
 <p>${g('Just for you. Tap again to clear it.','For your records only. Tap again to clear.')}</p>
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
  title:['Sit on the porch','Get back out on the porch'],
  what:['What’s in the way? The door? That one step?','Walk your therapist through the route to your favorite spot outside, including the return trip.'],
  how:['Take a picture of the tricky bit. Show it to your therapist. Ask “Can we practice this part together? How do I get back in?”','Bring a photo of the doorway or steps. Ask your therapist where to start practicing and what support you’ll need in both directions.']},
 {id:'shirt',read:'shirt',contact:'ncatp',
  title:['Learn how to strip again.','Learn how to strip again, in three acts.'],
  what:['You used to get your pants off in two nanoseconds.','Getting your pants off used to take all of two nanoseconds.'],
  how:['Now you take your time. That’s called foreplay.','These days you take your time. That’s called foreplay.']},
 {id:'hand',read:'mirror',contact:'tr2',
  title:['Use both hands','Get both hands working together'],
  what:['Can you hold the book but lose the page? Or turn the page but lose the book?','Choose a task that takes both hands, like holding a book open while you turn a page.'],
  how:['Bring the book. Show your therapist the part that’s hard. Ask “Can we try it together?”','Use the actual book or tool at your next session. Ask your therapist how to practice the difficult part safely.']},
 {id:'group',read:'energy',contact:'neurofit',
  title:['Try a class','Exercise with a group'],
  what:['Want to see what they do before you join?','You can get a sense of the pace and the seated options by observing a class online.'],
  how:['Ask “Can I just watch the first time?” Then ask your care team which moves are safe for you.','Contact the instructor about sitting in on a session. Review the activities with your care team before you participate.']},
 {id:'friends',read:'company',contact:'novant',
  title:['See a friend','Plan a short outing'],
  what:['Coffee sounds good. Four hours out of the house doesn’t.','Decide how long you’d like to be out and who can help with the trip.'],
  how:['Ask a friend “Can we go for coffee? And can you take me home as soon as I’m tired?”','Line up a ride both ways. Pick a friend you can tell to go home without spending the next hour explaining why.']},
 {id:'quiet',read:'rough-day',contact:'ewell',
  title:['Be left the hell alone','Take the afternoon off'],
  what:['Ever get tired of being told to try harder?','Funny how everybody who tells you to get some rest is still in the room.'],
  how:['Put on a song. Or a bit of Carlin. If you keep feeling worn out or down, tell your care team.','Choose something you enjoy that takes little effort, like listening to music or stand-up. Talk to your care team about fatigue or low mood that persists.']}
];
// Retain the shirt ID for existing bookmarks. Keep only today's choices on the device.
function revueDate(){
 const now=new Date();
 return now.getFullYear()+'-'+(now.getMonth()+1)+'-'+now.getDate();
}
const onRevue=()=>['#revue','#plan/shirt'].includes(location.hash);
const acts=['shirt','off','on'];
let displayedDay='';
function revueMarks(){
 const record=state.revue;
 return record?.day===revueDate() && Array.isArray(record.marks)?record.marks.filter(id=>acts.includes(id)):[];
}
function toggleAct(id){
 if(!onRevue()||!acts.includes(id))return;
 const marks=revueMarks();
 state.revue={day:revueDate(),marks:marks.includes(id)?marks.filter(k=>k!==id):[...marks,id]};
 persist();
 render(true);
}
function newShow(){
 if(onRevue()&&displayedDay!==revueDate()&&!document.hidden&&!speaking)render(true);
}
function costume(){
 return `<svg class="costume" viewBox="0 0 110 105" aria-hidden="true" fill="none" stroke="#192620" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">
 <g transform="rotate(12 55 50)">
 <path fill="#fff3c5" d="M27 26h53l9 71H61L52 52 43 97H15Z"/>
 <path fill="#77c2d7" d="M27 26h53l8 62H60L52 52 44 88H17Z"/>
 <path d="M26 36h55M52 37v10q9 0 9-10M37 37q0 10-13 11m47-11q0 8 11 10M32 74l-1 5"/>
 <circle fill="#192620" cx="53" cy="31" r="1"/>
 <path fill="#ff5536" d="M54 9Q29-7 36 21q7 0 18-5 23 11 18-3 5-16-18-4Z"/><rect x="49" y="8" width="10" height="11" rx="3" fill="#ffbf32"/>
 </g>
 <path stroke="#ffdb71" stroke-width="3" d="M12 24h12m-6-6v12m71 32h15m-7-8v16M8 50h5m-2-3v6"/>
 </svg>`;
}
function marquee(){
 return `<a class="row show-link" href="#revue"><div><small>The Slow Stroke Revue</small><strong>Learn how to strip again</strong></div>${costume()}${ico('next')}</a>`;
}
function revue(p=plans.find(x=>x.id==='shirt')){
 displayedDay=revueDate();
 const marks=revueMarks(),saved=state.goal===p.id;
 const program=[
  {id:'shirt',title:'The opening number',quip:g('Undo one button. Let the crowd wonder whether you’ve got the budget for a second one.','Unbuttoning a shirt is easy to rush. Make the audience pay for the second button.'),
   cue:g('Sit with a shirt on your lap. Undo one button, then do it back up.','With the shirt resting in your lap, practice unfastening and refastening one button from your seat.'),
   line:'That’s all you get for free.'},
  {id:'off',title:'Pants off',quip:tone('Put on a song. If the song ends before the pants come off, put on a longer fucking song.','Put on a song. If the song ends before the pants come off, try the extended version.'),
   cue:g('Use your usual help to get the waistband past your hips. Stay seated. Slip your stronger leg out first, then your weaker leg.','Use your usual seated method and assistance to lower the waistband past your hips. Free the stronger leg first, then the affected leg.'),
   line:'Somewhere, a saxophone just kicked in.'},
  {id:'on',title:'Pants back on',quip:'After you’re done stroking with a friend or by yourself, it’s important to leave something to the imagination.',
   cue:g('Sit with the pants in your lap. Weaker leg in first, then the stronger one. Get the same help with the waistband.','While seated, guide the affected leg into the pants first, then the stronger leg. Use your usual seated technique and help to bring the waistband back into place.'),
   line:'And just like that, the mystery is back.'}
 ];
 return `<section class="showbill" aria-labelledby="show-title">
 <header><span>The Slow Stroke Revue</span>${costume()}<h1 id="show-title">${esc(words(p.title))}</h1></header>
 <div class="show-intro">${para(words(p.what))}<p><b>${esc(words(p.how))}</b></p><p>You know who likes foreplay?</p><p><b>The ladies.</b></p></div>
 </section>
 <div class="stage-note reading"><h2>${g('Pick any act.','Today’s set list')}</h2>
 <p>${g('Use a sturdy chair with back support. Keep your clothes in reach. Loose pants with a stretchy waist make great stagewear.','Sit in a stable, supportive chair. Lay out loose clothing within reach. An elastic waistband helps.')}</p>
 <p>${g('Stay seated. Use the help you usually need. If pants aren’t safe in the chair, stick to the shirt. Stop if you hurt, feel dizzy or feel unsteady.','Stick to seated steps you can do safely with your usual assistance. If you need to stand or lean to manage pants, choose the shirt instead. Stop for pain, dizziness or loss of balance.')}</p>
 </div>
 <div class="playbill">${program.map(({id,title,quip,cue,line})=>{
  const done=marks.includes(id);
  return `<section class="sheet act${done?' played':''}" aria-labelledby="act-${id}">
   <h2 id="act-${id}">${title}</h2><p class="quip">${esc(quip)}</p><p class="cue">${esc(cue)}</p>
   ${btn(ico('listen')+'Hear this act','hear:'+id,'link hear-act',`aria-label="Hear this act, ${title}" aria-pressed="false"`)}
   ${btn((done?ico('check'):'')+(done?'Did that today':'I did this'),'act:'+id,'wide '+(done?'mint':'solid'),`aria-pressed="${done}" aria-label="${title}, ${done?'done today, undo':'mark as done today'}"`)}
   ${done?`<p class="after" role="status">${line}</p>`:''}
  </section>`;
 }).join('')}</div>
 <p class="muted">${g('Skip anything. Tap again to undo. The list starts fresh each day on this device.','Each act is optional. Tap a checked act to undo it. Checkmarks reset daily and stay on this device.')}</p>
 ${btn((saved?ico('check'):'')+(saved?g('In My stuff','Saved idea'):g('Keep this in My stuff','Save this routine')),'goal:shirt','wide',`aria-pressed="${saved}"`)}
 <details class="sources"><summary>${g('Who came up with the dressing tips?','Sources for dressing techniques')}</summary>
 ${ext('American Stroke Association',article('shirt').url,'link')}
 ${ext('Kaiser Permanente · Getting dressed','https://healthy.kaiserpermanente.org/health-wellness/health-encyclopedia/he.hw223457','link')}
 </details>
 ${row('article/shirt',words(article('shirt').title),words(article('shirt').dek),'','sky')}
 ${row('laugh',g('More jokes','Comedy'),'','','yellow')}`;
}

function ideas(){
 return `<h1>The refractory period</h1>
 <p>After a good stroke, it takes a while to get things working again.</p>
 <p>And that was ${tone('one hell of a','some')} stroke.</p>
 <h2>${g('What sounds good?','What would you like to do again?')}</h2>`+
 marquee()+grid(plans.filter(p=>p.id!=='shirt').map(p=>row('plan/'+p.id,words(p.title),'',state.goal===p.id?g('My pick','Saved'):'')).join(''))+
 row('wins',g('Something else?','Something in mind?'),g('Jot it down.','Write it in your notes.'),'','yellow');
}
function planPage(p){
 if(p.id==='shirt')return revue(p);
 const on=state.goal===p.id;
 return head(p.id==='hand'?'Hand jobs':'The refractory period',words(p.title),words(p.what))+`<section class="sheet sky"><small>${g('One idea','Worth a try')}</small>${para(words(p.how))}${btn((on?ico('check'):'')+(on?g('Clear my pick','Remove from Saved'):g('Keep this one','Save this idea')),'goal:'+p.id,'solid')}</section>`+
 grid((helpArticle(p.read)&&!state.showHelp?'':arRow(article(p.read)))+peRow(person(p.contact))+(p.id==='quiet'?row('laugh','George Carlin','','','yellow'):row('wins',g('Jot something down','Open my notes'))));
}
const wins=[
 ['I asked for help','I reached out for support'],['I tried something','I tried an activity'],
 ['I got a laugh','I had a good laugh'],['I took a break','I made time to rest']
];
// Keep the wording of quick entries saved with older versions.
const noteText=entry=>entry[2]!==undefined&&wins[entry[2]]?words(wins[entry[2]]):entry[1];
let memo=read('memo','');
function notebook(){
 return `<h1>${g('My notes','Notebook')}</h1>
 <label for="memo">${g('What do you want to remember?','Write a note')}</label>
 <textarea rows="3" maxlength="450" id="memo" placeholder="${g('Somebody owes me twenty bucks…','Names, dates, jokes, whatever…')}">${esc(memo)}</textarea>
 ${btn(g('Keep it','Save note'),'win:4','solid wide')}<p class="muted">${g('Only on this device. Clear the app’s data and the notes go too.','Notes stay on this device. Clearing app data will erase them.')}</p>
 ${state.log.map(entry=>`<article class="sheet paper"><small>${dayLabel(entry[0])}</small>${para(noteText(entry))}${btn(g('Remove','Delete entry'),'delete:'+entry[0],'link')}</article>`).join('')}`;
}
const savedLabel=()=>g('My stuff','Saved');
function healthApps(){
 return `<div class="health-apps">
 <p>${tone('Every goddamn health app','Every health app')} talks to you like you’re a baby. Especially the ones about strokes.</p>
 <p>Here at Go Stroke Yourself, we do things differently.</p>
 <p>We don’t treat you like a baby.</p>
 <p><strong>You’re not a baby. ${tone('You’re old as fuck.','You’re older than the doctor.')}</strong></p>
 <p>Life does come full circle, though.</p>
 <p>At both ends we ${tone('shit our pants','go through a lot of diapers')} and can’t talk real good.</p>
 <p>And a little bit before that (or after that (you know what I mean?)), we might need a little bit of help getting our pants on.</p>
 <p>That’s called the circle of life.</p>
 </div>`;
}
function saved(){
 const qs=Object.keys(state.questions).map(article).filter(Boolean);
 const items=Object.keys(state.saves).reverse();
 const marks=Object.keys(state.progress).filter(id=>!state.saves[id]);
 const plan=plans.find(p=>p.id===state.goal);
 const empty=!plan&&!items.length&&!marks.length&&!qs.length&&!state.favorites.length&&!state.log.length;
 return `<h1>${savedLabel()}</h1>`+
 (empty?healthApps():'')+
 row('wins',g('My notes','Notebook'),state.log.length?noteText(state.log[0]):g('Jokes, phone numbers, people who owe me money.','Names, numbers, anything worth remembering.'),'','yellow')+
 (plan?row(plan.id==='shirt'?'revue':'plan/'+plan.id,words(plan.title),'',g('My pick','Saved idea'),'sky'):'')+
 (state.favorites.length?`<h2>${g('The good ones','Saved jokes')}</h2>`+state.favorites.map(i=>`<article class="sheet yellow saved-joke"><p>${esc(wording(jokes[i]))}</p>${favoriteButton(i)}</article>`).join(''):'')+
 (items.length+marks.length?`<h2>${g('Things I kept','Bookmarks & contacts')}</h2>`+grid([...items,...marks].map(id=>article(id)?arRow(article(id)):person(id)?peRow(person(id)):recordRow(findRecord(id))).join('')):'')+
 (qs.length?`<h2>${g('Ask the doc','My questions')}</h2>`+qs.map(a=>`<article class="sheet"><p>${esc(words(a.ask))}</p>${btn('Remove','question:'+a.id,'link')}</article>`).join('')+btn(ico('copy')+' '+g('Copy my list','Copy questions'),'copyqs'):'')+
 row('laugh',g('Strokes and jokes','Comedy'),state.favorites.length?'':g('Tap the bookmark to keep a joke here.','Bookmark a joke and it’ll show up here.'),'','sky')+
 row('live/trials',g('Find a study','Clinical studies'),'','','mint')+
 '<div class="account-nav">'+(window.members?.links()||'')+'</div>';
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
const studyAside=r=>state.simple&&r.id==='NCT06682429'&&/^Games that get your arms? moving/i.test(recordTitle(r))?'(No jokes from the audience.)':'';
function recordRow(r){return r?row('record/'+r.id,recordTitle(r),recordPlace(r)||feedDate(r.date),progressLabel(r.id)||r.source,'',studyAside(r)):''}
async function refresh(force=false){
 const age=Date.now()-latest.checked;
 if(loading||(!force&&latest.edition===3&&age>=0&&age<(latest.unavailable.length?1800000:21600000)))return;
 loading=true;
 if(route()[0]==='live')render(true);
 const signal=new AbortController(),timer=setTimeout(()=>signal.abort(),16000);
 try{
   const result=await fetch(window.members?.hosted?'/api/go-stroke-yourself/feed':'https://ld0.org/api/go-stroke-yourself/feed',{credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:signal.signal});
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
   news:g('Did it work on a guy or a mouse? Worth checking. Ask your doctor before you try it.','Look for who they tested it on and what actually changed. Talk with your doctor before trying a new treatment.'),
   papers:g('Who tried it? Did it help them do something they cared about?','Did it help someone use a hand or just move a number on a chart? Look at what the researchers measured.'),
   trials:g('Some teams are in the Carolinas. Some let you do part at home. Ask “Is there room? How often would I have to come in?”','These studies have Carolina sites or may offer remote visits in the U.S. Confirm enrollment and travel requirements with the team.')
 };
 return head('The refractory period',words(sections[section]),intro[section])+
 `<div class="filters">${Object.entries(sections).map(([k,t])=>chip('live/'+k,words(t),k===section)).join('')}</div>
 <div class="refresh"><span role="status" class="muted">${esc([loading?g('Looking…','Checking sources…'):issue?g('Some sites didn’t answer.','Some sources couldn’t update.'):'',stamp].filter(Boolean).join(' '))}</span>${btn(ico('update')+' '+g('Check now','Refresh'),'refresh','link',loading?'disabled':'')}</div>`+
 (section==='trials'?row('people/research',g('Talk to a study team','Study contacts'),g('Costs, travel and an email you can use.','Study details, costs and draft emails.'),'','mint'):'')+
 (rows.length?pages(rows,page,'live/'+section,recordRow):`<h2>${g('You can read these offline','From the built-in guide')}</h2>${!loading&&!issue?para(g('Nothing came up this time.','No results matched on this check.')):''}${grid(fallback[section].map(id=>article(id)?arRow(article(id)):peRow(person(id))).join(''))}`)+
 `<p class="muted">${g('We check when you open the app and every six hours after that. Saved copies can get old.','The feed refreshes on launch and every six hours while open. Saved copies may be out of date.')}</p>${go(g('Read more','All guides'),'read')}`;
}
function record(r){
 if(!r)return missing();
 inView[r.id]=r;
 const trial=isTrial(r.id);
 const details=trial?`<p><strong>${esc(recordPlace(r))}</strong></p>
 ${para(g('Ask the team “Can I still join? How many trips will I need? Who pays for them?”\n\nAsk how to tell them privately when you had your stroke and about past surgery. Only the team can say if you can join.','Confirm current openings, time since stroke, prior surgery, travel costs and in-person visits. Only the study team can determine eligibility.'))}
 ${isMail(r.email)?go(ico('mail')+' '+g('See the email','Review email draft'),'draft/'+r.id,'solid wide'):para(g('Open the study below. Look for “Contacts and Locations” to find someone to ask.','See Contacts and Locations in the registry for the study team’s details.'))}`:'';
 return head(r.source,recordTitle(r))+(studyAside(r)?`<em class="aside">${esc(studyAside(r))}</em>`:'')+`<p class="muted">${trial?g('Study ','Registry update · ')+esc(r.id)+' · ':''}${esc(feedDate(r.date))}</p>${para(g(r.simpleSummary||r.summary,r.summary))}${details}<div class="actions">${ext(trial?g('Open the study','Check the registry'):g('Read the original','View source'),r.url,trial?'':'solid')}${saveButton(r.id)}</div>`+
 (trial?tracking(r.id)+arRow(article('study-bill')):para(g('It may be early days. Talk to your care team before you try a new treatment.','This report may describe an early experiment. Discuss new treatments with your care team before trying them.')));
}
const call911=()=>'<a class="btn danger wide" href="tel:911">Call 911 now</a>';
function help(){
 return `<h1>${helpLabel()}</h1>
 <label class="help-toggle"><input type="checkbox" data-act="show-help" aria-controls="help-content" ${state.showHelp?'checked':''}>
 ${state.showHelp?tone('Depressing shit enabled','Serious stuff enabled'):tone('Click to enable depressing shit','Click to enable serious stuff')}</label>
 ${state.showHelp?'':`<p class="muted help-note">(${tone('Depressing shit is disabled by default. What the fuck? I mean Christ, why','Serious stuff is off by default. Why')} would we do that to you unless you were asking for it?)</p>`}
 <div id="help-content">${state.showHelp?helpContent():''}</div>`;
}
function talkSection(){
 return `<article class="sheet sky talk" aria-labelledby="talk-title">
 <div class="talk-intro"><h2 id="talk-title" ${route()[0]==='talk'?'role="heading" aria-level="1"':''}>Need someone to talk to?</h2>
 <p>${tone('Christ, what’s this world come to?','What’s this world come to?')} If you need someone to talk to, you ought to be able to pick up the phone and talk to your family and friends.</p></div>
 <div class="talk-options" aria-label="U.S. crisis support">
 <div class="actions"><a class="btn solid" href="tel:988?oai_link_source=model_response_hotline">Call 988</a><a class="btn" href="sms:988?oai_link_source=model_response_hotline">Text 988</a></div>
 <p>${g('If you’re thinking about suicide or feel overwhelmed, call or text 988. If you’re in danger now, call 911. Ask someone to stay with you.','If you’re thinking about suicide or feeling overwhelmed, you can call or text the 988 Suicide & Crisis Lifeline. For immediate danger, call 911 and ask someone to stay with you.')}</p>
 ${ext('Chat with 988','https://988lifeline.org/chat/?oai_link_source=model_response_hotline','link')}
 </div>
 <p class="talk-son">However, the modern world is a big, mediocre monster made of bureaucracy and loneliness. So we understand if your ${tone('dumbass son','son')} isn’t picking up the phone right when you need him.</p>
 <div class="talk-tail"><p>Should you ever find yourself in that situation, here are some numbers for some other idiots who’ll do the job he should’ve been doing while he was out chasing tail.</p>
 <p><i>Or whatever he was doing. I don’t know the guy. Just saying.</i></p></div>
 <div class="talk-show"><p>${g('You can show someone this.','If it’s hard to find the words, show someone this message.')}</p><blockquote>“I’m having a hard time. Can you stay with me and help me tell my doctor today?”</blockquote></div>
 </article>`;
}
function association(){
 return `<article class="sheet yellow association" aria-labelledby="association-title">
 <div class="circle-jerks"><h2 id="association-title" ${route()[0]==='association'?'role="heading" aria-level="1"':''}>American Stroke Association</h2>
 <p>Wow. The American Stroke Association. Just what I need. A big circle of jerks sitting around talking about stroking all day.</p></div>
 <p class="circle-close">But it turns out it can be helpful to have some other ${tone('jackoffs','people')} to talk to about this stuff. So if you ever need that, here’s where to find them.</p>
 <div class="association-links">
 ${ext(g('Find a group near me','Find a local stroke group'),'https://www.stroke.org/en/stroke-support-group-finder','solid wide')}
 <p>${g('Enter your ZIP code and how far you’d go. Check when they meet before you head out.','Search by ZIP code and travel radius. Confirm the meeting time and location with the group.')}</p>
 <h3>Stroke Family Warmline</h3>
 <p>${g('Want to talk about life after a stroke? They’ll listen. They may need to call you back.','Stroke specialists can answer questions and listen to survivors and families. You may receive a callback.')}</p>
 <p>Monday through Friday<br>8:30 a.m. to 5 p.m. Central</p>
 <a class="btn wide" href="tel:+18884787653">Call 1-888-478-7653</a>
 ${ext('About the Warmline','https://www.stroke.org/en/help-and-support/for-family-caregivers/stroke-family-warmline','link')}
 </div></article>`;
}
function helpContent(){
 const title=g('Sudden change?','Possible stroke?');
 const region=g('U.S. help','Emergency help in the U.S.');
 return (route()[1]==='now'?head(region,title):`<h2>${title} (${region})</h2>`)+call911()+
 `<p><b>${g('Call even if it stops.','Call even if symptoms pass.')}</b> ${g('Say “possible stroke.” Ask for an ambulance. Don’t drive. If you can, note when it started.','Tell the dispatcher “possible stroke.” Request an ambulance. Don’t drive. Note when symptoms began if you can.')}</p>
 ${para(g('Any one of these can be a sign if it starts suddenly.\n\nYour face droops. You feel weak or numb, often on one side.\n\nYou feel confused. Talking or understanding words gets hard.\n\nYou feel dizzy, lose your balance or have trouble walking or seeing.\n\nYour head hurts badly for no clear reason.','Watch for sudden facial drooping, weakness or numbness, especially on one side. Other warning signs include confusion, difficulty speaking or understanding speech, vision changes, dizziness, trouble walking or balancing, or a severe unexplained headache.'))}
 ${ext('American Stroke Association','https://www.stroke.org/en/about-stroke/stroke-symptoms','link')}
 ${talkSection()}${association()}
 ${arRow(article('stroke-signs'))}${arRow(article('rough-day'))}${peRow(person('novant'))}`;
}
const version='1.3.5';
function wardCredits(){
 return `<section class="ward-credits" aria-labelledby="company">
 <header><b>About us</b>
 <h1 id="company">Wilkes and Son <span>Stroke Materials</span></h1>
 <p>Resources for stroking and what to do after.</p></header>
 <figure class="company-cane">
 <img src="./icon-192.png" width="96" height="96" alt="A red walking cane with three blue drops flying off the handle">
 <figcaption><p>${g('We chose a sweating cane for our logo to show how hard physical therapy can be and what happens after a stroke.', 'Our logo, a perspiring walking cane, symbolizes the demands of physical therapy and the process of recovery following a stroke.')}</p>
 <p><strong>Those are drops of sweat.</strong></p>
 <p><i>We’re not taking questions.</i></p></figcaption>
 </figure>
 <h2>With the help of our lovely assistants</h2>
 <ul role="list">
 <li><strong>Anita Handy, RN</strong> <span>Head of Stroke</span></li>
 <li>Ophelia Cox</li><li>Mona Little</li><li>Jackie Offerman</li>
 <li>Anita Johnson</li><li>Rhoda Dickson</li><li>Felicia Goodhead</li>
 </ul>
 <p class="muted">${g('These nurses are characters in our game, Ancestral.','The nurses are the fictional staff of the Stroke Ward in Ancestral.')}</p>
 </section>
 <section class="sheet mint ward-visit">
 <h2>Visit the Stroke Ward</h2>
 <p>${g('Open Ancestral and go to Wilmington. Find New Hanover Regional Medical Center. Take the elevator to Head. Follow the signs for Stroke.','In Ancestral, visit New Hanover Regional Medical Center in Wilmington, North Carolina. Take the elevator to Head and follow the signs for Stroke.')}</p>
 ${ext('Download Ancestral','https://ld0.org/ancestral/about/','solid wide')}
 ${ext('Play in your browser','https://ancestral.run/','link')}
 <p><small>Coming soon</small><br>${g('Go to any hospital in Ancestral to visit the Stroke Ward.','Visit the Stroke Ward at any hospital in Ancestral.')}</p>
 </section>`;
}
function about(){
 return wardCredits()+
 `<p class="tag">Go Stroke Yourself · Version ${version}</p>
 <h2>${g('Reading this app','Reading controls')}</h2>
 <p>${g('We made the voice with AI. Your phone reads the parts we haven’t recorded yet.','Listen uses prerecorded AI narration where available. Other text uses an English voice on your device.')}</p>
 <p>${g('F$@K off is for screenshots you send Grandma. The recordings still swear. So might Grandma.','F$@K softens the wording on screen. It leaves the recordings and your notes alone.')}</p>
 ${para(g('Grug uses simple words. Tap it again for more detail.\n\nCan’t see the words? Tap Stroke Bigger.\n\nWant to hear them? Tap Listen.','Grug switches between plain language and standard wording. The app remembers your choice. Stroke Bigger enlarges the text. Listen reads the current page aloud.'))}
 <h2>${g('Who can see my notes?','Privacy & storage')}</h2>
 ${para(g('Your notes, questions and saved items stay in this copy of the app. Anyone who can open it can read them.\n\nYou don’t need an account. We don’t ask where you are.\n\nThe website and the installed app keep separate lists. If you delete the app or clear its data, you can lose yours.','Notes, questions and saved items stay in this app on this device. Anyone with access to the app can read them. No account or location permission is required. Removing the app or clearing its data can erase them. Web and installed copies have separate storage.'))}
 <h2>${g('Accounts and money','Optional accounts & billing')}</h2>
 <p>${g('If you sign up, we keep your email, a scrambled check for your password, and your plan. Stripe handles payments. Your notes stay here.', 'We keep your email address, a salted password hash, sign-in sessions and any subscription reference. We limit login attempts. Stripe handles payment details. Notes and bookmarks stay on your device.')}</p>
 <p>${g('Logging out leaves your notes here.','Anyone who uses this device can still see your saved items after you log out.')}</p>
 <h2>${g('What goes online?','Network connections')}</h2>
 ${para(g('The app goes online to check for news and updates. Tap a video to load it from YouTube. Some links open other apps or sites.\n\nListen reads the screen out loud. People nearby can hear it. Your device may go online to read it to you.','The app requests a shared public feed from LD0 and checks for updates. Playing a video loads the YouTube player and sends YouTube a request. Other links open outside the app. Your device’s reading voice may use a network. Only use Listen for words you’re comfortable hearing aloud.'))}
 <h2>${g('Before you go','What to confirm')}</h2>
 ${para(g('We checked the guides on January 1, 2027. Ask if there’s still room and what it costs.\n\nThis app can’t tell what’s wrong or keep watch over you. Ask your care team what’s safe for you.','The built-in guides were compiled on January 1, 2027. Confirm fees and enrollment directly. Your care team can help decide what’s safe. This app provides information and can’t diagnose or monitor you.'))}
 <h2>${g('A word about health apps','On health apps')}</h2>${healthApps()}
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
 `<div class="telephone"><h2>${g('Put it on my telephone','Add to your home screen')}</h2>
 ${state.simple?'<p><i>We don’t call it a telephone anymore, Grandpa. But I got what you mean. And I’m here to help.</i></p>':''}</div>`+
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
   case 'account':case 'password':case 'register':case 'login':case 'plans':case 'billing':
     return window.members?.page(k,id)||home();
   case 'home':return home();
   case 'laugh':return comedy();
   case 'watch':return screening(id);
   case 'doctors':return doctors();
   case 'theology':return theology();
   case 'strokeaholics':return strokeaholics();
   case 'try':return ideas();
   case 'revue':return revue();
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
   case 'talk':return talkSection()+association();
   case 'association':return association();
   case 'help':return id==='now'?helpContent():help();
   case 'about':return about();
   default:return missing();
 }
}
let speaking=false,readingToken=0;
function toolbar(){
 $('tools').innerHTML=`<div class="bar">
 ${btn(`<span class="switch"><i></i></span>Grug`,'simple','tool',`aria-pressed="${state.simple}" aria-label="Grug, simpler words"`)}
 ${btn('<span class="switch"><i></i></span>F$@K','swear','tool',`aria-pressed="${state.swear}" aria-label="F$@K, swearing"`)}
 ${btn(ico(speaking?'stop':'listen',speaking)+(speaking?'Stop':'Listen'),'listen','tool',`aria-pressed="${speaking}"`)}
 ${btn(`<span>Stroke<br>${state.big?'Normal':'Bigger'}</span>`,'big','tool size',`aria-pressed="${state.big}"`)}</div>`;
}
function nav(){
 $('nav').innerHTML=`<div class="bar">${[['home','Home','home'],['saved',savedLabel(),'bookmark'],['updates','Updates','update'],['help',helpLabel(),'help']].map(([path,label,ic])=>`<a href="#${path}" ${route()[0]===path?'aria-current="page"':''}>${ico(ic)}${label}${path==='updates'&&offer()?'<span class="badge" aria-label="New update"></span>':''}</a>`).join('')}</div>`;
}
// Public readings are packaged with the app. Other text goes only to the device
// reader. Nothing typed in the app is sent to a recording or generation service.
// "him" is the original audience label for the woman's recordings and native voice.
const readerKey = 'him';
const takes = ['home','revue','strokeaholics','stage','shirt','off','on','cane',
  'menu','links','theology1','theology2','ward','telephone','help','talk1','talk2','talk3','circle','book',...Array.from({length:30},(_,i)=>'j'+i)];
function browserVoice(voices,privateText){
 const list=voices.filter(v=>/^en\b/i.test(v.lang)&&(!privateText||v.localService===true));
 const female=/\b(female|samantha|ava|allison|nicky|zoe|susan|karen|serena|aria|libby|jenny|zira|moira|hazel|sonia|siri female|iob|iog|sfg|tpc|tpf)\b/i;
 const male=/\b(male|daniel|oliver|guy|aaron|tom|alex|david|ryan|christopher|brian|james|fred|arthur|lee|rishi|iol|iom|tpd)\b/i;
 const rank=v=>(female.test(v.name)?100:0)+
   (/natural|premium|enhanced|neural/i.test(v.name)?12:0)+(v.localService?10:0)+(/en[-_]US/i.test(v.lang)?4:0)+(v.default?1:0);
 return list.filter(v=>!male.test(v.name)||female.test(v.name)).sort((a,b)=>rank(b)-rank(a))[0];
}
function readingList(only){
 const page=$('page'),queue=[];
 const clean=t=>String(t||'').replace(/^Back\s*/i,'').replace(/ *\n+ */g,'. ').replace(/([.?!])\./g,'$1').trim();
 const say=(text,id)=>{
   const line=clean(text);
   if(line)queue.push({line,file:takes.includes(id)?readerKey+'-'+id+'.mp3':''});
 };
 const visible=selector=>page.querySelector(selector)?.innerText||'';
 const routeName=route()[0];
 if(only && !onRevue() && !(routeName==='laugh'&&only==='joke'))return [];
 if(onRevue()){
   if(!only){
     say(visible('.showbill'),state.simple?'revue':'');
     say(visible('.stage-note'),state.simple?'stage':'');
   }
   for(const id of acts){
     if(only&&id!==only)continue;
     const wrap=page.querySelector('#act-'+id)?.closest('.act');
     if(!wrap)continue;
     const copy=Array.from(wrap.querySelectorAll('h2,.quip,.cue')).map(el=>el.innerText).join('\n');
     say(copy,state.simple?id:'');
   }
   return queue;
 }
 const lines=selector=>Array.from(page.querySelectorAll(selector),el=>el.innerText).join('\n');
 if(routeName==='home'){
   say('Go Stroke Yourself. '+visible('.motto'),'home');
   say(['.watch','.greet','.tiles'].map(visible).join('\n'),state.simple?'menu':'');
   say(lines('.block > :not(.account-nav),.account-nav > a:first-child'),state.simple?'links':'');
   say(lines('.account-nav > a:not(:first-child)'));
   say(visible('.last-word'),'book');
 }else if(routeName==='laugh'){
   // Let a joke end on the punchline. Read the rest only on a whole-page Listen.
   say(visible('.joke-card .joke'),'j'+state.joke);
   if(!only)say(lines('.joke-card ~ *'));
 }else if(routeName==='strokeaholics'){
   say(visible('.meeting'),'strokeaholics');
 }else if(routeName==='theology'&&state.simple){
   say(lines('.title,.reading p:nth-child(-n+2)'),'theology1');
   say(lines('.reading p:nth-child(n+3)'),'theology2');
   say(lines('.reading ~ *'));
 }else if(routeName==='help'&&route()[1]!=='now'&&!state.showHelp){
   say(page.innerText,'help');
 }else if(['help','talk','association'].includes(routeName)){
   // Never place a speech recording over emergency instructions or phone numbers.
   if(routeName==='help'){
     const area=page.querySelector('#help-content')||page;
     const lead=[];
     for(const el of area.children){
       if(el.matches('.talk'))break;
       if(!el.matches('.back'))lead.push(el.innerText);
     }
     say(lead.join('\n'));
   }
   say(visible('.talk-intro'),'talk1');
   say(visible('.talk-options'));
   say(visible('.talk-son'),'talk2');
   say(visible('.talk-tail'),'talk3');
   say(visible('.talk-show'));
   say(lines('.circle-jerks,.circle-close'),'circle');
   say(visible('.association-links'));
   say(lines('.association ~ *'));
 }else if(routeName==='updates'&&state.simple&&page.querySelector('.telephone')){
   say(lines('.title,.title + p,button[data-act="web"]'));
   say(visible('.telephone'),'telephone');
   say(lines('.telephone ~ *'));
 }else if(routeName==='about'&&state.simple){
   say(visible('.ward-credits header')+'\n'+visible('.company-cane'),'cane');
   say(lines('.ward-credits h2,.ward-credits ul,.ward-credits .muted'),'ward');
   say(lines('.ward-credits ~ *'));
 }else say(page.innerText);
 return queue;
}
let player=null,spoken=null,clipNumber=0,readingPart='',clipWatch;
function refreshListen(){
 const old=document.activeElement?.dataset.act;
 toolbar();
 if(old==='listen')document.querySelector?.('#tools [data-act="'+old+'"]')?.focus({preventScroll:true});
 for(const el of document.querySelectorAll('button[data-act^="hear:"]')){
  const active=speaking&&'hear:'+readingPart===el.dataset.act;
  el.setAttribute('aria-pressed',String(active));
  const title=el.closest('.act')?.querySelector('h2')?.textContent;
  const label=active?'Stop':el.dataset.act==='hear:joke'?'Hear joke':'Hear this act';
  el.setAttribute('aria-label',label+(title?', '+title:''));
  el.innerHTML=ico(active?'stop':'listen')+label;
 }
}
function endSpeech(){
 clearTimeout(clipWatch);spoken=null;
 window.gsySpeechEnd=window.gsyClipEnd=()=>{};
 speaking=false;readingPart='';refreshListen();
}
function stop(){
 if(!speaking)return;
 ++readingToken;
 if(player){player.onended=player.onerror=null;player.pause();player.removeAttribute('src');player.load()}
 endSpeech();
 window.AndroidSpeech?.stop();ios?.gsySpeech?.postMessage('');
 window.speechSynthesis?.cancel();
}
function listen(only=''){
 if(speaking){
   const halt=!only||only===readingPart;
   stop();if(halt)return;
 }
 const queue=readingList(only);
 if(!queue.length)return;
 const token=++readingToken;
 const sensitive=['account','register','login','billing','password','plans','saved','wins','draft','contact','record'].includes(route()[0]);
 const valid=()=>token===readingToken&&speaking;
 speaking=true;readingPart=only;refreshListen();
 function unavailable(){
   if(!valid())return;
   endSpeech();
   notice(g('Can’t read this part. Check your phone’s English voice.','Speech unavailable. Check your device’s English voice settings.'));
 }
 function speakText(text){
   if(!valid())return;
   try{
     if(window.AndroidSpeech||ios?.gsySpeech){
       const id=++clipNumber;
       const identified=!!ios?.gsySpeech||!!window.AndroidSpeech?.speakWithId;
       window.gsySpeechEnd=completed=>{
         if(!valid()||id!==clipNumber||(identified&&id!==completed))return;
         window.gsySpeechEnd=()=>{};next();
       };
       if(window.AndroidSpeech){
         if(window.AndroidSpeech.speakWithId)window.AndroidSpeech.speakWithId(text,readerKey,id);
         else if(window.AndroidSpeech.speakAs)window.AndroidSpeech.speakAs(text,readerKey);
         else window.AndroidSpeech.speak(text);
       }else ios.gsySpeech.postMessage({text,role:readerKey,id});
       return;
     }
     const engine=window.speechSynthesis;
     if(!engine)return unavailable();
     const voices=engine.getVoices?.()||[];
     const voice=browserVoice(voices,sensitive);
     if(!voice&&(sensitive||voices.some(v=>/^en\b/i.test(v.lang))))return unavailable();
     const chunks=text.match(/.{1,145}(?:[.!?](?=\s|$)|\s+|$)|\S{1,145}/g)||[];
     function speakNext(){
       if(!valid())return;
       const chunk=chunks.shift();
       if(!chunk)return next();
       const u=spoken=new SpeechSynthesisUtterance(chunk.trim());
       if(voice)u.voice=voice;
       u.lang=voice?.lang||'en-US';
       u.rate=.91;
       u.pitch=.98;
       u.onend=()=>{if(u===spoken)speakNext()};u.onerror=()=>{if(u===spoken)unavailable()};
       try{engine.speak(u)}catch{unavailable()}
     }
     speakNext();
   }catch{unavailable()}
 }
 function next(){
   if(!valid())return;
   const piece=queue.shift();
   if(!piece)return endSpeech();
   if(!piece.file)return speakText(piece.line);
   const id=++clipNumber;
   let settled=false;
   function finish(ok){
     if(settled||!valid()||id!==clipNumber)return;
     settled=true;
     clearTimeout(clipWatch);
     if(player){player.onended=player.onerror=null;if(!ok)player.pause()}
     if(ok)next();else speakText(piece.line);
   }
   try{
     if(ios?.gsySpeech){
       window.gsyClipEnd=(key,ok)=>{if(id===key)finish(ok)};
       ios.gsySpeech.postMessage({clip:piece.file,id});
       clipWatch=setTimeout(()=>finish(false),50000);
     }else{
       player=player||new Audio();
       player.onended=()=>finish(true);
       player.onerror=()=>finish(false);
       player.src='./'+piece.file;
       clipWatch=setTimeout(()=>finish(false),15000);
       const play=player.play();
       play?.then(()=>{if(!settled&&valid()&&id===clipNumber){
         clearTimeout(clipWatch);
         clipWatch=setTimeout(()=>finish(false),50000);
       }}).catch(()=>finish(false));
     }
   }catch{finish(false)}
 }
 next();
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
 const previousForm=keep?$('auth-form'):null;
 toolbar();nav();
 $('page').innerHTML=(route()[0]==='home'?'':btn(ico('back')+' Back','back','link back'))+screen();
 window.members?.mount();
 if(previousForm)window.members?.restore(previousForm);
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
document.addEventListener('change',e=>{
 if(e.target.dataset.act!=='show-help')return;
 stop();
 state.showHelp=e.target.checked;
 persist();render(true);
});
document.addEventListener('click',async e=>{
 const link=e.target.closest('a');
 if(link){
   if(link.getAttribute('href')?.startsWith('#watch/')){
     stop();
     if(nativeScreening(link.getAttribute('href').slice(7))){e.preventDefault();return}
   }
   if(link.getAttribute('href')===location.hash){e.preventDefault();window.scrollTo(0,0)}
   if(!link.getAttribute('href').startsWith('#'))stop();
   return;
 }
 const button=e.target.closest('button[data-act]');if(!button)return;
 const [act,id,num]=button.dataset.act.split(':');
 if(act==='listen'){listen();return}
 if(act==='hear'){if(acts.includes(id)||id==='joke')listen(id);return}
 const place=act==='simple'||act==='swear'?readingPlace():null;
 stop();
 switch(act){
   case 'back':window.gsyBack();return;
   case 'film':nativeScreening(id);return;
   case 'simple':state.simple=!state.simple;notice(state.simple?'Grug on · Simple words':'Grug off · Standard wording');break;
   case 'swear':state.swear=!state.swear;notice(state.swear?'Swearing on':'Milder text. The recordings still swear.');break;
   case 'big':state.big=!state.big;
     if(['home','laugh','try','wins','saved'].includes(route()[0]))notice(state.big?tone('Holy shit. It actually gets bigger.','It actually gets bigger.'):'It was cold in here anyway.');
     break;
   case 'favorite':{
     const i=Number(id);
     if(!jokes[i])return;
     const on=state.favorites.includes(i);
     state.favorites=on?state.favorites.filter(n=>n!==i):[i,...state.favorites];
     notice(on?'Joke removed.':g('It’s in My stuff.','Joke saved.'));break;
   }
   case 'joke':state.joke=(state.joke+1)%jokes.length;break;
   case 'act':return toggleAct(id);
   case 'goal':state.goal=state.goal===id?'':id;notice(state.goal?g('Your pick is in My stuff.','Added to Saved.'):g('Pick cleared.','Removed from Saved.'));break;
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
     const message=$('memo').value.trim();
     if(!message){$('memo').focus();notice(g('Write something first.','Enter a note first.'));return}
     state.log.unshift([Date.now(),message]);memo='';write('memo',memo);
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
 newShow();
 refresh();window.AndroidUpdates?.check(false);
 if(sw)sw.update().catch(()=>{});
});
setInterval(newShow,60000);
setInterval(()=>{if(!document.hidden)refresh()},1000*60*15);
