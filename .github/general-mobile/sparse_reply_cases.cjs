// Works with the packaged editor and either a DOM fixture or real Chromium.
function checkRevisions(launch,app) {
  const expect=(v,m)=>{if(!v)throw Error(app+': '+m)};
  const json=v=>JSON.stringify(v);
  const title="Trip counter", prompt="Add a counter to the home screen";
  const first={title,place:'home',blocks:[{type:'stepper',key:'count',label:'Count',start:2}]};
  let host=launch();
  host.open();host.submit('apply-chat',prompt);host.reply(json(first));
  expect(host.read().length===1,'new tool failed to install');
  host.clickIncrease();
  const old=host.read()[0], id=old.id;
  expect(Object.values(old.states).some(s=>s.count===3),'button press did not persist');
  host.open(id);host.submit('apply-chat','Add a packing reminder');
  const sent=host.requests.filter(x=>x.op==='extend').at(-1).payload;
  const input=JSON.parse(sent.input);
  expect(input.revise?.blocks?.[0]?.key==='count','revision missed selected tool');
  expect(!Object.prototype.hasOwnProperty.call(input.revise,'states'),'private saved values sent');
  const note={type:'text',text:'Pack the sleeping bag'};
  host.reply('Here is the change.\n```json\n'+json({edits:[{op:'appendBlock',block:note}]})+'\n```');
  let revised=host.read()[0];
  expect(revised.id===id&&revised.tool.blocks.length===2,'append revision duplicated or lost tool');
  expect(revised.tool.blocks[1].text===note.text&&Object.values(revised.states).some(s=>s.count===3),'append revision lost content or saved counter');
  host.open(id);host.submit('apply-chat','Update the packing note');
  const updated={type:'heading',text:'Sleeping bag packed'};
  host.reply(json({edits:[{op:'replaceBlock',index:1,block:updated}]}));
  revised=host.read()[0];expect(json(revised.tool.blocks)==='['+json(first.blocks[0])+','+json(updated)+']','wrong block replacement');
  host.open(id);host.submit('apply-chat','Add two more reminders');
  const goodButPartial={op:'appendBlock',block:{type:'text',text:'Do not save partial changes'}};
  host.reply(json({edits:[goodButPartial,{op:'replaceBlock',index:77,block:updated}]}));
  expect(json(host.read()[0])===json(revised),'invalid second edit left a partial mutation');
  host=launch();host.open(id);
  const restored=host.read()[0];
  expect(json(restored)===json(revised),'restart lost revised tool');
  host.context.Workshop.back();host.open();
  host.submit('apply-chat','Add an action button');
  const external={title:'Back to settings',place:'home',blocks:[{type:'button',label:'Done',action:'done',args:{}}]};
  host.reply(json(external));
  expect(host.read().length===1&&!host.get('ws-proposal').hidden,'native action bypassed review');
  if(app==='ancestral'||app==='optimal'){
    host.context.Workshop.back();host.open();
    host.submit('apply-chat',app==='ancestral'?'Add Susie to my family':'Modify project');
    host.reply(json(app==='ancestral'?{changes:[{op:'addPerson',name:'Susie'}]}:
      {title:'Preview project change',changes:[{op:'example'}]}));
    expect(host.read().length===1&&!host.get('ws-proposal').hidden,'native record or project edit bypassed review');
  }
  return {idPreserved:true,reopenedCount:3,refusedPartialChange:true,actionPreview:true};
}
if(typeof module!=='undefined')module.exports=checkRevisions;
