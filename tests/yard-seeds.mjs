import {test} from 'node:test';
import assert from 'node:assert/strict';
import {syncYard} from '../ancestral/yard.mjs';

test('YHWH crops grow on shared beds and only one person can harvest a plant',()=>{
  const room={},key='soil:10:181';
  let seq=0,now=2_000_000;
  const sync=(who,yard)=>syncYard(room,who,{op:'sync',yard},now).reply;
  for(const who of [0,1])sync(who,{seed:{}});
  function act(who,prior,action,ok=true){
    const tag=(++seq).toString(16).padStart(16,'0');
    const reply=sync(who,{ops:[[tag,key,prior,action,0]]});
    assert.deepEqual(reply.ack,[[tag,ok]]);
    return tag;
  }
  let previous='';
  for(const crop of ['carrot','wild','pumpkin','tomato',
    'corn','soybean','rice','wheat','strawberry','pepper','pea','millet','cucumber','cabbage','potato']){
    const seed=act(0,previous,crop);
    assert.equal(sync(1,{}).plots[key].crop,crop);
    const water=act(1,seed,'water');
    act(0,water,'harvest:'+crop,false);
    now+=61_000;
    previous=act(1,water,'harvest:'+crop);
    act(0,water,'harvest:'+crop,false);
  }
  act(0,previous,'not-a-crop',false);
});

test('a bench pays for one cut per build, even with a second player and a replay',()=>{
  const room={},id='bench:94:130';
  function hit(who,n,prior,action,ok){
    const tag=String(n).padStart(16,'0');
    const {reply}=syncYard(room,who,{op:'sync',yard:{seed:{},ops:[[tag,id,prior,action,0]]}},1_000_000);
    assert.deepEqual(reply.ack,[[tag,ok]]);
    return tag;
  }
  hit(0,1,'','salvage',false);
  const built=hit(0,2,'','build',true);
  const cut=hit(1,3,built,'salvage',true);
  hit(0,4,built,'salvage',false);
  hit(0,5,cut,'build',true);
  hit(1,3,built,'salvage',true);
  hit(1,6,built,'salvage',false);
  assert.equal(room.yard.plots[id].built,true);
});
