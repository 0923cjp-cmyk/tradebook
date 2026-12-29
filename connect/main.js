import {ReadSession} from './rithmic.js';
const $=id=>document.getElementById(id);
const params=new URLSearchParams(location.search);
const journalUrl='https://tradebook-journal-d5n.pages.dev/?connect=tradovate';
if(params.get('broker')==='Tradovate')location.replace(journalUrl);
let conn=null,timer,revision=0;
function message(msg=''){$('err').textContent=msg}
function mode(){
 if($('webLogin'))$('webLogin').href='https://0923cjp-cmyk.github.io/tradebook/beta/?v=journal3#Rithmic';
 message();$('info').textContent='';
 $('r').setAttribute('aria-pressed','true');$('t').setAttribute('aria-pressed','false');
 $('go').textContent='登录 Rithmic';
 $('password').value='';
}
async function systems(){
 $('reloadSystems').disabled=true;$('sysStatus').textContent='正在连接 Rithmic…';
 try{
  const list=await new ReadSession().systems();
  $('systems').replaceChildren(...list.map(s=>new Option(s,s)));
  $('sysStatus').textContent='已读取 '+list.length+' 个系统，请选择或输入名称。';
 }catch(e){$('sysStatus').textContent=e.message}
 finally{$('reloadSystems').disabled=false}
}
function show(d){
 if(!d.accounts.length)throw Error('平台没有返回可用账户。');
 $('account').replaceChildren(...d.accounts.map(a=>new Option(a.id===a.name?a.id:a.name+' · '+a.id,a.id)));
 if(d.accounts.length>1){$('account').prepend(new Option('请选择交易账户',''));$('account').value=''}
 $('setup').hidden=true;$('view').hidden=false;
 $('source').textContent='Rithmic';refresh()
}
const journalOrigin='https://0923cjp-cmyk.github.io';
let journalTab,packet,linked=false;
function disconnectJournal(){
 packet=null;linked=false;journalTab=null;
 if($('shareState'))$('shareState').textContent='';
}
function sendRows(){
 if(linked&&packet&&journalTab&&!journalTab.closed)journalTab.postMessage(packet,journalOrigin);
}
if($('journal'))$('journal').onclick=()=>{
 linked=false;
 journalTab=window.open(journalOrigin+'/tradebook/beta/?v=journal3#receive','_blank');
 $('shareState').textContent=journalTab?'请在新窗口核对成交并登录日志。':'请允许弹窗后重试。'
};
window.addEventListener('message',e=>{
 if(journalTab&&e.source===journalTab&&e.origin===journalOrigin&&e.data?.type==='tradebook-ready'){
  linked=true;sendRows()
 }
});
function wipe(){
 packet=null;if($('journal'))$('journal').disabled=true;
 $('rows').replaceChildren();$('state').textContent='';$('updated').textContent='';
 for(const k of ['total','buy','sell'])$(k).textContent='—'
}
async function refresh(){
 clearTimeout(timer);const n=++revision;wipe();
 const id=$('account').value;
 if(!id){$('refresh').disabled=false;return}
 $('refresh').disabled=true;$('state').textContent='正在读取平台成交…';
 try{
  const rows=await conn.fills(id);
  if(n!==revision)return;
  const unique=new Map();
  for(const f of rows){
   if(!f.contract||!f.id||f.id==='undefined'||!['Buy','Sell'].includes(f.side)||!Number.isSafeInteger(f.qty)||f.qty<=0||!Number.isFinite(f.price)||!Number.isFinite(Date.parse(f.time)))throw Error('平台返回的部分成交字段缺失，已暂停。');
   if(unique.has(f.id)&&JSON.stringify(unique.get(f.id))!==JSON.stringify(f))throw Error('相同成交编号的数据发生变化，已暂停。');
   unique.set(f.id,f);
  }
  const list=[...unique.values()].sort((a,b)=>Date.parse(b.time)-Date.parse(a.time));
  for(const f of list){
   const tr=$('rows').insertRow(),buy=f.side==='Buy';
   for(const value of [new Date(f.time).toLocaleString('zh-CN',{hour12:false}),f.contract,buy?'买入':'卖出',f.qty,f.price])tr.insertCell().textContent=value;
   tr.cells[2].className=buy?'buy':'sell';
  }
  $('total').textContent=list.length;
  for(const s of ['Buy','Sell'])$(s.toLowerCase()).textContent=list.reduce((a,v)=>a+(v.side===s?v.qty:0),0);
  $('state').textContent=list.length?'':'平台未返回近 24 小时成交。请确认所选账户及历史数据权限。';
  $('updated').textContent='更新于 '+new Date().toLocaleTimeString();
  packet={type:'tradebook-fills',source:$('source').textContent.replace(' · ',' '),account:id,rows:list};
  if($('journal'))$('journal').disabled=false;
  sendRows();timer=setTimeout(refresh,60000);
 }catch(e){if(n===revision)$('state').textContent='读取暂停 · '+e.message}
 finally{if(n===revision)$('refresh').disabled=false}
}
$('auth').onsubmit=async e=>{
 e.preventDefault();message();$('info').textContent='正在连接…';
 $('go').disabled=$('r').disabled=$('t').disabled=true;
 const password=$('password').value;$('password').value='';
 try{
   const app=$('app').value.trim(),version=$('version').value.trim();
   if(!app||!version){$('appFields').open=true;throw Error('请填写 Rithmic 获批的应用名和版本。')}
   conn=new ReadSession();
   show({accounts:await conn.login($('username').value.trim(),password,$('system').value.trim(),app,version)});
 }catch(err){conn?.close();conn=null;message(err.message)}
 finally{$('go').disabled=$('r').disabled=$('t').disabled=false;$('info').textContent=''}
};
$('account').onchange=()=>{disconnectJournal();refresh()};$('refresh').onclick=refresh;
$('reloadSystems').onclick=systems;
$('stop').onclick=async()=>{
 disconnectJournal();clearTimeout(timer);revision++;conn?.close();conn=null;wipe();$('account').replaceChildren();
 $('view').hidden=true;$('setup').hidden=false;$('auth').reset();mode();
};
$('r').onclick=mode;$('t').onclick=()=>location.assign(journalUrl);
window.addEventListener('pagehide',()=>{disconnectJournal();clearTimeout(timer);revision++;conn?.close();wipe()});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
async function init(){
 if(window.top!==window||location.origin!=='https://tradebook-journal-d5n.pages.dev'){
  $('waiting').textContent='请从 TradeBook 测试页重新进入连接服务。';return
 }
 const cfg=await (await fetch('/api/broker',{cache:'no-store',signal:AbortSignal.timeout(10000)})).json();
 if(cfg.version!==2)throw Error('连接服务正在更新，请稍后刷新。');
 $('app').value=cfg.app;$('version').value=cfg.appVersion;$('appFields').open=!cfg.app||!cfg.appVersion;

 $('waiting').hidden=true;$('setup').hidden=false;mode();
 history.replaceState(null,'','?broker=Rithmic');
}
if(params.get('broker')!=='Tradovate')init().catch(e=>{if($('setup').hidden)$('waiting').textContent=e.message;else message(e.message)});
