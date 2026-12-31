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
    valid(['demo','live','nt'].includes(mode)&&account.id&&account.name&&Array.isArray(rows)&&Array.isArray(voided)&&
      Number.isSafeInteger(pending)&&pending>=0&&Number.isFinite(fee)&&fee>=0&&fee<=1000);
    const key=async (pair,contract)=>'tv-'+await TBVault.sha(JSON.stringify([mode,account.id,mode==='nt'?contract:'',pair]));
    const journal=[],seen=new Set();
    for(const f of rows){
      const product=/^([A-Z0-9]+)([FGHJKMNQUVXZ])([0-9]{1,4})$/.exec(f.contract);
      const symbol=product?.[1];
      valid(product&&specs[symbol]?.asset==='futures','该期货合约尚未配置乘数，已暂停同步。');
      valid(f.pair&&nat(f.qty)&&positive(f.entry)&&positive(f.exit)&&['LONG','SHORT'].includes(f.side)&&Date.parse(f.entryDate)<=Date.parse(f.exitDate));
      const id=await key(f.pair,f.contract);
      valid(!seen.has(id),'平台配对编号冲突，请核对。');seen.add(id);
      journal.push({id,source:'Tradovate '+mode,account:account.name,brokerAccount:account.id,brokerMode:mode,
        contract:f.contract,symbol,asset:'futures',entryDate:new Date(f.entryDate).toISOString(),exitDate:new Date(f.exitDate).toISOString(),
        qty:f.qty,entry:f.entry,exit:f.exit,side:f.side,sourceIds:f.sourceIds,
        fee:+(f.cost>0?f.cost:fee*f.qty).toFixed(8),stop:null,tp:null,strategy:'',notes:'',mood:3,images:[]});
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
  const url=new URL(location.href);
  let nt=url.searchParams.get('connect')==='ninjatrader'&&url.hash.match(/^#nt=(\d{4,5})\.([a-f0-9]{64})$/);
  if(url.hash.startsWith('#nt='))history.replaceState(null,'',url.pathname+url.search);
  const $=id=>document.getElementById('link-'+id);
  root.TBLink.start=({owner,specs,append,beforeBind,notify})=>{
    const box=document.getElementById('sync-box'),dot=document.getElementById('sync-state');
    const isSite=location.origin===site,android=url.searchParams.get('app')==='android';
    const target=url.searchParams.get('connect'), flag=url.searchParams.get('result');
    let timer,active=null,loading=false,mode,managed=false,protocol=0;
    const open=()=>{if(!box.open)box.showModal()};
    const info=(msg='',error=false)=>{ $('info').hidden=!msg;$('info').textContent=msg;$('info').classList.toggle('error',error) };
    const show=(step,label,pill)=>{
      for(const view of ['home','choose','active','complete'])$(view).hidden=view!==step;
      $('label').textContent=label;$('pill').textContent=pill;$('pill').classList.toggle('live',step==='active');
      $('exit').hidden=step==='home';$('old').hidden=step!=='home';
      $('exit').textContent=step==='active'?'断开连接':'取消连接';
      $('web').hidden=!managed||!isSite;
      // Developer keys are not something a trader has. Offer web sign-in only once the site itself holds them.
      const usable=managed||step!=='home';
      $('brand').hidden=!usable;$('other').hidden=!isSite||!protocol||!managed;$('host').hidden=true;
      $('more-name').textContent=usable?'Tradovate 网页登录与其他方式':'Rithmic 与旧版程序';
      $('keys').querySelector('summary').textContent=managed?'已有只读令牌':'已有 Tradovate 应用授权';
      $('method').closest('label').hidden=managed;
      if(managed){$('method').value='token';$('method').onchange()}
    };
    function home(){show('home','只读连接','未连接')}
    const api=async(action,extra={})=>{
      valid(isSite,'请从正式站连接。');
      const user=firebase.auth().currentUser;
      valid(user&&user.uid===owner,'登录已变化，请刷新。');
      const res=await fetch('/api/broker',action?{method:'POST',cache:'no-store',redirect:'error',
        signal:AbortSignal.timeout(44000),headers:{'Content-Type':'application/json',Authorization:'Bearer '+await user.getIdToken()},
        body:JSON.stringify({action,...extra})}:{cache:'no-store',signal:AbortSignal.timeout(10000)});
      const d=await res.json();
      valid(res.ok&&!d.error,d.error||'连接失败，请重试。');return d;
    };
    async function run(work){
      if(loading)return;
      loading=true;
      const buttons=box.querySelectorAll('button:not(#link-close),input,select');
      buttons.forEach(b=>b.disabled=true);
      info();
      try{await work()}
      catch(e){
        clearTimeout(timer);dot.hidden=true;
        if(active){$('pill').textContent='已暂停';$('pill').classList.remove('live');$('update').textContent='请核对后重试。'}
        const msg=e instanceof TypeError||e.name==='TimeoutError'
          ?(nt?'本机连接失败。请保持插件打开并允许浏览器访问本地网络。':'连接超时，请检查网络后重试。'):e.message;
        info(msg,true);if(active&&!box.open)notify('成交同步已暂停 · '+msg);
      }finally{loading=false;buttons.forEach(b=>b.disabled=false)}
    }
    const local=async()=>{
      valid(nt&&+nt[1]>1023&&+nt[1]<=65535,'配对已过期，请从 NinjaTrader 重新连接。');
      const res=await fetch('http://127.0.0.1:'+nt[1]+'/executions',{
        headers:{Authorization:'Bearer '+nt[2]},signal:AbortSignal.timeout(10000),
        cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});
      valid(res.ok,'本机连接已失效，请在插件里重新连接。');
      return desktop(await res.json());
    };
    function choose(d){
      mode=d.mode;
      valid(d.accounts?.length,'没有可用账户。');
      $('account').replaceChildren(...d.accounts.map(a=>new Option(a.name,a.id)));
      if(d.accounts.length>1)$('account').prepend(new Option('选择一个账户','',true,true));
      $('scope').textContent=mode==='nt'?'本次会话按先进先出配对。优先用平台佣金，未提供时按上方费用计算。':'读取平台当前交易日的平仓配对。费用按上方数值估算，填 0 表示不扣费用。';
      show('choose',mode==='nt'?'NinjaTrader 8':mode==='live'?'实盘 · Live':'模拟 / 考核 · Demo','待确认');
    }
    function connected(d){
      beforeBind();
      active={mode:d.mode,id:d.account.id,fee:d.fee};
      $('name').textContent=d.account.name;
      $('metrics').replaceChildren();$('update').textContent='正在读取成交…';
      show('active',d.mode==='nt'?'NinjaTrader 8':d.mode==='live'?'实盘 · Live':'模拟 / 考核 · Demo','已连接');
    }
    function schedule(){
      clearTimeout(timer);
      if(active)timer=setTimeout(()=>{if(document.hidden||loading)schedule();else run(()=>sync())},60000);
    }
    async function sync(data){
      clearTimeout(timer);
      const a=active;
      if(!a)return;
      const d=data||(a.mode==='nt'?await local():await api('sync',{account:a.id,mode:a.mode}));
      valid(d.account.id===a.id&&d.mode===a.mode,'交易账户已变化，请重新绑定。');
      const report=await normalize(d,specs,a.fee);
      if(a!==active)return;
      const out=await append(report,()=>active===a);
      if(a!==active)return;
      $('metrics').replaceChildren(...[[out.fresh.length,'新增记录'],[out.duplicates,'已跳过'],[out.pending,'未平手数']].map(([v,label])=>{
        const el=document.createElement('div'),n=document.createElement('b'),t=document.createElement('span');
        n.textContent=v;t.textContent=label;el.append(n,t);return el;
      }));
      $('update').textContent=new Date().toLocaleTimeString('zh-CN',{hour12:false})+' 已同步 · '+(a.mode==='nt'?'本次会话':'当前交易日')+'。页面在前台时每分钟更新。';
      $('pill').textContent='已连接';$('pill').classList.add('live');dot.hidden=false;schedule();
    }
    async function begin(personal){
      const selected=personal?$('personal-env').value:$('env').value;
      const id=$('id').value.trim();
      if(personal&&$('method').value==='token'){
        const token=$('token').value.trim();$('token').value='';
        choose(await api('token',{mode:selected,token}));return;
      }
      if(personal)valid(id,'请先填写获批应用的 Client ID。');
      info('正在前往 Tradovate…');
      const d=await api('begin',{mode:selected,id,android});
      const dest=new URL(d.url);
      valid(dest.origin==='https://trader.tradovate.com'&&dest.pathname==='/oauth','授权地址错误。');
      location.assign(dest.href);
    }
    $('method').onchange=()=>{
      const token=$('method').value==='token';
      $('token').hidden=!token;$('id-field').hidden=token;
      $('personal').textContent=token?'读取账户':'前往 Tradovate 授权 ↗';
    };
    $('authorize').onclick=()=>run(()=>begin(false));$('personal').onclick=()=>run(()=>begin(true));
    $('finish').onclick=()=>run(async()=>{
      const secret=$('secret').value.trim();$('secret').value='';
      choose(await api('complete',{secret}));
    });
    $('close').onclick=()=>box.close();
    box.addEventListener('close',()=>{for(const k of ['token','secret','id'])$(k).value=''});
    $('bind').onclick=()=>run(async()=>{
      const account=$('account').value,fee=$('fee').valueAsNumber;
      valid(account&&Number.isFinite(fee)&&fee>=0&&fee<=1000,'请选择账户并填写有效的每手费用。');
      info('正在核对交易账户…');
      const d=mode==='nt'?await local():await api('bind',{account,mode,fee});
      valid(d.account.id===account&&mode===d.mode,'账户已切换，请重新连接。');
      if(mode==='nt')await api('exit');
      info();connected({...d,fee});await sync(d);
    });
    $('now').onclick=()=>run(()=>sync());
    function pause(){
      clearTimeout(timer);active=null;dot.hidden=true;home();
    }
    $('exit').onclick=()=>run(async()=>{
      const wasLocal=!!nt;
      if(!wasLocal)await api('exit');
      pause();nt=null;
      info(wasLocal?'日志已断开。请关闭电脑上的 TradeBook 插件窗口。':'已断开连接，原有交易已保留。');
    });
    document.getElementById('btn-sync').onclick=open;
    home();
    if(target==='tradovate'||target==='ninjatrader'){
      const more=document.getElementById('link-more');if(more)more.open=!!flag||!!nt;
      if(!url.hash.startsWith('#pair='))open();
      const clean=new URL(location.href);clean.searchParams.delete('connect');clean.searchParams.delete('result');
      history.replaceState(null,'',clean);
    }
    if(!isSite)return {pause};
    run(async()=>{
      if(nt){
        valid(window===window.top,'请在独立窗口连接。');
        info('正在读取本机账户…');
        const d=await local();info();choose({accounts:[d.account],mode:d.mode});return;
      }
      const cfg=await api();
      valid(cfg.journal===3,'成交服务正在更新，请稍后刷新。');
      managed=cfg.oauth;protocol=cfg.journal;home();
      if(target==='tradovate'&&flag){
        if(flag==='private'){show('complete','个人授权','待验证');return}
        valid(flag==='approved',flag==='cancelled'?'已取消授权。':'授权状态不匹配或已超时，请重新连接。');
        info('正在读取账户…');
        const d=await api('complete');info();choose(d);return;
      }
      const d=await api('status');
      if(d.connected&&d.account){connected(d);await sync()}
      else if(d.connected)choose(d);
    });
    return {pause};
  };
})(globalThis);
