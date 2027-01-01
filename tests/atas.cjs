// node --test tests/atas.cjs · the shipped ATAS plugin against a stand-in platform and cloud. Needs the .NET SDK, otherwise it is skipped.
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
const {spawn,spawnSync}=require('node:child_process'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),readline=require('node:readline');
require('../vault.js');require('../link.js');require('../inbox.js');
const specs={MNQ:{asset:'futures',contractSize:2},NQ:{asset:'futures',contractSize:20}},root=path.join(__dirname,'..');
const sdk=()=>{
 const at=spawnSync('sh',['-c','readlink -f "$(command -v dotnet)"'],{encoding:'utf8'}).stdout.trim();if(!at)return null;
 const home=path.dirname(at),last=d=>fs.existsSync(d)&&fs.readdirSync(d).sort((a,b)=>a.localeCompare(b,'en',{numeric:true})).pop();
 const s=last(home+'/sdk'),r=fs.existsSync(home+'/packs/Microsoft.NETCore.App.Ref')&&fs.readdirSync(home+'/packs/Microsoft.NETCore.App.Ref').find(v=>v.startsWith('8.')),run=last(home+'/shared/Microsoft.NETCore.App');
 return s&&r&&run?{csc:`${home}/sdk/${s}/Roslyn/bincore/csc.dll`,refs:`${home}/packs/Microsoft.NETCore.App.Ref/${r}/ref/net8.0`,run}:null;
};
const net=sdk();
function platform(dir){
 const refs=fs.readdirSync(net.refs).filter(f=>f.endsWith('.dll')).map(f=>'-r:'+net.refs+'/'+f);
 const make=(out,kind,files,extra=[])=>{const c=spawnSync('dotnet',[net.csc,'-nologo','-noconfig','-nostdlib','-langversion:latest','-debug-','-target:'+kind,...refs,...extra,'-out:'+path.join(dir,out),...files.map(f=>path.join(__dirname,'atas',f))],{encoding:'utf8'});assert.equal(c.status,0,c.stdout+c.stderr)};
 const lib=n=>'-r:'+path.join(dir,n+'.dll'),settings=JSON.stringify({runtimeOptions:{tfm:'net8.0',rollForward:'LatestMajor',framework:{name:'Microsoft.NETCore.App',version:'8.0.0'},configProperties:{'System.Text.Json.JsonSerializer.IsReflectionEnabledByDefault':false}}});
 const all=sign=>{
  fs.writeFileSync(path.join(dir,'v.cs'),'[assembly:System.Reflection.AssemblyVersion("8.0.15.0")]');
  const more=[...sign,path.join(dir,'v.cs')];
  make('OFT.Rendering.dll','library',['Rendering.cs'],more);make('ATAS.DataFeedsCore.dll','library',['Core.cs'],more);
  make('ATAS.Indicators.dll','library',['Indicators.cs'],[...more,lib('OFT.Rendering'),lib('ATAS.DataFeedsCore')]);
  make('Host.dll','exe',['Host.cs'],[lib('OFT.Rendering'),lib('ATAS.DataFeedsCore'),lib('ATAS.Indicators')]);
  fs.writeFileSync(path.join(dir,'Host.runtimeconfig.json'),settings);
 };
 all([]);
 const key=path.join(dir,'k.snk'),k=spawnSync('dotnet',[path.join(dir,'Host.dll'),'key',key],{encoding:'utf8'});assert.equal(k.status,0,k.stderr);
 all(['-keyfile:'+key]);
}
let place;const built=()=>{if(!place){place=fs.mkdtempSync(path.join(os.tmpdir(),'tb-atas-build-'));platform(place);process.on('exit',()=>fs.rmSync(place,{recursive:true,force:true}))}return place};
async function world(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tb-atas-'));fs.cpSync(built(),dir,{recursive:true});
 const docs={},commits=[],w={device:'',down:false,drop:0,proxy:false,refuse:'',late:0,zone:'UTC',warm:300};
 const refresh='AMf-synthetic_refresh-token-value',base='projects/jp-journal-c7ab9/databases/(default)/documents/users/user1234/data/';
 const val=x=>'nullValue' in x?null:x.stringValue??x.timestampValue??x.integerValue??Object.fromEntries(Object.entries(x.mapValue.fields).map(([k,v])=>[k,val(v)]));
 const server=http.createServer((q,r)=>{let b='';q.on('data',x=>b+=x).on('end',()=>{
  const send=(s,o)=>{r.writeHead(s,{'Content-Type':'application/json',Date:new Date(Date.now()+w.late).toUTCString()});r.end(JSON.stringify(o))};
  if(w.proxy){r.writeHead(400,{'Content-Type':'text/html'});return r.end('<html>Sign in to this network</html>')}
  if(w.down)return send(503,{});
  if(q.url==='/token'){assert.equal(new URLSearchParams(b).get('refresh_token'),refresh);return send(200,{expires_in:'3600',refresh_token:refresh,id_token:'id.token',user_id:'user1234'})}
  assert.equal(q.headers.authorization,'Bearer id.token');
  if(q.method==='GET'){assert.ok(q.url.startsWith('/v1/'+base+'tv_link?'));return w.device?send(200,{fields:{device:{stringValue:w.device}}}):send(404,{error:{code:404,status:'NOT_FOUND'}})}
  if(w.drop&&!--w.drop){w.drop=1;return q.socket.destroy()}
  const c=JSON.parse(b).writes[0],id=c.update.name.slice(base.length);
  if(w.refuse&&id.endsWith(w.refuse))return send(400,{error:{code:400,status:'INVALID_ARGUMENT'}});
  const d=docs[id]??={};commits.push(id);
  for(const p of c.updateMask.fieldPaths){const [a,k]=p.split('.');if(k)(d[a]??={})[k]=val(c.update.fields[a].mapValue.fields[k]);else d[a]=val(c.update.fields[a])}
  send(200,{});
 })});
 await new Promise(d=>server.listen(0,'127.0.0.1',d));
 const all=[];let err='',live;const store=path.join(dir,'data'),start=()=>{const app=spawn('dotnet',[path.join(dir,'Host.dll'),path.join(root,'atas/TradeBookATAS.dll'),'http://127.0.0.1:'+server.address().port,store,String(w.warm)],{env:{...process.env,TZ:w.zone,http_proxy:'',https_proxy:'',HTTP_PROXY:'',HTTPS_PROXY:'',all_proxy:'',ALL_PROXY:''}});
  app.stderr.on('data',x=>err+=x);const lines=readline.createInterface({input:app.stdout})[Symbol.asyncIterator]();all.push(app);
  return {app,ask:async s=>{app.stdin.write(s+'\n');const n=await lines.next();assert.ok(!n.done,err);return n.value},kill:()=>new Promise(d=>{if(app.exitCode!==null||app.signalCode)return d();app.on('exit',d);app.kill('SIGKILL')})}};
 t.after(()=>{all.forEach(a=>a.kill());server.close();fs.rmSync(dir,{recursive:true,force:true})});
 const boot=async()=>{if(live)await live.kill();live=start()},ask=s=>live.ask(s),now=()=>live;
 const until=async(ok,what='')=>{for(let i=0;i<200;i++){if(await ok())return;await new Promise(d=>setTimeout(d,50))}assert.fail('timeout '+what+' '+await ask('status')+JSON.stringify(docs).slice(0,1500)+err+(fs.existsSync(store+'/atas.log')?fs.readFileSync(store+'/atas.log','utf8').slice(0,1500):''))};
 const days=name=>Object.values(docs).filter(d=>d.day&&(!name||d.account===name)).sort((a,b)=>a.day<b.day?-1:1);
 const run=(old=[])=>TBInbox.collect(Object.values(docs).filter(d=>d.day),{fee:1,ignored:[]},specs,old);
 const offered=async n=>{await until(async()=>(await ask('url')).startsWith(n+' '),'browser');return new URL((await ask('url')).slice((n+' ').length))};
 const talk=(url,method,headers={},body)=>{
  const [,port,token]=url.hash.match(/^#pair=(\d+)\.([a-f0-9]{64})$/);
  return new Promise((ok,no)=>{const q=http.request({host:'127.0.0.1',port,path:'/pair',method,headers:{Origin:url.origin,Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)}:{}),...headers}},r=>{let b='';r.on('data',x=>b+=x).on('end',()=>ok(b?JSON.parse(b):r.headers))});q.on('error',no);q.end(body)});
 };
 const bind=(url,more={})=>{w.device=w.next||String(Math.random()).slice(2).padEnd(32,'a').slice(0,32).replace(/[^a-f0-9]/g,'a');w.next='';return talk(url,'POST',{},JSON.stringify({uid:'user1234',refresh,device:w.device,skip:[],from:'',...more}))};
 return {dir,docs,commits,w,store,start,boot,ask,now,until,days,run,offered,talk,bind,refresh};
}
test('The shipped plugin loads, pairs, uploads, keeps its place and obeys a disconnect',{skip:!net&&'.NET SDK not installed',timeout:180000},async t=>{
 const {docs,commits,w,store,boot,ask,until,days,run,offered,talk,bind,refresh}=await world(t);
 await boot();
 assert.equal(await ask('day 2026-12-30T22:59:59Z'),'2026-12-30');assert.equal(await ask('day 2026-12-30T23:00:00Z'),'2026-12-31');assert.equal(await ask('day 2026-07-01T22:00:00Z'),'2026-07-02');
 // history already in ATAS: two days, two accounts, one practice account, one instrument that is not a future
 for(const f of ['a1 2026-12-28T15:00:00Z buy 2 21000 1.2','a2 2026-12-28T15:05:00Z sell 1 21010 0.6','a3 2026-12-28T15:06:00Z sell 1 21020 0.6',
  'a4 2026-12-29T15:00:00Z sell 1 21100 - NQH7 LTE-02','a5 2026-12-29T15:02:00Z buy 1 21090 - NQH7 LTE-02 bare',
  'a6 2026-12-29T15:00:00Z buy 1 90000 0 BTCUSDT LTE-01','a7 2026-12-29T15:00:00Z buy 1 21000 0 MNQH7 Replay','a8 2026-12-29T15:00:00Z buy 1 21000 0 MNQH7 OLD-9','a9 2026-12-29T15:01:00Z sell 1 21001 0 MNQH7 OLD-9'])await ask('fill '+f);
 assert.equal(await ask('chart LTE-01'),'True True Final True Hide');
 const url=await offered(1);
 assert.equal(url.origin+url.pathname+url.search,'https://0923cjp-cmyk.github.io/tradebook/?connect=atas');
 await assert.rejects(()=>talk(url,'GET',{Origin:'https://evil.example'}));await assert.rejects(()=>talk(url,'GET',{Authorization:'Bearer no'}));
 assert.equal((await talk(url,'OPTIONS'))['access-control-allow-private-network'],'true');
 const hello=await talk(url,'GET');
 assert.equal(hello.version,5);assert.equal(hello.platform,'atas');
 assert.deepEqual(hello.accounts.map(a=>[a.name,a.fills,a.last]).sort(),[['LTE-01',3,'2026-12-28'],['LTE-02',2,'2026-12-29'],['OLD-9',2,'2026-12-29']]);
 assert.equal(commits.length,0);
 assert.match((await talk(url,'POST',{},JSON.stringify({uid:'user1234',refresh,device:'x',from:''}))).error,/不完整/);
 assert.deepEqual(await bind(url,{skip:['OLD-9']}),{ok:true});
 await until(()=>days().length===2&&docs.tv_status,'history');
 assert.deepEqual(days().map(d=>[d.account,d.day,d.platform,Object.keys(d.fills).length]),[['LTE-01','2026-12-28','atas',3],['LTE-02','2026-12-29','atas',2]]);
 await until(async()=>/已同步 2 个账户/.test(await ask('status')));
 assert.match(await ask('paint'),/^TradeBook {2}已同步 2 个账户 · \d\d:\d\d\|\{X=10,Y=482,/);
 if(process.platform!=='win32')assert.equal(fs.statSync(path.join(store,'atas-link.dat')).mode&0o777,0o600);
 let out=await run();
 assert.deepEqual(out.fresh.map(x=>[x.source,x.account,x.symbol,x.side,x.qty,x.entry,x.exit,x.fee]),[['ATAS','LTE-01','MNQ','LONG',2,21000,21015,2.4],['ATAS','LTE-02','NQ','SHORT',1,21100,21090,1]]);
 // live: a stop is placed, moved and filled
 const now=new Date(Date.now()-60000).toISOString().slice(0,19)+'Z',later=new Date(Date.now()-5000).toISOString().slice(0,19)+'Z';
 await ask('position 0');await ask('order s1 sell Stop 20950.25 Active');await ask(`fill b1 ${new Date(Date.now()-500).toISOString()} buy 2 21000.5 1`);await ask('position 2');
 const today=()=>days('LTE-01').find(d=>d.day>'2026-12-29');
 await until(()=>today()?.positions==='[["MNQH7",2]]'&&today().stops,'open position');
 await ask('order s1 sell Stop 20999 Active');await new Promise(d=>setTimeout(d,300));
 assert.equal(Object.keys(today().stops).length,1);assert.match(Object.values(today().stops)[0],/\|-1\|2\|20950\.25\|MNQH7$/);
 assert.equal((await run(out.fresh)).fresh.length,0);assert.equal((await run()).pending,2);
 await ask('order s1 sell Stop 20999 Done');await ask(`fill b2 ${new Date().toISOString()} sell 2 21040.5 1`);await ask('position 0');
 await until(()=>Object.keys(today().fills).length===2&&today().positions==='[["MNQH7",0]]','closed');
 let live=(await run(out.fresh)).fresh;
 assert.deepEqual(live.map(x=>[x.qty,x.entry,x.exit,x.stop,x.fee]),[[2,21000.5,21040.5,20950.25,2]]);
 const settled=commits.length;await new Promise(d=>setTimeout(d,700));assert.equal(commits.length,settled,'quiet when nothing changes');
 // the chart reloads; the same worker goes on. A second chart changes nothing.
 await ask('close');await ask('chart LTE-01');await ask('chart LTE-02');await new Promise(d=>setTimeout(d,400));assert.equal(commits.length,settled);assert.match(await ask('url'),/^1 /);
 // offline, then back
 w.down=true;await ask(`fill b3 ${new Date().toISOString()} buy 1 21050 0.5`);await until(async()=>/网络不通/.test(await ask('status')),'offline');
 w.down=false;await until(()=>Object.keys(today().fills).length===3,'back');
 // many fills while the worker reads them
 w.drop=3;await ask('flood 2000 2026-11-02T12:00:00Z');await until(async()=>/网络不通/.test(await ask('status')),'dropped twice');assert.ok(days('FLOOD').length<5);w.drop=0;await until(()=>days('FLOOD').reduce((n,d)=>n+Object.keys(d.fills).length,0)===2000,'flood');
 assert.equal((await run()).fresh.filter(x=>x.account==='FLOOD').length,1000);
 await until(()=>docs.tv_link?.cursor===null,'older days announced');
 await until(async()=>/已同步 3 个账户/.test(await ask('status')));
 // ATAS restarts: nothing is sent twice, a new fill is
 await boot();
 const again=async()=>{for(const f of ['a1 2026-12-28T15:00:00Z buy 2 21000 1.2','a2 2026-12-28T15:05:00Z sell 1 21010 0.6','a3 2026-12-28T15:06:00Z sell 1 21020 0.6'])await ask('fill '+f)};
 await again();const before=commits.filter(c=>c!=='tv_status').length;
 await ask('chart LTE-01');await until(async()=>/已同步 1 个账户/.test(await ask('status')),'restart');
 assert.equal(commits.filter(c=>c!=='tv_status').length,before);assert.match(await ask('url'),/^0 /);
 await ask('fill a10 2026-12-28T16:00:00Z buy 1 21000 0');await until(()=>commits.filter(c=>c!=='tv_status').length===before+1,'late fill');
 // the page disconnects this computer: the sign-in is gone and no page opens by itself
 w.device='b'.repeat(32);await boot();await again();await ask('chart LTE-01');
 await until(async()=>/网页已断开/.test(await ask('status')),'disconnect');
 assert.ok(!fs.existsSync(path.join(store,'atas-link.dat')));await new Promise(d=>setTimeout(d,300));assert.match(await ask('url'),/^0 /);
 assert.equal(await ask('connect'),'False');await until(async()=>/^1 /.test(await ask('url')),'reconnect');
 // a connection that reports local time, and a journal that should only start today
 w.zone='Asia/Shanghai';for(const k of Object.keys(docs))delete docs[k];await boot();
 await again();const sold=Date.now()-2000,wall=new Date(sold+8*36e5).toISOString();
 await ask(`fill t1 ${new Date(sold+8*36e5-60000).toISOString()} buy 1 21000 0`);await ask(`fill t2 ${wall} sell 1 21001 0`);await ask('chart LTE-01');
 const third=await offered(1),day=await ask('day '+new Date(sold).toISOString());
 assert.deepEqual(await bind(third,{from:day}),{ok:true});await until(()=>days().length,'from today');await new Promise(d=>setTimeout(d,300));
 assert.deepEqual(days().map(d=>d.day),[day]);assert.equal((await run()).fresh[0].exitDate,new Date(sold).toISOString());
});

const {market,tradeDay,ledger,random}=require('./atas/market.cjs');
const skip={skip:!net&&'.NET SDK not installed',timeout:240000};
test('Every record is complete: fields, counts, tick values and the sums ATAS keeps itself',skip,async t=>{
 const {docs,w,boot,ask,until,days,run,offered,bind}=await world(t);await boot();
 for(const f of ['a1 2026-12-28T15:00:00Z buy 2 21000 1.2 MNQH7','a2 2026-12-28T15:05:00Z sell 1 21010 0.6 MNQH7','a3 2026-12-28T15:06:00Z sell 1 21020.25 0.6 MNQH7',
  'b1 2026-12-28T16:00:00Z sell 1 30.005 2 SILH7','b2 2026-12-28T16:09:00Z buy 1 29.905 2 SILH7','c1 2026-12-28T16:00:00Z buy 1 24000 2 FDAXH7','c2 2026-12-28T16:09:00Z sell 1 24010 2 FDAXH7',
  // one execution number for two different fills of an order, and the same fill listed twice
  'd1 2026-12-29T15:00:00Z buy 1 21000 0 MNQH7','d1 2026-12-29T15:00:00Z buy 2 21000.25 0 MNQH7','d1 2026-12-29T15:00:00Z buy 2 21000.25 0 MNQH7','d2 2026-12-29T15:01:00Z sell 3 21001 0 MNQH7'])await ask('fill '+f);
 await ask('chart LTE-01');await bind(await offered(1));await until(()=>days().length===2&&docs.tv_status);
 const [a,b]=days();
 assert.deepEqual(Object.keys(a).sort(),['account','at','check','count','day','fills','format','platform','units']);
 assert.deepEqual([a.account,a.day,a.platform,a.format,a.count],['LTE-01','2026-12-28','atas','2','7']);assert.equal(Object.keys(a.fills).length,7);
 for(const v of [...Object.values(a.fills),...Object.values(b.fills)])assert.match(v,/^atas\|\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z\|-?1\|\d+\|\d+(\.\d+)?\|\d+(\.\d+)?\|[A-Z0-9]+\|[^|]+$/);
 assert.deepEqual(JSON.parse(a.units),[['FDAXH7',1,25,'EUR'],['MNQH7',.25,.5,'USD'],['SILH7',.005,5,'USD']]);
 assert.deepEqual(JSON.parse(a.check),[['FDAXH7',1,10,1],['MNQH7',2,30.25,2],['SILH7',1,.1,1]]);
 assert.equal(b.count,'3');
 let out=await run();
 assert.deepEqual(out.fresh.map(x=>[x.symbol,x.side,x.qty,x.entry,x.exit,x.point??0,x.strategy]),[['MNQ','LONG',2,21000,21015.125,0,''],['SIL','SHORT',1,30.005,29.905,1000,''],['MNQ','LONG',3,21000.16666667,21001,0,'']]);
 assert.deepEqual(out.held.map(h=>[h.contract,h.reason]),[['FDAXH7','product']]);assert.equal(out.matched,3);assert.deepEqual(out.odd,[]);
 // ATAS counts something else for a day: the journal says so
 await ask('bias 0.5');await ask('fill e1 2026-12-30T15:00:00Z buy 1 21000 0 MNQH7');await ask('fill e2 2026-12-30T15:01:00Z sell 1 21001 0 MNQH7');await until(()=>days().length===3);
 out=await run();assert.deepEqual(out.odd.map(h=>[h.day,h.reason,h.mine,h.theirs]),[['2026-12-30','check',1,1.25]]);
});
test('Half-loaded history, a second window, a late commission, a proxy page and a refused day',skip,async t=>{
 const {docs,commits,w,store,start,boot,ask,now,until,days,run,offered,talk,bind}=await world(t);
 const day=n=>['LTE-01',`2026-12-${n}`];const trade=async(n,id)=>{await ask(`fill ${id}1 2026-12-${n}T15:00:00Z buy 1 21000 1`);await ask(`fill ${id}2 2026-12-${n}T15:01:00Z sell 1 21005 1`);await ask(`fill ${id}3 2026-12-${n}T15:02:00Z buy 1 21010 1`);await ask(`fill ${id}4 2026-12-${n}T15:03:00Z sell 1 21020 1`)};
 await boot();await trade(28,'a');await ask('chart LTE-01');await bind(await offered(1));await until(()=>days().length===1);
 // after a restart ATAS fills its list bit by bit; the middle two would look like a trade of their own
 await boot();const sizes=()=>days().map(d=>+d.count);
 await ask('fill a2 2026-12-28T15:01:00Z sell 1 21005 1');await ask('fill a3 2026-12-28T15:02:00Z buy 1 21010 1');
 await ask('fill b2 2026-12-29T15:01:00Z sell 1 21005 1');await ask('fill b3 2026-12-29T15:02:00Z buy 1 21010 1');await ask('chart LTE-01');
 for(let i=0;i<6;i++){await new Promise(d=>setTimeout(d,120));assert.deepEqual(sizes(),[4]);if(i===4){for(const x of ['a1 2026-12-28T15:00:00Z buy 1 21000 1','a4 2026-12-28T15:03:00Z sell 1 21020 1','b1 2026-12-29T15:00:00Z buy 1 21000 1','b4 2026-12-29T15:03:00Z sell 1 21020 1'])await ask('fill '+x)}else await ask(`position ${i%2}`),await ask(`fill z${i} 2026-12-29T15:00:00Z buy 1 90000 0 BTCUSDT`)}
 await until(()=>days().length===2);assert.deepEqual(sizes(),[4,4]);assert.equal((await run()).fresh.length,4);
 // statistics cleared in ATAS: the journal keeps what it has
 await boot();await ask('fill a1 2026-12-28T15:00:00Z buy 1 21000 1');await ask('chart LTE-01');await until(async()=>/已同步/.test(await ask('status')));assert.deepEqual(sizes(),[4,4]);
 // a second ATAS on the same computer waits, and takes over when the first one closes
 const second=start();await second.ask('fill e1 2026-12-30T15:00:00Z buy 1 21000 1');await second.ask('chart LTE-01');
 await until(async()=>/另一个 ATAS/.test(await second.ask('status')),'second waits');assert.equal(days().length,2);assert.match(await second.ask('url'),/^0 /);
 const first=now();await first.kill();await until(()=>days().length===3,'second takes over');await second.kill();
 // the broker prices the fill a minute later
 await boot();await ask('fill f1 2026-12-27T15:00:00Z buy 1 21000 -');await ask('fill f2 2026-12-27T15:01:00Z sell 1 21005 -');await ask('chart LTE-01');await until(()=>days().length===4);
 const before=await run();assert.equal(before.fresh.find(x=>x.sourceIds[0]==='f1').fee,1);
 await ask('fee f1 0.35');await ask('fee f2 0.35');await ask('fill g1 2026-12-27T16:00:00Z buy 1 21000 -');await until(()=>+days()[0].count===3);
 const after=await TBInbox.collect(Object.values(docs).filter(d=>d.day),{fee:1,ignored:[]},specs,before.fresh);assert.equal([...after.revised.values()].find(x=>x.sourceIds[0]==='f1').fee,.7);
 // a hotel or proxy page answers instead of the journal: the connection is kept
 w.proxy=true;await boot();await ask('fill h1 2026-12-22T15:00:00Z buy 1 21000 1');await ask('chart LTE-01');await until(async()=>/网络不通/.test(await ask('status')));
 assert.ok(fs.existsSync(path.join(store,'atas-link.dat')));w.proxy=false;await until(()=>days().length===5,'after the proxy');
 // one day the cloud refuses does not hold up the others
 w.refuse='2026-12-21';await ask('fill i1 2026-12-21T15:00:00Z buy 1 21000 1');await ask('fill j1 2026-12-20T15:00:00Z buy 1 21000 1');
 await until(()=>days().length===6,'others');await until(async()=>/有 1 天/.test(await ask('status')));w.refuse='';
 await ask('fill i2 2026-12-21T15:01:00Z sell 1 21000 1');await until(()=>days().length===7,'refused day after a change');await until(async()=>/已同步/.test(await ask('status')));
 // the computer clock is ten minutes slow: stop times and the trading day follow the server
 w.late=6e5;await boot();await ask('chart LTE-01');await until(()=>docs.tv_status&&Date.parse(docs.tv_status.at)>Date.now()+5e5,'server time');
 await ask('fill k1 '+new Date(Date.now()+6e5).toISOString()+' buy 1 21000 1');await ask('order s9 sell Stop 20990 Active');
 await until(()=>days().some(d=>d.stops),'stop');const at=Date.parse(Object.values(days().find(d=>d.stops).stops)[0].split('|')[0]);assert.ok(Math.abs(at-Date.now()-6e5)<15000);
});
test('A reconnect in one window is never undone by another',skip,async t=>{
 const {docs,w,store,start,boot,ask,now,until,days,offered,bind}=await world(t);await boot();
 await ask('fill a1 2026-12-28T15:00:00Z buy 1 21000 1');await ask('chart LTE-01');await bind(await offered(1));await until(()=>days().length===1);
 const second=start();await second.ask('chart LTE-01');await until(async()=>/另一个/.test(await second.ask('status')));
 assert.equal(await second.ask('connect'),'False');await until(async()=>/^1 /.test(await second.ask('url')));
 await bind(new URL((await second.ask('url')).slice(2)));
 await ask('fill a2 2026-12-29T15:00:00Z buy 1 21000 1');
 await now().kill();await until(async()=>/已同步|自动上传/.test(await second.ask('status')),'second goes on');assert.ok(fs.existsSync(path.join(store,'atas-link.dat')));
});
test('Random trading through drops and restarts reaches the journal exactly once',skip,async t=>{
 const {dir,docs,w,boot,ask,until,days,run,offered,bind}=await world(t);
 for(let seed=900;seed<906;seed++){
  for(const k of Object.keys(docs))delete docs[k];
  const m=market(seed,{days:9,accounts:['R'+seed+'-1','R'+seed+'-2']}),r=random(seed),file=path.join(dir,'f'+seed);
  fs.writeFileSync(file,m.fills.map(f=>[f.id,new Date(f.time).toISOString(),f.sign,f.qty,f.price,f.fee,f.contract,f.account].join(' ')).join('\n'));
  let journal=[],n=0;await boot();await ask('chart '+m.fills[0].account);if(seed===900)await bind(await offered(1));
  while(n<m.fills.length){
   const k=Math.min(m.fills.length-n,1+Math.floor(r()*25));await ask(`load ${file} ${n} ${k}`);n+=k;
   if(r()<.2)w.drop=1+Math.floor(r()*3);else w.drop=0;
   if(r()<.15){await boot();await ask(`load ${file} 0 ${Math.floor(n/2)}`);await ask('chart X');await ask(`load ${file} ${Math.floor(n/2)} ${n-Math.floor(n/2)}`)}
   if(r()<.5)await new Promise(d=>setTimeout(d,r()*350));
   const out=await TBInbox.collect(Object.values(docs).filter(d=>d.day),{fee:0,ignored:[]},specs,journal);
   journal=journal.filter(x=>!out.gone.has(x.id)).map(x=>out.revised.get(x.id)||x).concat(out.fresh);
  }
  w.drop=0;await until(()=>days().reduce((n,d)=>n+ +d.count,0)===m.fills.length,'all fills '+seed);
  const out=await TBInbox.collect(Object.values(docs).filter(d=>d.day),{fee:0,ignored:[]},specs,journal);
  journal=journal.filter(x=>!out.gone.has(x.id)).map(x=>out.revised.get(x.id)||x).concat(out.fresh);
  assert.deepEqual(ledger(journal),ledger(m.trades),'seed '+seed);assert.deepEqual(out.odd,[]);
 }
});
