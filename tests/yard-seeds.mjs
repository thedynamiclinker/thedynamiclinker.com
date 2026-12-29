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
  for(const crop of ['carrot','wild','pumpkin','tomato']){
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
