/* Desktop uploads → journal. The add-on writes fills per account and trading day into the
   user's own Firestore space. This file pairs them, skips anything already journalled and
   never edits an existing record. */
(function(root){
  'use strict';
  const need=(ok,why='上传的成交数据不完整，本次没有写入。')=>{if(!ok)throw Error(why)};
  const DAY=/^\d{4}-\d\d-\d\d$/;
  function decode(value){
    const p=String(value).split('|');
    need(p.length>=8);
    const [boot,date,sign,qty,price,fee,contract]=p,id=p.slice(7).join('|');
    const f={boot,time:Date.parse(date),sign:+sign,qty:+qty,price:+price,fee:+fee,contract,id};
    need(id&&/^[A-Z0-9]{2,20}$/.test(contract)&&Number.isFinite(f.time)&&[1,-1].includes(f.sign)&&
      Number.isSafeInteger(f.qty)&&f.qty>0&&Number.isFinite(f.price)&&f.price>0&&Number.isFinite(f.fee)&&f.fee>=0);
    return f;
  }
  // A reconnect may list the same executions under new numbers. Identical fills are only
  // counted as often as the largest number seen within one run of the platform.
  function distinct(fills){
    const groups=new Map();
    for(const f of fills){
      const k=JSON.stringify([f.contract,f.time,f.sign,f.qty,f.price]);
      if(!groups.has(k))groups.set(k,new Map());
      const runs=groups.get(k);
      if(!runs.has(f.boot))runs.set(f.boot,[]);
      runs.get(f.boot).push(f);
    }
    const out=[];
    for(const runs of groups.values()){
      const kept=[];
      for(const boot of [...runs.keys()].sort()){
        const list=runs.get(boot).sort((a,b)=>a.id<b.id?-1:1);
        kept.push(...list.slice(0,Math.max(0,list.length-kept.length)));
      }
      out.push(...kept);
    }
    return out;
  }
  // First in, first out per contract. A day is journalled only when its fills explain the
  // reported position. Otherwise that contract waits until it is flat again.
  function fold(docs,specs){
    const accounts=new Map();
    for(const d of docs){
      need(d&&typeof d.account==='string'&&d.account&&DAY.test(d.day));
      if(!accounts.has(d.account))accounts.set(d.account,new Map());
      const days=accounts.get(d.account);
      need(!days.has(d.day));days.set(d.day,d);
    }
    const reports=[];
    for(const [name,days] of accounts){
      const books=new Map(),held=[],rows=[];
      let open=0;
      for(const day of [...days.keys()].sort()){
        const doc=days.get(day),fills=distinct(Object.values(doc.fills||{}).map(decode));
        let positions=null;
        if(doc.positions!=null){
          const list=JSON.parse(doc.positions);
          need(Array.isArray(list)&&list.every(p=>typeof p[0]==='string'&&Number.isSafeInteger(p[1])));
          positions=new Map(list);
        }
        fills.sort((a,b)=>a.time-b.time||(a.id.length-b.id.length)||(a.id<b.id?-1:1));
        for(const f of fills){
          if(!books.has(f.contract))books.set(f.contract,{lots:[],wait:[],days:new Set(),blocked:false});
          const book=books.get(f.contract);
          book.days.add(day);
          let left=f.qty;
          while(left&&book.lots.length&&book.lots[0].sign!==f.sign){
            const a=book.lots[0],qty=Math.min(a.left,left);
            book.wait.push({pair:JSON.stringify([a.id,f.id]),contract:f.contract,qty,side:a.sign===1?'LONG':'SHORT',
              entry:a.price,exit:f.price,entryDate:new Date(a.time).toISOString(),exitDate:new Date(f.time).toISOString(),
              sourceIds:[a.id,f.id],cost:qty*(a.fee/a.qty+f.fee/f.qty)});
            left-=qty;a.left-=qty;if(!a.left)book.lots.shift();
          }
          if(left)book.lots.push({...f,left});
        }
        if(!positions)continue;
        for(const contract of positions.keys())if(!books.has(contract))books.set(contract,{lots:[],wait:[],days:new Set([day]),blocked:false});
        open=[...positions.values()].reduce((n,q)=>n+Math.abs(q),0);
        for(const [contract,book] of books){
          const want=positions.get(contract)||0,have=book.lots.reduce((n,l)=>n+l.sign*l.left,0);
          const known=specs[contract.replace(/[FGHJKMNQUVXZ]\d{1,4}$/,'')]?.asset==='futures';
          if(!known||want!==have||book.blocked){
            if(book.days.size)held.push({contract,day,reason:known?'position':'product'});
            book.blocked=known&&want!==0;
            if(!want){book.lots=[]}
          }else rows.push(...book.wait);
          book.wait=[];book.days=new Set();
        }
      }
      reports.push({account:{id:name,name},mode:'nt',rows,voided:[],pending:open,held});
    }
    return reports;
  }
  // Existing records win. A manual or file import of the same trade also counts as present.
  function merge(old,rows,ignored=[]){
    const skip=new Set(ignored),seen=new Set(old.map(t=>t.id)),used=new Set(),index=new Map();
    const key=t=>JSON.stringify([t.symbol,t.side,+t.qty,+t.entry,+t.exit]);
    for(const t of old){
      if(!index.has(key(t)))index.set(key(t),[]);
      index.get(key(t)).push(t);
    }
    const near=(a,b)=>Math.abs(Date.parse(a)-Date.parse(b))<2000;
    const fresh=[];let duplicates=0;
    for(const t of rows){
      if(seen.has(t.id)||skip.has(t.id)){duplicates++;continue}
      const same=(index.get(key(t))||[]).find(p=>!used.has(p.id)&&!(p.brokerAccount&&p.brokerMode===t.brokerMode)&&(!p.account||p.account===t.account)&&
        near(p.entryDate,t.entryDate)&&near(p.exitDate,t.exitDate));
      if(same){used.add(same.id);duplicates++;continue}
      seen.add(t.id);fresh.push(t);
    }
    return {fresh,duplicates};
  }
  async function collect(docs,link,specs,old){
    const reports=fold(docs,specs),rows=[];
    for(const r of reports)rows.push(...(await TBLink.normalize(r,specs,link.fee)).rows);
    const out=merge(old,rows,link.ignored);
    return {...out,accounts:reports.map(r=>r.account.name),pending:reports.reduce((n,r)=>n+r.pending,0),
      held:reports.flatMap(r=>r.held.map(h=>({...h,account:r.account.name})))};
  }
  root.TBInbox={fold,merge,collect};
  if(typeof document==='undefined')return;

  const url=new URL(location.href);
  let pair=url.searchParams.get('connect')==='ninjatrader'&&url.hash.match(/^#pair=(\d{4,5})\.([a-f0-9]{64})$/);
  if(url.hash.startsWith('#pair='))history.replaceState(null,'',url.pathname+url.search);
  const $=id=>document.getElementById('auto-'+id);
  root.TBInbox.start=({owner,store,specs,getTrades,append,notify})=>{
    const box=document.getElementById('sync-box');
    const link=store.doc('tv_link'),status=store.doc('tv_status');
    const removed=[];
    let config=null,docs=[],beat=null,stops=[],stopDocs=null,cursor='',busy=false,again=false,last=null,closed=false,problem='';
    const el=(tag,text,cls)=>{const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n};
    const say=(text='',error=false)=>{$('info').hidden=!text;$('info').textContent=text;$('info').classList.toggle('error',error)};
    const ago=ms=>{const m=Math.max(0,Math.round((Date.now()-ms)/60000));return m<1?'刚刚':m<60?m+' 分钟前':m<1440?Math.floor(m/60)+' 小时前':Math.floor(m/1440)+' 天前'};
    const ignored=()=>[...(config?.ignored||[]),...removed];
    function paint(){
      const on=!!config?.device;
      $('confirm').hidden=!pair;$('on').hidden=!on||!!pair;
      root.TBPanel?.set({auto:on,pair:!!pair});
      const seen=Math.max(beat?.at?.toMillis?.()||0,...docs.map(d=>d.at?.toMillis?.()||0));
      const live=on&&seen&&Date.now()-seen<1260000;
      $('pill').textContent=pair?'待确认':!on?'未连接':problem?'需要处理':live?'同步中':seen?'电脑离线':'等待首次上传';
      $('pill').classList.toggle('live',!!live&&!problem);
      root.TBPanel?.light('auto',!!live&&!problem);
      if(!on)return;
      $('when').textContent=seen?'电脑上次上传：'+ago(seen)+(live?'':'。打开 NinjaTrader 后会自动补传当天成交。'):'等待电脑上传第一批成交。';
      $('numbers').replaceChildren(...[[last?.accounts.length??0,'账户'],[last?.total??0,'已同步交易'],[last?.pending??0,'未平手数']].map(([v,t])=>{
        const d=document.createElement('div');d.append(el('b',v),el('span',t));return d;
      }));
      $('accounts').replaceChildren(...(last?.accounts||[]).map(a=>el('span',a,'auto-chip')));
      const issues=(last?.held||[]).slice(-4).map(h=>el('li',h.day+' · '+h.account+' · '+h.contract+
        (h.reason==='product'?'：该品种还没有配置每点价值，未写入。':'：成交与持仓对不上，未写入。请导入当天报表补齐。')));
      if(problem)issues.unshift(el('li',problem));
      $('issues').replaceChildren(...issues);$('issues').hidden=!issues.length;
    }
    async function process(){
      if(busy){again=true;return}
      if(!config?.device||closed)return;
      busy=true;
      try{
        do{
          again=false;
          const active=()=>!closed&&!!config?.device;
          const out=await append(old=>collect(docs,{...config,ignored:ignored()},specs,old),active);
          if(!active())return;
          const total=getTrades().filter(t=>t.brokerMode==='nt').length;
          last={...out,total};problem='';
          const newest=docs.map(d=>d.day).sort().pop();
          if(newest&&newest!==config.cursor)link.set({cursor:newest},{merge:true}).catch(()=>{});
          if(out.fresh.length)notify('已自动同步 '+out.fresh.length+' 笔交易','success');
        }while(again);
      }catch(e){
        if(!closed){if(problem!==e.message)notify('成交同步已暂停 · '+e.message,'error');problem=e.message}
      }finally{busy=false;if(!closed)paint()}
    }
    const failed=e=>{problem=e.code==='permission-denied'?'云端不允许读取同步数据，请检查 Firestore 规则。':'云端连接中断，请刷新页面。';paint()};
    function watch(){
      if(stopDocs||!config?.device)return;
      const from=config.cursor?new Date(Date.parse(config.cursor)-14*86400000).toISOString().slice(0,10):'0000';
      stopDocs=store.where('day','>=',from).onSnapshot(s=>{docs=s.docs.map(d=>d.data({serverTimestamps:'none'}));paint();process()},failed);
    }
    function unwatch(){stopDocs?.();stopDocs=null;docs=[];last=null}
    const local=async body=>{
      need(pair&&+pair[1]>1023&&+pair[1]<=65535,'配对已过期，请在 NinjaTrader 里重新点「连接 TradeBook」。');
      const r=await fetch('http://127.0.0.1:'+pair[1]+'/pair',{method:body?'POST':'GET',cache:'no-store',credentials:'omit',redirect:'error',
        referrerPolicy:'no-referrer',signal:AbortSignal.timeout(body?45000:15000),
        headers:{Authorization:'Bearer '+pair[2],...(body?{'Content-Type':'application/json'}:{})},body:body&&JSON.stringify(body)});
      const d=await r.json();
      need(r.ok&&!d.error,d.error||'电脑没有响应，请重试。');return d;
    };
    const explain=e=>e instanceof TypeError||e.name==='TimeoutError'?'连不上电脑上的插件。请保持插件窗口打开，并在浏览器提示时允许访问本地网络。':
      e.code==='permission-denied'?'云端不允许保存连接，请检查 Firestore 规则。':e.message;
    async function run(button,work){
      button.disabled=true;say();
      try{await work()}catch(e){say(explain(e),true)}finally{button.disabled=false}
    }
    async function greet(){
      $('user').textContent=(firebase.auth().currentUser?.email||'').replace(/^(.{0,2}).*(?=@)/,'$1***');
      $('bind').disabled=true;say('正在读取电脑上的账户…');
      try{
        const d=await local();
        need(d.version===4&&Array.isArray(d.accounts)&&d.accounts.length,'插件版本不匹配，请重新下载安装。');
        $('list').replaceChildren(...d.accounts.map(a=>el('span',a,'auto-chip')));
        say();$('bind').disabled=false;
      }catch(e){say(explain(e),true)}
    }
    $('retry').onclick=()=>run($('retry'),greet);
    $('bind').onclick=()=>run($('bind'),async()=>{
      const fee=$('fee').valueAsNumber,user=firebase.auth().currentUser;
      need(Number.isFinite(fee)&&fee>=0&&fee<=1000,'请填写有效的每手费用，没有就填 0。');
      need(user?.uid===owner,'登录已变化，请刷新。');
      need(window===window.top,'请在独立窗口连接。');
      const device=[...crypto.getRandomValues(new Uint8Array(16))].map(n=>n.toString(16).padStart(2,'0')).join('');
      const before=config;
      await link.set({device,fee,linkedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
      try{await local({uid:owner,refresh:user.refreshToken,device})}
      catch(e){await link.set({device:before?.device??null},{merge:true}).catch(()=>{});throw e}
      pair=null;paint();say('连接成功。以后打开 NinjaTrader 就会自动同步，这个网页可以关掉。');
    });
    $('cancel').onclick=()=>{pair=null;say();paint()};
    $('off-now').onclick=()=>run($('off-now'),async()=>{
      await link.set({device:null},{merge:true});say('已断开。电脑会在约 10 分钟内停止上传，已有交易都保留。');
    });
    stops.push(link.onSnapshot(s=>{
      const next=s.data()||null,was=config?.device;config=next&&{...next,fee:Number(next.fee)||0,ignored:Array.isArray(next.ignored)?next.ignored:[]};
      if(was!==config?.device){unwatch();problem=''}
      paint();watch();
    },failed));
    stops.push(status.onSnapshot(s=>{beat=s.data()||null;paint()},()=>{}));
    const clock=setInterval(paint,60000);
    if(pair){box.showModal();greet()}
    paint();
    return {
      ignored,
      // Remember deletions so that the next upload does not bring a record back.
      forget(ids){
        const mine=ids.filter(id=>/^tv-[a-f0-9]{64}$/.test(id));
        if(!mine.length)return;
        removed.push(...mine);
        return link.set({ignored:firebase.firestore.FieldValue.arrayUnion(...mine)},{merge:true})
          .catch(()=>notify('删除记录未能同步到云端，该交易可能重新出现。','error'));
      },
      stop(){closed=true;clearInterval(clock);unwatch();stops.forEach(f=>f());root.TBPanel?.light('auto',false)}
    };
  };
})(globalThis);
