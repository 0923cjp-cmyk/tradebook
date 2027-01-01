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
test('The shipped plugin loads, pairs, uploads, keeps its place and obeys a disconnect',{skip:!net&&'.NET SDK not installed',timeout:180000},async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tb-atas-'));platform(dir);
 const docs={},commits=[];let device='',good=true,down=false,drop=0;
 const refresh='AMf-synthetic_refresh-token-value',base='projects/jp-journal-c7ab9/databases/(default)/documents/users/user1234/data/';
 const val=x=>'nullValue' in x?null:x.stringValue??x.timestampValue??x.integerValue??Object.fromEntries(Object.entries(x.mapValue.fields).map(([k,v])=>[k,val(v)]));
 const server=http.createServer((q,r)=>{let b='';q.on('data',x=>b+=x).on('end',()=>{
  const send=(s,o)=>{r.writeHead(s,{'Content-Type':'application/json'});r.end(JSON.stringify(o))};
  if(down)return send(503,{});
  if(q.url==='/token'){assert.equal(new URLSearchParams(b).get('refresh_token'),refresh);return good?send(200,{expires_in:'3600',refresh_token:refresh,id_token:'id.token',user_id:'user1234'}):send(400,{error:{message:'TOKEN_EXPIRED'}})}
  assert.equal(q.headers.authorization,'Bearer id.token');
  if(q.method==='GET'){assert.ok(q.url.startsWith('/v1/'+base+'tv_link?'));return device?send(200,{fields:{device:{stringValue:device}}}):send(404,{})}
  if(drop&&!--drop){drop=1;return q.socket.destroy()}
  const w=JSON.parse(b).writes[0],id=w.update.name.slice(base.length),d=docs[id]??={};commits.push(id);
  for(const p of w.updateMask.fieldPaths){const [a,k]=p.split('.');if(k)(d[a]??={})[k]=val(w.update.fields[a].mapValue.fields[k]);else d[a]=val(w.update.fields[a])}
  send(200,{});
 })});
 await new Promise(d=>server.listen(0,'127.0.0.1',d));
 let app,lines,err='';
 let zone='UTC';const store=path.join(dir,'data'),boot=()=>{app=spawn('dotnet',[path.join(dir,'Host.dll'),path.join(root,'atas/TradeBookATAS.dll'),'http://127.0.0.1:'+server.address().port,store],{env:{...process.env,TZ:zone,http_proxy:'',https_proxy:'',HTTP_PROXY:'',HTTPS_PROXY:'',all_proxy:'',ALL_PROXY:''}});
  app.stderr.on('data',x=>err+=x);lines=readline.createInterface({input:app.stdout})[Symbol.asyncIterator]()};
 t.after(()=>{app.kill();server.close();fs.rmSync(dir,{recursive:true,force:true})});
 const ask=async s=>{app.stdin.write(s+'\n');const n=await lines.next();assert.ok(!n.done,err);return n.value};
 const until=async(ok,what='')=>{for(let i=0;i<200;i++){if(await ok())return;await new Promise(d=>setTimeout(d,50))}assert.fail('timeout '+what+' '+await ask('status')+JSON.stringify(docs).slice(0,1500)+err+(fs.existsSync(store+'/atas.log')?fs.readFileSync(store+'/atas.log','utf8').slice(0,1500):''))};
 const days=name=>Object.values(docs).filter(d=>d.day&&(!name||d.account===name)).sort((a,b)=>a.day<b.day?-1:1);
 const run=(old=[])=>TBInbox.collect(Object.values(docs).filter(d=>d.day),{fee:1,ignored:[]},specs,old);
 boot();
 assert.equal(await ask('day 2026-12-30T22:59:59Z'),'2026-12-30');assert.equal(await ask('day 2026-12-30T23:00:00Z'),'2026-12-31');assert.equal(await ask('day 2026-07-01T22:00:00Z'),'2026-07-02');
 // history already in ATAS: two days, two accounts, one practice account, one instrument that is not a future
 for(const f of ['a1 2026-12-28T15:00:00Z buy 2 21000 1.2','a2 2026-12-28T15:05:00Z sell 1 21010 0.6','a3 2026-12-28T15:06:00Z sell 1 21020 0.6',
  'a4 2026-12-29T15:00:00Z sell 1 21100 - NQH7 LTE-02','a5 2026-12-29T15:02:00Z buy 1 21090 - NQH7 LTE-02 bare',
  'a6 2026-12-29T15:00:00Z buy 1 90000 0 BTCUSDT LTE-01','a7 2026-12-29T15:00:00Z buy 1 21000 0 MNQH7 Replay','a8 2026-12-29T15:00:00Z buy 1 21000 0 MNQH7 OLD-9','a9 2026-12-29T15:01:00Z sell 1 21001 0 MNQH7 OLD-9'])await ask('fill '+f);
 assert.equal(await ask('chart LTE-01'),'True True Final True Hide');
 await until(async()=>/^1 /.test(await ask('url')),'browser');
 const url=new URL((await ask('url')).slice(2));
 assert.equal(url.origin+url.pathname+url.search,'https://0923cjp-cmyk.github.io/tradebook/?connect=atas');
 const [,port,token]=url.hash.match(/^#pair=(\d+)\.([a-f0-9]{64})$/);
 const talk=(method,headers={},body)=>new Promise((ok,no)=>{const q=http.request({host:'127.0.0.1',port,path:'/pair',method,headers:{Origin:url.origin,Authorization:'Bearer '+token,...headers}},r=>{let b='';r.on('data',x=>b+=x).on('end',()=>ok(b?JSON.parse(b):r.headers))});q.on('error',no);q.end(body)});
 await assert.rejects(()=>talk('GET',{Origin:'https://evil.example'}));await assert.rejects(()=>talk('GET',{Authorization:'Bearer no'}));
 assert.equal((await talk('OPTIONS'))['access-control-allow-private-network'],'true');
 const hello=await talk('GET');
 assert.equal(hello.version,5);assert.equal(hello.platform,'atas');
 assert.deepEqual(hello.accounts.map(a=>[a.name,a.fills,a.last]).sort(),[['LTE-01',3,'2026-12-28'],['LTE-02',2,'2026-12-29'],['OLD-9',2,'2026-12-29']]);
 assert.equal(commits.length,0);
 device='a'.repeat(32);
 const bind=(more={})=>{const body=JSON.stringify({uid:'user1234',refresh,device,skip:['OLD-9'],from:'',...more});return talk('POST',{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)},body)};
 assert.match((await bind({device:'x'})).error,/不完整/);
 assert.deepEqual(await bind(),{ok:true});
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
 down=true;await ask(`fill b3 ${new Date().toISOString()} buy 1 21050 0.5`);await until(async()=>/网络不通/.test(await ask('status')),'offline');
 down=false;await until(()=>Object.keys(today().fills).length===3,'back');
 // many fills while the worker reads them
 drop=3;await ask('flood 2000 2026-11-02T12:00:00Z');await until(async()=>/网络不通/.test(await ask('status')),'dropped twice');assert.ok(days('FLOOD').length<5);drop=0;await until(()=>days('FLOOD').reduce((n,d)=>n+Object.keys(d.fills).length,0)===2000,'flood');
 assert.equal((await run()).fresh.filter(x=>x.account==='FLOOD').length,1000);
 await until(()=>docs.tv_link?.cursor===null,'older days announced');
 await until(async()=>/已同步 3 个账户/.test(await ask('status')));
 // ATAS restarts: nothing is sent twice, a new fill is
 app.kill();boot();
 const again=async()=>{for(const f of ['a1 2026-12-28T15:00:00Z buy 2 21000 1.2','a2 2026-12-28T15:05:00Z sell 1 21010 0.6','a3 2026-12-28T15:06:00Z sell 1 21020 0.6'])await ask('fill '+f)};
 await again();const before=commits.filter(c=>c!=='tv_status').length;
 await ask('chart LTE-01');await until(async()=>/已同步 1 个账户/.test(await ask('status')),'restart');
 assert.equal(commits.filter(c=>c!=='tv_status').length,before);assert.match(await ask('url'),/^0 /);
 await ask('fill a10 2026-12-28T16:00:00Z buy 1 21000 0');await until(()=>commits.filter(c=>c!=='tv_status').length===before+1,'late fill');
 // the page disconnects this computer: the sign-in is gone and no page opens by itself
 app.kill();device='b'.repeat(32);boot();await again();await ask('chart LTE-01');
 await until(async()=>/网页已断开/.test(await ask('status')),'disconnect');
 assert.ok(!fs.existsSync(path.join(store,'atas-link.dat')));await new Promise(d=>setTimeout(d,300));assert.match(await ask('url'),/^0 /);
 assert.equal(await ask('connect'),'False');await until(async()=>/^1 /.test(await ask('url')),'reconnect');
 // a connection that reports local time, and a journal that should only start today
 app.kill();zone='Asia/Shanghai';for(const k of Object.keys(docs))delete docs[k];boot();
 await again();const sold=Date.now()-2000,wall=new Date(sold+8*36e5).toISOString();
 await ask(`fill t1 ${new Date(sold+8*36e5-60000).toISOString()} buy 1 21000 0`);await ask(`fill t2 ${wall} sell 1 21001 0`);await ask('chart LTE-01');
 await until(async()=>/^1 /.test(await ask('url')),'third page');
 const [,p3,k3]=(await ask('url')).match(/#pair=(\d+)\.([a-f0-9]{64})$/),day=await ask('day '+new Date(sold).toISOString());device='c'.repeat(32);
 const note=JSON.stringify({uid:'user1234',refresh,device,skip:[],from:day});
 const done=await fetch('http://127.0.0.1:'+p3+'/pair',{method:'POST',headers:{Origin:'https://tradebook-journal-d5n.pages.dev',Authorization:'Bearer '+k3,'Content-Type':'application/json'},body:note});
 assert.deepEqual(await done.json(),{ok:true});await until(()=>days().length,'from today');await new Promise(d=>setTimeout(d,300));
 assert.deepEqual(days().map(d=>d.day),[day]);assert.equal((await run()).fresh[0].exitDate,new Date(sold).toISOString());
});
