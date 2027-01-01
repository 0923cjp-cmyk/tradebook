(function(root){
  'use strict';
  const site='https://tradebook-journal-d5n.pages.dev';
  const valid=(ok,why='成交数据不完整，未写入日志。')=>{if(!ok)throw Error(why)};
  const text=s=>new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(atob(s),c=>c.charCodeAt(0)));
  const nat=n=>Number.isSafeInteger(n)&&n>0;
  const positive=x=>Number.isFinite(x)&&x>0;
  function desktop(data){
    valid(data&&!data.error&&data.account&&Array.isArray(data.fills)&&Array.isArray(data.positions),'请确认 NinjaTrader 账户已连接且时间设置正确。');
    const name=text(data.account);
    valid(name&&name.length<=160);
    const positions=new Map(),net=new Map(),seen=new Map(),lots=new Map(),rows=[];
    for(const [contract,qty] of data.positions){
      const k=text(contract);
      valid(Number.isSafeInteger(qty)&&!positions.has(k));
      positions.set(k,qty);
    }
    for(const [ticker,id,date,sign,qty,price,fee] of data.fills){
      const contract=text(ticker),key=text(id),time=Date.parse(date);
      valid(key&&key.length<250&&Number.isFinite(time)&&nat(qty)&&[1,-1].includes(sign)&&positive(price)&&Number.isFinite(fee)&&fee>=0);
      const trade={key,contract,time,sign,qty,price,fee};
      const k=JSON.stringify([contract,key]);
      if(seen.has(k))valid(JSON.stringify(seen.get(k))===JSON.stringify(trade),'平台成交编号冲突，请核对。');
      seen.set(k,trade);
    }
    for(const f of [...seen.values()].sort((a,b)=>a.time-b.time)){
      net.set(f.contract,(net.get(f.contract)||0)+f.qty*f.sign);
      if(!lots.has(f.contract))lots.set(f.contract,[]);
      const book=lots.get(f.contract);
      let left=f.qty;
      while(left&&book.length&&book[0].sign!==f.sign){
        const open=book[0],qty=Math.min(open.left,left);
        rows.push({pair:JSON.stringify([open.key,f.key]),contract:f.contract,qty,
          side:open.sign===1?'LONG':'SHORT',entry:open.price,exit:f.price,
          entryDate:new Date(open.time).toISOString(),exitDate:new Date(f.time).toISOString(),
          sourceIds:[open.key,f.key],cost:qty*(open.fee/open.qty+f.fee/f.qty)});
        left-=qty;open.left-=qty;if(!open.left)book.shift();
      }
      if(left)book.push({...f,left});
    }
    for(const k of new Set([...positions.keys(),...net.keys()]))
      valid((positions.get(k)||0)===(net.get(k)||0),'当前会话的成交与持仓不一致，可能有隔夜仓或数据尚未到齐。请核对后重试。');
    return {account:{name,id:name},mode:'nt',rows,pending:[...positions.values()].reduce((a,x)=>a+Math.abs(x),0),voided:[]};
  }
  async function normalize(data,specs,fee){
    const {mode,account,rows,voided,pending}=data;
    valid(['demo','live','nt','atas'].includes(mode)&&account.id&&account.name&&Array.isArray(rows)&&Array.isArray(voided)&&
      Number.isSafeInteger(pending)&&pending>=0&&Number.isFinite(fee)&&fee>=0&&fee<=1000);
    const key=async (pair,contract)=>'tv-'+await TBVault.sha(JSON.stringify([mode,account.id,mode==='nt'||mode==='atas'?contract:'',pair]));
    const journal=[],seen=new Set();
    for(const f of rows){
      const product=/^([A-Z0-9]+)([FGHJKMNQUVXZ])([0-9]{1,4})$/.exec(f.contract);
      const symbol=product?.[1];
      valid(product&&specs[symbol]?.asset==='futures','该期货合约尚未配置乘数，已暂停同步。');
      valid(f.pair&&nat(f.qty)&&positive(f.entry)&&positive(f.exit)&&['LONG','SHORT'].includes(f.side)&&Date.parse(f.entryDate)<=Date.parse(f.exitDate));
      const id=await key(f.pair,f.contract);
      valid(!seen.has(id),'平台配对编号冲突，请核对。');seen.add(id);
      journal.push({id,source:mode==='atas'?'ATAS':'Tradovate '+mode,account:account.name,brokerAccount:account.id,brokerMode:mode,
        contract:f.contract,symbol,asset:'futures',entryDate:new Date(f.entryDate).toISOString(),exitDate:new Date(f.exitDate).toISOString(),
        qty:f.qty,entry:f.entry,exit:f.exit,side:f.side,sourceIds:f.sourceIds,
        fee:+(f.cost>0?f.cost:fee*f.qty).toFixed(8),stop:f.stop??null,tp:null,strategy:'',notes:'',mood:3,images:[]});
    }
    TBVault.verify(journal,[]);
    return {rows:journal,voided:new Set(await Promise.all(voided.map(v=>key(v)))),pending};
  }
  function merge(old,report){
    const seen=new Map(old.map(t=>[t.id,t]));
    for(const id of report.voided)valid(!seen.has(id),'平台已撤销或更正已同步成交。请对照成交记录核实，原日志已保留。');
    const fresh=[];
    const fingerprint=t=>JSON.stringify([t.symbol,t.side,+t.entry,+t.exit,+t.qty,Date.parse(t.entryDate),Date.parse(t.exitDate)]);
    const matches=new Map();
    for(const t of old){
      const sig=fingerprint(t);
      if(!matches.has(sig))matches.set(sig,[]);
      matches.get(sig).push(t);
    }
    for(const t of report.rows){
      const same=seen.get(t.id);
      if(same){
        valid(fingerprint(same)===fingerprint(t)&&same.contract===t.contract,'同一笔成交的数量、时间或价格发生变化，请手动核对。');
        continue;
      }
      const possible=matches.get(fingerprint(t))||[];
      if(possible.some(prev=>{
        if(prev.brokerMode===t.brokerMode&&prev.brokerAccount)return false;
        if(prev.account&&![t.account,t.brokerAccount].includes(prev.account))return false;
        if(prev.contract&&prev.contract!==t.contract&&!/^\w+[FGHJKMNQUVXZ]\d{1,4}$/.test(prev.contract))return false;
        return !prev.contract||prev.contract===t.contract||prev.contract.replace(/\d{1,4}$/,m=>m.slice(-1))===t.contract.replace(/\d{1,4}$/,m=>m.slice(-1));
      }))continue;
      fresh.push(t);
    }
    return {fresh,duplicates:report.rows.length-fresh.length,pending:report.pending};
  }
  root.TBLink={desktop,normalize,merge};
  if(typeof document==='undefined')return;
  const url=new URL(location.href),$=id=>document.getElementById(id);
  // All of these run accounts on Tradovate. The sign-in is the same for each of them.
  const FIRMS=['Lucid Trading','Apex Trader Funding','Tradeify','Take Profit Trader','MyFundedFutures','TradeDay',
    'Elite Trader Funding','FundedNext Futures','FTMO Futures','E8 Futures','The Trading Pit Futures','个人 Tradovate 账户'];
  const HUES=['#6d4aed','#2563eb','#0f9f78','#d9641e','#c2417c','#0e7f9b'];

  // Decides which part of the dialog is visible. Both connection types report here.
  root.TBPanel=(()=>{
    const state={auto:false,pair:false,web:'none',firm:'',plat:'',adding:false,oauth:false},lights={};
    function draw(){
      const linked=state.auto||state.web==='active',picking=!state.pair&&!['wait','choose'].includes(state.web)&&!state.firm&&!state.plat&&(!linked||state.adding);
      $('auto').hidden=!(state.auto||state.pair)||['wait','choose'].includes(state.web)||picking||!!state.firm||(!!state.plat&&!state.pair);
      $('start').hidden=!picking;
      $('atas').hidden=state.plat!=='atas'||state.pair;$('pick').hidden=state.plat!=='tradovate'||!!state.firm||state.pair||['wait','choose'].includes(state.web);
      $('firm').hidden=!state.firm||['wait','choose'].includes(state.web)||state.pair;
      $('web-wait').hidden=state.web!=='wait';$('web-choose').hidden=state.web!=='choose';
      $('web-active').hidden=state.web!=='active'||picking||!!state.firm||!!state.plat||state.pair;
      $('add-account').hidden=!linked||picking||!!state.firm||!!state.plat||state.pair||['wait','choose'].includes(state.web);
      $('start-back').hidden=!linked;
      $('link-old').hidden=!picking;
      $('firm-name').textContent=state.firm;
      $('firm-web').hidden=!state.oauth;$('firm-plugin').open=!state.oauth;$('firm-pending').hidden=state.oauth;
      $('link-head').textContent=picking||state.plat?'连接账户':'成交同步';
    }
    return {state,set(next){Object.assign(state,next);draw()},
      light(kind,on){lights[kind]=on;$('sync-state').hidden=!Object.values(lights).some(Boolean)}};
  })();
  const panel=root.TBPanel;

  root.TBLink.start=({owner,specs,append,ignored,notify})=>{
    const box=$('sync-box'),isSite=location.origin===site,android=url.searchParams.get('app')==='android';
    const target=url.searchParams.get('connect'),flag=url.searchParams.get('result');
    let active=null,timer,loading=false,popup=null,ticker,closed=false;
    const el=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n};
    const say=(msg='',error=false)=>{const n=$('web-info');n.hidden=!msg;n.textContent=msg;n.classList.toggle('error',error)};
    const api=async(action,extra={})=>{
      const user=firebase.auth().currentUser;
      valid(user&&user.uid===owner,'登录已变化，请刷新。');
      const res=await fetch('/api/broker',{method:'POST',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(44000),
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+await user.getIdToken()},body:JSON.stringify({action,...extra})});
      const d=await res.json();
      valid(res.ok&&!d.error,d.error||'连接失败，请重试。');return d;
    };
    async function run(work){
      if(loading)return;
      loading=true;say();
      const buttons=box.querySelectorAll('[data-web]');
      buttons.forEach(b=>b.disabled=true);
      try{await work()}
      catch(e){
        const msg=e instanceof TypeError||e.name==='TimeoutError'?'连接超时，请检查网络后重试。':e.message;
        say(msg,true);
        if(active){clearTimeout(timer);$('web-pill').textContent='已暂停';$('web-pill').classList.remove('live');panel.light('web',false);
          if(!box.open)notify('成交同步已暂停 · '+msg,'error');
          timer=setTimeout(()=>{if(active&&!closed)run(sync)},300000)}
        else if(panel.state.web==='wait')stopWaiting();
      }finally{loading=false;buttons.forEach(b=>b.disabled=false)}
    }
    // ---- firm picker
    function firms(){
      const q=$('pick-search').value.trim().toLowerCase();
      const list=FIRMS.filter(n=>n.toLowerCase().includes(q));
      $('pick-list').replaceChildren(...list.map(n=>{
        const b=el('button','','firm'),mark=el('i',n[0]);b.type='button';mark.style.background=HUES[FIRMS.indexOf(n)%HUES.length];
        const t=el('span');t.append(el('b',n),el('small','Tradovate · 只读'));b.append(mark,t);
        b.onclick=()=>{say();panel.set({firm:n})};return b;
      }));
      $('pick-none').hidden=!!list.length;
    }
    $('pick-search').oninput=firms;firms();
    $('pick-other').onclick=()=>panel.set({firm:'Tradovate 账户'});
    for(const b of box.querySelectorAll('[data-plat]'))b.onclick=()=>{say();panel.set({plat:b.dataset.plat})};
    for(const b of box.querySelectorAll('[data-plat-back]'))b.onclick=()=>{say();panel.set({plat:''})};
    $('start-back').onclick=()=>panel.set({adding:false});
    $('firm-back').onclick=()=>{say();panel.set({firm:''})};
    $('add-account').onclick=()=>panel.set({adding:true,firm:'',plat:''});
    // ---- web sign-in
    function stopWaiting(){clearInterval(ticker);try{popup?.close()}catch{}popup=null;panel.set({web:active?'active':'none'})}
    async function arrived(result){
      clearInterval(ticker);popup=null;
      if(result!=='approved'){
        panel.set({web:active?'active':'none'});
        say(result==='cancelled'?'已取消授权。':'登录没有完成或已超时，请重新连接。',true);return;
      }
      $('wait-text').textContent='正在查找 Live 和 Demo 账户…';panel.set({web:'wait'});
      choose((await api('complete')).choices);
    }
    if(isSite&&typeof BroadcastChannel==='function')
      new BroadcastChannel('tradebook-tradovate').onmessage=e=>{
        if(panel.state.web==='wait'&&['approved','cancelled','state'].includes(e.data?.result))run(()=>arrived(e.data.result));
      };
    $('web-login').onclick=()=>{
      if(!isSite){location.assign(site+'/?connect=tradovate');return}
      // The window must open inside the click itself, otherwise browsers block it.
      // A fresh name each time: a retry must not reuse a window that is just closing.
      popup=android?null:window.open('about:blank','tradovate-'+Date.now(),'popup,width=520,height=820');
      run(async()=>{
        try{
          const dest=new URL((await api('begin',{popup:!!popup,android})).url);
          valid(dest.origin==='https://trader.tradovate.com'&&dest.pathname==='/oauth','授权地址错误。');
          if(!popup){location.assign(dest.href);return}
          popup.location.replace(dest.href);
        }catch(e){popup?.close();popup=null;throw e}
        const from=Date.now();
        $('wait-text').textContent='请在 Tradovate 窗口里完成登录';
        panel.set({web:'wait'});clearInterval(ticker);
        ticker=setInterval(()=>{
          const n=Math.floor((Date.now()-from)/1000);
          $('wait-time').textContent=Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
          if(n>600){stopWaiting();say('等待超过 10 分钟，请重新连接。',true)}
        },1000);
      });
    };
    $('wait-cancel').onclick=stopWaiting;
    function choose(list){
      valid(list?.length,'没有找到可用账户。');
      $('choose-list').replaceChildren(...list.map(a=>{
        const l=el('label','','account-row'),c=el('input');c.type='checkbox';c.checked=true;c.value=JSON.stringify({id:a.id,mode:a.mode});
        l.append(c,el('span',a.name),el('em',a.mode==='live'?'Live':'Demo'));return l;
      }));
      panel.set({web:'choose'});
    }
    $('web-bind').onclick=()=>run(async()=>{
      const accounts=[...$('choose-list').querySelectorAll('input:checked')].map(c=>JSON.parse(c.value)),fee=$('web-fee').valueAsNumber;
      valid(accounts.length,'请至少选择一个账户。');
      valid(Number.isFinite(fee)&&fee>=0&&fee<=1000,'请填写有效的每手费用，没有就填 0。');
      connected(await api('bind',{accounts,fee}));await sync();
    });
    function connected(d){
      active={accounts:d.accounts,fee:d.fee};
      $('web-names').replaceChildren(...d.accounts.map(a=>el('span',a.name,'auto-chip')));
      panel.set({web:'active',firm:'',plat:'',adding:false});
    }
    async function sync(){
      clearTimeout(timer);
      const a=active;if(!a||closed)return;
      const d=await api('sync'),issues=[],rows=[],gone=new Map();
      let pending=0;
      for(const r of d.reports){
        if(r.error){issues.push(r.account.name+'：'+r.error);continue}
        const known=r.rows.filter(f=>specs[f.contract.replace(/[FGHJKMNQUVXZ]\d{1,4}$/,'')]?.asset==='futures');
        if(known.length<r.rows.length)issues.push(r.account.name+'：有品种还没有配置每点价值，未写入。');
        try{
          const n=await normalize({...r,rows:known},specs,a.fee);
          rows.push(...n.rows);pending+=n.pending;for(const id of n.voided)gone.set(id,r.account.name);
        }catch(e){issues.push(r.account.name+'：'+e.message)}
      }
      const out=await append(old=>{
        for(const t of old)if(gone.has(t.id))issues.push(gone.get(t.id)+'：平台撤销了一笔已同步的成交（'+t.symbol+'），请核对。');
        return root.TBInbox.merge(old,rows,ignored());
      },()=>active===a&&!closed);
      if(active!==a||closed)return;
      if(out.fresh.length)notify('已自动同步 '+out.fresh.length+' 笔交易','success');
      $('web-numbers').replaceChildren(...[[a.accounts.length,'账户'],[rows.length,'本交易日成交'],[pending,'未平手数']].map(([v,t])=>{
        const n=el('div');n.append(el('b',v),el('span',t));return n;
      }));
      $('web-issues').replaceChildren(...issues.map(t=>el('li',t)));$('web-issues').hidden=!issues.length;
      $('web-when').textContent=new Date().toLocaleTimeString('zh-CN',{hour12:false})+' 已同步。网页打开时每分钟更新。';
      $('web-pill').textContent='同步中';$('web-pill').classList.add('live');panel.light('web',true);
      const again=()=>{timer=setTimeout(()=>{if(document.hidden||loading)again();else run(sync)},60000)};again();
    }
    $('web-now').onclick=()=>run(sync);
    $('web-exit').onclick=()=>run(async()=>{
      await api('exit');clearTimeout(timer);active=null;panel.light('web',false);panel.set({web:'none'});
      say('已断开 Tradovate，已有交易都保留。');
    });
    // ---- start
    $('link-close').onclick=()=>box.close();
    $('btn-sync').onclick=()=>{if(!box.open)box.showModal()};
    if(['tradovate','ninjatrader','atas'].includes(target)){
      if(!url.hash.startsWith('#pair=')&&!box.open)box.showModal();
      const clean=new URL(location.href);clean.searchParams.delete('connect');clean.searchParams.delete('result');
      history.replaceState(null,'',clean);
    }
    panel.set({});
    run(async()=>{
      let cfg;
      try{cfg=await (await fetch(site+'/api/broker',{cache:'no-store',signal:AbortSignal.timeout(10000)})).json()}catch{return}
      panel.set({oauth:cfg.oauth===true&&cfg.journal===4});
      if(!isSite||!panel.state.oauth)return;
      if(target==='tradovate'&&flag){await arrived(flag);return}
      const d=await api('status');
      if(d.connected&&d.accounts){connected(d);await sync()}
      else if(d.connected)choose(d.choices);
      else if(target==='tradovate')panel.set({firm:'Tradovate 账户'});
    });
    return {pause(){closed=true;clearTimeout(timer);clearInterval(ticker);panel.light('web',false)}};
  };
})(globalThis);
