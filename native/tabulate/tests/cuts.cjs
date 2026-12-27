// node tests/cuts.cjs
const assert=require('node:assert/strict');
const Cuts=require('../web/cuts.js'), Score=require('../web/score.js');
const n=(start,duration,midi=60)=>({start,duration,midi});
const c=(audioId,start,duration,offset=0,sourceDuration=duration)=>({audioId,start,duration,offset,sourceDuration,gain:1,fade:.025});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' differs from '+b);
const target={name:'Original',mode:'sheet',style:'recording',length:10,volume:.8,mute:false,
  notes:[n(0,2),n(2,2,62),n(4,4,64),n(8,1,65)],clips:[c('a',0,10,2,15)]};
const paste={name:'Patch',mode:'guitar',style:'recording',length:3,notes:[n(.5,.5,72),n(1,1,74)],clips:[{...c('b',0,2,5,4),gain:.5}]};
const snapshot=JSON.stringify([target,paste]);
const times=t=>t.notes.map(x=>[x.start,x.duration,x.midi]);
function valid(t){
  near(Cuts.length(t),t.length);
  let clipEnd=0;
  for(const a of t.clips){
    assert.ok(a.start>=clipEnd-1e-7 && a.duration>0 && a.offset>=0 && a.sourceDuration>0);
    assert.ok(a.fade>=0 && a.fade<=a.duration/2 && a.gain>=0);
    clipEnd=a.start+a.duration;
  }
  const tails={};
  for(const note of t.notes){
    assert.ok(note.start>=(tails[note.part]||0)-1e-7 && note.duration>0);
    tails[note.part]=note.start+note.duration;
  }
}
const sl=Cuts.slice(target,1,6);
assert.equal(sl.length,5);
assert.deepEqual(sl.clips,[c('a',0,5,3.5,7.5)]);
assert.deepEqual(times(sl),[[0,1,60],[1,2,62],[3,2,64]]);
const padded=Cuts.slice(target,8,13);
assert.equal(padded.length,5);
assert.deepEqual(padded.clips,[c('a',0,2,14,3)]);
assert.equal(Cuts.slice(target,12,14).length,2);
assert.equal(Cuts.slice(target,12,14).clips.length,0);
const shifted=Cuts.shift(target,3);
assert.equal(shifted.length,13);
assert.equal(shifted.notes[0].start,3);
assert.deepEqual(Cuts.shift(shifted,-4),Cuts.slice(target,1));
assert.equal(Cuts.shift(target,-50).length,0);

const fit=Cuts.edit(target,1,7,paste,'fit',{fade:.04,gain:1.4});
assert.equal(fit.length,10);
assert.deepEqual(times(fit),[[0,1,60],[2,1,72],[3,2,74],[7,1,64],[8,1,65]]);
assert.deepEqual(fit.clips,[{...c('a',0,1,2,1.5),fade:.04},{...c('b',1,4,5,4),fade:.04,gain:.7},{...c('a',7,3,12.5,4.5),fade:.04}]);
// A second edit inside a stretched clip maps to the same source samples.
assert.deepEqual(Cuts.slice(fit,2,4).clips,[{...c('b',0,2,6,2),fade:.04,gain:.7}]);
const replace=Cuts.edit(target,1,7,paste,'replace');
assert.equal(replace.length,7);
assert.equal(replace.clips[2].start,4);
assert.equal(replace.clips[2].offset,12.5);
assert.deepEqual(times(replace),[[0,1,60],[1.5,.5,72],[2,1,74],[4,1,64],[5,1,65]]);
const insert=Cuts.edit(target,1,1,paste,'insert',{gain:0,fade:0});
assert.equal(insert.length,13);
assert.deepEqual(insert.clips[1],{...c('b',1,2,5,4),gain:0,fade:0});
assert.deepEqual(times(insert).slice(0,4),[[0,1,60],[1.5,.5,72],[2,1,74],[4,1,60]]);
const gap=Cuts.edit(target,15,15,paste,'insert');
assert.equal(gap.length,18);
assert.equal(gap.clips[1].start,15);
assert.equal(gap.notes[4].start,15.5);
const append=Cuts.edit(target,null,null,paste,'append');
assert.equal(append.length,13);
assert.equal(append.clips[1].start,10);
const cut=Cuts.edit(target,1,7,null,'cut');
assert.equal(cut.length,4);
assert.deepEqual(cut.clips,[c('a',0,1,2,1.5),c('a',1,3,12.5,4.5)]);
assert.deepEqual(times(cut),[[0,1,60],[1,1,64],[2,1,65]]);
const silence=Cuts.edit(target,1,7,null,'silence');
assert.equal(silence.length,10);
assert.deepEqual(times(silence),[[0,1,60],[7,1,64],[8,1,65]]);
assert.deepEqual(Cuts.edit(target,12,15,null,'silence'),target);
assert.equal(Cuts.edit(target,0,22,null,'cut').length,0);
const score=Cuts.edit(target,1,7,paste,'score',{style:'flute',gain:.4});
assert.deepEqual(times(score),times(fit));
assert.equal(score.clips[1].duration,6);
assert.equal(score.clips[1].style,'flute');
assert.equal(score.clips[1].gain,.4);
assert.equal(score.clips[1].audioId,undefined);
assert.equal(Cuts.edit(target,2,3,null,'score').clips[1].style,'piano');
assert.equal(Cuts.edit(target,3,4,{notes:[n(0,3)],style:'dusk'},'fit').clips[1].style,'dusk');
for(const t of [sl,padded,shifted,fit,replace,insert,gap,append,cut,silence,score])valid(t);
fit.notes[1].midi=1;
fit.clips[0].offset=999;
assert.equal(JSON.stringify([target,paste]),snapshot);
assert.throws(()=>Cuts.edit(target,2,2,paste,'fit'),RangeError);
assert.throws(()=>Cuts.edit(target,2,3,paste,'bogus'));
assert.throws(()=>Cuts.edit(target,2,3,null,'replace'));
assert.throws(()=>Cuts.slice(target,5,2),RangeError);
assert.throws(()=>Cuts.slice(target,0,Infinity),RangeError);
assert.throws(()=>Cuts.shift(target,NaN),RangeError);
assert.throws(()=>Cuts.edit(target,1,2,paste,'fit',{fade:-1}),RangeError);

