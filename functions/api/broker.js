// Cloudflare Pages only. No request/response logging. Fixed upstream destinations.
const site='https://tradebook-journal-d5n.pages.dev';
const callback=site+'/api/broker';
const headers={'Cache-Control':'no-store, private','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY'};
const send=(data,status=200)=>Response.json(data,{status,headers});
const random=()=>crypto.randomUUID()+crypto.randomUUID();
const cookie=(name,value,maxAge)=>'__Host-'+name+'='+encodeURIComponent(value)+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age='+maxAge;
const read=(req,key)=>decodeURIComponent((req.headers.get('Cookie')||'').split('; ').find(s=>s.startsWith('__Host-'+key+'='))?.split('=').slice(1).join('=')||'');
function session(result,token,mode){
 result.headers.append('Set-Cookie',cookie('tradebook',token?mode+'.'+token:'',token?3000:0));
 return result;
}
async function remote(env,path,token){
 const res=await fetch('https://'+env+'.tradovateapi.com/v1/'+path,{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(12000)});
 if(!res.ok)throw Error(String(res.status));
 return res.json();
}
async function accounts(env,token){
 const a=await remote(env,'account/list',token);
 if(!Array.isArray(a)||!a.length)throw Error('accounts');
 return a.map(x=>({id:String(x.id),name:String(x.name||x.id)}));
}
async function fills(env,token,account){
 if(!(await accounts(env,token)).some(a=>a.id===account))return send({error:'账户不在此次授权范围内。'},403);
 const [orders,data]=await Promise.all(['order/list','fill/list'].map(path=>remote(env,path,token)));
 if(!Array.isArray(orders)||!Array.isArray(data))throw Error('format');
 const map=new Map(orders.map(o=>[o.id,String(o.accountId)]));
 const since=Date.now()-86400000;
 const list=data.filter(f=>{
  if(!Number.isFinite(Date.parse(f.timestamp)))throw Error('format');
  if(Date.parse(f.timestamp)<since||f.active===false)return false;
  if(!map.has(f.orderId))throw Error('orders');
  return map.get(f.orderId)===account;
 });
 const ids=[...new Set(list.map(f=>f.contractId))];
 const symbols=new Map();
 for(let i=0;i<ids.length;i+=50){
  const batch=ids.slice(i,i+50);
  if(!batch.every(Number.isSafeInteger))throw Error('format');
  const contracts=batch.length===1?[await remote(env,'contract/item?id='+batch[0],token)]:await remote(env,'contract/items?ids='+batch.join(','),token);
  for(const c of contracts)symbols.set(c.id,c.name);
 }
 return send({rows:list.map(f=>({id:String(f.id),contract:symbols.get(f.contractId),time:f.timestamp,qty:f.qty,price:f.price,side:f.action}))});
}
export async function onRequest({request:req,env}){
 const url=new URL(req.url);
 if(url.origin!==site)return send({error:'请使用正式测试地址。'},403);
 const client=env.TV_CLIENT_ID,secret=env.TV_CLIENT_SECRET;
 const ready=!!(client&&secret);
 if(req.method==='GET'&&!url.search)return send({version:2,oauth:ready,callback,app:env.RITHMIC_APP_NAME||'',appVersion:env.RITHMIC_APP_VERSION||''});
 if(req.method==='GET'){
  const redirect=flag=>{const r=new Response(null,{status:303,headers:{...headers,Location:site+'/connect/?broker=Tradovate&result='+flag}});r.headers.append('Set-Cookie',cookie('tbstate','',0));return r};
  try{
   const [mode,state,id]=JSON.parse(read(req,'tbstate')||'[]');
   if(!state||state!==url.searchParams.get('state')||!['live','demo'].includes(mode)||!url.searchParams.get('code'))return redirect('state');
   if(!ready){
    if(!id)return redirect('failed');
    const res=redirect('finish');
    res.headers.append('Set-Cookie',cookie('tbcode',JSON.stringify([mode,id,url.searchParams.get('code')]),120));
    return res;
   }
   if(id!==client)return redirect('failed');
   const body=new URLSearchParams({grant_type:'authorization_code',client_id:client,client_secret:secret,redirect_uri:callback,code:url.searchParams.get('code')});
   const res=await fetch('https://live.tradovateapi.com/auth/oauthtoken',{method:'POST',body,redirect:'error',signal:AbortSignal.timeout(15000)});
   const data=await res.json();
   if(!res.ok||!data.access_token)return redirect('failed');
   return session(redirect('ok'),data.access_token,mode);
  }catch{return redirect('failed')}
 }
 if(req.method!=='POST'||req.headers.get('Origin')!==site||req.headers.get('Content-Type')!=='application/json'||Number(req.headers.get('Content-Length'))>16384)return send({error:'来源校验未通过。'},403);
 try{
  const b=await req.json();
  if(b.action==='exit'){
   const r=session(send({ok:true}),'','');
   for(const key of ['tbstate','tbcode'])r.headers.append('Set-Cookie',cookie(key,'',0));
   return r;
  }
  if(b.action==='begin'){
   const id=ready?client:b.id;
   if(typeof id!=='string'||!/^[-a-zA-Z0-9._:]{1,180}$/.test(id))return send({error:'请填写获批应用的 Client ID。'},400);
   if(!['demo','live'].includes(b.env))return send({error:'交易环境无效。'},400);
   const state=random(),q=new URLSearchParams({client_id:id,response_type:'code',redirect_uri:callback,state});
   const res=send({url:'https://trader.tradovate.com/oauth?'+q});
   res.headers.append('Set-Cookie',cookie('tbstate',JSON.stringify([b.env,state,id]),480));
   return session(res,'','');
  }
  if(b.action==='finish'&&!ready){
   const [mode,id,code]=JSON.parse(read(req,'tbcode')||'[]');
   if(!['demo','live'].includes(mode)||!id||!code||!b.secret)return send({error:'授权码已失效，请重新登录。'},400);
   const body=new URLSearchParams({grant_type:'authorization_code',client_id:id,client_secret:b.secret,redirect_uri:callback,code});
   const res=await fetch('https://live.tradovateapi.com/auth/oauthtoken',{method:'POST',body,redirect:'error',signal:AbortSignal.timeout(15000)});
   const data=await res.json();
   if(!res.ok||!data.access_token)return send({error:'换取令牌失败，请核对应用授权与回调地址并重新登录。'},400);
   const result=session(send({accounts:await accounts(mode,data.access_token),env:mode}),data.access_token,mode);
   result.headers.append('Set-Cookie',cookie('tbcode','',0));
   return result;
  }
  if(b.action==='token'){
   if(!['demo','live'].includes(b.env)||typeof b.token!=='string'||!/^[-A-Za-z0-9._~+/=]{12,3500}$/.test(b.token))return send({error:'请使用有效的只读 Access Token。'},400);
   const list=await accounts(b.env,b.token);
   return session(send({accounts:list,env:b.env}),b.token,b.env);
  }
  const current=read(req,'tradebook'),i=current.indexOf('.'),mode=current.slice(0,i),token=current.slice(i+1);
  if(!['demo','live'].includes(mode)||!token)return send({error:'请重新授权。'},401);
  if(b.action==='accounts')return send({accounts:await accounts(mode,token),env:mode});
  if(b.action==='fills')return await fills(mode,token,b.account);
  return send({error:'未知操作。'},400);
 }catch(e){
  const msg={'401':'授权已过期或环境不匹配，请重新授权。','403':'此授权无权读取成交。','429':'请求过于频繁，请稍后再试。',accounts:'平台未返回可用账户。',orders:'部分成交缺少对应订单，已停止读取，以免混入其他账户。'};
  return send({error:msg[e.message]||'Tradovate 请求未完成，请核对账户权限或稍后再试。'},502);
 }
}
