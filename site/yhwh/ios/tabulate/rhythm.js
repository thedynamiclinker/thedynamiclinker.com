// Separate the pulse from its subdivisions. Estimate on the moving voice,
// then map the bass through the same performance times to keep hands aligned.
(function(root) {
  'use strict';

  // Densest cluster of inter-attack intervals. A missed attack can add two
  // subdivisions to a span; a breath or speech break shouldn't set the pace.
  function spacing(notes) {
    var gaps=[], i, j=0, width=0, period;
    for(i=1;i<notes.length;i++) {
      var gap=notes[i].start-notes[i-1].start;
      if(gap>=0.08 && gap<=1.4)gaps.push(gap);
    }
    gaps.sort(function(a,b){return a-b;});
    for(i=0;i<gaps.length;i++) {
      while(gaps[i]>gaps[j]*1.5)j++;
      if(i-j+1>width) {
        width=i-j+1;
        period=gaps[(i+j)>>1];
      }
    }
    if(width<0.55*(notes.length-1))return null;
    var seconds=0, slots=0, regular=0;
    gaps.forEach(function(gap){
      var n=Math.round(gap/period);
      if(n<1 || n>3 || Math.abs(gap/period-n)>0.32)return;
      if(n===1)regular++;
      seconds+=gap;
      slots+=n;
    });
    return regular>=0.6*(notes.length-1) ? seconds/slots : null;
  }

  // Compare repeated notes and contour against *competing* group sizes.
  // A scale, tremolo, or run of roughly even notes alone says little about
  // subdivision. A recurring figure can survive transposition and wrong notes.
  function repeat(notes, slots, size) {
    var tones=Object.create(null), pairs=0, equal=0, contour=0, intervals=0;
    notes.forEach(function(n,i) {
      var s=slots[i], old=tones[s-size];
      tones[s]=n.midi;
      if(old==null)return;
      pairs++;
      if(n.midi===old)equal++;
      if(tones[s-1]==null || tones[s-size-1]==null)return;
      var a=n.midi-tones[s-1], b=old-tones[s-size-1];
      intervals++;
      if(a*b>0 && Math.abs(a-b)<=2)contour++;
    });
    if(pairs<4)return 0;
    var shape=contour/Math.max(1,intervals);
    return Math.max(0.5*equal/pairs+0.5*shape,0.72*shape);
  }

  // Keep distinct attacks. Fill in no missing pitches. A performer may slow
  // down appreciably on a chord change, so distinguish a stretched interval
  // from a skipped subdivision by comparing the figure on either side.
  function movingSlots(notes, period, size) {
    var slots=[0];
    for(var i=1;i<notes.length;i++) {
      var ratio=(notes[i].start-notes[i-1].start)/period;
      var step=Math.max(1,Math.round(ratio));
      if(size && ratio>=1.5 && ratio<2.15 && i>=size && i+size<=notes.length) {
        var same=0, shifted=0;
        for(var k=0;k<size;k++){
          var m=notes[i+k].midi;
          if(m===notes[i+k-size].midi)same++;
          if(k+1<size && m===notes[i+k-size+1].midi)shifted++;
        }
        if(same>size/2 && shifted<same)step=1;
      }
      slots.push(slots[i-1]+step);
    }
    return slots;
  }

  function bassSlots(upper, lower, slots, period) {
    var j=0, last=-Infinity;
    return lower.map(function(n){
      while(j+1<upper.length && upper[j+1].start<=n.start)j++;
      var delta=n.start-upper[j].start;
      var scale=delta>0 && j+1<upper.length ?
        (slots[j+1]-slots[j])/(upper[j+1].start-upper[j].start) : 1/period;
      last=Math.max(last+1,Math.round(slots[j]+delta*scale));
      return last;
    });
  }

  function infer(upper, lower) {
    if(upper.length<9)return null;
    var period=spacing(upper);
    if(!period)return null;
    var top=movingSlots(upper,period), bottom=bassSlots(upper,lower,top,period);
    var two=repeat(upper,top,2), four=repeat(upper,top,4), straight=Math.max(two,four);
    var three=repeat(upper,top,3), triples=0, duples=0;
    for(var i=1;i<bottom.length;i++){
      var span=bottom[i]-bottom[i-1];
      if(span%3===0)triples++;
      if(span%2===0)duples++;
    }
    // Independent lower attacks on groups of three are evidence even when
    // the upper voice doesn't repeat. Multiples of six alone are ambiguous.
    var ternary=triples>=2 && triples>=0.75*(bottom.length-1) && triples>duples;
    var binary=duples>=2 && duples>=0.75*(bottom.length-1) && duples>triples;
    // With only a short solo line, coincidental matches are quite common.
    var size, threshold=lower.length>=2 ? 0.44 : upper.length<16 ? 0.68 : 0.55;
    if(!binary && ((three>=threshold && three>straight+0.14) || (ternary && three>=straight-0.1))) {
      size=3;
    } else {
      var regular=(straight>=Math.max(0.55,threshold) && straight>=three+0.14);
      if(!regular && !(binary && straight>=three-0.1))return null;
      // Prefer the ordinary reading nearest a moderate quarter-note pulse.
      size=period<0.21?4:period<0.43?2:1;
    }
    var bpm=Math.round(60/(period*size));
    if(bpm<24 || bpm>220)return null;
    top=movingSlots(upper,period,size===3?3:four>two?4:2);
    // Don't force a whole recording onto the grid if fitting one dense or
    // sparse region would substantially stretch or compress the performance.
    var last=upper.length-1, elapsed=upper[last].start-upper[0].start;
    if(Math.abs(top[last]*period-elapsed)>Math.max(period,0.10*elapsed))return null;
    bottom=bassSlots(upper,lower,top,period);
    var first=Math.min(0,bottom[0]||0);
    return {bpm:bpm, size:size, period:period,
      top:top.map(function(t){return t-first;}),
      bottom:bottom.map(function(t){return t-first;})};
  }

  // Account for a recording that began inside a bar. Prefer no initial
  // silence unless subsequent sustained bass changes identify a downbeat.
  function pickup(slots,size) {
    if(slots.length<2)return 0;
    var best=-Infinity, offset=0, bar=4*size;
    for(var p=0;p<bar;p++){
      var score=p===0?1:0;
      slots.forEach(function(t,i) {
        var place=(t+p)%bar, span=slots[i+1]-t;
        var weight=span===bar?2:1;
        score+=weight*(place===0?3:place===2*size?2:place%size===0?1:0);
      });
      if(score>best){offset=p;best=score;}
    }
    return offset;
  }

  // When the bass clearly plays on the beat, avoid fractional tied tails
  // from drift across a pause. Don't move a coincident upper attack out of
  // its chord or crowd another note into the same slot.
  function alignBass(plan, offset, upper, lower) {
    var size=plan.size, top=plan.top, bottom=plan.bottom, j=0;
    var strong=bottom.filter(function(t){return (t+offset)%size===0;});
    if(size===1 || !strong.length || strong.length<0.6*bottom.length)return false;
    bottom.forEach(function(t,i){
      var beat=Math.round((t+offset)/size)*size-offset;
      if(t===beat || beat<0 || beat<=bottom[i-1] || beat>=bottom[i+1] ||
         lower[i].duration<1.5*size*plan.period)return;
      while(j<top.length && top[j]<t)j++;
      if(top[j]===t){
        if(beat<=top[j-1] || beat>=top[j+1] ||
           Math.abs(upper[j].start-lower[i].start)>0.3*plan.period)return;
        top[j]=beat;
      }
      bottom[i]=beat;
    });
    return true;
  }

  function written(notes, slots, unit, period, start, size, bass) {
    return JSON.parse(JSON.stringify(notes)).map(function(n,i) {
      if(n.sourceIndex==null)n.sourceIndex=i;
      var span=i+1<notes.length?slots[i+1]-slots[i]:Infinity;
      var duration=n.duration/period;
      if(span<=size && n.duration>=(notes[i+1].start-n.start)*0.85)duration=span;
      if(bass && duration>=size*0.72) {
        // Decay shortens held notes. Close small gaps to the next strong
        // bass change but keep the larger rests the player actually left.
        if(span%size===0 && span<=4*size && duration>=span*0.7)duration=span;
        else if(duration>=size*1.5 || Math.abs(duration/size-Math.round(duration/size))<0.3)
          duration=Math.round(duration/size)*size;
      }
      n.duration=Math.max(1,Math.min(span,Math.round(duration)))*unit;
      n.start=Math.max(0,start+slots[i]*unit);
      return n;
    });
  }

  function arrange(upper,lower) {
    upper=upper||[];lower=lower||[];
    var plan=infer(upper,lower);
    if(!plan)return null;
    var unit=60/(plan.bpm*plan.size);
    var start=Math.min(upper[0].start,lower.length?lower[0].start:Infinity);
    var offset=pickup(plan.bottom,plan.size);
    var regularBass=alignBass(plan,offset,upper,lower);
    return {
      bpm:plan.bpm, triplets:plan.size===3, origin:start-offset*unit,
      upper:written(upper,plan.top,unit,plan.period,start,plan.size,false),
      lower:written(lower,plan.bottom,unit,plan.period,start,plan.size,regularBass)
    };
  }
  var api={arrange:arrange};
  if(typeof module==='object' && module.exports)module.exports=api;
  else root.Rhythm=api;
}(this));
