// The browser connection belongs only to this page. No storage, URLs from
// the model, account tokens or redirects are involved.
(function(root){
  'use strict';
  var loc=root.location;
  if(!loc || (loc.protocol!=='https:' && !(loc.protocol==='http:' &&
      /^(localhost|127\.0\.0\.1|\[::1\])$/.test(loc.hostname))))return;
  if(root.isSecureContext===false || !root.fetch || !root.AbortController ||
     !root.TextDecoder || !root.ReadableStream || !root.FormData)return;

  var host='https://api.openai.com/v1', key='', job=null;
  var wavPrefix='data:audio/wav;base64,', maxWav=24*1024*1024;
  function Notice(text){this.text=text;}
  function requireValue(ok,message){if(!ok)throw new Notice(message);}
  function check(signal){requireValue(!signal.aborted,'Canceled.');}
  function failHttp(code){
    if(code===401)throw new Notice('OpenAI declined this API key. Check it in Smart fix settings.');
    if(code===403 || code===404)throw new Notice('Check your API project’s access to the model and its tools.');
    if(code===429)throw new Notice('Check your API usage or billing limits, or try again later.');
    throw new Notice('OpenAI could not finish this request (HTTP '+code+').');
  }
  // Bound the decoded body even for compressed or chunked responses.
  async function bytes(response,audio){
    var limit=audio?maxWav:4*1024*1024;
    var message=audio?'The WAV exceeds 24 MiB. Try a shorter edit or mono sound.':'The service returned too much information.';
    var chunks=[],length=0,reader=response.body.getReader(),part;
    try{
      requireValue(!(Number(response.headers.get('content-length'))>limit),message);
      while(!(part=await reader.read()).done){
        length+=part.value.byteLength;
        requireValue(length<=limit,message);
        chunks.push(part.value);
      }
    }catch(e){reader.cancel().catch(function(){});throw e;}
    finally{reader.releaseLock();}
    var out=new Uint8Array(length),offset=0;
    chunks.forEach(function(chunk){out.set(chunk,offset);offset+=chunk.length;});
    return out;
  }
  async function request(token,signal,path,method,body,audio){
    check(signal);
    var headers={Authorization:'Bearer '+token};
    var options={headers:headers,method:method,signal:signal,cache:'no-store',
      credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'};
    if(body instanceof root.FormData)options.body=body;
    else if(body){
      headers['Content-Type']='application/json';
      options.body=JSON.stringify(body);
    }
    var response=await root.fetch(host+path,options);
    if(!response.ok || method==='DELETE'){
      if(response.body)response.body.cancel().catch(function(){});
      if(!response.ok)failHttp(response.status);
      return;
    }
    var data=await bytes(response,audio);
    if(audio)return data;
    try{return JSON.parse(new root.TextDecoder().decode(data));}
    catch(e){throw new Notice('The service returned an incomplete answer. Please retry.');}
  }
  function validate(data){
    requireValue(typeof data.instructions==='string' && data.instructions && data.instructions.length<=49000 &&
      typeof data.input==='string' && data.input && data.input.length<=74000,'Describe the change in a shorter message.');
    var url=data.audioUrl;
    requireValue(typeof url==='string' && url.length<=40*1024*1024 &&
      /^data:audio\/(wav|mpeg|mp4|ogg|webm);base64,/.test(url),
      'Choose a shorter recording in WAV, MP3, M4A, Ogg or WebM format.');
    var encoded=url.slice(url.indexOf(',')+1);
    requireValue(encoded.length>=4 && encoded.length%4===0 && /^[A-Za-z0-9+/]+=*$/.test(encoded) &&
      encoded.slice(-3)!=='===','Check the audio file and try again.');
    var payload={model:'gpt-6.3-astra',store:false,instructions:data.instructions,input:[
      {role:'user',content:[{type:'input_audio',audio_url:url},{type:'input_text',text:data.input}]}
    ]};
    if(data.effort!=null && data.effort!==''){
      requireValue(typeof data.effort==='string' && /^(low|medium|high|xhigh|max)$/.test(data.effort),'Choose a reasoning effort in settings.');
      payload.reasoning={effort:data.effort};
    }
    return payload;
  }
  function fileId(item){
    requireValue(item && typeof item.id==='string' && /^cfile_[A-Za-z0-9_-]{1,128}$/.test(item.id),
      'The service returned an invalid audio file ID.');
    return item.id;
  }
  function asWave(data){
    function string(bytes){return String.fromCharCode.apply(null,bytes);}
    requireValue(data.length>=12 && string(data.subarray(0,4))==='RIFF' && string(data.subarray(8,12))==='WAVE',
      'The service did not return a WAV recording. Your original is safe.');
    // Each slice except the final one ends on a three-byte base64 boundary.
    var blocks=[];
    for(var i=0;i<data.length;i+=24576)blocks.push(root.btoa(string(data.subarray(i,i+24576))));
    return wavPrefix+blocks.join('');
  }
  async function render(token,signal,payload,url,progress){
    var workspace;
    try{
      progress('Workspace','Preparing a temporary audio workspace…');
      var created=await request(token,signal,'/containers','POST',{name:'Tabulate',memory_limit:'1g',
        expires_after:{anchor:'last_active_at',minutes:20}});
      var id=created && created.id;
      requireValue(typeof id==='string' && /^(cntr_|container_)[A-Za-z0-9_-]{1,128}$/.test(id),
        'OpenAI did not return a valid audio workspace.');
      workspace='/containers/'+id;
      check(signal);
      var files=workspace+'/files',form=new root.FormData();
      form.append('file',new root.Blob([url.slice(url.indexOf(',')+1)],{type:'text/plain'}),'recording.txt');
      progress('Upload','Uploading your recording to OpenAI…');
      var upload=await request(token,signal,files,'POST',form);
      var original=fileId(upload);
      requireValue(upload.container_id===id,'Could not verify the recording upload.');
      progress('Render','Recording uploaded. OpenAI is making your edit…');
      payload.tools=[{type:'code_interpreter',container:id}];
      payload.tool_choice='required';
      var response=await request(token,signal,'/responses','POST',payload);
      requireValue(response.status==='completed','The model did not finish this edit. Try again.');
      progress('Download','Getting the finished audio…');
      var list=await request(token,signal,files,'GET');
      var filesOut=(Array.isArray(list.data)?list.data:[]).filter(function(f){
        return f && f.container_id===id && f.source==='assistant' && f.id!==original &&
          typeof f.path==='string' && /\.wav$/i.test(f.path);
      });
      var file=filesOut.find(function(f){return f.path.split('/').pop()==='edited.wav';}) || filesOut[0];
      requireValue(file,'The model did not finish a WAV. Try again or rephrase your request.');
      requireValue(!(file.bytes>maxWav),'The WAV exceeds 24 MiB. Try a shorter edit or mono sound.');
      var wav=await request(token,signal,files+'/'+fileId(file)+'/content','GET',null,true);
      check(signal);
      return asWave(wav);
    }finally{
      if(workspace){
        // Even a canceled operation should remove its workspace. Expiration
        // covers an interrupted deletion or a lost container creation reply.
        var cleanup=new root.AbortController();
        var timer=root.setTimeout(function(){cleanup.abort();},4000);
        try{await request(token,cleanup.signal,workspace,'DELETE');}catch(ignore){}
        finally{root.clearTimeout(timer);}
      }
    }
  }
  function cancel(){
    var old=job;
    job=null;
    if(old)old.controller.abort();
  }
  function answer(result,message){
    var reply={apiConnected:!!key};
    if(result)reply.result=result;
    if(message)reply.message=message;
    return reply;
  }
  async function command(op,data,progress){
    var current;
    try{
      data=data||{};
      if(op==='status')return answer();
      if(op==='apiConnect'){
        var next=typeof data.key==='string'?data.key.trim():'';
        requireValue(/^sk-[A-Za-z0-9_-]{16,509}$/.test(next),'Enter your OpenAI API key. It starts with sk-.');
        cancel();key=next;return answer();
      }
      if(op==='apiDisconnect'){cancel();key='';return answer();}
      if(op==='cancel'){cancel();return answer();}
      requireValue(op==='apiRender','This operation requires the installed app.');
      requireValue(key,'Connect your OpenAI API key first.');
      requireValue(!job,'An audio edit is already running.');
      var payload=validate(data);
      current=job={controller:new root.AbortController()};
      current.timer=root.setTimeout(function(){current.timedOut=true;current.controller.abort();},900000);
      var result=await render(key,current.controller.signal,payload,data.audioUrl,progress||function(){});
      check(current.controller.signal);
      return answer(result);
    }catch(e){
      if(current && current.controller.signal.aborted)
        return answer(null,current.timedOut?'The audio edit timed out. Try a shorter recording.':'Canceled.');
      return answer(null,e instanceof Notice?e.text:'The audio connection was interrupted. Check your connection and try again.');
    }finally{
      if(current)root.clearTimeout(current.timer);
      if(current && current===job)job=null;
    }
  }
  root.BrowserAudio={command:command};
  root.addEventListener('pagehide',function(){cancel();key='';});
}(window));
