// node tests/score.cjs
const assert = require('node:assert/strict');
const Score = require('../web/score.js');
function note(midi, start, duration) {return {midi, start, duration};}
function headX(svg,id) {
  const first=svg.split('id="'+id+'"')[1].split('translate(');
  return Number(first[2].split(' ')[0]);
}
function render(notes, mode, width = 310) {
  const el = {clientWidth:width};
  let edited = -1;
  Score.render(el, notes, 120, i => {edited=i;}, mode);
  const svg=el.innerHTML;
  assert.doesNotMatch(svg, /NaN|Infinity|undefined/);
  assert.equal((svg.match(/class="tone"/g)||[]).length, notes.length);
  notes.forEach((_, i) => assert.ok(svg.includes('id="tone'+i+'"')));
  if (notes.length) {
    const target = {getAttribute:() => '0'};
    el.onclick({target, preventDefault(){}});
    assert.equal(edited,0);
    el.onkeydown({key:'Enter',target,preventDefault(){}});
    assert.equal(edited,0);
  }
  return svg;
}
function inspect(notes, mode, count) {
  const xml = Score.xml(notes,120,'R & D <1>',mode);
  assert.match(xml, /<work-title>R &amp; D &lt;1&gt;<\/work-title>/);
  const measures = xml.match(/<measure number="\d+">[\s\S]*?<\/measure>/g);
  assert.equal(measures.length, count);
  measures.forEach(bar => {
    const lengths = [...bar.matchAll(/<duration>(\d+)<\/duration>/g)];
    assert.equal(lengths.reduce((n, m)=>n+Number(m[1]),0),16);
  });
  assert.equal((xml.match(/<tie type="start"/g)||[]).length,(xml.match(/<tied type="stop"/g)||[]).length);
  return xml;
}
const melody = [note(41,6,.25),note(42,6.25,.25),note(41,6.5,.5),note(43,7,1.5),note(84,8.5,1.5)];
const doc = inspect(melody,'sheet',2);
assert.match(doc, /<sign>F<\/sign>[\s\S]*<sign>G<\/sign>/);
assert.match(doc, /<accidental>sharp<\/accidental>[\s\S]*<accidental>natural<\/accidental>/);
assert.match(doc, /<tie type="start"\/>/);
assert.match(doc, /<dot\/>/);
assert.match(doc, /<beam number="1">begin/);
assert.match(doc, /<step>C<\/step><octave>6/);
assert.ok(render(melody,'sheet',250).length>0);
const dense = Array.from({length:32},(_,i)=>note(60 + i%12, i*.125, .025));
const rhythm = inspect(dense, 'percussion', 2);
assert.match(rhythm, /<staff-lines>1<\/staff-lines>/);
assert.match(rhythm, /<sign>percussion<\/sign>/);
assert.equal((rhythm.match(/<notehead>x<\/notehead>/g)||[]).length,32);
assert.equal((rhythm.match(/<unpitched>/g)||[]).length,32);
assert.doesNotMatch(rhythm, /<pitch>|<tie |<accidental>/);
assert.match(rhythm, /<beam number="2">begin/);
render(dense,'percussion',265);
const gapped = [note(60,7,.01),note(60,7.01,.01),note(60,12,.1)];
assert.match(inspect(gapped,'sheet',3),/<rest measure="yes"/);
render(gapped,'percussion');
// Compare the first head of each attack. Irregular starts, accidentals,
// written durations, line breaks and blank bars must not change the scale.
for (const mode of ['sheet','percussion']) {
  for (const width of [310,1140]) {
    const times=[0,.23,.69,1.38,2,2.23,2.26,2.69,3.38];
    const notes=times.map((t,i)=>note(i%2?66:65,7+t,i%3?.095:.2));
    const svg=render(notes,mode,width);
    const x=i=>headX(svg,'tone'+i);
    const rate=(x(1)-x(0))/.23;
    assert.ok(rate>0);
    times.forEach((t,i)=>{
      const start=width===310 && i>=4 ? 4 : 0;
      assert.ok(Math.abs((x(i)-x(start))-(t-times[start])*rate)<1e-6);
    });
  }
}
// Hidden rests must be absent from the SVG, including full bars, offbeat
// entrances and silent parts. Every pause still goes into MusicXML.
{
  const tracks=[{id:'drums',mode:'percussion',notes:gapped},
    {id:'voice',notes:[note(67,7.25,.125),note(68,7.5,.5)]},{id:'bass',notes:[]}];
  const xml=Score.multiXml(tracks,120), el={clientWidth:285};
  const draw=()=>{Score.multi(el,tracks,120);return el.innerHTML;};
  const compact=draw();
  assert.doesNotMatch(compact,/class="rest"|silent-beats/);
  assert.match(xml,/<rest measure="yes"/);
  Score.showAllRests=true;
  const full=draw();
  assert.equal(full.match(/class="rest"/g).length,xml.match(/<rest[ /]/g).length);
  assert.equal(Score.multiXml(tracks,120),xml);
  Score.showAllRests=false;
  assert.equal(draw(),compact);
}
const across = [note(64,4,8)];
assert.equal((inspect(across,'sheet',4).match(/<tie type="start"/g)||[]).length,3);
render(across);
const height = width => Number(render(dense,'sheet',width).match(/height="(\d+)"/)[1]);
assert.ok(height(420)>height(1000));
assert.match(inspect([],'sheet',1),/<rest measure="yes"/);
render([]);
console.log('Score and MusicXML checks passed for both pitched and percussion parts.');

