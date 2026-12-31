import {accounts,check,exchange,LinkError,renew,snapshot} from '../../lib/tradovate.js';

const site='https://tradebook-journal-d5n.pages.dev',callback=site+'/api/broker';
const headers={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY'};
const send=(data,status=200)=>Response.json(data,{status,headers});
const bytes=s=>new TextEncoder().encode(s);
const encode=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const decode=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0));
const unpack=s=>JSON.parse(new TextDecoder().decode(decode(s)));
const validMode=m=>m==='demo'||m==='live';
function get(req,name){
  const prefix='__Host-'+name+'=';
  return (req.headers.get('Cookie')||'').split(/;\s*/).find(x=>x.startsWith(prefix))?.slice(prefix.length)||'';
}
function put(res,name,value,age){
  check(value.length<3900,'授权信息超出浏览器容量，无法保存连接。');
  res.headers.append('Set-Cookie','__Host-'+name+'='+value+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age='+Math.max(0,Math.floor(age)));
  return res;
}
const remove=(res,...keys)=>keys.reduce((r,k)=>put(r,k,'',0),res);
const expired='授权已过期或登录账号已切换，请重新连接。';
async function verifiedUser(req){
  const token=req.headers.get('Authorization')?.match(/^Bearer ([a-zA-Z0-9_.-]{50,5000})$/)?.[1];
  check(token,'请先登录 TradeBook。',401);
  let claim;
  try{claim=unpack(token.split('.')[1])}catch{}
  check(claim?.aud==='jp-journal-c7ab9'&&claim.iss==='https://securetoken.google.com/jp-journal-c7ab9'&&claim.exp*1000>Date.now(),expired,401);
  // Firebase Auth validates the ID token. Never authorize by the decoded payload alone.
  const r=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=AIzaSyC_1hZJTUXpG_TarigKDCKyXkLIE3TCLNQ',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:token}),
    redirect:'error',signal:AbortSignal.timeout(9000)
  });
  const user=(await r.json().catch(()=>null))?.users?.[0];
  check(r.ok&&user?.localId&&user.localId===claim.sub&&!user.disabled,'日志登录已失效，请刷新后重试。',401);
  return user.localId;
}
async function sessionKey(secret,uid){
  const material=await crypto.subtle.importKey('raw',bytes(secret),'HKDF',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:bytes(site),info:bytes('TradeBook/TV/3/'+uid)},
    material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function save(res,s,secret){
  const age=((s.refreshUntil||s.until)-Date.now())/1000;
  let value;
  if(secret){
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},await sessionKey(secret,s.uid),bytes(JSON.stringify(s)));
    value=encode(iv)+'.'+encode(data);
  }else{
    // Private application flow: one access session only. Do not retain the app secret or refresh token.
    check(!s.refresh&&s.kind!=='site');
    value=encode(bytes(JSON.stringify(s)));
  }
  return put(res,'tv3',value,age);
}
async function restore(req,secret,uid){
  const value=get(req,'tv3');
  if(!value)return null;
  try{
    let s;
    if(secret){
      const [iv,data]=value.split('.');
      const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(iv)},await sessionKey(secret,uid),decode(data));
      s=JSON.parse(new TextDecoder().decode(raw));
    }else s=unpack(value);
    if(!Number.isFinite(s.until)||s.uid!==uid||!validMode(s.mode)||!s.access||(!secret&&(s.refresh||s.kind==='site')))return null;
    return s;
  }catch{return null}
}
function flow(req){
  try{const f=unpack(get(req,'tvflow'));return f.expires>Date.now()&&validMode(f.mode)&&f.state&&f.uid?f:null}catch{return null}
}
function receive(req,url,originReady){
  const f=flow(req);
  const redirect=(result,success=false)=>{
    const destination=site+'/?connect=tradovate&result='+result+(f?.android===true?'&app=android':'');
    const response=new Response(null,{status:303,headers:{...headers,Location:destination}});
    return success?remove(response,'tvflow'):remove(response,'tvflow','tvcode');
  };
  if(!f||f.state!==url.searchParams.get('state')||f.managed!==originReady)return redirect('state');
  if(url.searchParams.has('error'))return redirect('cancelled');
  const code=url.searchParams.get('code');
  if(!code||code.length>1400)return redirect('state');
  const res=redirect(f.managed?'approved':'private',true);
  return put(res,'tvcode',encode(bytes(JSON.stringify({...f,code,expires:Date.now()+180000}))),180);
}
export async function onRequest({request:req,env}){
  const url=new URL(req.url);
  if(url.origin!==site)return send({error:'请使用正式连接地址。'},403);
  const client=env.TV_CLIENT_ID?.trim(),secret=env.TV_CLIENT_SECRET?.trim();
  const ready=!!(client&&secret);
  if(req.method==='GET'&&!url.search)return send({version:2,journal:3,oauth:ready,callback,
    app:env.RITHMIC_APP_NAME||'',appVersion:env.RITHMIC_APP_VERSION||''});
  if(req.method==='GET')return receive(req,url,ready);
  if(req.method!=='POST'||req.headers.get('Origin')!==site||
      req.headers.get('Content-Type')?.split(';')[0]!=='application/json'||Number(req.headers.get('Content-Length'))>12000)
    return send({error:'来源校验未通过。'},403);
  let s=null,rotated=false;
  try{
    const raw=await req.text();
    check(raw.length<12000,'请求过大。',400);
    const b=JSON.parse(raw), action=b.action;
    if(action==='exit')return remove(send({ok:true}),'tvflow','tvcode','tv3','tradebook','tbstate','tbcode');
    if(action==='status'&&!get(req,'tv3'))return send({connected:false,oauth:ready});
    const uid=await verifiedUser(req);
    if(action==='begin'){
      const id=ready?client:b.id;
      check(typeof id==='string'&&/^[-a-zA-Z0-9._:]{1,180}$/.test(id),'站点尚未配置 OAuth。请使用获批应用的 Client ID。',400);
      check(validMode(b.mode),'请选择交易环境。');
      const state=encode(crypto.getRandomValues(new Uint8Array(32)));
      const q=new URLSearchParams({response_type:'code',client_id:id,redirect_uri:callback,state});
      const r=remove(send({url:'https://trader.tradovate.com/oauth?'+q}),'tvcode','tbstate','tbcode','tradebook');
      return put(r,'tvflow',encode(bytes(JSON.stringify({uid,mode:b.mode,id,state,android:b.android===true,managed:ready,expires:Date.now()+600000}))),600);
    }
    if(action==='complete'||action==='token'){
      let next;
      if(action==='complete'){
        let f;
        try{f=unpack(get(req,'tvcode'))}catch{}
        check(f?.uid===uid&&validMode(f.mode)&&f.expires>Date.now()&&f.code&&f.managed===ready&&(!ready||f.id===client),expired,401);
        const sec=ready?secret:b.secret;
        check(typeof sec==='string'&&sec.length>0&&sec.length<=512,'请输入个人应用密钥。');
        const pair=await exchange({grant_type:'authorization_code',client_id:f.id,client_secret:sec,redirect_uri:callback,code:f.code});
        if(!ready){delete pair.refresh;delete pair.refreshUntil}
        next={uid,mode:f.mode,kind:ready?'site':'private',...pair};
      }else{
        check(validMode(b.mode)&&typeof b.token==='string'&&/^[-A-Za-z0-9._~+/=]{12,2600}$/.test(b.token),'请使用有效的只读访问令牌。');
        next={uid,mode:b.mode,kind:'personal',access:b.token,until:Date.now()+3600000};
      }
      const list=await accounts(next);
      return await save(remove(send({connected:true,mode:next.mode,accounts:list}),'tvcode','tvflow','tradebook'),next,secret);
    }
    s=await restore(req,secret,uid);
    if(!s&&action==='status')return send({connected:false,oauth:ready});
    check(s,expired,401);
    if(s.until<=Date.now()+180000&&s.kind==='site'&&s.refresh&&s.refreshUntil>Date.now()){
      const pair=await exchange({grant_type:'refresh_token',client_id:client,client_secret:secret,refresh_token:s.refresh});
      s={...s,refresh:undefined,refreshUntil:undefined,...pair};rotated=true;
    }
    check(s.until>Date.now(),expired,401);
    if(s.kind==='site'&&!s.refresh&&s.until<=Date.now()+900000){
      // Renew early. A temporary failure must not end a session that is still valid.
      try{s={...s,...await renew(s)};rotated=true}catch{}
    }
    let response;
    if(action==='status'&&s.account){
      response=send({connected:true,mode:s.mode,account:s.account,fee:s.fee});
    }else if(action==='accounts'||action==='status'){
      response=send({connected:true,accounts:await accounts(s),mode:s.mode});
    }else if(action==='bind'||action==='sync'){
      check(typeof b.account==='string'&&/^\d+$/.test(b.account),'请选择一个交易账户。');
      check(s.mode===b.mode,'交易环境已切换，请刷新。',409);
      if(action==='sync')check(b.account===s.account?.id,'账户已变更，请刷新。',409);
      const data=await snapshot(s,b.account);
      if(action==='bind'){
        check(Number.isFinite(b.fee)&&b.fee>=0&&b.fee<=1000,'每手费用无效。');
        s.account=data.account;s.fee=b.fee;rotated=true;
      }
      response=send({...data,fee:s.fee});
    }else return send({error:'未知请求。'},400);
    return rotated?await save(response,s,secret):response;
  }catch(e){
    const r=e instanceof LinkError?send({error:e.message},e.status):send({error:'暂时无法连接服务，请稍后重试。'},502);
    if(rotated)try{return await save(r,s,secret)}catch{}
    return r;
  }
}
