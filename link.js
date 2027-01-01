/* Turns matched positions into journal records, and runs the sync window. */
(function(root){
  'use strict';
  const valid=(ok,why='成交数据不完整，未写入日志。')=>{if(!ok)throw Error(why)};
  const nat=n=>Number.isSafeInteger(n)&&n>0;
  const positive=x=>Number.isFinite(x)&&x>0;
  // What ATAS said about a trade is kept beside it, so a later correction never overwrites a number the trader changed.
  const AUTO=['fee','stop','qty','entry','exit','entryDate','exitDate'];
  const plain=(k,v)=>v==null||v===''?null:k.endsWith('Date')?Date.parse(v):+v;
  // A record never arrives with a strategy. It waits under 待归类 until the trader files it.
  async function normalize(data,specs,fee){
    const {mode,account,rows,voided,pending}=data;
    valid(['demo','live','nt','atas'].includes(mode)&&account.id&&account.name&&Array.isArray(rows)&&Array.isArray(voided)&&
      Number.isSafeInteger(pending)&&pending>=0&&Number.isFinite(fee)&&fee>=0&&fee<=1000);
    const own=mode==='nt'||mode==='atas';
    const key=async (pair,contract)=>'tv-'+await TBVault.sha(JSON.stringify([mode,account.id,own?contract:'',pair]));
    const journal=[],seen=new Set();
    for(const f of rows){
      const product=/^([A-Z0-9]+)([FGHJKMNQUVXZ])([0-9]{1,4})$/.exec(f.contract);
      const symbol=product?.[1];
      valid(product&&(specs[symbol]?.asset==='futures'||positive(f.point)),'该期货合约尚未配置乘数，已暂停同步。');
      valid(f.pair&&nat(f.qty)&&positive(f.entry)&&positive(f.exit)&&['LONG','SHORT'].includes(f.side)&&Date.parse(f.entryDate)<=Date.parse(f.exitDate));
      const id=await key(f.pair,f.contract),cost=+(f.cost>0?f.cost:fee*f.qty).toFixed(8),stop=f.stop??null;
      valid(!seen.has(id),'平台配对编号冲突，请核对。');seen.add(id);
      journal.push({id,source:mode==='atas'?'ATAS':'Tradovate '+mode,account:account.name,brokerAccount:account.id,brokerMode:mode,
        contract:f.contract,symbol,asset:'futures',entryDate:new Date(f.entryDate).toISOString(),exitDate:new Date(f.exitDate).toISOString(),
        qty:f.qty,entry:f.entry,exit:f.exit,side:f.side,sourceIds:f.sourceIds,
        fee:cost,stop,tp:null,strategy:'',notes:'',mood:3,images:[],
        // The value of one point, for contracts outside the journal's own table.
        ...(f.point>0?{point:f.point}:{})});
      if(mode==='atas')journal.at(-1).auto=AUTO.map(k=>plain(k,journal.at(-1)[k]));
    }
    TBVault.verify(journal,[]);
    return {rows:journal,voided:new Set(await Promise.all(voided.map(v=>key(v)))),pending};
  }
  root.TBLink={normalize,AUTO,plain};
  if(typeof document==='undefined')return;
  const $=id=>document.getElementById(id);

  // Which part of the sync window is visible: the steps, the confirmation, or the running connection.
  root.TBPanel=(()=>{
    const state={auto:false,pair:false,steps:false};
    function draw(){
      const steps=!state.pair&&(!state.auto||state.steps);
      $('atas').hidden=!steps;$('auto').hidden=steps;
      $('steps-back').hidden=!state.auto;
      $('link-head').textContent=steps?'连接 ATAS':'成交同步';
    }
    return {state,set(next){Object.assign(state,next);draw()},light(on){$('sync-state').hidden=!on}};
  })();
  root.TBLink.open=()=>{const box=$('sync-box');if(!box.open)box.showModal()};
  root.TBLink.start=()=>{
    const box=$('sync-box'),url=new URL(location.href);
    $('link-close').onclick=()=>box.close();
    $('btn-sync').onclick=root.TBLink.open;
    $('steps-back').onclick=()=>TBPanel.set({steps:false});
    $('steps-again').onclick=()=>TBPanel.set({steps:true});
    box.addEventListener('close',()=>TBPanel.set({steps:false}));
    if(url.searchParams.has('connect')){
      if(url.searchParams.get('connect')==='atas'&&!TBPanel.state.pair)root.TBLink.open();
      for(const k of ['connect','result','app'])url.searchParams.delete(k);
      history.replaceState(null,'',url);
    }
    TBPanel.set({});
  };
})(globalThis);