// The vocal starts one quarter later, then shares attacks with the guitar.
// There is an extra sixteenth in just the guitar and a tied final vocal note.
const voice = [note(66, 9.5, .5),note(67,10,.5),note(65,10.5,2.75)];
const guitar = [note(40,9,.125),note(45,9.125,.375),note(45,9.5,.5),note(48,10,.5),note(46,10.5,.5)];
const snapshot=JSON.stringify({voice,guitar});
function checkDuet(v,g,count,width) {
  const doc=Score.duetXml(v,g,120,'V & G');
  assert.match(doc, /<work-title>V &amp; G<\/work-title>/);
  assert.match(doc, /<part-name>Voice<\/part-name>[\s\S]*<part-name>Guitar<\/part-name>/);
  assert.equal((doc.match(/<sound tempo="120"/g)||[]).length,1);
  const parts=doc.match(/<part id="P[12]">[\s\S]*?<\/part>/g);
  assert.equal(parts.length,2);
  for(const part of parts) {
    const mm=part.match(/<measure number="\d+">[\s\S]*?<\/measure>/g);
    assert.equal(mm.length,count);
    for(const bar of mm) {
      const durations=[...bar.matchAll(/<duration>(\d+)<\/duration>/g)];
      assert.equal(durations.reduce((sum,m)=>sum+Number(m[1]),0),16);
    }
  }
  const el={clientWidth:width};
  let edit;
  Score.duet(el,v,g,120,(track,index)=>{edit=[track,index];});
  const svg=el.innerHTML;
  assert.doesNotMatch(svg,/NaN|Infinity|undefined/);
  assert.equal((svg.match(/class="tone"/g)||[]).length,v.length+g.length);
  for (const [id,track] of [['voice',v],['guitar',g]]) {
    track.forEach((_,i)=>{
      assert.ok(svg.includes('id="'+id+i+'"'));
      const target={getAttribute:k=>k==='data-note'?String(i):id};
      const ev={target,preventDefault(){}};
      el.onclick(ev);
      assert.deepEqual(edit,[id,i]);
      edit=null;
      el.onkeydown({...ev,key:'Enter'});
      assert.deepEqual(edit,[id,i]);
    });
  }
  return {parts,svg};
}
for (const width of [260,370,820]) {
  const {parts,svg}=checkDuet(voice,guitar,3,width);
  assert.match(parts[0],/<note><rest\/><duration>4<\/duration>/);
  assert.match(parts[1],/<note><pitch><step>E<\/step><octave>2/);
  assert.equal((parts[1].match(/<rest measure="yes"/g)||[]).length,2);
  for(let i=0;i<3;i++) assert.equal(headX(svg,'voice'+i),headX(svg,'guitar'+(i+2)));
}
assert.equal((checkDuet(voice,[],2,310).parts[1].match(/<rest measure="yes"/g)||[]).length,2);
checkDuet([],guitar,1,310);
checkDuet([],[],1,310);
checkDuet(dense,across,6,270);
assert.equal(JSON.stringify({voice,guitar}),snapshot);
console.log('Aligned voice and guitar, independent editing and multipart MusicXML passed.');
const tabs = Score.xml([{midi:40,s:5,f:0,start:0,duration:0.5},{midi:67,s:0,f:3,start:0.5,duration:0.5}],120,'Riff','guitar');
assert.match(tabs,/<sign>TAB<\/sign>/);
assert.equal((tabs.match(/<staff-tuning line=/g)||[]).length,6);
assert.match(tabs,/<string>6<\/string><fret>0<\/fret>/);
assert.match(tabs,/<string>1<\/string><fret>3<\/fret>/);

