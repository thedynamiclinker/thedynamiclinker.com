// One normal Android JS bridge is simulated. Buttons, persistence, the dialog,
// validation, request construction and installation use the packaged editor.
function checkInChrome(workshopSource, app, appName) {
  let frame;
  const key='workshop.v1.'+appName;
  function launch() {
    frame?.remove();
    frame=document.createElement('iframe');document.body.append(frame);
    const w=frame.contentWindow, d=frame.contentDocument;
    d.body.innerHTML='<main id="main"><section data-workshop="home"></section></main><div id="panel"></div>';
    const requests=[];
    w.Plan={command:(op,raw)=>requests.push({op,payload:JSON.parse(raw)})};
    const controls={instructions:'',preview(){},apply:()=>new Set(),reset(){},render(){},setConnection(){},clear(){},validate(){}};
    Object.assign(w,{FamilyControls:controls,LoomControls:controls,LoomChanges:controls});
    w.eval(workshopSource);
    w.Workshop.setup({
      name:appName,places:{home:'Home'},check:{},read:()=>({}),options:{},actions:{done:{label:'Done',run(){}}},
      examples:[],propose:()=>({review:true,changed:true}),
      edits:{preview:()=>({summary:['Add Susie'],label:'Add person',save(){throw Error('Record unexpectedly saved')}}),
        instructions:'',localAdd:()=>null,canUndo:()=>false,example:{tool:{title:'Add person'},ask:'Add person'}}
    });
    const base={selected:0,accounts:[{email:'release-test@example.invalid',connected:true,signedIn:true}],textModels:[{slug:'fixture-model',display:'Fixture model'}]};
    function emit(detail){w.dispatchEvent(new w.CustomEvent('plan-result',{detail:{...base,...detail}}))}
    const get=id=>d.getElementById(id);
    function open(id){w.Workshop.open(id);if(requests.at(-1)?.op!=='status')throw Error('Missing status query');emit({type:'status'})}
    function submit(mode,prompt){
      const field=get('ws-ask');field.value=prompt;field.dispatchEvent(new w.Event('input',{bubbles:true}));
      const button=get('ws-'+mode);
      if(button.disabled||button.hidden)throw Error('Apply is unavailable');
      button.click();
      if(requests.at(-1)?.op!=='extend')throw Error('Request did not reach Plan: '+get('ws-message').textContent);
    }
    function clickIncrease(){
      const btn=d.querySelector('[data-workshop="home"] [aria-label="Increase Count"]');
      if(!btn)throw Error('Missing installed Increase Count');
      btn.click();
    }
    return {open,submit,clickIncrease,reply:s=>emit({type:'extend',result:s}),requests,context:w,get,
      read:()=>JSON.parse(w.localStorage.getItem(key)||'{"items":[]}').items};
  }
  return checkRevisions(launch,app);
}
