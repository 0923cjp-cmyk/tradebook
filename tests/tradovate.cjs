// node --test tests/*.cjs on Node 22+. Local doubles only.
const test=require('node:test'),assert=require('node:assert/strict');
require('../vault.js');require('../link.js');
const specs={MNQ:{asset:'futures',contractSize:2}};
const origin='https://tradebook-journal-d5n.pages.dev',endpoint=origin+'/api/broker';
const encoded=s=>Buffer.from(s).toString('base64');
const fill=(id,sign,qty,price,fee=0)=>[encoded('MNQH27'),encoded(String(id)),new Date(1700000000000+id*1000).toISOString(),sign,qty,price,fee];
test('Desktop FIFO, partial exit, reversal, commission, duplicates, mismatch and unknown products',async()=>{
 const sample={account:encoded('NT-A'),fills:[fill(1,1,3,100,3),fill(2,-1,1,111,1),fill(2,-1,1,111,1),
   fill(3,-1,4,105,4),fill(4,1,1,104,1)],positions:[[encoded('MNQH27'),-1]]};
 const r=TBLink.desktop(sample);
 assert.equal(r.pending,1);
 assert.deepEqual(r.rows.map(x=>[x.side,x.qty,x.cost]),[['LONG',1,2],['LONG',2,4],['SHORT',1,2]]);
 const report=await TBLink.normalize(r,specs,3);
 const previous=report.rows.map(t=>({...t,notes:'keep',images:['keep']}));
 assert.equal(TBLink.merge(previous,report).duplicates,3);
 assert.equal(previous[0].images[0],'keep');
 assert.equal(TBLink.merge([],report).fresh[0].fee,2);
 assert.throws(()=>TBLink.merge([{...previous[0],exit:117}],report),/变化/);
 assert.throws(()=>TBLink.desktop({...sample,positions:[]}),/不一致/);
 assert.throws(()=>TBLink.desktop({...sample,fills:[...sample.fills,fill(2,-1,2,110)]}),/冲突/);
 await assert.rejects(()=>TBLink.normalize(r,{},3),/乘数/);
 const other=await TBLink.normalize(TBLink.desktop({...sample,account:encoded('NT-B')}),specs,3);
 assert.equal(TBLink.merge(previous,other).fresh.length,3);
});
const fixture=()=>({
 'account/list':[{id:11,name:'Test A'},{id:22,name:'Test B'}],
 'position/list':[{id:101,accountId:11,contractId:10,netPos:0},{id:102,accountId:22,contractId:11,netPos:2}],
 'fill/list':[{id:1,contractId:10,action:'Sell',qty:1,price:100,timestamp:'2026-12-29T02:00:00Z'},
 {id:2,contractId:10,action:'Buy',qty:1,price:102,timestamp:'2026-12-29T02:05:00Z'}],
 'fillPair/list':[{id:50,positionId:101,buyFillId:2,sellFillId:1,qty:1,buyPrice:102,sellPrice:100,active:true},
 {id:51,positionId:102,qty:2,active:true},{id:53,positionId:101,active:false}],
 'contract/item?id=10':{id:10,name:'MNQH7'}
});
const live=()=>({
 'account/list':[{id:77,name:'Own'}],'position/list':[{id:301,accountId:77,contractId:10,netPos:0}],
 'fill/list':[{id:8,contractId:10,action:'Buy',qty:1,price:90,timestamp:'2026-12-29T03:00:00Z'},{id:9,contractId:10,action:'Sell',qty:1,price:95,timestamp:'2026-12-29T03:05:00Z'}],
 'fillPair/list':[{id:60,positionId:301,buyFillId:8,sellFillId:9,qty:1,buyPrice:90,sellPrice:95,active:true}],
 'contract/item?id=10':{id:10,name:'MNQH7'}});
