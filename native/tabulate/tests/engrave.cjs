// node tests/engrave.cjs
'use strict';
const assert=require('node:assert/strict');
const Score=require('../web/score.js');
const count=(s,pattern)=>(s.match(pattern)||[]).length;
const n=(midi,start,duration,chord)=>({midi,start,duration,chord});
const upper=Array.from({length:24},(_,i)=>n([56,61,64][i%3],i/3,1/3));
const lower=[n(37,0,4,[49]),n(35,4,2,[47]),n(21,6,2,[33])];
const tracks=[{id:'right',notes:upper},{id:'left',notes:lower}];
const saved=JSON.stringify(tracks);
const options={piano:true,triplets:true,fifths:4,onClef(){}};
function verify(xml) {
  const bars=xml.match(/<measure [\s\S]*?<\/measure>/g);
  for(const bar of bars) {
    const staves=bar.split('<backup><duration>12</duration></backup>');
    assert.equal(staves.length,2);
    staves.forEach((s,i)=>{
      const notes=s.match(/<note>.*?<\/note>/g);
      let sum=0;
      for(const note of notes) {
        assert.ok(note.includes('<staff>'+(i+1)+'</staff>'));
        assert.ok(note.includes('<voice>'+(i+1)+'</voice>'));
        if(!note.includes('<chord/>'))sum+=+note.match(/<duration>(\d+)</)[1];
      }
      assert.equal(sum,12,'A staff must occupy exactly four beats.');
      assert.equal(count(s,/<tuplet type="start"/g),count(s,/<tuplet type="stop"/g));
    });
  }
  assert.equal(count(xml,/<tie type="start"/g),count(xml,/<tie type="stop"/g));
  return bars.length;
}
const xml=Score.multiXml(tracks,60,'Piano',options);
assert.equal(verify(xml),2);
assert.equal(count(xml,/<part id=/g),1);
assert.match(xml,/<staves>2<\/staves><clef number="1"><sign>G.*?<clef number="2"><sign>F/);
assert.match(xml,/<divisions>3<\/divisions><key><fifths>4</);
assert.doesNotMatch(xml,/<accidental>|<tie |<dot\/>/);
assert.equal(count(xml,/<chord\/>/g),3);
assert.equal(count(xml,/<type>whole</g),2);
assert.equal(count(xml,/<type>half</g),4);
assert.equal(count(xml,/<type>eighth</g),24);
assert.equal(count(xml,/<time-modification><actual-notes>3<\/actual-notes><normal-notes>2</g),24);
for(const action of ['begin','continue','end'])assert.equal(count(xml,new RegExp('<beam number="1">'+action,'g')),8);
assert.equal(count(xml,/<tuplet type="start" bracket="no"/g),8);
assert.match(xml,/<step>A<\/step><octave>0</);
for(const width of [255,320,800,1200]) {
  const el={clientWidth:width};
  let selected;
  Score.multi(el,tracks,60,(id,index)=>{selected=[id,index];},options);
  const svg=el.innerHTML;
  assert.doesNotMatch(svg,/NaN|undefined|Infinity|class="rest"/);
  const systems=count(svg,/class="brace"/g);
  assert.equal(systems,width<400?2:1);
  assert.equal(count(svg,/class="key-signature" data-fifths="4"/g),2*systems);
  assert.equal(count(svg,/data-part="right" data-clef="treble"/g),systems);
  assert.equal(count(svg,/data-part="left" data-clef="bass"/g),systems);
  assert.equal(count(svg,/class="tuplet"/g),8);
  assert.equal(count(svg,/class="tone"/g),27);
  assert.equal(count(svg,/class="chord"/g),3);
  assert.equal(count(svg,/rect [^>]*data-units=/g),27);
  const x=id=>Number(svg.split('id="'+id+'"')[1].split('translate(')[2].split(' ')[0]);
  for(let i=0;i<3;i++)assert.equal(x('left'+i),x('right'+[0,12,18][i]));
  for(let i=2;i<12;i++)assert.ok(Math.abs(x('right'+i)-2*x('right'+(i-1))+x('right'+(i-2)))<1e-7);
  el.onclick({target:{getAttribute:key=>({'data-note':'2','data-part':'left'})[key]},preventDefault(){}});
  assert.deepEqual(selected,['left',2]);
}
assert.equal(JSON.stringify(tracks),saved);
const manual={...options,clefs:{left:'treble',right:'bass'}};
assert.match(Score.multiXml(tracks,60,'',manual),/<clef number="1"><sign>F.*?<clef number="2"><sign>G/);
const partial=[{id:'r',notes:[n(60,0,2/3),n(64,1,1/3),n(67,10/3,4)]},
  {id:'l',notes:[n(37,1,20/3,[37,49,49,-1,200])]}];
const pick={...options,origin:-1/3};
const ties=Score.multiXml(partial,60,'Pickup',pick);
assert.equal(verify(ties),2);
assert.match(ties,/<tuplet type="start" bracket="yes"/);
assert.match(ties,/<tie type="start"/);
assert.match(ties,/<note><rest\/><duration>1<\/duration>/);
assert.doesNotMatch(ties,/undefined|NaN/);
const solo=Score.xml(partial[1].notes,60,'Bass','sheet',{...pick,piano:'bass'});
assert.match(solo,/<sign>F<\/sign>/);
assert.match(solo,/<note><rest\/><duration>3<\/duration>/);
assert.match(solo,/<note><rest\/><duration>1<\/duration>/);
verify(Score.multiXml([{id:'a',notes:upper},{id:'b',notes:[]}],60,'',options));
const leading=Score.xml([n(60,0,1),n(61,1,1)],60,"","sheet",{fifths:4,minor:true});
assert.match(leading,/<mode>minor<\/mode>/);
assert.match(leading,/<step>B<\/step><alter>1<\/alter><octave>3/);
assert.match(leading,/<accidental>sharp<\/accidental>/);
const notes=[70,71,70,75,80,70].map((m,i)=>n(m,i,1));
const flats=Score.xml(notes,60,'','sheet',{fifths:-3});
assert.match(flats,/<step>B<\/step><alter>-1<\/alter><octave>4/);
assert.deepEqual(flats.match(/<accidental>\w+/g),['<accidental>natural','<accidental>flat']);
// All keyboard pitches round-trip in every supported signature, including
// B-sharp and C-flat across an octave boundary.
const all=Array.from({length:88},(_,i)=>n(i+21,i,1));
for(let fifths=-7;fifths<=7;fifths++) {
  const doc=Score.xml(all,60,'','sheet',{fifths});
  const pitches=[...doc.matchAll(/<step>(\w)<\/step>(?:<alter>(-?\d+)<\/alter>)?<octave>(\d+)<\/octave>/g)];
  assert.deepEqual(pitches.map(([,name,alter,oct])=>
    (1+Number(oct))*12+({C:0,D:2,E:4,F:5,G:7,A:9,B:11})[name]+Number(alter||0)),all.map(a=>a.midi));
}
console.log('Grand staff, 3:2 tuplets, pickups, sustained chords and key signatures passed.');