// A clef is a reading aid. It can change note positions and stems, but
// must preserve every pitch and onset, including tied notes and rests.
const byClef = solo => ({clefs:{solo}});
const pitches = xml => xml.match(/<pitch>.*?<\/pitch>|<duration>\d+<\/duration>/g);
const mixed = [note(36,0,1), note(60,1,0.5), note(61,1.5,0.5), note(88,2,6)];
const before = JSON.stringify(mixed);
const selectable = {clientWidth:276};
let clicked;
const pick = (part,name) => {clicked=[part,name];};
function activateClef(node,part,clef) {
  const group={getAttribute:attr=>({'data-part':part,'data-clef':clef})[attr] || null};
  const path={getAttribute:()=>null,parentNode:group};
  for(const key of [null,'Enter',' ']) {
    clicked=null;
    let consumed=false;
    const evt={target:key?group:path,key,preventDefault(){consumed=true;}};
    if(key)node.onkeydown(evt);
    else node.onclick(evt);
    assert.equal(consumed,true);
    assert.deepEqual(clicked,[part,clef]);
  }
}
const auto=Score.xml(mixed,120,'','sheet',byClef('auto'));
assert.match(auto,/<sign>F<\/sign>.*[\s\S]*<sign>G<\/sign>/);
assert.deepEqual(Score.xml(mixed,120,'','sheet',byClef('unknown')),auto);
for (const [clef,sign] of [['treble','G'],['bass','F']]) {
  const options={...byClef(clef),onClef:pick};
  const xml=Score.xml(mixed,120,'','sheet',options);
  assert.deepEqual(pitches(xml),pitches(auto));
  assert.deepEqual(xml.match(/<sign>.?<\/sign>/g),['<sign>'+sign+'</sign>']);
  Score.render(selectable,mixed,120,null,'sheet',options);
  const svg=selectable.innerHTML;
  assert.ok(svg.includes('class="clef-choice" data-part="solo" data-clef="'+clef+'" role="button"'));
  assert.match(svg,/aria-haspopup="dialog" aria-label="Change (treble|bass) clef" tabindex="0"/);
  assert.doesNotMatch(svg,/undefined|NaN|Infinity/);
  assert.doesNotMatch(svg,new RegExp('data-clef="'+(clef==='bass'?'treble':'bass')+'"'));
  assert.equal((svg.match(/class="clef-choice"/g)||[]).length,4);
  assert.equal((svg.match(/data-units="16"/g)||[]).length,3);
  // Concert middle C sits on a ledger line below treble or above bass.
  assert.ok(svg.split('id="tone1"')[1].split('id="tone2"')[0].includes('translate(0 '+(clef==='bass'?-10:50)+')'));
  activateClef(selectable,'solo',clef);
  assert.match(Score.clefIcon(clef),/^<svg.*<path/);
}
assert.equal(JSON.stringify(mixed),before);
const override={clefs:{voice:'bass',guitar:'treble'},onClef:pick};
Score.duet(selectable,voice,guitar,120,null,override);
assert.match(selectable.innerHTML,/data-part="voice" data-clef="bass"/);
assert.match(selectable.innerHTML,/data-part="guitar" data-clef="treble"/);
activateClef(selectable,'voice','bass');
activateClef(selectable,'guitar','treble');
const swapped=Score.duetXml(voice,guitar,120,'duet',override);
assert.deepEqual(swapped.match(/<sign>.?<\/sign>/g),['<sign>F</sign>','<sign>G</sign>']);
assert.deepEqual(pitches(swapped),pitches(Score.duetXml(voice,guitar,120,'duet')));
assert.deepEqual(Score.duetXml([],[],120,'duet',override).match(/<sign>.?<\/sign>/g),
  ['<sign>F</sign>','<sign>G</sign>']);
Score.render(selectable,dense,120,null,'percussion',{...byClef('bass'),onClef:pick});
assert.doesNotMatch(selectable.innerHTML,/class="clef-choice"/);
assert.equal(selectable.onclick,null);
assert.match(Score.xml(dense,120,'','percussion',byClef('treble')),/<sign>percussion<\/sign>/);
assert.match(Score.xml([{midi:40,s:5,f:0,start:0,duration:1}],120,'','guitar',byClef('treble')),/<sign>TAB<\/sign>/);
// A brief low pitch should not force a treble melody to be read in bass.
const outlier=[note(64,0,0.75),note(36,0.75,0.125),note(65,0.875,1.125)];
assert.deepEqual(Score.xml(outlier,120,'','sheet').match(/<sign>.?<\/sign>/g),['<sign>G</sign>']);
console.log('Automatic and forced clefs, per-part activation, pitch preservation and MusicXML passed.');