async function setup(t,{life=4800,refresh=true,env={TV_CLIENT_ID:'test-application',TV_CLIENT_SECRET:'synthetic-test-secret'}}={}){
 const {onRequest}=await import('../functions/api/broker.js');
 const x={uid:'alpha',deny:false,now:Date.now(),demo:fixture(),live:live(),access:'synthetic-access',grants:[],renewals:0,renewOK:true,cookies:{},life};
 t.mock.method(Date,'now',()=>x.now);
 const token=()=>'fake.'+Buffer.from(JSON.stringify({iss:'https://securetoken.google.com/jp-journal-c7ab9',
  aud:'jp-journal-c7ab9',sub:x.uid,exp:Math.floor(x.now/1000)+600})).toString('base64url')+'.placeholder';
 t.mock.method(globalThis,'fetch',async(url,options)=>{
   if(url.startsWith('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='))return Response.json({users:[{localId:x.deny?'beta':x.uid}]});
   if(url==='https://live.tradovateapi.com/auth/oauthtoken'){
     assert.equal(options.headers['Content-Type'],'application/x-www-form-urlencoded');
     const b=Object.fromEntries(new URLSearchParams(options.body));x.grants.push(b.grant_type);
     assert.equal(b.client_id,env.TV_CLIENT_ID);assert.equal(b.client_secret,env.TV_CLIENT_SECRET);
     if(b.grant_type==='authorization_code'){assert.equal(b.code,'approved-code');assert.equal(b.redirect_uri,endpoint)}
     else assert.equal(b.refresh_token,'synthetic-refresh');
     return Response.json({access_token:x.access,expires_in:x.life,...(refresh?{refresh_token:'synthetic-refresh',refresh_token_expires_in:93600}:{})});
   }
   assert.equal(options.headers.Authorization,'Bearer '+x.access);assert.equal(options.method,undefined);
   const [,mode,path]=url.match(/^https:\/\/(demo|live)\.tradovateapi\.com\/v1\/(.+)$/);
   if(path==='auth/renewaccesstoken'){
     x.renewals++;if(!x.renewOK)return Response.json({errorText:'busy'});
     x.access='synthetic-second';return Response.json({accessToken:x.access,expirationTime:new Date(x.now+4800000).toISOString()});
   }
   assert.ok(x[mode][path],mode+' '+path);return Response.json(x[mode][path]);
 });
 x.call=async(action,extra={},{conf=env,source=origin,q=''}={})=>{
   const headers={Cookie:Object.entries(x.cookies).map(c=>c.join('=')).join('; '),Origin:source,'Content-Type':'application/json',Authorization:'Bearer '+token()};
   const res=await onRequest({request:new Request(endpoint+q,action?{method:'POST',headers,body:JSON.stringify({action,...extra})}:{headers}),env:conf});
   for(const item of res.headers.getSetCookie()){
     assert.match(item,/Path=\/; HttpOnly; Secure; SameSite=Lax/);
     const [k,v]=item.split(';')[0].split('=');if(v)x.cookies[k]=v;else delete x.cookies[k];
   }
   const out=res.status===303?res.headers.get('location'):await res.json();
   assert.doesNotMatch(JSON.stringify(out),/synthetic-|approved-code/);
   return [res.status,out];
 };
 x.login=async extra=>{
   const url=new URL((await x.call('begin',extra))[1].url);
   return [url,await x.call(null,{},{q:'?code=approved-code&state='+url.searchParams.get('state')})];
 };
 return x;
}
const both=[{id:'11',mode:'demo'},{id:'77',mode:'live'}];
test('Sign-in finds Demo and Live accounts, keeps users apart and syncs only chosen accounts',async t=>{
 const x=await setup(t),{call}=x;
 assert.equal((await call(null,{},{conf:{}}))[1].oauth,false);
 assert.equal((await call('begin',{},{conf:{}}))[0],503);
 assert.equal((await call('token',{token:'whatever-token-here'}))[0],401);
 assert.equal((await call('begin',{},{source:'https://example.org'}))[0],403);
 x.deny=true;assert.equal((await call('begin'))[0],401);x.deny=false;
 await call('begin');assert.match((await call(null,{},{q:'?state=bad&code=no'}))[1],/result=state/);
 assert.equal((await call('complete'))[0],401);
 const [login,back]=await x.login({popup:true});
 assert.equal(login.origin+login.pathname,'https://trader.tradovate.com/oauth');assert.equal(login.searchParams.get('redirect_uri'),endpoint);
 assert.equal(back[0],303);assert.equal(back[1],origin+'/connect/done.html?result=approved');
 const found=(await call('complete'))[1].choices;
 assert.deepEqual(found.map(a=>[a.id,a.mode]),[['11','demo'],['22','demo'],['77','live']]);
 assert.equal((await call('complete'))[0],401);assert.doesNotMatch(JSON.stringify(x.cookies),/synthetic/);
 assert.equal((await call('sync'))[0],409);
 x.uid='beta';assert.equal((await call('status'))[1].connected,false);x.uid='alpha';
 assert.equal((await call('status'))[1].choices.length,3);
 assert.equal((await call('bind',{accounts:[{id:'33',mode:'demo'}],fee:1}))[0],403);
 assert.equal((await call('bind',{accounts:[{id:'11',mode:'live'}],fee:1}))[0],403);
 assert.equal((await call('bind',{accounts:[],fee:1}))[0],422);
 assert.equal((await call('bind',{accounts:both,fee:1}))[1].accounts.length,2);
 assert.deepEqual((await call('status'))[1].accounts.map(a=>a.name),['Test A','Own']);
 const {reports}=(await call('sync'))[1];
 assert.deepEqual(reports.map(r=>[r.mode,r.rows.length,r.pending]),[['demo',1,0],['live',1,0]]);
 assert.equal(reports[0].rows[0].side,'SHORT');assert.deepEqual(reports[0].voided,['53']);
 const n=await TBLink.normalize(reports[0],specs,1);assert.equal(n.rows[0].symbol,'MNQ');
 x.demo['fill/list'][0].accountId=22;
 const partly=(await call('sync'))[1].reports;
 assert.ok(partly[0].error);assert.equal(partly[1].rows.length,1);
 x.now+=4700000;x.demo=fixture();assert.equal((await call('sync'))[0],200);assert.deepEqual(x.grants,['authorization_code','refresh_token']);
 assert.equal((await call('exit'))[0],200);assert.deepEqual(x.cookies,{});
 assert.equal((await call('status'))[1].connected,false);
});
test('Only Demo available still connects; full-page return works on Android',async t=>{
 const x=await setup(t);x.live['account/list']=[];
 const [,back]=await x.login({android:true});
 assert.match(back[1],/\/\?connect=tradovate&result=approved&app=android$/);
 assert.deepEqual((await x.call('complete'))[1].choices.map(a=>a.mode),['demo','demo']);
});
test('Without a refresh token the session renews early, survives a failed renewal and still expires',async t=>{
 const x=await setup(t,{refresh:false,life:600});x.renewOK=false;
 await x.login({popup:true});await x.call('complete');
 assert.equal((await x.call('bind',{accounts:both,fee:1}))[0],200);
 assert.ok(x.renewals);assert.equal(x.access,'synthetic-access');
 x.renewOK=true;assert.equal((await x.call('sync'))[1].reports.length,2);assert.equal(x.access,'synthetic-second');
 const n=x.renewals;x.now+=3600000;assert.equal((await x.call('sync'))[0],200);assert.equal(x.renewals,n);
 x.now+=4800000;assert.equal((await x.call('sync'))[0],401);
});
test('The same trade from the desktop upload and web sign-in is stored once',async()=>{
 const row={id:'tv-a',symbol:'MNQ',side:'LONG',qty:1,entry:1,exit:2,account:'LFE-1',brokerAccount:'LFE-1',brokerMode:'nt',entryDate:'2026-12-29T02:00:00.100Z',exitDate:'2026-12-29T02:05:00.100Z'};
 require('../inbox.js');
 const web={...row,id:'tv-b',brokerAccount:'11',brokerMode:'demo',entryDate:'2026-12-29T02:00:00.900Z'};
 assert.equal(TBInbox.merge([row],[web]).fresh.length,0);
 assert.equal(TBInbox.merge([{...web,id:'tv-c'}],[web]).fresh.length,1);
 assert.equal(TBInbox.merge([],[web],['tv-b']).fresh.length,0);
});
