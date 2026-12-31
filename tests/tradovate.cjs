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
test('TradeBook login, OAuth state, identity isolation, renewal, selected account and logout',async t=>{
 const {onRequest}=await import('../functions/api/broker.js');
 const rows=fixture(),client='test-application',secret='synthetic-test-secret';
 const env={TV_CLIENT_ID:client,TV_CLIENT_SECRET:secret};
 const cookies={},bodyTokens=[];
 let uid='alpha',deny=false;
 const token=()=> 'fake.'+Buffer.from(JSON.stringify({iss:'https://securetoken.google.com/jp-journal-c7ab9',
  aud:'jp-journal-c7ab9',sub:uid,exp:Math.floor(Date.now()/1000)+600})).toString('base64url')+'.placeholder';
 const mock=t.mock.method(globalThis,'fetch',async(url,options)=>{
   if(url.startsWith('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=')){
     assert.equal(JSON.parse(options.body).idToken,token());
     return Response.json({users:[{localId:deny?'beta':uid}]});
   }
   if(url==='https://live.tradovateapi.com/auth/oauthtoken'){
    assert.equal(options.headers['Content-Type'],'application/x-www-form-urlencoded');
    const b=Object.fromEntries(new URLSearchParams(options.body));bodyTokens.push(b);
    assert.equal(b.client_id,client);assert.equal(b.client_secret,secret);
    const first=b.grant_type==='authorization_code';
    if(first){assert.equal(b.code,'approved-code');assert.equal(b.redirect_uri,endpoint)}
    else{assert.equal(b.grant_type,'refresh_token');assert.equal(b.refresh_token,'synthetic-refresh')}
    return Response.json({access_token:'synthetic-access',expires_in:first?90:4800,refresh_token:'synthetic-refresh',refresh_token_expires_in:93600});
   }
   assert.equal(options.headers.Authorization,'Bearer synthetic-access');
   assert.equal(options.method,undefined);
   const prefix='https://demo.tradovateapi.com/v1/';
   assert.ok(url.startsWith(prefix)&&rows[url.slice(prefix.length)]);
   return Response.json(rows[url.slice(prefix.length)]);
 });
 async function call(action,extra={},conf=env,source=origin,q=''){
   const headers={Cookie:Object.entries(cookies).map(x=>x.join('=')).join('; '),Origin:source,'Content-Type':'application/json',Authorization:'Bearer '+token()};
   const request=new Request(endpoint+q,action?{method:'POST',headers,body:JSON.stringify({action,...extra})}:{headers});
   const res=await onRequest({request,env:conf});
   for(const item of res.headers.getSetCookie()){
     const [k,v]=item.split(';')[0].split('=');
     assert.match(item,/Path=\/; HttpOnly; Secure; SameSite=Lax/);
     if(v)cookies[k]=v;else delete cookies[k];
   }
   const out=res.status===303?res.headers.get('location'):await res.json();
   assert.doesNotMatch(JSON.stringify(out),/synthetic-|approved-code/);
   return [res.status,out];
 }
 assert.equal((await call(null,{},{}))[1].oauth,false);
 assert.equal((await call('begin',{mode:'demo'},{}))[0],400);
 assert.equal((await call('begin',{mode:'demo'},env,'https://example.org'))[0],403);
 deny=true;assert.equal((await call('begin',{mode:'demo'}))[0],401);deny=false;
 await call('begin',{mode:'demo'});
 assert.match((await call(null,{},env,origin,'?state=bad&code=no'))[1],/result=state/);
 assert.equal((await call('complete'))[0],401);
 const login=new URL((await call('begin',{mode:'demo',android:true}))[1].url);
 assert.equal(login.origin+login.pathname,'https://trader.tradovate.com/oauth');
 assert.equal(login.searchParams.get('redirect_uri'),endpoint);
 const callback=await call(null,{},env,origin,'?code=approved-code&state='+login.searchParams.get('state'));
 assert.equal(callback[0],303);assert.match(callback[1],/result=approved&app=android/);
 assert.equal((await call('complete'))[1].accounts.length,2);
 assert.equal((await call('complete'))[0],401);
 assert.doesNotMatch(JSON.stringify(cookies),/synthetic/);
 uid='beta';assert.equal((await call('status'))[1].connected,false);uid='alpha';
 assert.equal((await call('status'))[1].accounts.length,2);assert.equal(bodyTokens.length,2);
 assert.equal((await call('bind',{account:'33',mode:'demo',fee:1}))[0],403);
 const d=(await call('bind',{account:'11',mode:'demo',fee:1}))[1];
 assert.equal(d.rows.length,1);assert.equal(d.pending,0);
 assert.equal(d.rows[0].side,'SHORT');assert.equal(d.rows[0].entry,100);
 assert.deepEqual(d.voided,['53']);
 assert.equal((await call('sync',{account:'22',mode:'demo'}))[0],409);
 assert.equal((await call('sync',{account:'11',mode:'live'}))[0],409);
 const report=await TBLink.normalize(d,specs,1);
 rows['fillPair/list'][0].active=false;
 const cancelled=(await call('sync',{account:'11',mode:'demo'}))[1];
 const change=await TBLink.normalize(cancelled,specs,1);
 assert.throws(()=>TBLink.merge(report.rows,change),/撤销/);
 rows['fillPair/list'][0].active=true;rows['fill/list'][0].accountId=22;
 assert.equal((await call('sync',{account:'11',mode:'demo'}))[0],422);
 assert.equal((await call('exit'))[0],200);
 assert.deepEqual(cookies,{});
 assert.equal((await call('status'))[1].connected,false);
 mock.mock.restore();
});

