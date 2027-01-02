/* Phone tasks live outside game checkpoints. A restore cannot wipe a recording
   session or bring back a completed task. The starter note is an editable copy. */
'use strict';
window.FarmTodo=(()=>{
  const personal=()=>!FarmLife.visiting&&FarmFamilyKeys.seat()==='jason'&&FarmLife.role==='jason';
  const shelf=()=>JSON.stringify([FarmFamilyKeys.seat(),FarmLife.keyFor(FarmLife.profile,FarmLife.visiting)]);
  const seed=()=>({title:'Record the voices for ABC House and LuTube',done:false,body:`Open Voice Recorder and say all these things. Then have GPT segment, crop and denoise the audio and use the clips in ABC House and LuTube.

Make one recording per person in a quiet room. Read only the lines under your name, one at a time. Leave two seconds of silence between lines. If you stumble, pause and repeat the whole line.

96 takes plus one optional greeting. The three adults each read the same 12 game hints in their own voice. Keep the wording as printed, even when a line mentions you by name.

## Jason (Daddy)

### ABC House · Family
- [ ] Daddy
- [ ] Daddy is home.
- [ ] Daddy is away.
- [ ] Give Daddy a high five!
- [ ] Ask Daddy to make an elephant sound.
- [ ] Show Daddy something pink.
- [ ] Draw a funny face for Daddy.
- [ ] Can you make Daddy laugh?
- [ ] Ask Daddy to sing a silly song.
- [ ] Draw your pink elephant and show Daddy.
- [ ] Can you copy Daddy’s dance?
- [ ] Give Daddy a tiny toy.
- [ ] Tell Daddy a story about your elephant.

### ABC House · Game hints
- [ ] Take turns drawing one line at a time. Can you meet in the middle?
- [ ] Give the bunny one carrot each. How many more does the bunny need?
- [ ] One of you says the word. The other finds the picture. Then swap!
- [ ] Each pick a door. Can you remember what was hiding there?
- [ ] One of you picks a block. The other finds where it fits.
- [ ] Take turns giving clues. What do you see in just one picture?
- [ ] Close your eyes. Let someone change one thing. What changed?
- [ ] Play two notes. Can your partner play them backwards?
- [ ] Take turns watering the flowers. How many drops will make them match?
- [ ] Take turns helping Everly. Can you tell the story together?
- [ ] You drew it! Can you find it again?
- [ ] How many carrots did you add?

### LuTube
- [ ] Can you give Daddy a high five?
- [ ] Make a silly face. Can Daddy do it too?

## Mei (Mommy)

### ABC House · Family
- [ ] Mommy
- [ ] Mommy is home.
- [ ] Mommy is away.
- [ ] Mommy, can you count to ten? Odd numbers in Chinese, even numbers in English!
- [ ] Can you make a funny face with Mommy?
- [ ] Mommy, can you write my name in Chinese with your eyes closed?
- [ ] Ask Mommy for a butterfly kiss.
- [ ] Bring Mommy a book you love.
- [ ] Mommy, can you make two socks argue in Chinese?
- [ ] Can you copy Mommy’s smile?
- [ ] Write “moon” in Chinese with Mommy.
- [ ] Mommy, can you sing in Chinese and switch to English when I clap?
- [ ] Pretend to be a sleepy kitten with Mommy.

### ABC House · Game hints
- [ ] Take turns drawing one line at a time. Can you meet in the middle?
- [ ] Give the bunny one carrot each. How many more does the bunny need?
- [ ] One of you says the word. The other finds the picture. Then swap!
- [ ] Each pick a door. Can you remember what was hiding there?
- [ ] One of you picks a block. The other finds where it fits.
- [ ] Take turns giving clues. What do you see in just one picture?
- [ ] Close your eyes. Let someone change one thing. What changed?
- [ ] Play two notes. Can your partner play them backwards?
- [ ] Take turns watering the flowers. How many drops will make them match?
- [ ] Take turns helping Everly. Can you tell the story together?
- [ ] You drew it! Can you find it again?
- [ ] How many carrots did you add?

### LuTube
- [ ] Can you give Mommy a hug?
- [ ] Whisper your favorite animal to Mommy. Can she make its sound?

## Ramya

### ABC House · Family
- [ ] Ramya
- [ ] Ramya is home.
- [ ] Ramya is away.
- [ ] Ramya, can you count down from ten and quack instead of saying five?
- [ ] Give Ramya a big wave!
- [ ] Can you make Ramya giggle?
- [ ] Ask Ramya to wiggle her ears.
- [ ] Show Ramya your best dance move.
- [ ] Ask Ramya what sound a duck makes.
- [ ] Bring Ramya something soft.
- [ ] Ask Ramya to clap with you.
- [ ] Can you copy Ramya’s silliest face?
- [ ] Ask Ramya about a game she played as a little girl.

### ABC House · Game hints
- [ ] Take turns drawing one line at a time. Can you meet in the middle?
- [ ] Give the bunny one carrot each. How many more does the bunny need?
- [ ] One of you says the word. The other finds the picture. Then swap!
- [ ] Each pick a door. Can you remember what was hiding there?
- [ ] One of you picks a block. The other finds where it fits.
- [ ] Take turns giving clues. What do you see in just one picture?
- [ ] Close your eyes. Let someone change one thing. What changed?
- [ ] Play two notes. Can your partner play them backwards?
- [ ] Take turns watering the flowers. How many drops will make them match?
- [ ] Take turns helping Everly. Can you tell the story together?
- [ ] You drew it! Can you find it again?
- [ ] How many carrots did you add?

### LuTube
- [ ] Can you and Ramya clap the same rhythm?
- [ ] Can you find something pink and show Ramya?

## Luna

### ABC House · Family
- [ ] Luna
- [ ] Luna is home.
- [ ] Luna is away.
- [ ] Luna, show us your biggest smile!
- [ ] Luna, can you do your elephant walk?
- [ ] Luna, what’s your favourite animal?
- [ ] Luna, can you teach us a dance?
- [ ] Luna, show us your favourite book.
- [ ] Luna, can you make us laugh?
- [ ] Luna, what name would you give a baby elephant?
- [ ] Luna, show us how a bunny hops.
- [ ] Luna, can you sing your name?
- [ ] Luna, tell us about your favourite toy.

### LuTube
- [ ] Luna, can you wiggle just one finger?
- [ ] Can you find three things that are blue?

### ABC House · Dress Luna (optional)
- [ ] Hello!`});
  const checkLine=/^- \[([ xX])\] (.+)$/;
  function node(tag,parent,cls,text){
    const el=document.createElement(tag);
    if(cls)el.className=cls;
    if(text!==undefined)el.textContent=text;
    parent.append(el);
    return el;
  }
  function button(parent,action,label,click){
    const b=node('button',parent,'',label);
    b.type='button';
    b.setAttribute('data-todo-'+action,'');
    b.onclick=click;
    return b;
  }
  function check(parent,action,label,value,change){
    const box=node('input',parent);
    box.type='checkbox';box.setAttribute('data-todo-'+action,'');
    box.setAttribute('aria-label',label);box.checked=value;
    box.onchange=()=>{if(change(box.checked))value=box.checked;else box.checked=value;};
    return box;
  }
  function open(){
    const key='ancestral.todo.v1.'+shelf();
    const root=FarmPage.show('To Do','<div class="todo-app"><div class="todo-view"></div><div role="status"></div></div>',[],'todo');
    const view=root.querySelector('.todo-view'),status=root.querySelector('[role=status]');
    let items,raw,back,query='',scroll=0;
    try{
      raw=localStorage.getItem(key);
      items=raw===null?(personal()?[seed()]:[]):JSON.parse(raw);
      if(!Array.isArray(items)||!items.every(i=>typeof i?.title==='string'&&typeof i.body==='string'&&typeof i.done==='boolean'))throw Error();
    }catch{
      status.textContent='Could not open your list. Nothing has been changed.';
      return;
    }
    function save(next){
      if(!root.isConnected||!modal.open||key!=='ancestral.todo.v1.'+shelf())return false;
      try{
        if(localStorage.getItem(key)!==raw){
          status.textContent='This list changed in another window. Reopen To Do before editing it.';
          return false;
        }
        const value=JSON.stringify(next);
        localStorage.setItem(key,value);
        raw=value;items=next;status.textContent='';
        return true;
      }catch{
        status.textContent='Could not save. Check the free space on this device and try again.';
        return false;
      }
    }
    const replace=(i,patch)=>save(items.map((item,j)=>i===j?{...item,...patch}:item));
    function screen(previous){
      back=previous;status.textContent='';view.replaceChildren();
      modal.scrollTop=0;
    }
    FarmNavigation.onBack(()=>{if(!back)return false;back();return true;},root);
    function list(){
      screen(null);
      const bar=node('div',view,'todo-bar'),input=node('input',bar);
      input.type='search';input.placeholder='Find a task';input.value=query;
      input.setAttribute('aria-label','Search titles and notes');
      input.dataset.todoSearch='';
      button(bar,'add','+ New',()=>edit(-1));
      const rows=node('div',view,'todo-list');
      function draw(){
        rows.replaceChildren();
        const q=query.trim().toLowerCase();
        const matches=items.map((item,i)=>i).filter(i=>
          items[i].title.toLowerCase().includes(q)||items[i].body.toLowerCase().includes(q));
        if(!matches.length)node('p',rows,'',items.length?'No matching tasks.':'Tap + New to add your first task.');
        for(const done of [false,true]){
          const group=matches.filter(i=>items[i].done===done);
          if(!group.length)continue;
          node('h3',rows,'',(done?'Completed':'Open')+' · '+group.length);
          for(const i of group){
            const item=items[i],row=node('div',rows,'todo-row');
            check(row,'complete',(done?'Reopen ':'Complete ')+item.title,done,value=>{
              if(!replace(i,{done:value}))return false;
              draw();return true;
            });
            const b=button(row,'open','',()=>{scroll=rows.scrollTop;read(i);});
            node('span',b,'',item.title);
            const lines=item.body.split('\n').filter(s=>checkLine.test(s));
            const count=lines.filter(s=>s[3]!==' ').length;
            if(lines.length)node('small',b,'',count+' / '+lines.length+' checked');
          }
        }
      }
      input.oninput=()=>{query=input.value;draw();};
      draw();rows.scrollTop=scroll;
    }
    function read(i,top=0){
      screen(list);
      const item=items[i],bar=node('div',view,'todo-bar');
      node('h3',bar,'',item.title);
      button(bar,'edit','Edit',()=>edit(i));
      const jumps=node('div',view,'todo-jumps'),paper=node('div',view,'todo-reader');
      const lines=item.body.split('\n');
      const counts=node('span',view,'todo-progress');
      function progress(){
        const total=paper.querySelectorAll('input').length;
        counts.textContent=total?paper.querySelectorAll(':checked').length+' / '+total+' checked':'';
      }
      lines.forEach((line,n)=>{
        const match=checkLine.exec(line);
        if(match){
          const label=node('label',paper);
          check(label,'line',match[2],match[1]!==' ',value=>{
            const copy=lines.slice();
            copy[n]='- ['+(value?'x':' ')+'] '+match[2];
            if(!replace(i,{body:copy.join('\n')}))return false;
            lines[n]=copy[n];progress();return true;
          });
          node('span',label,'',match[2]);
        }else if(line.startsWith('## ')){
          const title=line.slice(3),heading=node('h3',paper,'',title);
          button(jumps,'jump',title.replace(/ \((Daddy|Mommy)\)$/,''),()=>{
            paper.scrollTop+=heading.getBoundingClientRect().top-paper.getBoundingClientRect().top-6;
          });
        }else if(line.startsWith('### '))node('h4',paper,'',line.slice(4));
        else if(line)node('p',paper,'',line);
      });
      if(!item.body.trim())node('p',paper,'','Use Edit to add details.');
      progress();paper.scrollTop=top;
      const foot=node('div',view,'todo-bar');
      button(foot,'complete',item.done?'Reopen':'Mark done',()=>{if(replace(i,{done:!item.done}))list();});
      button(foot,'delete','Delete',()=>{
        counts.hidden=true;
        foot.replaceChildren();
        node('span',foot,'','Delete this task?');
        const cancel=()=>read(i,paper.scrollTop);
        back=cancel;
        button(foot,'cancel','Keep',cancel);
        button(foot,'confirm','Delete',()=>{if(save(items.filter((_,j)=>i!==j)))list();});
      });
    }
    function edit(i){
      const old=items[i],top=view.querySelector('.todo-reader')?.scrollTop||0;
      const cancel=()=>old?read(i,top):list();
      screen(cancel);
      const label=node('label',view,'todo-field','Title'),title=node('input',label);
      title.dataset.todoTitle='';title.maxLength=140;title.value=old?.title||'';
      title.placeholder='What do you want to do?';
      const field=node('label',view,'todo-field','Note'),body=node('textarea',field);
      body.dataset.todoBody='';body.value=old?.body||'';
      body.placeholder='Add details here. Start a line with - [ ] for a checkbox or ## for a heading.';
      const bar=node('div',view,'todo-bar');
      function commit(){
        const name=title.value.trim();
        if(!name){status.textContent='Give this task a title.';title.focus();return;}
        const note={title:name,body:body.value,done:old?.done||false};
        if(old?replace(i,note):save([...items,note])){
          query='';read(old?i:items.length-1);
        }
      }
      button(bar,'save','Save',commit);
      button(bar,'cancel','Cancel',cancel);
      title.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();body.focus();}};
      body.onkeydown=e=>{if((e.metaKey||e.ctrlKey)&&e.key==='Enter'){e.preventDefault();commit();}};
      if(!old)title.focus();
    }
    list();
  }
  return {personal,open};
})();