// Track IDs are stable even with duplicate instrument hints and translated
// labels. A part can start later or be silent without shifting any other part.
{
  const tracks=[
    {id:'voice',instrument:'auto',notes:voice},
    {id:'guitar',instrument:'cello',notes:guitar},
    {id:'third',instrument:'violin',name:'Violin & "<tag>"',shortName:'Vln.',notes:[note(72,9.5,.5)]},
    {id:'fourth',instrument:'violin',name:'Violin II / 小提琴',notes:[note(69,9.5,1)]}
  ];
  const copy=JSON.stringify(tracks);
  const options={clefs:{voice:'treble',guitar:'bass',third:'treble',fourth:'bass'},onClef:pick};
  for (const count of [2,3,4]) {
    const group=tracks.slice(0,count);
    const xml=Score.multiXml(group,120,'Ensemble',options);
    const parts=xml.match(/<part id="P\d+">[\s\S]*?<\/part>/g);
    assert.equal(parts.length,count);
    assert.match(xml,/<part-name>Part 1<\/part-name><\/score-part>/);
    assert.doesNotMatch(xml,/<part-name>Voice|<part-name>Guitar|<tag>/);
    assert.equal((xml.match(/<sound tempo=/g)||[]).length,1);
    assert.equal((xml.match(/<midi-program>41<\/midi-program>/g)||[]).length,count-2);
    assert.deepEqual(pitches(xml),pitches(Score.multiXml(group,120,'Ensemble')));
    if(count>2)assert.match(xml,/<part-name>Violin &amp; &quot;&lt;tag&gt;&quot;<\/part-name>/);
    parts.forEach((part,k)=>{
      assert.deepEqual(part.match(/<sign>.?<\/sign>/g),[k%2?'<sign>F</sign>':'<sign>G</sign>']);
      const bars=part.match(/<measure number="\d+">[\s\S]*?<\/measure>/g);
      assert.equal(bars.length,3);
      for(const bar of bars)assert.equal([...bar.matchAll(/<duration>(\d+)<\/duration>/g)].reduce((n,m)=>n+Number(m[1]),0),16);
      if(k>1)assert.match(part,/<note><rest\/><duration>4<\/duration>/);
    });
    for(const width of [255,360,740]){
      const el={clientWidth:width};
      let edited;
      Score.multi(el,group,120,(part,index)=>{edited=[part,index];},options);
      const svg=el.innerHTML;
      assert.doesNotMatch(svg,/<tag>|NaN|Infinity|undefined/);
      if(count>2)assert.match(svg,width<390?/>Vln\.<\/text>/:/>Violin &amp; &quot;&lt;tag&gt;&quot;<\/text>/);
      const anchor=id=>Number(svg.split('id="'+id+'"')[1].split('translate(')[2].split(' ')[0]);
      assert.ok(Number.isFinite(anchor('voice0')));
      for(const {id,notes} of group){
        assert.equal(anchor(id+(id==='guitar'?2:0)),anchor('voice0'));
        assert.ok(svg.includes('data-part="'+id+'" data-clef="'+options.clefs[id]+'"'));
        activateClef(el,id,options.clefs[id]);
        notes.forEach((_,i)=>{
          assert.ok(svg.includes('id="'+id+i+'" class="tone" data-note="'+i+'" data-part="'+id+'"'));
          const target={getAttribute:k=>({'data-part':id,'data-note':String(i)})[k]||null};
          el.onclick({target,preventDefault(){}});
          assert.deepEqual(edited,[id,i]);
        });
      }
    }
  }
  assert.equal(JSON.stringify(tracks),copy);
  assert.throws(()=>Score.multiXml([tracks[0],tracks[0]],120),/unique/);
  assert.throws(()=>Score.multiXml([tracks[0],{...tracks[1],id:'bad"id'}],120),/identifier/);
  const empty=tracks.map(t=>({...t,notes:[]}));
  assert.equal(Score.multiXml(empty,120).match(/<rest measure="yes"/g).length,4);
  const programs={voice:54,guitar:25,piano:1,bass:33,violin:41,cello:43,flute:74,brass:62};
  for(const [instrument,program] of Object.entries(programs)){
    const settings={instrument,name:'A & B'};
    const xml=Score.xml(voice,120,'Solo','sheet',settings);
    assert.match(xml,/<part-name>A &amp; B<\/part-name>/);
    assert.ok(xml.includes('<midi-program>'+program+'</midi-program>'));
    Score.render(selectable,voice,120,null,'sheet',settings);
    assert.match(selectable.innerHTML,/>A &amp; B<\/text>/);
    assert.match(selectable.innerHTML,/id="tone0"/);
  }
}
console.log('Two to four parts, aligned entrances, labels, instruments and independent clefs passed.');
