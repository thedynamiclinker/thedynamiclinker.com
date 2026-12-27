// Keep recordings out of score JSON, links and account requests. A file import
// keeps its original bytes. A mic take gets a mono WAV at the input rate.
(function(root) {
  'use strict';
  var database, opening, cache=Object.create(null);
  function connect() {
    if (database) return Promise.resolve(database);
    if (!opening) opening=new Promise(function(resolve,reject){
      var q=root.indexedDB.open('tabulate-audio',1);
      q.onupgradeneeded=function(){q.result.createObjectStore('recordings');};
      q.onerror=function(){reject(q.error);};
      q.onblocked=function(){reject(new Error('Cannot open audio storage'));};
      q.onsuccess=function(){
        database=q.result;
        database.onversionchange=function(){database.close();database=null;opening=null;};
        database.onclose=function(){database=null;opening=null;};
        resolve(database);
      };
    });
    return opening.catch(function(error){opening=null;throw error;});
  }
  function query(method,id,data) {
    return connect().then(function(db){
      return new Promise(function(resolve,reject){
        var tx=db.transaction('recordings',method==='get'?'readonly':'readwrite');
        var store=tx.objectStore('recordings');
        var q=method==='put'?store.put(data,id):store[method](id);
        tx.oncomplete=function(){resolve(q.result);};
        tx.onabort=function(){reject(tx.error || new Error('Audio transaction aborted'));};
      });
    });
  }
  function mic(rate) {
    var blocks=[], size=0;
    return {
      push:function(samples) {
        // Audio callbacks can reuse their source array immediately after return.
        var buf=new ArrayBuffer(samples.length*2), data=new DataView(buf);
        for (var i=0;i<samples.length;i++)
          data.setInt16(2*i,Math.max(-32768,Math.min(32767,Math.round(samples[i]*32768))),true);
        blocks.push(new Uint8Array(buf));
        size+=buf.byteLength;
      },
      finish:function() {
        var buf=new ArrayBuffer(44+size), bytes=new Uint8Array(buf), header=new DataView(buf);
        function text(at,s){for(var i=0;i<s.length;i++) bytes[at+i]=s.charCodeAt(i);}
        text(0,'RIFF');header.setUint32(4,size+36,true);text(8,'WAVEfmt ');
        header.setUint32(16,16,true);header.setUint16(20,1,true);header.setUint16(22,1,true);
        header.setUint32(24,rate,true);header.setUint32(28,rate*2,true);
        header.setUint16(32,2,true);header.setUint16(34,16,true);
        text(36,'data');header.setUint32(40,size,true);
        var at=44;
        blocks.forEach(function(block){bytes.set(block,at);at+=block.byteLength;});
        blocks=[];
        return buf;
      }
    };
  }
  function prepare(take,bytes) {
    take.audioId=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
    take.audioLength=take.length;
    cache[take.audioId]={bytes:bytes,status:'pending'};
  }
  function save(id) {
    var entry=cache[id];
    if (!entry) return Promise.resolve();
    entry.status='pending';
    return query('put',id,entry.bytes).then(function(){
      if (cache[id]===entry) delete cache[id];
    },function(error){entry.status='failed';throw error;});
  }
  root.Originals={
    mic:mic,prepare:prepare,save:save,
    saveInstrument:function(id,data){return query('put',id,data);},
    state:function(id){return cache[id]?cache[id].status:'yes';},
    // decodeAudioData may detach its input. Never pass it our only copy.
    read:function(id){
      return cache[id]?Promise.resolve(cache[id].bytes.slice(0)):query('get',id);
    },
    remove:function(id){delete cache[id];return query('delete',id);}
  };
}(window));
