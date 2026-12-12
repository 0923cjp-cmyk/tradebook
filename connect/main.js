import {ReadSession} from './rithmic.js';
const $=id=>document.getElementById(id);
const params=new URLSearchParams(location.search);
let tv=params.get('broker')==='Tradovate',finish=params.get('result')==='finish',cfg={},conn=null,timer,revision=0;
function message(msg=''){$('err').textContent=msg}
async function api(action,body={}){
 const res=await fetch('/api/broker',action?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...body}),signal:AbortSignal.timeout(40000)}:{cache:'no-store',signal:AbortSignal.timeout(10000)});
 if(!res.headers.get('content-type')?.includes('application/json'))throw Error('连接服务没有返回有效响应。');
 const d=await res.json();if(!res.ok||d.error)throw Error(d.error||'连接服务暂时不可用。');return d
}
function mode(){
 if($('webLogin'))$('webLogin').href='https://0923cjp-cmyk.github.io/tradebook/beta/?v=journal3#'+(tv?'Tradovate':'Rithmic');
 message();$('info').textContent='';
 const token=$('method').value==='token';
 for(const [id,hide] of Object.entries({rh:tv,tv:!tv||finish,manual:token||cfg.oauth,complete:!finish,accessMode:!token})){
  $(id).disabled=$(id).hidden=!!hide;
 }
 $('r').setAttribute('aria-pressed',String(!tv));$('t').setAttribute('aria-pressed',String(tv));
 $('go').textContent=!tv?'登录 Rithmic':finish?'完成授权':token?'读取账户':'前往 Tradovate 登录';
 $('tvHint').textContent=token?'仅使用只读令牌。连接服务会用它读取账户和成交，请勿填写密码。':'账号和密码只在 Tradovate 官方页面输入。授权后本站后台将读取账户和成交。';
 document.querySelectorAll('input[type=password]').forEach(x=>x.value='');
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
 $('source').textContent=tv?'Tradovate · '+d.env:'Rithmic';refresh()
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
  const rows=tv?(await api('fills',{account:id})).rows:await conn.fills(id);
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
 $('go').disabled=$('r').disabled=$('t').disabled=$('method').disabled=true;
 const password=$('password').value,token=$('access').value,secret=$('secret').value;
 for(const k of ['password','access','secret'])$(k).value='';
 try{
  if(!tv){
   const app=$('app').value.trim(),version=$('version').value.trim();
   if(!app||!version){$('appFields').open=true;throw Error('请填写 Rithmic 获批的应用名和版本。')}
   conn=new ReadSession();
   show({accounts:await conn.login($('username').value.trim(),password,$('system').value.trim(),app,version)});
  }else if(finish)show(await api('finish',{secret}));
  else if($('method').value==='token')show(await api('token',{token:token.trim(),env:$('env').value}));
  else{
   const d=await api('begin',{env:$('env').value,id:$('client').value.trim()});
   if(new URL(d.url).origin!=='https://trader.tradovate.com')throw Error('授权地址不正确。');
   location.assign(d.url)
  }
 }catch(err){conn?.close();conn=null;message(err.message)}
 finally{$('go').disabled=$('r').disabled=$('t').disabled=$('method').disabled=false;$('info').textContent=''}
};
$('account').onchange=()=>{disconnectJournal();refresh()};$('refresh').onclick=refresh;
$('reloadSystems').onclick=systems;
$('stop').onclick=async()=>{
 disconnectJournal();clearTimeout(timer);revision++;conn?.close();conn=null;wipe();$('account').replaceChildren();
 $('view').hidden=true;$('setup').hidden=false;finish=false;$('auth').reset();mode();
 if(tv)try{await api('exit')}catch{message('未确认会话已清除，请清除此站点的 Cookie。')}
};
$('r').onclick=()=>{tv=false;finish=false;mode()};$('t').onclick=()=>{tv=true;finish=false;mode()};
$('method').onchange=mode;
window.addEventListener('pagehide',()=>{disconnectJournal();clearTimeout(timer);revision++;conn?.close();wipe()});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
async function init(){
 if(window.top!==window||location.origin!=='https://tradebook-journal-d5n.pages.dev'){
  $('waiting').textContent='请从 TradeBook 测试页重新进入连接服务。';return
 }
 cfg=await api();
 if(cfg.version!==2)throw Error('连接服务正在更新，请稍后刷新。');
 $('app').value=cfg.app;$('version').value=cfg.appVersion;$('appFields').open=!cfg.app||!cfg.appVersion;
 $('callback').textContent=cfg.callback;
 $('waiting').hidden=true;$('setup').hidden=false;mode();
 const flag=params.get('result');history.replaceState(null,'','?broker='+(tv?'Tradovate':'Rithmic'));
 if(tv&&flag==='ok')show(await api('accounts'));
 else if(flag==='state'||flag==='failed')message('授权未完成或状态校验失败，请核对已登记的回调地址后重试。');
}
init().catch(e=>{if($('setup').hidden)$('waiting').textContent=e.message;else message(e.message)});
