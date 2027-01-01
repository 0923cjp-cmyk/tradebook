// node --test tests/*.cjs. Local doubles only. The add-on test needs mono and mcs, otherwise it is skipped.
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
const {spawn,spawnSync}=require('node:child_process'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),readline=require('node:readline');
require('../vault.js');require('../link.js');require('../inbox.js');
const specs={MNQ:{asset:'futures',contractSize:2},NQ:{asset:'futures',contractSize:20}};
const T=Date.parse('2026-12-30T15:00:00Z');
const f=(id,s,sign,qty,price,{fee=1,boot='1',c='MNQH27',day=0}={})=>[boot,new Date(T+day*864e5+s*1000).toISOString(),sign,qty,price,fee,c,id].join('|');
const doc=(day,fills,positions=[],account='LFE-1')=>({account,day,positions:JSON.stringify(positions),fills:Object.fromEntries(fills.map((v,i)=>['x'+i,v]))});
const run=(docs,old=[],link={})=>TBInbox.collect(docs,{fee:3,ignored:[],...link},specs,old);
test('Pairs partial exits and reversals, keeps commission and stable ids',async()=>{
 const d=doc('2026-12-30',[f('1',0,1,3,100,{fee:3}),f('2',5,-1,1,110),f('3',9,-1,4,105,{fee:4}),f('4',20,1,2,104,{fee:2})]);
 const out=await run([d]);
 assert.deepEqual(out.fresh.map(t=>[t.side,t.qty,t.fee,t.symbol]),[['LONG',1,2,'MNQ'],['LONG',2,4,'MNQ'],['SHORT',2,4,'MNQ']]);
 const kept=out.fresh.map(t=>({...t,notes:'mine',exit:1}));
 const again=await run([d],kept);
 assert.equal(again.fresh.length,0);assert.equal(again.duplicates,3);assert.equal(kept[0].exit,1);
 assert.equal((await run([d],[],{ignored:[out.fresh[0].id]})).fresh.length,2);
});
test('Same ids as the previous desktop link, so upgrading does not duplicate',async()=>{
 const e=s=>Buffer.from(s).toString('base64');
 const old=TBLink.desktop({account:e('LFE-1'),positions:[],fills:[[e('MNQH27'),e('1'),new Date(T).toISOString(),1,1,100,1],[e('MNQH27'),e('2'),new Date(T+5000).toISOString(),-1,1,110,1]]});
 const rows=(await TBLink.normalize(old,specs,3)).rows;
 const out=await run([doc('2026-12-30',[f('1',0,1,1,100),f('2',5,-1,1,110)])],rows);
 assert.equal(out.fresh.length,0);
});
test('Waits when fills do not explain the position and recovers after a flat day',async()=>{
 const half=doc('2026-12-30',[f('1',0,1,2,100),f('2',5,-1,1,110)],[]);
 const good=doc('2026-12-31',[f('3',0,-1,1,120,{day:1}),f('4',5,1,1,119,{day:1})],[]);
 const out=await run([good,half]);
 assert.equal(out.fresh.length,1);assert.equal(out.fresh[0].side,'SHORT');
 assert.deepEqual(out.held.map(h=>[h.day,h.reason]),[['2026-12-30','position']]);
 const open=await run([doc('2026-12-30',[f('1',0,1,2,100),f('2',5,-1,1,110)],[['MNQH27',1]])]);
 assert.equal(open.fresh.length,1);assert.equal(open.pending,1);
 const overnight=await run([doc('2026-12-30',[f('1',0,1,1,100)],[['MNQH27',1]]),doc('2026-12-31',[f('2',0,-1,1,130,{day:1})],[])]);
 assert.equal(overnight.fresh[0].exit,130);assert.equal(overnight.held.length,0);
 const joined=await run([doc('2026-12-30',[f('8',0,-1,1,100)],[]),doc('2026-12-31',[f('9',0,1,1,130,{day:1})],[['MNQH27',1]])]);
 assert.equal(joined.fresh.length,0);assert.equal(joined.held.length,1);
});
test('Unknown products are held without blocking others; accounts stay separate',async()=>{
 const out=await run([doc('2026-12-30',[f('1',0,1,1,100),f('2',5,-1,1,110),f('5',0,1,1,9,{c:'ZZZH27'}),f('6',5,-1,1,8,{c:'ZZZH27'})]),
   doc('2026-12-30',[f('1',0,1,1,100),f('2',5,-1,1,110)],[],'LFE-2')]);
 assert.equal(out.fresh.length,2);assert.equal(new Set(out.fresh.map(t=>t.id)).size,2);
 assert.deepEqual(out.held.map(h=>h.reason),['product']);
});
test('Renumbered executions after a reconnect count once; real identical fills are kept',async()=>{
 const a=[f('1',0,1,1,100),f('2',0,1,1,100),f('3',5,-1,2,110)],b=[f('91',0,1,1,100,{boot:'2'}),f('92',0,1,1,100,{boot:'2'}),f('93',5,-1,2,110,{boot:'2'})];
 const first=await run([doc('2026-12-30',a)]),both=await run([doc('2026-12-30',[...a,...b])]);
 assert.equal(first.fresh.length,2);assert.deepEqual(both.fresh.map(t=>t.id),first.fresh.map(t=>t.id));
});
test('A file or manual import of the same trade is not added twice',async()=>{
 const d=doc('2026-12-30',[f('1',0.4,1,1,100),f('2',5.7,-1,1,110),f('3',60,1,1,100),f('4',65,-1,1,110)]);
 const manual={id:'file-1',symbol:'MNQ',side:'LONG',qty:1,entry:100,exit:110,entryDate:new Date(T).toISOString(),exitDate:new Date(T+5000).toISOString()};
 assert.equal((await run([d],[manual])).fresh.length,1);
 assert.equal((await run([d],[{...manual,account:'OTHER'}])).fresh.length,2);
 await assert.rejects(()=>run([doc('2026-12-30',['bad|row'])]),/不完整/);
});
const sheet=(day,fills,positions,more={})=>({...doc(day,fills,positions,'LTE-1'),platform:'atas',...(positions?{}:{positions:undefined}),...more});
const brief=o=>o.fresh.map(t=>[t.side,t.qty,t.entry,t.exit,t.fee]);
test('ATAS: scaling in and out is one trade with average prices, a reversal starts the next',async()=>{
 const c='MNQH7',d=sheet('2026-12-30',[f('1',0,1,1,100,{c}),f('2',5,1,2,103,{c,fee:2}),f('3',9,-1,1,110,{c}),f('4',20,-1,4,112,{c,fee:4}),f('5',30,1,2,111,{c,fee:2})],[['MNQH7',0]]);
 const out=await run([d]);
 assert.deepEqual(brief(out),[['LONG',3,102,111.33333333,6],['SHORT',2,112,111,4]]);
 assert.deepEqual(out.fresh.map(t=>[t.source,t.brokerMode,t.contract,t.symbol,t.stop]),[['ATAS','atas',c,'MNQ',null],['ATAS','atas',c,'MNQ',null]]);
 assert.equal((await run([d],out.fresh)).fresh.length,0);
 assert.equal((await run([d],[],{ignored:[out.fresh[0].id]})).fresh.length,1);
 // the same trade typed by hand with a rounded average is recognised
 const hand={id:'h',symbol:'MNQ',side:'LONG',qty:3,entry:102,exit:111.3333,entryDate:out.fresh[0].entryDate,exitDate:out.fresh[0].exitDate};
 assert.equal((await run([d],[hand])).fresh.length,1);
 // old fills under new numbers are the same trades
 const anew=sheet('2026-12-30',Object.values(d.fills).map((v,i)=>v.replace(/[^|]*$/,'n'+i)),[['MNQH7',0]]);
 assert.equal((await run([anew],out.fresh)).fresh.length,0);
 assert.equal((await run([d],[out.fresh[0],{...out.fresh[1],id:'z',brokerAccount:'LTE-2',account:'LTE-2'}])).fresh.length,1);
 // no commission from the platform: the fee per lot applies
 assert.equal((await run([sheet('2026-12-30',[f('1',0,1,2,100,{c,fee:0}),f('2',5,-1,2,103,{c,fee:0})])])).fresh[0].fee,6);
});
test('ATAS: the first stop on the losing side is the planned risk',async()=>{
 const c='MNQH7',at=s=>new Date(T+s*1000).toISOString(),fills=[f('1',10,1,2,100,{c}),f('2',60,-1,2,110,{c}),f('3',100,-1,1,110,{c}),f('4',160,1,1,108,{c})];
 const stops=v=>Object.fromEntries(v.map((x,i)=>['s'+i,x.join('|')]));
 const out=await run([sheet('2026-12-30',fills,[],{stops:stops([[at(40),-1,2,99,c],[at(8),-1,2,95.25,c],[at(9),1,2,105,c],[at(9),-1,2,90,'NQH7'],[at(105),1,1,107,c],[at(110),1,1,115,c]])})]);
 assert.deepEqual(out.fresh.map(t=>t.stop),[95.25,115]);
});
test('ATAS: overnight positions, missing history and late fills never shift other trades',async()=>{
 const c='MNQH7',g=(id,s,sign,qty,price,day)=>f(id,s,sign,qty,price,{c,day});
 // held overnight, closed the next day
 const night=[sheet('2026-12-30',[g('1',0,1,1,100,0)],[[c,1]]),sheet('2026-12-31',[g('2',0,-1,1,120,1)],[[c,0]])];
 assert.equal((await run(night.slice(0,1))).pending,1);assert.deepEqual(brief(await run(night)),[['LONG',1,100,120,2]]);
 // closed and bought back: the day cancels out, but ATAS still reports the position
 const back=[night[0],sheet('2026-12-31',[g('2',0,-1,1,120,1),g('3',60,1,1,118,1)],[[c,1]])];
 assert.deepEqual(brief(await run(back)),[['LONG',1,100,120,2]]);assert.equal((await run(back)).pending,1);
 // connected while a position was already open: its exit is unknown, the next day starts clean
 const mid=[sheet('2026-12-30',[g('1',0,-1,1,100,0)],[[c,0]]),sheet('2026-12-31',[g('2',0,1,1,90,1)],[[c,1]]),sheet('2027-01-01',[g('3',0,-1,1,95,2)],[[c,0]])];
 const out=await run(mid);assert.deepEqual(brief(out),[['LONG',1,90,95,2]]);assert.deepEqual(out.held.map(h=>[h.day,h.reason]),[['2026-12-30','position']]);assert.equal(out.pending,0);
 // old history with a fill missing: later days are read on their own
 const gap=[sheet('2026-12-28',[g('1',0,1,1,100,-2)]),sheet('2026-12-29',[g('2',0,-1,1,110,-1),g('3',9,1,1,105,-1)]),sheet('2026-12-30',[g('4',0,1,1,100,0),g('5',9,-1,1,101,0)])];
 assert.deepEqual(brief(await run(gap)),[['SHORT',1,110,105,2],['LONG',1,100,101,2]]);
 // the last fill arrives a moment after the position: nothing wrong is written, then all of it
 const a=g('1',0,1,2,100,0),b=g('2',5,-1,1,110,0),z=g('3',6,-1,1,111,0);
 assert.equal((await run([sheet('2026-12-30',[a,b],[[c,0]])])).fresh.length,0);
 assert.deepEqual(brief(await run([sheet('2026-12-30',[a,b,z],[[c,0]])])),[['LONG',2,100,110.5,3]]);
 // other contracts of the same account and desktop records beside it stay separate
 const two=await run([sheet('2026-12-30',[a,f('2',5,-1,2,110,{c}),f('7',1,1,1,500,{c:'NQH7'}),f('8',2,-1,1,501,{c:'NQH7'})],[[c,0]]),doc('2026-12-30',[f('1',0,1,1,100),f('2',5,-1,1,110)])]);
 assert.deepEqual(two.fresh.map(t=>[t.source,t.symbol,t.qty]).sort(),[['ATAS','MNQ',2],['ATAS','NQ',1],['Tradovate nt','MNQ',1]]);
});
const mono=spawnSync('mono',['--version']).status===0&&spawnSync('mcs',['--version']).status===0;
test('Shipped add-on pairs once, uploads increments, resumes after restart and obeys disconnect',{skip:!mono&&'mono not installed',timeout:60000},async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tb-')),exe=path.join(dir,'t.exe'),root=path.join(__dirname,'..');
 const c=spawnSync('mcs',['-langversion:5','-out:'+exe,root+'/ninjatrader/AddOns/TradeBookLink.cs',__dirname+'/ninjatrader/Stubs.cs',__dirname+'/ninjatrader/Harness.cs'],{encoding:'utf8'});
 assert.equal(c.status,0,c.stdout+c.stderr);
 const docs={},commits=[];let device='',good=true,down=false;
 const refresh='AMf-synthetic_refresh-token-value',base='projects/jp-journal-c7ab9/databases/(default)/documents/users/user1234/data/';
 const server=http.createServer((q,r)=>{let b='';q.on('data',x=>b+=x).on('end',()=>{
   const send=(s,o)=>{r.writeHead(s,{'Content-Type':'application/json'});r.end(JSON.stringify(o,null,1))};
   if(down)return send(503,{});
   if(q.url==='/token'){assert.equal(new URLSearchParams(b).get('refresh_token'),refresh);return good?send(200,{expires_in:'3600',refresh_token:refresh,id_token:'id.token',user_id:'user1234'}):send(400,{error:{message:'TOKEN_EXPIRED'}})}
   assert.equal(q.headers.authorization,'Bearer id.token');
   if(q.method==='GET'){assert.ok(q.url.startsWith('/v1/'+base+'tv_link?'));return device?send(200,{fields:{device:{stringValue:device}}}):send(404,{})}
   const w=JSON.parse(b).writes[0],id=w.update.name.slice(base.length),d=docs[id]??={fills:{}};commits.push(id);
   for(const p of w.updateMask.fieldPaths){
     const v=x=>x.stringValue??x.timestampValue??x.integerValue;
     if(p.startsWith('fills.'))d.fills[p.slice(6)]=v(w.update.fields.fills.mapValue.fields[p.slice(6)]);else d[p]=v(w.update.fields[p]);
   }
   send(200,{});
 })});
 await new Promise(d=>server.listen(0,'127.0.0.1',d));
 const app=spawn('mono',[exe,'http://127.0.0.1:'+server.address().port,path.join(dir,'link.dat')],{env:{...process.env,HOME:dir,http_proxy:'',https_proxy:'',HTTP_PROXY:'',HTTPS_PROXY:'',LANG:'C.UTF-8'}});
 let err='';app.stderr.on('data',x=>err+=x);t.after(()=>{app.kill();server.close();fs.rmSync(dir,{recursive:true,force:true})});
 const lines=readline.createInterface({input:app.stdout})[Symbol.asyncIterator]();
 const ask=async s=>{app.stdin.write(s+'\n');const n=await lines.next();assert.ok(!n.done,err);return n.value};
 const until=async ok=>{for(let i=0;i<150;i++){if(await ok())return;await new Promise(d=>setTimeout(d,50))}assert.fail('timeout '+JSON.stringify(docs)+err)};
 assert.equal(await ask('day 2026-12-30T22:59:59Z'),'2026-12-30');assert.equal(await ask('day 2026-12-30T23:00:00Z'),'2026-12-31');
 assert.equal(await ask('day 2026-07-01T22:00:00Z'),'2026-07-02');
 const now=new Date().toISOString().slice(0,19);
 await ask(`fill 11 ${now}.100 1 2 21000.25 2`);
 const url=new URL(await ask('pair'));
 assert.equal(url.origin,'https://0923cjp-cmyk.github.io');
 const [,port,token]=url.hash.match(/^#pair=(\d+)\.([a-f0-9]{64})$/);
 const talk=(method,headers={},body)=>new Promise((ok,no)=>{const q=http.request({host:'127.0.0.1',port,path:'/pair',method,headers:{Origin:url.origin,Authorization:'Bearer '+token,...headers}},r=>{let b='';r.on('data',x=>b+=x).on('end',()=>ok(b?JSON.parse(b):r.headers))});q.on('error',no);q.end(body)});
 await assert.rejects(()=>talk('GET',{Origin:'https://evil.example'}));await assert.rejects(()=>talk('GET',{Authorization:'Bearer no'}));
 assert.equal((await talk('OPTIONS'))['access-control-allow-private-network'],'true');
 assert.deepEqual((await talk('GET')).accounts,['LFE050-"甲"','LFE050-B']);
 device='a'.repeat(32);
 const body=JSON.stringify({uid:'user1234',refresh,device});
 assert.deepEqual(await talk('POST',{'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)},body),{ok:true});
 const day=()=>Object.entries(docs).find(([k])=>/^tv_[a-f0-9]{16}_/.test(k))?.[1];
 await until(()=>day()?.positions==='[["MNQH27",2]]'&&docs.tv_status);
 assert.equal(day().account,'LFE050-"甲"');assert.equal(Object.keys(day().fills).length,1);
 assert.ok(!fs.readFileSync(path.join(dir,'link.dat')).includes(refresh));
 await ask(`fill 12 ${now}.300 0 2 21010.5 0`);
 await until(()=>day().positions==='[]'&&Object.keys(day().fills).length===2);
 const settled=commits.length;await new Promise(d=>setTimeout(d,600));assert.equal(commits.length,settled);
 const out=await run([day()]);
 assert.equal(out.fresh.length,1);assert.equal(out.fresh[0].qty,2);assert.equal(out.fresh[0].exit,21010.5);assert.equal(out.fresh[0].fee,1);
 down=true;await ask(`fill 13 ${now}.400 1 1 21000 1`);await until(async()=>/网络/.test(await ask('status')));
 down=false;await until(()=>Object.keys(day().fills).length===3);
 assert.equal(await ask('load'),'loaded 2');await until(async()=>/正在自动同步 2/.test(await ask('status')));
 assert.equal((await run([day()],out.fresh)).fresh.length,0);
 device='b'.repeat(32);await ask('load');await until(async()=>/^closed .*断开/.test(await ask('status')));
 assert.equal(await ask('load'),'none');
});
