// node tests/score.cjs
const assert = require('node:assert/strict');
const Score = require('../web/score.js');
function note(midi, start, duration) {return {midi, start, duration};}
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
const across = [note(64,4,8)];
assert.equal((inspect(across,'sheet',4).match(/<tie type="start"/g)||[]).length,3);
render(across);
const height = width => Number(render(dense,'sheet',width).match(/height="(\d+)"/)[1]);
assert.ok(height(420)>height(1000));
assert.match(inspect([],'sheet',1),/<rest measure="yes"/);
render([]);
console.log('Score and MusicXML checks passed for both pitched and percussion parts.');
