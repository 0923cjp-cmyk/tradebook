/* TradeBook v2. Do not resize, re-encode or partially restore a journal. */
(function(root){
  'use strict';
  const enc = new TextEncoder(), dec = new TextDecoder('utf-8',{fatal:true});
  const requireOK = (ok,reason) => { if (!ok) throw Error(reason); };
  const bytes = s => enc.encode(s);
  async function sha(data) {
    const value = typeof data==='string' ? bytes(data) : data;
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',value)),
      n=>n.toString(16).padStart(2,'0')).join('');
  }
  function base64(u) {
    let result='';
    for(let i=0;i<u.length;i+=24576)result+=btoa(String.fromCharCode(...u.subarray(i,i+24576)));
    return result;
  }
  function unbase(s) {
    const str=atob(s), u=new Uint8Array(str.length);
    for(let i=0;i<u.length;i++)u[i]=str.charCodeAt(i);
    return u;
  }
  const pattern=/^data:image\/([a-z0-9.+-]+);base64,/i;
  function picture(src) {
    const match=typeof src==='string' && src.match(pattern);
    requireOK(match && src.length>match[0].length,'截图缺失或不是内嵌原图，操作已停止');
    const value=src.slice(match[0].length), raw=unbase(value);
    requireOK(raw.length && base64(raw)===value,'截图数据不完整，操作已停止');
    return {raw,prefix:match[0],ext:match[1].toLowerCase().replace('jpeg','jpg').replace(/[^a-z0-9]/g,'')};
  }
  function verify(trades,strategies) {
    requireOK(Array.isArray(trades) && Array.isArray(strategies),'缺少交易或策略列表');
    const id = v=> typeof v==='string' && /^[\w.:+-]{1,200}$/.test(v);
    for (const list of [trades,strategies]){
      const ids=new Set();
      for (const x of list){
        requireOK(x && id(x.id) && !ids.has(x.id),'存在无效或重复的记录编号');
        ids.add(x.id);
      }
    }
    strategies.forEach(s=>requireOK(typeof s.name==='string' && (!s.color||/^#[a-f0-9]{3,8}$/i.test(s.color)) &&
      (s.description==null||typeof s.description==='string'),'策略数据异常'));
    trades.forEach((t,i)=>{
      requireOK(typeof t.symbol==='string' && /^[A-Za-z0-9./^_+! -]{1,60}$/.test(t.symbol) &&
        ['LONG','SHORT'].includes(t.side) && Number.isFinite(+t.qty) && +t.qty>0 &&
        Number.isFinite(+t.entry) && +t.entry>0 && Number.isFinite(Date.parse(t.entryDate)) &&
        (!t.exitDate||Number.isFinite(Date.parse(t.exitDate))) &&
        ['fee','exit','stop','tp','mood'].every(k=>t[k]==null||Number.isFinite(+t[k])) &&
        ['asset','strategy','notes'].every(k=>t[k]==null||typeof t[k]==='string') &&
        (!t.asset||['stock','crypto','futures','forex'].includes(t.asset)) &&
        (t.images==null||Array.isArray(t.images)) && !('_tbImages' in t),
        '第 '+(i+1)+' 笔交易的字段异常，未覆盖日志');
      (t.images||[]).forEach(picture);
    });
  }
  const count = trades=>trades.reduce((n,t)=>n+(t.images?.length||0),0);
  // Notes are keyed by day. Backups made before they existed have none, and restoring one leaves notes alone.
  function verifyDays(days){
    requireOK(days===undefined||days&&typeof days==='object'&&!Array.isArray(days)&&
      Object.entries(days).every(([key,n])=>/^\d{4}-\d\d-\d\d$/.test(key)&&typeof n?.text==='string'),'每日笔记异常，未覆盖日志');
  }
  async function create(trades,strategies,zip=true,days){
    verify(trades,strategies);verifyDays(days);
    const files=Object.create(null);
    const body={format:'TradeBook',version:2,storage:zip?'zip':'inline',
      exportedAt:new Date().toISOString(),screenshots:count(trades),trades:structuredClone(trades),strategies:structuredClone(strategies)};
    if(days)body.days=structuredClone(days);
    if(zip)for(const row of body.trades)if(row.images){
      for(let i=0;i<row.images.length;i++){
        const {raw,prefix,ext}=picture(row.images[i]), digest=await sha(raw);
        const path='images/'+digest+'.'+ext;
        files[path]=[raw,{level:0}];
        row.images[i]={prefix,path,digest,size:raw.length};
      }
    }
    const manifest=bytes(JSON.stringify({body,sha256:await sha(JSON.stringify(body))}));
    if(!zip)return manifest;
    files['TradeBook.json']=manifest;
    return fflate.zipSync(files,{level:3});
  }
  async function restore(data,zip=true){
    let files,doc;
    try{
      if(zip){
        let total=0;
        files=fflate.unzipSync(data,{filter:f=>{
          total+=f.originalSize;
          requireOK(total<=512*1024*1024,'备份过大，请在桌面端分批处理');
          return f.name==='TradeBook.json'||/^images\/[a-f0-9]{64}\.[a-z0-9]+$/.test(f.name);
        }});
        requireOK(files['TradeBook.json'],'找不到 TradeBook.json');
        doc=JSON.parse(dec.decode(files['TradeBook.json']));
      }else doc=data instanceof Uint8Array ? JSON.parse(dec.decode(data)) : data;
    }catch(e){throw Error('备份无法读取，文件可能不完整 · '+e.message)}
    const b=doc?.body;
    requireOK(b?.format==='TradeBook' && b.version===2 && (zip?'zip':'inline')===b.storage,'备份格式或版本不匹配');
    requireOK(await sha(JSON.stringify(b))===doc.sha256,'备份校验失败，日志内容有变动');
    if(zip)for(const row of b.trades)if(row.images){
      for(let i=0;i<row.images.length;i++){
        const {prefix,path,digest,size}=row.images[i], raw=files[path];
        requireOK(raw && raw.length===size && await sha(raw)===digest,'截图缺失或已损坏，恢复已停止');
        row.images[i]=prefix+base64(raw);
      }
    }
    verify(b.trades,b.strategies);verifyDays(b.days);
    requireOK(b.screenshots===count(b.trades),'截图数量不匹配');
    return b;
  }

  // Upload immutable pieces first. Only the final transaction publishes the new root.
  // Identical images share pieces within one user's collection, never across users.
  const cache=new Set(), hashPattern=/^[a-f0-9]{64}$/;
  const LIMIT=640000, stored=new Map(); // screenshot → its piece numbers, per collection
  const shelf=store=>{const k=store.path||store;if(!stored.has(k))stored.set(k,new Map());return stored.get(k)};
  async function readChunk(store,key){
    requireOK(hashPattern.test(key),'无效的云端分片编号');
    const ref=store.doc('tb_'+key), snap=await ref.get({source:'server'});
    const data=snap.data()?.payload;
    requireOK(typeof data==='string' && await sha(data)===key,'云端截图或数据不完整，请重试');
    if(ref.path)cache.add(ref.path);
    return data;
  }
  // A quick check for a screenshot that is about to be stored. Backups decode every byte instead.
  function sound(src){
    const head=typeof src==='string'&&src.match(pattern),body=head?src.length-head[0].length:0;
    requireOK(body>0&&body%4===0&&/^[A-Za-z0-9+/]+={0,2}$/.test(src.slice(head[0].length)),'截图缺失或不是内嵌原图，操作已停止');
  }
  // Which pieces hold the screenshots of a journal that matches the cloud, kept with the copy on this device.
  function remembered(store,rows){
    const known=shelf(store);
    return rows.filter(t=>t.images?.length).map(t=>[t.id,t.images.map(src=>known.get(src)||null)]);
  }
  function adopt(store,rows,list){
    const known=shelf(store),byId=new Map(rows.map(t=>[t.id,t]));
    for(const [id,shots] of list||[])(byId.get(id)?.images||[]).forEach((src,i)=>{if(Array.isArray(shots[i]))known.set(src,shots[i])});
  }
  async function pages(store,str){
    const keys=[];
    for(let i=0;i<str.length;i+=560000){
      const payload=str.slice(i,i+560000), key=await sha(payload), ref=store.doc('tb_'+key);
      if(!ref.path||!cache.has(ref.path)){
        await ref.set({payload});
        await readChunk(store,key);
      }
      keys.push(key);
    }
    return keys;
  }
  async function readPages(store,keys){
    requireOK(Array.isArray(keys) && keys.length>0,'无法读取日志分片');
    let data='';
    for(const key of keys)data+=await readChunk(store,key);
    return data;
  }
  async function pack(store,rows){
    // Screenshots alone often exceed the limit, and then there is no need to serialise them to find out.
    const weight=rows.reduce((n,t)=>n+(t.images||[]).reduce((m,src)=>m+(src?.length||0),0),0);
    if(weight<LIMIT&&bytes(JSON.stringify(rows)).length<LIMIT)return {trades:rows,pages:[]};
    const records=[],known=shelf(store);
    for(const t of rows){
      if(!t.images?.length){records.push(t);continue}
      const copy={...t,images:[],_tbImages:[]};
      for(const src of t.images){
        let parts=known.get(src);
        if(!parts){
          sound(src);
          parts=await pages(store,src);
          known.set(src,parts);
        }
        copy._tbImages.push({parts});
      }
      records.push(copy);
    }
    const data=bytes(JSON.stringify(records));
    if(data.length<LIMIT)return {trades:records,pages:[]};
    return {trades:[],pages:await pages(store,base64(fflate.zlibSync(data)))};
  }
  async function read(store,doc,images=true){
    let rows=doc.trades??[];
    requireOK(Array.isArray(rows),'云端日志格式错误');
    if(doc.pages?.length){
      const prior=JSON.parse(dec.decode(fflate.unzlibSync(unbase(await readPages(store,doc.pages)))));
      rows=prior.concat(rows);
    }
    if(!images)return rows;
    // Another device may have erased pieces. From here on only those of this journal are trusted.
    cache.clear();shelf(store).clear();
    for(const row of rows){
      requireOK(row?.id && row.symbol,'交易记录字段缺失');
      if(!row._tbImages)continue;
      const result=[];
      for(const img of row._tbImages){
        const src=await readPages(store,img.parts);
        sound(src);
        shelf(store).set(src,img.parts);
        result.push(src);
      }
      row.images=result;
      delete row._tbImages;
    }
    return rows;
  }
  // Erasing a journal also removes its pieces. They are listed before the empty journal is published,
  // so a piece uploaded later by another device is never touched.
  async function pieces(store){
    const id=root.firebase.firestore.FieldPath.documentId();
    return (await store.where(id,'>=','tb_').where(id,'<','tb`').get({source:'server'})).docs.map(d=>d.ref);
  }
  async function discard(refs){
    cache.clear();stored.clear();
    for(const ref of refs)await ref.delete();
  }
  root.TBVault={pieces,discard,remembered,adopt,create,restore,count,picture,verify,sha,pack,read};
})(globalThis);