// Source takes can be loaded from History without top-level notes. The
// selected part must not accidentally replay the whole original recording.
const take={title:'Two lines',audioId:'full',length:5,audioLength:4.5,mode:'sheet',part:'voice',parts:{
  voice:{instrument:'violin',notes:[n(0,2),n(2,1)]},guitar:{instrument:'cello',notes:[n(.5,1,40),n(1.5,1,42)]}}};
const mixed=Cuts.source(take);
assert.equal(mixed.name,take.title);
assert.equal(mixed.style,'recording');
assert.deepEqual(mixed.clips,[c('full',0,4.5)]);
assert.deepEqual(mixed.notes.map(a=>[a.part,a.index,a.instrument]),[
  ['voice',0,'violin'],['guitar',0,'cello'],['guitar',1,'cello'],['voice',1,'violin']]);
const both=Cuts.slice(mixed,1,2.5);
assert.deepEqual(times(both),[[0,1,60],[0,.5,40],[.5,1,42],[1,.5,60]]);
assert.equal(both.notes[1].part,'guitar');
assert.equal(take.parts.guitar.notes[0].start,.5);
valid(both);
const alone=Cuts.source(take,'guitar');
assert.equal(alone.style,'piano');
assert.equal(alone.clips[0].audioId,undefined);
assert.deepEqual(times(alone),[[.5,1,40],[1.5,1,42]]);
assert.throws(()=>Cuts.source(take,'missing'));
const hits=Cuts.source({title:'Claps',audioId:'hands',mode:'percussion',notes:[n(0,.1),{start:.25},{start:.5}],length:1});
assert.equal(Cuts.slice(hits,.05,.5).notes.length,1);
assert.equal(Cuts.edit(hits,.25,.5,null,'silence').notes.length,2);
assert.equal(Cuts.edit(hits,.25,.5,null,'cut').notes.length,2);
assert.throws(()=>Cuts.edit(target,1,3,hits,'fit'),/percussion/);

// Project scores combine rhythm and pitch, with isolated DOM IDs so the
// open score underneath the project can continue to use its own follower.
const tracks=[{...target,id:'track1-',instrument:'piano'},{...hits,id:'track2-'},{...alone,id:'track3-'}];
const el={clientWidth:295};
let edited;
const settings={prefix:'proj-',onClef(){},clefs:{'track2-':'treble','track3-':'bass'}};
const edit=(...args)=>{edited=args;};
function click(part){
  el.onclick({target:{getAttribute:key=>({'data-part':part,'data-note':'0'})[key]||null},preventDefault(){}});
}
Score.multi(el,tracks,120,edit,settings);
assert.doesNotMatch(el.innerHTML,/NaN|Infinity|undefined|data-part="track2-" data-clef=/);
assert.match(el.innerHTML,/id="proj-track2-0" class="tone" data-note="0" data-part="track2-" aria-label="Claps 1, Hit"/);
assert.match(el.innerHTML,/data-part="track3-" data-clef="bass"/);
click('track2-');
assert.deepEqual(edited,['track2-',0]);
const xml=Score.multiXml(tracks,120,'Project',settings);
assert.match(xml,/<midi-instrument id="P2-I1"><midi-channel>10<\/midi-channel>/);
const parts=xml.match(/<part id="P\d+">[\s\S]*?<\/part>/g);
assert.equal(parts.length,3);
assert.match(parts[0],/<pitch>/);
assert.match(parts[1],/<sign>percussion<\/sign>/);
assert.equal(parts[1].match(/<notehead>x<\/notehead>/g).length,3);
assert.equal(parts[1].match(/<instrument id="P2-I1"\/>/g).length,3);
assert.doesNotMatch(parts[1],/<pitch>|<tie /);
assert.equal(parts[1].match(/<measure /g).length,parts[0].match(/<measure /g).length);
Score.multi(el,[tracks[1]],120,edit,settings);
assert.match(el.innerHTML,/id="proj-tone0" class="tone" data-note="0" data-part="tone"/);
click('tone');assert.deepEqual(edited,[0]);
assert.match(Score.multiXml([tracks[1]],120,'Claps'),/<part-name>Claps<\/part-name>/);
const orchestra=Array.from({length:16},(_,i)=>({id:'staff'+(i+1)+'-',instrument:'flute',notes:[n(1,1)]}));
Score.multi(el,orchestra,120,edit,settings);
assert.match(el.innerHTML,/id="proj-staff16-0"/);
const large=Score.multiXml(orchestra,120,'Test');
assert.doesNotMatch(large,/<midi-channel>10<\/midi-channel>/);
assert.match(large,/<midi-device id="P16-I1" port="2"\/>/);
console.log('All seven nondestructive edits, fit and trim mapping, mixed sources, percussion and project scores passed.');
