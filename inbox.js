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
  /* ATAS keeps every fill of the account, so a position becomes one trade: from the first fill until it is
     flat again, with average prices. Scaling in and out stays one record, as a trader counts it.
     A day whose fills cancel out is read on its own, so one fill missing months ago cannot shift later trades,
     unless the platform itself says that the position from the day before is still there. */
  const MONTH=30*864e5,ROOT=/[FGHJKMNQUVXZ]\d{1,4}$/;
  const table=text=>text==null?new Map():new Map(JSON.parse(text).map(([contract,...v])=>[contract,v]));
  function trips(docs,specs){
    const books=new Map(),reports=new Map();
    const round=v=>+v.toFixed(8);
    for(const d of [...docs].sort((a,b)=>a.day<b.day?-1:1)){
      if(typeof d?.account!=='string'||!d.account||!DAY.test(d.day))continue;
      if(!reports.has(d.account))reports.set(d.account,{account:{id:d.account,name:d.account},mode:'atas',rows:[],voided:[],pending:0,held:[],odd:[],matched:0});
      const report=reports.get(d.account),by=new Map();
      let fills,known,stops,units,check;
      // One unreadable record is reported and left out. It does not stop the other days.
      try{
        fills=Object.values(d.fills||{}).map(decode);
        need(d.count==null||+d.count===fills.length);
        known=table(d.positions);units=table(d.units);check=table(d.check);
        stops=Object.values(d.stops||{}).map(v=>{const [at,sign,,price,contract]=String(v).split('|');return {at:Date.parse(at),sign:+sign,price:+price,contract}}).filter(x=>x.at&&x.price>0);
      }catch{report.held.push({contract:'',day:d.day,reason:'format'});continue}
      for(const f of fills){if(!by.has(f.contract))by.set(f.contract,[]);by.get(f.contract).push(f)}
      for(const [contract,list] of by){
        // The journal's own table comes first. Other contracts use the tick value that ATAS reports, in dollars only.
        const spec=specs[contract.replace(ROOT,'')],[tick,cost,currency]=units.get(contract)||[],point=tick>0&&cost>0&&(!currency||currency==='USD')?round(cost/tick):0;
        if(spec?.asset!=='futures'&&!point){report.held.push({contract,day:d.day,reason:'product'});continue}
        if(spec?.asset==='futures'&&point&&Math.abs(point-spec.contractSize)>spec.contractSize*1e-6)report.odd.push({contract,day:d.day,reason:'unit',mine:spec.contractSize,theirs:point});
        list.sort((a,b)=>a.time-b.time||(a.id.length-b.id.length)||(a.id<b.id?-1:1));
        const key=JSON.stringify([d.account,contract]),whole=list.reduce((n,f)=>n+f.sign*f.qty,0)===0;
        const real=known.get(contract)?.[0],agrees=q=>real===undefined||Math.abs(real)===Math.abs(q);
        let kept=books.get(key)||null;
        if(kept&&list[0].time-kept.from>MONTH)kept=null;
        // Cuts the day's fills into trades, either from flat or on top of the position from before.
        const cut=start=>{
          const rows=[];let trip=start?{...start,ids:[...start.ids]}:null;
          for(const f of list){
            let left=f.qty;
            while(left){
              if(!trip)trip={side:f.sign,net:0,qty:0,in:0,out:0,fee:0,from:f.time,ids:[]};
              const opening=f.sign===trip.side,q=opening?left:Math.min(left,trip.net);
              trip.ids.push(f.id);trip.fee+=f.fee*q/f.qty;
              if(opening){trip.net+=q;trip.qty+=q;trip.in+=q*f.price}else{trip.net-=q;trip.out+=q*f.price}
              left-=q;
              if(trip.net)continue;
              const entry=round(trip.in/trip.qty),exit=round(trip.out/trip.qty);
              // The first stop placed for this position, on the losing side of the entry: the risk that was planned.
              const stop=stops.filter(x=>x.contract===contract&&x.sign===-trip.side&&x.at>=trip.from-60000&&x.at<=f.time+5000&&(entry-x.price)*trip.side>0).sort((a,b)=>a.at-b.at)[0];
              rows.push({pair:JSON.stringify([trip.ids[0],f.id]),contract,qty:trip.qty,side:trip.side===1?'LONG':'SHORT',entry,exit,stop:stop?.price??null,day:d.day,
                point:spec?.asset==='futures'?0:point,entryDate:new Date(trip.from).toISOString(),exitDate:new Date(f.time).toISOString(),sourceIds:[...new Set(trip.ids)],cost:round(trip.fee)});
              trip=null;
            }
          }
          return {rows,trip};
        };
        const theirs=check.get(contract),lots=l=>l.reduce((n,r)=>n+r.qty,0),points=l=>l.reduce((n,r)=>n+(r.exit-r.entry)*r.qty*(r.side==='LONG'?1:-1),0);
        const same=l=>lots(l)===theirs[0]&&Math.abs(points(l)-theirs[1])<.001;
        let {rows,trip}=cut(whole?null:kept),alone=whole;
        // Sold and bought back with a position from before: today's position tells, or else what ATAS counted as closed.
        if(whole&&kept&&(real===undefined?theirs&&!same(rows):real&&agrees(kept.net))){alone=false;({rows,trip}=cut(kept))}
        if(alone){
          if(real===0)books.delete(key);
          report.rows.push(...rows);
          // A day that starts and ends flat can be compared with ATAS's own statistics.
          if(theirs){
            if(same(rows))report.matched++;
            else report.odd.push({contract,day:d.day,reason:'check',mine:round(points(rows)),theirs:theirs[1]});
          }
        }else if(agrees(trip?.net||0)){books.set(key,trip);report.rows.push(...rows)}
        else{books.delete(key);report.held.push({contract,day:d.day,reason:'position'})}
      }
    }
    for(const [key,trip] of books)if(trip)reports.get(JSON.parse(key)[0]).pending+=trip.net;
    return [...reports.values()];
  }
  const AUTO=TBLink.AUTO,plain=TBLink.plain;
  // What the trader added to a record stays with it when its numbers are corrected.
  const OWN=['strategy','strategyId','notes','mood','images','tags','tp','createdAt'];
  /* Existing records win. A manual or file import of the same trade also counts as present.
     A record from ATAS only changes in two cases, and never where the trader edited it: a commission or stop
     that arrived late, and a fill that arrived late and belongs to the same position. */
  function merge(old,rows,ignored=[],claimed=new Set(rows.map(t=>t.id)),since=''){
    const skip=new Set(ignored),seen=new Map(old.map(t=>[t.id,t])),used=new Set(),index=new Map(),parts=new Map(),loose=new Map();
    const key=t=>JSON.stringify([t.symbol,t.side,+t.qty]),level=(a,b)=>Math.abs(a-b)<=Math.abs(b)*2e-6;
    const add=(map,k,t)=>{if(!map.has(k))map.set(k,[]);map.get(k).push(t)};
    const mine=t=>t.brokerMode==='atas'&&!claimed.has(t.id)&&String(t.exitDate)>=since,part=(t,id)=>JSON.stringify([t.brokerAccount,t.contract,id]);
    for(const t of old){
      add(index,key(t),t);
      if(mine(t))for(const id of t.sourceIds||[])add(parts,part(t,id),t);
      if(!t.brokerAccount)add(loose,t.symbol+t.side,t);
    }
    const near=(a,b)=>Math.abs(Date.parse(a)-Date.parse(b))<2000;
    // ATAS may number old fills anew. A record that none of today's rows claims is then the same trade.
    const other=(p,t)=>!p.brokerAccount||p.brokerMode!==t.brokerMode||mine(p)&&p.brokerAccount===t.brokerAccount;
    // A file lists a scaled position lot by lot. Together those lines are the same trade.
    const split=t=>{
      const lines=(loose.get(t.symbol+t.side)||[]).filter(p=>!used.has(p.id)&&(!p.account||p.account===t.account)&&Date.parse(p.entryDate)>Date.parse(t.entryDate)-2000&&Date.parse(p.exitDate)<Date.parse(t.exitDate)+2000);
      const qty=lines.reduce((n,p)=>n+ +p.qty,0),mean=k=>lines.reduce((n,p)=>n+p[k]*p.qty,0)/qty;
      return lines.length>1&&qty===t.qty&&level(mean('entry'),t.entry)&&level(mean('exit'),t.exit)?lines:null;
    };
    const fresh=[],revised=new Map(),gone=new Set();let duplicates=0;
    for(const t of rows){
      const has=seen.get(t.id);
      if(has){
        duplicates++;
        if(t.brokerMode!=='atas'||!Array.isArray(has.auto))continue;
        // Each number follows ATAS for as long as the trader has not changed it.
        const next={...has,auto:t.auto,sourceIds:t.sourceIds};let moved=false;
        AUTO.forEach((k,i)=>{
          if(has.auto[i]===undefined||plain(k,has[k])!==has.auto[i]||t.auto[i]===has.auto[i]||k==='stop'&&t.stop==null)return;
          next[k]=t[k];moved=true;
        });
        if(moved)revised.set(t.id,next);
        continue;
      }
      if(skip.has(t.id)){duplicates++;continue}
      const same=(index.get(key(t))||[]).find(p=>!used.has(p.id)&&other(p,t)&&(!p.account||p.account===t.account)&&
        level(+p.entry,t.entry)&&level(+p.exit,t.exit)&&near(p.entryDate,t.entryDate)&&near(p.exitDate,t.exitDate));
      if(same){used.add(same.id);duplicates++;continue}
      if(t.brokerMode==='atas'){
        const lines=split(t);
        if(lines){for(const p of lines)used.add(p.id);duplicates++;continue}
        const before=[...new Set(t.sourceIds.flatMap(id=>parts.get(part(t,id))||[]))].filter(p=>!used.has(p.id)&&!gone.has(p.id));
        if(before.length){
          for(const p of before)gone.add(p.id);
          const from=before.find(p=>p.strategy||p.notes||p.images?.length)||before[0];
          for(const k of OWN)if(from[k]!==undefined)t[k]=from[k];
          t.notes=[...new Set(before.map(p=>p.notes).filter(Boolean))].join('\n');
          t.images=before.flatMap(p=>p.images||[]);
          for(const k of ['fee','stop']){const i=AUTO.indexOf(k);if(from.auto?.[i]!==undefined&&plain(k,from[k])!==from.auto[i])t[k]=from[k]}
        }
      }
      seen.set(t.id,t);fresh.push(t);
    }
    // Every fill belongs to one trade. An early record whose fills have all found their place since then is taken out.
    const owner=new Map();
    for(const t of rows)if(t.brokerMode==='atas')for(const id of t.sourceIds)owner.set(part(t,id),t.id);
    for(const p of old){
      if(!mine(p)||used.has(p.id)||gone.has(p.id))continue;
      const id=(p.sourceIds||[]).map(x=>owner.get(part(p,x))).find(Boolean);
      if(!id)continue;
      gone.add(p.id);
      const now=revised.get(id)||seen.get(id);
      if(!now||now.strategy||now.notes||now.images?.length||!(p.strategy||p.notes||p.images?.length))continue;
      const kept=Object.fromEntries(OWN.filter(k=>p[k]!==undefined).map(k=>[k,p[k]])),i=fresh.indexOf(now);
      if(i>=0)fresh[i]={...now,...kept};else revised.set(id,{...now,...kept});
    }
    return {fresh,duplicates,revised,gone};
  }
  async function collect(docs,link,specs,old,since=''){
    const from=p=>docs.filter(d=>(d.platform==='atas')===p);
    const reports=[...fold(from(false),specs),...trips(from(true),specs)],rows=[],claimed=new Set();
    for(const r of reports){
      const list=(await TBLink.normalize(r,specs,link.fee)).rows;
      list.forEach((t,i)=>{claimed.add(t.id);if(!(r.rows[i].day<since))rows.push(t)});
    }
    const out=merge(old,rows,link.ignored,claimed,since),all=k=>reports.flatMap(r=>(r[k]||[]).map(h=>({...h,account:r.account.name})));
    return {...out,accounts:reports.map(r=>r.account.name),pending:reports.reduce((n,r)=>n+r.pending,0),
      held:all('held'),odd:all('odd'),matched:reports.reduce((n,r)=>n+(r.matched||0),0)};
  }
  root.TBInbox={fold,trips,merge,collect};
  if(typeof document==='undefined')return;

  const url=new URL(location.href);
  const asked=['ninjatrader','atas'].includes(url.searchParams.get('connect'))?url.searchParams.get('connect'):'';
  let pair=asked&&url.hash.match(/^#pair=(\d{4,5})\.([a-f0-9]{64})$/);
  if(url.hash.startsWith('#pair='))history.replaceState(null,'',url.pathname+url.search);
  const $=id=>document.getElementById('auto-'+id);
  root.TBInbox.start=({owner,store,specs,getTrades,append,notify})=>{
    const box=document.getElementById('sync-box');
    const link=store.doc('tv_link'),status=store.doc('tv_status');
    const removed=[];
    let config=null,docs=[],beat=null,stops=[],stopDocs=null,whole=false,since='',busy=false,again=false,last=null,closed=false,problem='';
    const el=(tag,text,cls)=>{const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n};
    const say=(text='',error=false)=>{$('info').hidden=!text;$('info').textContent=text;$('info').classList.toggle('error',error)};
    const ago=ms=>{const m=Math.max(0,Math.round((Date.now()-ms)/60000));return m<1?'刚刚':m<60?m+' 分钟前':m<1440?Math.floor(m/60)+' 小时前':Math.floor(m/1440)+' 天前'};
    const ignored=()=>[...(config?.ignored||[]),...removed];
    const app=()=>(pair?asked:config?.platform)==='atas'?'ATAS':'NinjaTrader';
    function paint(){
      const on=!!config?.device;
      $('title').textContent=app()+' 自动同步';
      $('confirm').hidden=!pair;$('on').hidden=!on||!!pair;
      root.TBPanel?.set({auto:on,pair:!!pair});
      const seen=Math.max(beat?.at?.toMillis?.()||0,...docs.map(d=>d.at?.toMillis?.()||0));
      const live=on&&seen&&Date.now()-seen<1260000;
      $('pill').textContent=pair?'待确认':!on?'未连接':problem?'需要处理':live?'同步中':seen?'电脑离线':'等待首次上传';
      $('pill').classList.toggle('live',!!live&&!problem);
      root.TBPanel?.light(!!live&&!problem);
      if(!on)return;
      $('when').textContent=seen?'电脑上次上传：'+ago(seen)+(live?'':'。打开 '+app()+' 后会自动补传。'):'等待电脑上传第一批成交。';
      $('numbers').replaceChildren(...[[last?.accounts.length??0,'账户'],[last?.total??0,'已同步交易'],[last?.pending??0,'未平手数']].map(([v,t])=>{
        const d=document.createElement('div');d.append(el('b',v),el('span',t));return d;
      }));
      $('accounts').replaceChildren(...(last?.accounts||[]).map(a=>el('span',a,'auto-chip')));
      // Compared with what ATAS itself counts as closed on the same day.
      const odd=last?.odd||[],why={product:'这个合约没有每点价值，未写入。',position:'成交与 ATAS 持仓对不上，未写入。等数据补齐会自动更正。',format:'上传的记录读不出来，未写入。'};
      const when=h=>h.day.slice(5).replace('-','/')+' · '+h.account+(h.contract?' · '+h.contract:'')+'：';
      const issues=[...(last?.held||[]).slice(-3).map(h=>el('li',when(h)+why[h.reason])),
        ...odd.filter(h=>h.reason==='check').slice(-3).map(h=>el('li',when(h)+'日志 '+h.mine+' 点，ATAS 统计 '+h.theirs+' 点，请核对。')),
        ...[...new Map(odd.filter(h=>h.reason==='unit').map(h=>[h.contract,h])).values()].slice(-2).map(h=>el('li',h.contract+'：ATAS 里设置的每点价值是 '+h.theirs+' 美元，日志按标准的 '+h.mine+' 美元计算。'))];
      const agreed=app()==='ATAS'&&last?.matched&&!odd.some(h=>h.reason==='check');
      $('agree').hidden=!agreed;if(agreed)$('agree-text').textContent='与 ATAS 统计逐日核对，一致';
      $('update').hidden=app()!=='ATAS'||!docs.some(d=>d.platform==='atas')||docs.some(d=>+d.format>=2);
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
          const out=await append(old=>collect(docs,{...config,ignored:ignored()},specs,old,since),active);
          if(!active())return;
          const total=getTrades().filter(t=>['nt','atas'].includes(t.brokerMode)).length;
          last={...out,total};problem='';
          const newest=docs.map(d=>d.day).sort().pop();
          if(newest&&newest!==config.cursor)link.set({cursor:newest},{merge:true}).catch(()=>{});
          const added=out.fresh.length-(out.gone?.size||0);
          if(added>0)notify('已同步 '+added+' 笔交易，放在「待归类」','success');
          else if(out.gone?.size||out.revised?.size)notify('已按 ATAS 的最新成交更正记录','success');
        }while(again);
      }catch(e){
        if(!closed){if(problem!==e.message)notify('成交同步已暂停 · '+e.message,'error');problem=e.message}
      }finally{busy=false;if(!closed)paint()}
    }
    const failed=e=>{problem=e.code==='permission-denied'?'云端不允许读取同步数据，请检查 Firestore 规则。':'云端连接中断，请刷新页面。';paint()};
    function watch(){
      if(stopDocs||!config?.device)return;
      // A position may be held for up to 30 days, so older days are read along to know how it began. Only the last two weeks are written.
      const back=n=>new Date(Date.parse(config.cursor)-n*86400000).toISOString().slice(0,10);
      whole=!config.cursor;since=whole?'':back(14);
      const from=whole?'0000':back(45);
      stopDocs=store.where('day','>=',from).onSnapshot(s=>{docs=s.docs.map(d=>d.data({serverTimestamps:'none'}));paint();process()},failed);
    }
    function unwatch(){stopDocs?.();stopDocs=null;docs=[];last=null}
    const local=async body=>{
      need(pair&&+pair[1]>1023&&+pair[1]<=65535,asked==='atas'?'配对已过期，请在 ATAS 的指标设置里重新勾选「连接」。':'配对已过期，请在 NinjaTrader 里重新点「连接 TradeBook」。');
      const r=await fetch('http://127.0.0.1:'+pair[1]+'/pair',{method:body?'POST':'GET',cache:'no-store',credentials:'omit',redirect:'error',
        referrerPolicy:'no-referrer',signal:AbortSignal.timeout(body?45000:15000),
        headers:{Authorization:'Bearer '+pair[2],...(body?{'Content-Type':'application/json'}:{})},body:body&&JSON.stringify(body)});
      const d=await r.json();
      need(r.ok&&!d.error,d.error||'电脑没有响应，请重试。');return d;
    };
    const safari=/^((?!chrom|android|edg).)*safari/i.test(navigator.userAgent);
    const explain=e=>(e instanceof TypeError||e.name==='TimeoutError')&&safari?'Safari 不让网页连接电脑上的插件。请把 Chrome 或 Edge 设为默认浏览器，再回 '+app()+' 重新点连接。':
      e instanceof TypeError||e.name==='TimeoutError'?'连不上电脑上的插件。请保持 '+app()+' 打开，并在浏览器提示时允许访问本地网络。':
      e.code==='permission-denied'?'云端不允许保存连接，请检查 Firestore 规则。':e.message;
    async function run(button,work){
      button.disabled=true;say();
      try{await work()}catch(e){say(explain(e),true)}finally{button.disabled=false}
    }
    async function greet(){
      $('user').textContent=(firebase.auth().currentUser?.email||'').replace(/^(.{0,2}).*(?=@)/,'$1***');
      $('past-row').hidden=asked!=='atas';
      $('bind').disabled=true;say('正在读取电脑上的账户…');
      try{
        const d=await local();
        if(asked==='atas'){
          need(d.version===5&&Array.isArray(d.accounts),'插件版本不匹配，请重新下载安装。');
          $('list').className='auto-pick';
          $('list').replaceChildren(...d.accounts.map(a=>{
            const l=el('label','','account-row'),c=el('input');c.type='checkbox';c.checked=true;c.value=String(a.name);
            l.append(c,el('span',a.name),el('em',a.fills?a.fills+' 条成交 · 最近 '+String(a.last).slice(5).replace('-','/'):'还没有成交'));return l;
          }),...(d.accounts.length?[]:[el('small','还没有读到账户。可以先连接，ATAS 登录账户后会自动同步。')]));
        }else{
          need(d.version===4&&Array.isArray(d.accounts)&&d.accounts.length,'插件版本不匹配，请重新下载安装。');
          $('list').replaceChildren(...d.accounts.map(a=>el('span',a,'auto-chip')));
        }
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
      if(asked==='atas'&&$('past').checked&&!getTrades().some(t=>t.brokerMode==='atas'))removed.length=0;
      const atas=asked==='atas',skip=[...$('list').querySelectorAll('input:not(:checked)')].map(c=>c.value);
      // Chicago's trading day, as the plugin counts it: 17:00 starts the next one.
      const today=new Date(Date.now()+7*36e5).toLocaleDateString('en-CA',{timeZone:'America/Chicago'});
      await link.set({device,fee,platform:asked,...(atas?{cursor:null,...($('past').checked&&!getTrades().some(t=>t.brokerMode==='atas')?{ignored:[]}:{})}:{}),linkedAt:firebase.firestore.FieldValue.serverTimestamp()},{merge:true});
      try{await local({uid:owner,refresh:user.refreshToken,device,...(atas?{skip,from:$('past').checked?'':today}:{})})}
      catch(e){await link.set({device:before?.device??null,platform:before?.platform??null},{merge:true}).catch(()=>{});throw e}
      const name=app();
      pair=null;paint();say(atas?'连接成功，正在上传成交。以后打开 ATAS 就会自动同步，这个网页可以关掉。':'连接成功。以后打开 '+name+' 就会自动同步，这个网页可以关掉。');
    });
    $('cancel').onclick=()=>{pair=null;say();paint()};
    $('off-now').onclick=()=>run($('off-now'),async()=>{
      await link.set({device:null},{merge:true});say('已断开。电脑会在约 10 分钟内停止上传，已有交易都保留。');
    });
    stops.push(link.onSnapshot(s=>{
      const next=s.data()||null,was=config?.device;config=next&&{...next,fee:Number(next.fee)||0,ignored:Array.isArray(next.ignored)?next.ignored:[]};
      if(was!==config?.device){unwatch();problem='';root.TBPanel?.set({steps:false})}
      // Older days arrived late: read everything once, then go back to the recent ones.
      if(stopDocs&&config?.device&&!config.cursor){if(whole)process();else{stopDocs();stopDocs=null}}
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
      stop(){closed=true;clearInterval(clock);unwatch();stops.forEach(f=>f());root.TBPanel?.light(false)}
    };
  };
})(globalThis);
