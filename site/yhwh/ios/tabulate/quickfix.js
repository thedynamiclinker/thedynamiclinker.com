// Offline commands use the same bounded edit format as the connected editor.
// Match a whole request. A mention of an instrument is not an edit instruction.
(function(root){
  'use strict';
  var node=typeof module==='object' && module.exports;
  var Tracker=node?require('./pitch.js'):root.GuitarTracker;
  var voices=[
    ['openHat','Open hi-hat',/^open (?:hi|high) ?hats?$/],
    ['hat','Hi-hat',/^(?:(?:closed|tight|short|crisp) )?(?:hi|high) ?hats?$/],
    ['kit','Drum kit',/^(?:drums?|drum (?:kit|set|beat)|drumkit|drumset)$/],
    ['kick','Kick drum',/^(?:kick(?: drums?)?|bass drums?)$/],
    ['snare','Snare drum',/^snare(?: drums?)?$/],
    ['ride','Ride cymbal',/^ride(?: cymbals?)?$/],
    ['tom','Tom',/^tom(?: tom)?s?(?: drums?)?$/],
    ['clap','Hand clap',/^(?:hand ?)?claps?$/],
    ['brush','Brush',/^(?:brush(?:es)?|brushed drums?)$/],
    ['rim','Rim click',/^rim ?(?:click|shot)s?$/],
    ['bass','Bass guitar',/^(?:(?:electric )?bass(?: guitar)?|bassline|bass line)$/],
    ['guitar','Guitar',/^(?:acoustic )?guitar$/],
    ['piano','Piano',/^piano$/],
    ['strings','Bowed strings',/^(?:bowed )?strings$/]
  ];
  function words(prompt){
    return typeof prompt==='string' && prompt.length<=1200 ? prompt.toLowerCase()
      .replace(/[’‘]/g,"'").replace(/[-‐‑‒–—]/g,' ').replace(/[,!?;:]+/g,' ')
      .replace(/\.(?!\d)/g,' ').replace(/\s+/g,' ').trim():'';
  }
  function taps(prompt){
    return /\b(?:taps?|tabs?|tapping|tapped|knocks?|knocking|claps?|clapping|hits?|percussion|beats?|rhythm)\b/.test(words(prompt));
  }
  var source=/(?:(?:my|the|these|this|those|each|every) )?(?:it|that|this|these|them|(?:finger |table )?ta[pb]s?|tapping|claps?|hits?|knocks?|beat|rhythm|sound|audio|recording|notes?|track|clip|song|drums?|guitar|piano)/.source;
  var like=new RegExp('^(?:(?:make|have|let) )?'+source+' sounds? (?:more )?like ');
  var replace=new RegExp('^(turn|change|convert|replace|make|transform) '+source+' (into |to |with |like )?(.+)$');
  function voice(text){
    // Strip only known requests and source phrases. For example, "remove
    // the hi-hat" and "make it sound like a hi-hat or snare" must both fail.
    var target=text.replace(/^(?:here's me tapping|here is me tapping|i was tapping|i tapped out a beat) /,'');
    if(like.test(target))target=target.replace(like,'');
    else {
      var m=target.match(replace);
      if(m){
        if((m[1]==='replace')!==(m[2]==='with '))return null;
        if(!m[2] && m[1]!=='make')return null;
        target=m[3];
      }else target=target.replace(/^(?:use|give me|play it as|sound like|sounds like) /,'');
    }
    target=target.replace(/^(?:a|an|some|the) /,'').replace(/ (?:sound|sounds)$/,'');
    for(var i=0;i<voices.length;i++)if(voices[i][2].test(target))return voices[i];
    return null;
  }
  function plan(prompt,seconds){
    var text=words(prompt);
    if(!text || /[-−–]\s*\d/.test(prompt) || typeof seconds!=='number' || !(seconds>0 && isFinite(seconds)))return null;
    text=text.replace(/^(?:please )?(?:(?:can|could|would) you )?(?:please )?(?:just )?/,'')
      .replace(/ (?:please|thanks|thank you)$/,'')
      .replace(/ (?:and )?keep (?:my |the |its )?(?:original )?(?:timing|rhythm|beat)(?: the same)?$/,'');
    var out={noise:0,gain:1,pitch:false,timing:false,piano:false,from:0,to:null,edits:[],
      drum:'original',mix:1,pitches:[],description:''};
    var piano=/ keep the piano sounding natural$/.test(text);
    if(piano)text=text.replace(/ keep the piano sounding natural$/,'');
    var span=text.match(/ (?:from|between) (\d+(?:\.\d+)?)(?: ?s(?:ec(?:ond)?s?)?)? (?:to|and) (\d+(?:\.\d+)?)(?: ?s(?:ec(?:ond)?s?)?)?$/);
    if(span){
      if(!(+span[1]<+span[2] && +span[2]<=seconds))return null;
      out.from=+span[1];out.to=+span[2];text=text.slice(0,span.index);
    }
    if(/^(?:(?:reduce|lower|remove|filter out|cut|suppress|clean up|get rid of|take out) (?:the )?(?:(?:room|background|ambient) )?(?:noise|hiss|talking|speech|chatter)|noise reduction|de ?noise(?: (?:it|this))?)$/.test(text)){
      out.noise=piano ? .85 : .7;out.piano=piano;
      out.description=piano?'Reduce background sound while preserving the piano.':'Reduce background noise.';
      return out;
    }
    if(piano)return null;
    text=text.replace(/ (\d+) percent\b/g,' $1%')
      .replace(/^make (it|this|the recording|the audio) (\d+) ?% (louder|quieter|softer)$/,'make $1 $3 by $2%')
      .replace(/^turn (?:it|this|the volume) (up|down)\b/,'turn $1 the volume');
    var gain=text.match(/^(?:make (?:it|this|the recording|the audio) )?(louder|quieter|softer)(?: by (\d+) ?%)?$/) ||
      text.match(/^(raise|increase|boost|lower|reduce|decrease|turn up|turn down) (?:the )?volume(?: by (\d+) ?%)?$/);
    if(gain){
      var up=/^(louder|raise|increase|boost|turn up)$/.test(gain[1]);
      var percent=gain[2]==null?25:+gain[2];
      if(!(percent>0 && percent<=(up?100:50)))return null;
      out.gain=(100+(up?percent:-percent))/100;
      out.description=(up?'Raise':'Lower')+' the volume by '+percent+'%.';
      return out;
    }
    var sound=voice(text);
    if(!sound)return null;
    out.drum=sound[0];out.description=sound[1]+' with your original timing.';
    return out;
  }

  function detect(data,rate,events){
    // Keep headroom for quiet phone taps. Only lift transient material,
    // and use a scratch block so the original samples stay untouched.
    var peak=0,energy=0;
    for(var i=0;i<data.length;i++){
      peak=Math.max(peak,Math.abs(data[i]));energy+=data[i]*data[i];
    }
    if(peak<.0005)return;
    var tracker=new Tracker(rate,function(n){
      // A loud steady signal at the recording boundary can resemble an
      // attack because the detector hasn't heard its background level yet.
      if(n.start<.015 && data.length>=3*Math.round(.02*rate)){
        var early=0,late=0,width=Math.round(.02*rate);
        for(var k=0;k<width;k++){
          early+=data[k]*data[k];
          late+=data[k+2*width]*data[k+2*width];
        }
        if(early<1.5*late)return;
      }
      events.push(n);
    },null,'percussion');
    if(peak<.08 && peak>4*Math.sqrt(energy/data.length)){
      var gain=Math.min(24,.08/peak),block=new Float32Array(4096);
      for(i=0;i<data.length;i+=block.length){
        var count=Math.min(block.length,data.length-i);
        for(var j=0;j<count;j++)block[j]=gain*data[i+j];
        tracker.push(block.subarray(0,count));
      }
    }else tracker.push(data);
    tracker.finish();
  }
  function hits(buffer){
    if(!buffer || !buffer.length || !buffer.numberOfChannels || typeof buffer.getChannelData!=='function')return [];
    var rate=buffer.sampleRate, end=buffer.length/rate;
    if(!(rate>=8000 && rate<=384000))return [];
    var events=[];
    // Run the same detector as live Percussion on each channel. A mono
    // downmix can cancel attacks that arrive with opposite polarity.
    for(var c=0;c<Math.min(2,buffer.numberOfChannels);c++)detect(buffer.getChannelData(c),rate,events);
    var result=[];
    events.sort(function(a,b){return a.start-b.start;});
    events.forEach(function(event){
      if(event.start>=end)return;
      var last=result[result.length-1];
      if(last){
        if(event.start-last.start<.06)return;
        last.duration=Math.min(last.duration,event.start-last.start);
      }
      result.push({midi:60,start:event.start,duration:Math.min(event.duration,end-event.start),sourceIndex:result.length});
    });
    return result;
  }
  var api={plan:plan,hits:hits,taps:taps};
  if(node)module.exports=api;else root.QuickFix=api;
}(this));