test('Without a refresh token the session renews early, survives a failed renewal and still expires',async t=>{
 const {onRequest}=await import('../functions/api/broker.js');
 const rows=fixture(),env={TV_CLIENT_ID:'test-application',TV_CLIENT_SECRET:'synthetic-test-secret'},cookies={};
 let life=600,renewals=0,broken=true,current='first-access',now=Date.now();
 t.mock.method(Date,'now',()=>now);
 const token=()=>'fake.'+Buffer.from(JSON.stringify({iss:'https://securetoken.google.com/jp-journal-c7ab9',
  aud:'jp-journal-c7ab9',sub:'alpha',exp:Math.floor(now/1000)+600})).toString('base64url')+'.placeholder';
 t.mock.method(globalThis,'fetch',async(url,options)=>{
   if(url.startsWith('https://identitytoolkit'))return Response.json({users:[{localId:'alpha'}]});
   if(url==='https://live.tradovateapi.com/auth/oauthtoken')return Response.json({access_token:current,expires_in:life});
   assert.equal(options.headers.Authorization,'Bearer '+current);
   const path=url.slice('https://demo.tradovateapi.com/v1/'.length);
   if(path==='auth/renewaccesstoken'){
     renewals++;
     if(broken)return Response.json({errorText:'busy'});
     current='second-access';
     return Response.json({accessToken:current,expirationTime:new Date(now+4800000).toISOString()});
   }
   return Response.json(rows[path]);
 });
 async function call(action,extra={},q=''){
   const headers={Cookie:Object.entries(cookies).map(x=>x.join('=')).join('; '),Origin:origin,'Content-Type':'application/json',Authorization:'Bearer '+token()};
   const res=await onRequest({request:new Request(endpoint+q,action?{method:'POST',headers,body:JSON.stringify({action,...extra})}:{headers}),env});
   for(const item of res.headers.getSetCookie()){const [k,v]=item.split(';')[0].split('=');if(v)cookies[k]=v;else delete cookies[k]}
   return [res.status,res.status===303?null:await res.json()];
 }
 const login=new URL((await call('begin',{mode:'demo'}))[1].url);
 await call(null,{},'?code=approved-code&state='+login.searchParams.get('state'));
 assert.equal((await call('complete'))[1].accounts.length,2);
 assert.equal((await call('bind',{account:'11',mode:'demo',fee:1}))[1].rows.length,1);
 assert.equal(renewals,1);assert.equal(current,'first-access');
 broken=false;
 assert.equal((await call('sync',{account:'11',mode:'demo'}))[1].rows.length,1);
 assert.equal(current,'second-access');assert.equal(renewals,2);
 now+=3600000;
 assert.equal((await call('sync',{account:'11',mode:'demo'}))[0],200);assert.equal(renewals,2);
 now+=4800000;
 assert.equal((await call('sync',{account:'11',mode:'demo'}))[0],401);
});
