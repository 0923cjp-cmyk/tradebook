// Read-only NT Connect adapter. Only matched fills from the chosen account may leave it.
export class LinkError extends Error {
  constructor(message,status=422){super(message);this.status=status}
}
export function check(ok,msg='平台成交字段不完整，本次没有写入。',status){
  if(!ok)throw new LinkError(msg,status);
}
const validId=n=>Number.isSafeInteger(n)&&n>0;
const positive=n=>Number.isFinite(n)&&n>0;
function index(items){
  check(Array.isArray(items));
  const map=new Map();
  for(const row of items){
    check(validId(row.id));
    check(!map.has(row.id)||JSON.stringify(row)===JSON.stringify(map.get(row.id)),'平台返回了冲突的编号，已暂停同步。');
    map.set(row.id,row);
  }
  return map;
}

// The authorization code and refresh grants use the documented form-encoded endpoint (no /v1).
// https://docs.ninjatrader.com/api/oauth
export async function exchange(payload){
  const res=await fetch('https://live.tradovateapi.com/auth/oauthtoken',{
    method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'},
    body:new URLSearchParams(payload).toString(),redirect:'error',signal:AbortSignal.timeout(14000)
  });
  const result=await res.json().catch(()=>null);
  if(res.status===429)throw new LinkError('平台请求频率受限，请稍后再试。',429);
  check(res.ok&&!result?.error&&typeof result?.access_token==='string'&&result.access_token&&positive(+result.expires_in),
    payload.grant_type==='refresh_token'?'授权已失效，请重新连接 Tradovate。':'授权未通过，请核对应用权限和回调地址后重试。',401);
  const now=Date.now();
  const auth={access:result.access_token,until:now+1000*Number(result.expires_in)};
  if(typeof result.refresh_token==='string'&&result.refresh_token&&positive(+result.refresh_token_expires_in)){
    auth.refresh=result.refresh_token;
    auth.refreshUntil=now+1000*Number(result.refresh_token_expires_in);
  }
  return auth;
}
// The platform does not promise a refresh token. A still valid access token can be renewed instead.
export async function renew(s){
  const r=await read(s,'auth/renewaccesstoken');
  const until=Date.parse(r.expirationTime);
  check(typeof r.accessToken==='string'&&r.accessToken&&until>Date.now(),'授权已失效，请重新连接 Tradovate。',401);
  return {access:r.accessToken,until};
}
async function read(s,path){
  check(['demo','live'].includes(s.mode));
  const res=await fetch('https://'+s.mode+'.tradovateapi.com/v1/'+path,{
    headers:{Authorization:'Bearer '+s.access,Accept:'application/json'},
    redirect:'error',signal:AbortSignal.timeout(12000)
  });
  if(res.status===429)throw new LinkError('平台请求过于频繁，请稍后重试。',429);
  if([401,403].includes(res.status))throw new LinkError('请核对实盘或模拟环境及账户、持仓、成交读取权限，再重新授权。',401);
  const data=await res.json().catch(()=>null);
  check(res.ok&&data&&!data.errorText&&!data.error&&!data['p-ticket'],'平台暂时无法返回完整数据，请稍后重试。',502);
  return data;
}
export async function accounts(s){
  const a=index(await read(s,'account/list'));
  check(a.size,'这个交易环境下没有可用账户，请切换模拟或实盘后重新连接。');
  return Array.from(a.values(),v=>({id:String(v.id),name:String(v.name||v.id).slice(0,120)}));
}
// One sign-in can hold simulated / evaluation accounts and live accounts. Look in both places.
export async function discover(s){
  const found=[];let reason;
  for(const mode of ['demo','live']){
    try{found.push(...(await accounts({...s,mode})).map(a=>({...a,mode})))}
    catch(e){if(e.status===429)throw e;reason=reason||e}
  }
  if(!found.length)throw reason||new LinkError('没有找到可用账户。');
  return found;
}
// Each account stands alone, so a problem in one does not stop the others.
export async function snapshots(s,list){
  const out=[];
  for(const mode of ['demo','live']){
    const chosen=list.filter(a=>a.mode===mode);
    if(!chosen.length)continue;
    const env={...s,mode},data=await load(env);
    for(const a of chosen){
      try{out.push(await build(env,a.id,data))}
      catch(e){
        if(!(e instanceof LinkError)||e.status===429)throw e;
        out.push({account:{id:a.id,name:a.name},mode,error:e.message});
      }
    }
  }
  return out;
}
export async function snapshot(s,account){return build(s,account,await load(s))}
async function load(s){
  const allowed=await accounts(s);
  const [positions,fills,pairs]=await Promise.all(['position/list','fill/list','fillPair/list'].map(p=>read(s,p).then(index)));
  return {allowed,positions,fills,pairs};
}
async function build(s,account,{allowed,positions,fills,pairs}){
  const chosen=allowed.find(a=>a.id===account);
  check(chosen,'所选账户不在授权范围内，请重新选择。',403);
  const ids=new Set(),matched=[],voided=[],sizes=new Map();
  let pending=0;
  for(const p of positions.values())if(String(p.accountId)===account){
    check(Number.isSafeInteger(p.netPos));
    pending+=Math.abs(p.netPos);
  }
  for(const p of pairs.values()){
    const pos=positions.get(p.positionId);
    check(pos&&validId(pos.accountId),'持仓归属尚未确认，请稍后重试。');
    if(String(pos.accountId)!==account)continue;
    if(p.active===false){voided.push(String(p.id));continue}
    const buy=fills.get(p.buyFillId),sell=fills.get(p.sellFillId);
    check(buy&&sell,'有已配对成交尚未返回完整时间，本次未写入。');
    if(buy.active===false||sell.active===false){voided.push(String(p.id));continue}
    check(validId(p.qty)&&validId(pos.contractId)&&pos.contractId===buy.contractId&&pos.contractId===sell.contractId);
    check(buy.action==='Buy'&&sell.action==='Sell'&&buy.id!==sell.id);
    check(positive(p.buyPrice)&&positive(p.sellPrice)&&p.buyPrice===buy.price&&p.sellPrice===sell.price);
    for(const f of [buy,sell]){
      sizes.set(f.id,(sizes.get(f.id)||0)+p.qty);
      check(validId(f.qty)&&sizes.get(f.id)<=f.qty&&Number.isFinite(Date.parse(f.timestamp))&&/(Z|[+-]\d\d:\d\d)$/i.test(f.timestamp));
      if(f.accountId!=null)check(String(f.accountId)===account);
    }
    const delta=Date.parse(buy.timestamp)-Date.parse(sell.timestamp);
    const long=delta<0||(delta===0&&buy.id<sell.id);
    const [open,close]=long?[buy,sell]:[sell,buy];
    ids.add(pos.contractId);
    matched.push({pair:String(p.id),contractId:pos.contractId,qty:p.qty,side:long?'LONG':'SHORT',
      entry:open.price,exit:close.price,entryDate:open.timestamp,exitDate:close.timestamp,
      sourceIds:[String(open.id),String(close.id)]});
  }
  const contracts=new Map();
  check(ids.size<=1000,'涉及合约数量超过单次读取限制。');
  const all=[...ids];
  for(let i=0;i<all.length;i+=40){
    const batch=all.slice(i,i+40);
    const values=batch.length===1?[await read(s,'contract/item?id='+batch[0])]:await read(s,'contract/items?ids='+batch.join(','));
    for(const [id,c] of index(values))contracts.set(id,c.name);
  }
  const rows=matched.map(({contractId,...r})=>{
    const name=contracts.get(contractId);
    check(typeof name==='string'&&/^[A-Za-z0-9./_ -]{1,50}$/.test(name),'无法确认合约名称，已暂停。');
    return {...r,contract:name.toUpperCase()};
  });
  return {account:chosen,mode:s.mode,rows,voided,pending};
}
