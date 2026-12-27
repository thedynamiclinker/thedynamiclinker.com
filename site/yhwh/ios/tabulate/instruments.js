// Resolve a single instrument change. Leave arrangements, negation and
// unrelated edits for Smart fix. The same renderer accepts model-selected
// samples, named local imports and future additions to the manifest.
(function(root){
  'use strict';
  const banks=root.SampleBanks, store='tabulate.local-instruments.v1';
  const aliases={
    'grand piano':'Piano','acoustic piano':'Piano','acoustic grand piano':'Piano','pianoforte':'Piano',
    'guitar':'Acoustic guitar','steel string guitar':'Acoustic guitar','nylon guitar':'Classical guitar',
    'nylon string guitar':'Classical guitar','clean electric guitar':'Electric guitar','distortion guitar':'Distorted guitar',
    'bass':'Bass guitar','electric bass':'Bass guitar','upright bass':'Double bass','contrabass':'Double bass',
    'fiddle':'Violin','violoncello':'Cello','strings':'Strings','bowed strings':'Strings','pizzicato strings':'Pizzicato',
    'sax':'Tenor saxophone','saxophone':'Tenor saxophone','tenor sax':'Tenor saxophone','alto sax':'Alto saxophone',
    'soprano sax':'Soprano saxophone','bari sax':'Baritone saxophone','baritone sax':'Baritone saxophone',
    'horn':'French horn','cor anglais':'English horn','brass':'Brass section','organ':'Pipe organ',
    'church organ':'Pipe organ','pan pipes':'Pan flute','panpipes':'Pan flute','panflute':'Pan flute',
    'bagpipe':'Bagpipes','steel drum':'Steel drums','school recorder':'Recorder','tubular bell':'Tubular bells',
    'hi hat':'Hi-hat','hihat':'Hi-hat','closed hi hat':'Hi-hat','high hat':'Hi-hat','open hi hat':'Open hi-hat',
    'kick':'Bass drum','kick drum':'Bass drum','snare':'Snare drum','ride':'Ride cymbal','crash':'Crash cymbal',
    'drum':'Snare drum','clap':'Hand clap','tom tom':'Tom','bongo':'Bongos','cymbal':'Crash cymbal',
    '大号':'Tuba','小提琴':'Violin','钢琴':'Piano','吉他':'Acoustic guitar','长笛':'Flute','大提琴':'Cello','小号':'Trumpet','萨克斯':'Tenor saxophone'
  };
  // Some file-origin WebViews return an empty local store for one reload.
  // Keep a view-local mirror of these two non-credential preferences only.
  // Never restore upload consent, connections, API keys or recorded audio.
  function preference(key,value){
    if(key!==store && key!=='tabulate.model')throw Error('Unknown preference');
    if(value===undefined){
      const saved=localStorage.getItem(key);
      if(saved!=null||location.protocol!=='file:')return saved;
      try{return sessionStorage.getItem(key);}catch(e){return null;}
    }
    localStorage.setItem(key,value);
    if(location.protocol==='file:'){
      try{sessionStorage.setItem(key,value);}
      catch(e){try{sessionStorage.removeItem(key);}catch(ignore){}}
    }
  }
  function imports(){
    try{return JSON.parse(preference(store)||'[]').filter(s=>s&&typeof s.name==='string'&&/^note-/.test(s.id));}
    catch(e){return [];}
  }
  function custom(name){return imports().find(s=>s.name===name);}
  function norm(s){return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[‐‑–—-]+/g,' ').replace(/\s+/g,' ').trim();}
  function names(){return Object.keys(banks).concat(imports().map(s=>s.name));}
  function resolve(s){
    if(typeof s!=='string')return null;
    const key=norm(s), all=names();
    return all.find(n=>norm(n)===key)||all.find(n=>norm(n)+'s'===key)||
      (Object.prototype.hasOwnProperty.call(aliases,key)&&all.includes(aliases[key])?aliases[key]:null);
  }
  const numbers={once:1,twice:2,thrice:3,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10};
  function plan(prompt){
    let s=norm(prompt).replace(/[’]/g,"'").replace(/[,:;!?]|\.(?!\d)/g,' ').replace(/\s+/g,' ').trim();
    // A bank name can itself contain an edit verb or number.
    const whole=resolve(s.replace(/^play this on /,''));
    if(whole)return {sample:whole,repeat:1,seconds:null,continuous:false};
    s=s.replace(/\bdouble bass\b/g,'contrabass')
      .replace(/\b(?:no|without|with no) (?:gaps|pauses|breaks)(?: between (?:repeats|passes))?\b/g,'continuously')
      .replace(/\b(?:no|without|with no) (?:my |the |any )?(?:original |human )?(?:vocals?|voice|singing)\b/g,' ')
      .replace(/^(?:please )?(?:can|could|would|will) you /,'').trim();
    if(!s||s.length>1200||/\b(no|not|never|don't|dont|avoid|except|without|remove|less|either|or|only|first|from|between|after|before|instead of|blend|mix|add|layer|over|quieter|louder|faster|slower|transpose|echo|reverb|pitch shift)\b/.test(s))return null;
    let repeat=1,seconds=null,continuous=false;
    const mult=s.match(/\b(\d+|two|three|four|five|six|seven|eight|nine|ten)\s*(?:times|x)\b|\b(double|triple|twice|thrice)\b/);
    if(mult)repeat=mult[2]?(/double|twice/.test(mult[2])?2:3):numbers[mult[1]]||Number(mult[1]);
    if(repeat<1 || repeat>300 || repeat%1)return null;
    const target=s.match(/\b(\d+(?:\.\d+)?)\s*(seconds?|secs?|s|minutes?|mins?)\b/);
    if(target){seconds=Number(target[1])*(target[2][0]==='m'?60:1);if(!seconds||seconds>300||mult)return null;}
    continuous=/\b(continuous(?:ly)?|seamless(?:ly)?|back to back|gapless)\b/.test(s);
    // Remove length and preservation instructions before resolving a target.
    s=s.replace(/\b(?:and |but )?(?:keep|preserve|maintain|use|with) (?:all )?(?:(?:the|my|its|this|exact|original|same|current) )*(?:tempo|notes?|melody|tune|rhythm|timing|pitches|pitch|speed|length|accents|pauses)(?: and (?:(?:the|my|its|original|same) )*(?:tempo|notes?|melody|rhythm|timing|pitches|pitch|accents|pauses))?(?: (?:exactly )?(?:the )?same)?\b/g,' ')
      .replace(/\b(?:and |then |also )*(?:(?:make|repeat|loop|play|extend|expand|lengthen|stretch) (?:it |this |that |the clip |the recording |the phrase )?(?:last |out )?)?(?:(?:to|for) )?(?:\d+(?:\.\d+)?\s*(?:seconds?|secs?|s|minutes?|mins?|x|times)|(?:two|three|four|five|six|seven|eight|nine|ten) times|twice|thrice|double|triple)(?: (?:it |this )?(?:as long|(?:the |its )?(?:current |original )?length)(?: (?:as|that) it (?:currently )?is)?)?\b/g,' ')
      .replace(/\b(?:continuously|continuous|seamlessly|seamless|gapless|back to back|please|thanks|thank you)\b/g,' ')
      .replace(/\s+/g,' ').trim().replace(/(?: and)? (?:repeat|loop) (?:it|this)$/,'').replace(/ (?:and|then|but)$/,'');
    s=s.replace(/^(?:(?:and|but|then) )+/,'')
      .replace(/(?:switch|replace|change) (?:the |my )?(?:human )?(?:voice|vocals) (?=(?:switch|replace|change) )/g,'');
    let found=null;
    for(let part of s.split(/ (?:and |but )+(?=(?:switch|replace|make|turn|convert|play|change|transform|render|swap) )/)){
      if(/^take (?:this|my|the) (?:audio )?(?:clip|recording|song|voice|track)$/.test(part))continue;
      const direct=resolve(part);
      if(!direct){
        part=part.replace(/^(?:(?:can|could|would|will) you |i (?:want|would like) (?:you to )?|just )+/,'')
          .replace(/^(?:make |turn |replace |switch |convert |transform |change |play |render |swap |have |give |use |let )?(?:(?:it|this|my|the|that|these|me|human|voice|vocals?|singing|humming|hum|audio|clip|track|notes?|tune|song|melody|taps?|tabs?|beat|rhythm|recording|performance|part|sound|sounds|more|as|on|by|to|into|with|like|is|was|being|made|played|performed|recorded|coming|out|a|an|actual|real|live|realistic|natural|solo|single|professional|concert|plastic|wooden|child's|children's|breathy|silver) )+/,'')
          .replace(/ (?:sound|sounds|playing|played|play (?:this|it|the melody))$/,'');
      }
      const name=direct||resolve(part);
      if(!name || found && found!==name)return null;
      found=name;
    }
    return found?{sample:found,repeat,seconds,continuous}:null;
  }
  function parse(d){
    const sample=resolve(d.sample);
    if(!sample||!Object.keys(d).every(k=>['sample','repeat','seconds','continuous'].includes(k))||
       (d.repeat!=null&&(!Number.isInteger(d.repeat)||d.repeat<1||d.repeat>300))||
       (d.seconds!=null&&(!(d.seconds>0&&d.seconds<=300)||typeof d.seconds!=='number'||d.repeat>1))||
       (d.continuous!=null&&typeof d.continuous!=='boolean'))throw Error('Invalid instrument request');
    const entry=banks[sample],source=!entry?'Your recording':entry.source==='fluid'?'FluidR3 soundfont':'Versilian Studios recordings';
    return {title:sample,description:sample+' · '+source,changes:[],options:{samplePlan:{...d,sample},from:0}};
  }
  function mount(parent,field,audio){
    function add(host,tag,text){
      const n=document.createElement(tag);if(text)n.textContent=text;host.appendChild(n);return n;
    }
    const panel=add(parent,'details');panel.className='fixIdeas localInstruments';
    add(panel,'summary','Instruments');
    const select=add(panel,'select');select.setAttribute('aria-label','Sampled instrument');select.id='instrumentBank';
    function list(){
      select.textContent='';add(select,'option','Choose an instrument…').value='';
      const groups=[['Your samples',imports().map(s=>s.name)],['Recordings',Object.keys(banks).filter(n=>banks[n].source!=='fluid')],['FluidR3 soundfont',Object.keys(banks).filter(n=>banks[n].source==='fluid')]];
      for(const [label,items] of groups)if(items.length){
        const group=add(select,'optgroup');group.label=label;
        for(const name of items)add(group,'option',name).value=name;
      }
    }
    list();
    const remove=add(panel,'button','Remove my sample');remove.hidden=true;
    function choose(){
      remove.hidden=!custom(select.value);
      if(!select.value)return;
      field.value='Play this on '+select.value+'.';
      field.dispatchEvent(new Event('input'));panel.open=false;
    }
    select.onchange=choose;
    remove.onclick=async()=>{
      const s=custom(select.value);if(!s||!confirm('Remove '+s.name+' from Instruments? Saved edits stay in History.'))return;
      try{preference(store,JSON.stringify(imports().filter(i=>i.id!==s.id)));await Originals.remove(s.id);
        remove.hidden=true;list();field.value='';field.dispatchEvent(new Event('input'));status.textContent='Sample removed.';}
      catch(e){status.textContent='Could not remove this sample.';}
    };
    const more=add(panel,'details');add(more,'summary','Add your own instrument');
    add(more,'p','Import one clean note, up to 10 seconds. It stays on this device.').className='sub';
    const title=add(more,'input');title.placeholder='Instrument name';title.maxLength=36;title.setAttribute('aria-label',title.placeholder);
    const kind=add(more,'select');kind.setAttribute('aria-label','Sample type');
    for(const pair of [['sustain','Held note'],['pluck','Plucked or struck note'],['drum','Unpitched hit']])add(kind,'option',pair[1]).value=pair[0];
    const file=add(more,'input');file.type='file';file.accept='audio/*';file.setAttribute('aria-label','Sample recording');
    const button=add(more,'button','Save instrument');
    const status=add(panel,'p');status.className='sub';status.setAttribute('role','status');
    button.onclick=async()=>{
      const name=title.value.trim(),type=kind.value,f=file.files[0];
      if(!name||/[{}<>/!?.,:]/.test(name)||resolve(name)||Object.prototype.hasOwnProperty.call(Object.prototype,name)){status.textContent='Choose a new, short instrument name.';return;}
      if(!f||f.size>8*1024*1024){status.textContent='Choose an audio file up to 8 MB.';return;}
      button.disabled=true;status.textContent='Finding the note…';
      const id='note-'+Date.now().toString(36);
      try{
        const raw=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsArrayBuffer(f);});
        const buf=await Instruments.decode(audio(),raw);
        if(buf.duration>10 || buf.duration<.04)problem('Choose a sample between 0.04 and 10 seconds.');
        const measured=Instruments.analyze(buf,type);
        let key=60;
        if(type!=='drum'){
          const line=await Phrase.track(buf);
          if(!line.length||line.some(n=>n.midi!==line[0].midi))problem('Use one clear, steady note, or choose Unpitched hit.');
          key=line[0].midi+line[0].cents/35;
        }
        const start=Math.max(0,measured.hit-Math.round(.08*buf.sampleRate));
        const trim=audio().createBuffer(Math.min(buf.numberOfChannels,2),buf.length-start,buf.sampleRate);
        for(let c=0;c<trim.numberOfChannels;c++)trim.getChannelData(c).set(buf.getChannelData(c).subarray(start));
        await Originals.saveInstrument(id,Studio.wave(trim,false));
        try{preference(store,JSON.stringify(imports().concat({id,name,type,key,level:2})));}
        catch(e){await Originals.remove(id);throw e;}
        list();select.value=name;choose();status.textContent='Saved '+name+'.';more.open=false;
      }catch(e){status.textContent=e.userMessage||'Could not save that note. Try a shorter WAV file.';}
      finally{button.disabled=false;}
    };
    function problem(userMessage){throw Object.assign(Error(userMessage),{userMessage});}
    add(panel,'p','Recordings by Versilian Studios and Ivy Audio (CC0). Additional sounds adapted from FluidR3 by Frank Wen, packaged by Benjamin Gleitzman (CC BY 3.0 US, creativecommons.org/licenses/by/3.0/us/).').className='sub';
    return panel;
  }
  Object.assign(root.Instruments,{plan,parse,resolve,custom,mount,preference});
}(this));
