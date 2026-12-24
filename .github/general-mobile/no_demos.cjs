'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {start,apps}=require(process.env.REPLY_HARNESS||'../qa-dec24/verify_replies.cjs');
const directory=process.argv[2];
for(const app of Object.keys(apps)){
 const source=fs.readFileSync(path.join(directory,app+'.js'),'utf8');
 const saved=new Map(), old=app==='ancestral'?'Add Susie to my family':'Make the Connect agent button say:\n/mnt/sinai (large)\nTalk to YHWH (small)\nwhen connected';
 const host=start(app,source,saved);host.open();
 assert.equal(host.read().length,0);
 assert.equal(host.get('ws-examples'),null);
 assert.equal(host.get('ws-local'),null);
 host.submit('apply-chat',old);
 host.reply(JSON.stringify({explanation:'No definition supplied.'}));
 assert.equal(host.read().length,0);
 assert.equal(host.get('ws-proposal').hidden,true);
 assert.match(host.get('ws-message').textContent,/No definition supplied/);
 const userTool={title:'/mnt/sinai',place:'home',blocks:[{type:'note',key:'thought',label:'Susie notes'}]};
 host.submit('apply-chat',old);
 host.reply(JSON.stringify(userTool));
 assert.deepEqual(host.read()[0].tool,userTool);
 const again=start(app,source,saved);again.open();
 assert.deepEqual(again.read()[0].tool,userTool);
 assert.equal(again.get('ws-count').textContent,'1');
 console.log(app+': empty install, no suggestions or request shortcuts, explanation respected, authored content survives restart');
}
