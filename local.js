/* A private copy of the signed-in journal on this device, so the next visit opens at once.
   The cloud stays authoritative: app.js checks the revision before anything can be saved. */
(function(scope){
  'use strict';
  const NAME='tradebook-local',STORE='journal',KEY='current',HEAD='heading';
  let opening;
  function open(){
    return opening||=new Promise((resolve,reject)=>{
      const ask=indexedDB.open(NAME,1);
      ask.onupgradeneeded=()=>ask.result.createObjectStore(STORE);
      ask.onsuccess=()=>{ask.result.onversionchange=()=>{ask.result.close();opening=null};resolve(ask.result)};
      ask.onerror=()=>reject(ask.error);
      ask.onblocked=()=>reject(Error('blocked'));
    }).catch(e=>{opening=null;throw e});
  }
  const usable=v=>v&&typeof v.user?.uid==='string'&&Array.isArray(v.trades)&&Array.isArray(v.strategies)&&'revision' in v;
  async function read(){
    const db=await open();
    return new Promise((resolve,reject)=>{
      const ask=db.transaction(STORE).objectStore(STORE).get(KEY);
      ask.onsuccess=()=>resolve(usable(ask.result)?ask.result:null);
      ask.onerror=()=>reject(ask.error);
    });
  }
  // A tab that is behind never replaces a newer copy of the same account.
  const newer=(was,next)=>!was||was.user?.uid!==next.user.uid||
    ((next.revision||0)>=(was.revision||0)&&(next.strategyRevision||0)>=(was.strategyRevision||0));
  async function write(next){
    if(!usable(next))throw Error('incomplete journal');
    const db=await open();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(STORE,'readwrite'),store=tx.objectStore(STORE),ask=store.get(HEAD);
      // The short heading says how new the copy is, so the whole journal is not read back for every save.
      const save=was=>{
        if(!newer(was,next))return;
        store.put(next,KEY);
        store.put({user:{uid:next.user.uid},revision:next.revision,strategyRevision:next.strategyRevision},HEAD);
      };
      ask.onsuccess=()=>{
        if(ask.result)return save(ask.result);
        const full=store.get(KEY);
        full.onsuccess=()=>save(full.result);
      };
      tx.oncomplete=()=>resolve();
      tx.onerror=tx.onabort=()=>reject(tx.error);
    });
  }
  async function clear(){
    const db=await open();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(STORE,'readwrite');
      tx.objectStore(STORE).clear();
      tx.oncomplete=()=>resolve();
      tx.onerror=()=>reject(tx.error);
    });
  }
  /* Edits made on the saved copy before the cloud answered, replayed on the cloud's newer list.
     Only records this device touched change; everything else is taken from the cloud. */
  function merge(base,mine,theirs){
    const text=x=>JSON.stringify(x),was=new Map(base.map(x=>[x.id,text(x)])),now=new Map(mine.map(x=>[x.id,x]));
    const changed=new Map(mine.filter(x=>was.get(x.id)!==text(x)).map(x=>[x.id,x]));
    const out=[];
    for(const x of theirs){
      if(changed.has(x.id)){out.push(changed.get(x.id));changed.delete(x.id)}
      else if(now.has(x.id)||!was.has(x.id))out.push(x);
    }
    return out.concat([...changed.values()]);
  }
  const api={read,write,clear,merge,newer};
  if(typeof module!=='undefined')module.exports=api;
  scope.TBLocal=api;
})(typeof window!=='undefined'?window:globalThis);
