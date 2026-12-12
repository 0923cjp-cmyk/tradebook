// R|Protocol, order plant. Only login, heartbeat, list accounts and read fills.
const host='wss://rprotocol.rithmic.com:443';
const encoder=new TextEncoder(),decoder=new TextDecoder();
function put(arr,v){
 if(!Number.isSafeInteger(v)||v<0)throw Error('协议数值不正确');
 while(v>=128){arr.push((v%128)|128);v=Math.floor(v/128)}
 arr.push(v);
}
export function pack(template,fields={}){
 if(![10,12,16,18,300,302,3512].includes(template))throw Error('仅支持读取成交');
 const out=[];
 for(const [k,v] of [[154467,template],...Object.entries(fields)]){
  if(typeof v==='string'){
   const bytes=encoder.encode(v);put(out,k*8+2);put(out,bytes.length);out.push(...bytes);
  }else{put(out,k*8);put(out,v)}
 }
 const buf=new Uint8Array(out.length+4);new DataView(buf.buffer).setUint32(0,out.length);buf.set(out,4);return buf;
}
export function parse(buf){
 const a=new Uint8Array(buf),dv=new DataView(a.buffer),result=new Map();
 if(a.length<4||dv.getUint32(0)!==a.length-4)throw Error('Rithmic 数据帧不完整');
 let pos=4;
 function num(){
  let n=0,s=1;
  for(let i=0;i<10&&pos<a.length;i++){
   const b=a[pos++];n+=s*(b&127);if(b<128)return n;s*=128;
  }
  throw Error('无法读取 Rithmic 数据');
 }
 while(pos<a.length){
  const tag=num(),field=Math.floor(tag/8),type=tag%8;
  let v;
  if(type===0)v=num();
  else if(type===1){v=dv.getFloat64(pos,true);pos+=8}
  else if(type===2){const n=num();if(n>a.length-pos)throw Error('响应长度错误');v=decoder.decode(a.subarray(pos,pos+n));pos+=n}
  else if(type===5){v=dv.getFloat32(pos,true);pos+=4}
  else throw Error('未知的 Rithmic 响应格式');
  if(!result.has(field))result.set(field,[]);
  result.get(field).push(v);
 }
 const read=(field,otherwise)=>result.get(field)?.[0]??otherwise;
 read.list=field=>result.get(field)||[];
 return read;
}
export class ReadSession {
 async open(){
  const ws=this.ws=new WebSocket(host);ws.binaryType='arraybuffer';
  await new Promise((ok,no)=>{
   const t=setTimeout(()=>{ws.close();no(Error('Rithmic 网关连接超时。'))},12000);
   ws.onopen=()=>{clearTimeout(t);ok()};
   ws.onmessage=e=>{try{this.receive(parse(e.data))}catch(err){this.fail(err);ws.close()}};
   ws.onerror=()=>{clearTimeout(t);const err=Error('无法建立到 Rithmic 的安全连接。请检查网络和网关可用性。');no(err);this.fail(err)};
   ws.onclose=()=>{clearTimeout(t);clearInterval(this.heartbeat);const err=Error('Rithmic 已断开，请重新登录。');no(err);this.fail(err)};
  });
 }
 fail(err){if(this.pending){clearTimeout(this.pending.timer);this.pending.reject(err);this.pending=null}}
 receive(m){
  const t=m(154467),p=this.pending;
  if(t===77||t===75){this.fail(Error(t===77?'会话被平台终止，请检查其他设备登录。':'Rithmic 拒绝了该读取请求。'));this.close();return}
  if(!p||t!==p.code+1)return;
  const status=m(132766);
  if(status!==undefined&&status!=='0'){
   if(status==='7'&&p.code===3512)p.rows=[];
   else{this.fail(Error('Rithmic 返回代码 '+String(status).slice(0,12)+'，请核对'+(p.code===10?'系统、账户及应用授权。':'账户和成交读取权限。')));return}
  }
  if(status===undefined||![302,3512].includes(p.code)||m(154008))p.rows.push(m);
  if(status!==undefined){
   this.pending=null;clearTimeout(p.timer);p.resolve(p.rows);
  }
 }
 request(code,fields={}){
  if(this.pending||this.ws?.readyState!==1)throw Error('Rithmic 连接不可用，请重新登录。');
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{this.fail(Error('Rithmic 等待响应超时。'));this.close()},20000);
   this.pending={code,timer,resolve,reject,rows:[]};
   this.ws.send(pack(code,{132760:crypto.randomUUID(),...fields}));
  });
 }
 async systems(){try{await this.open();return (await this.request(16))[0].list(153628)}finally{this.close()}}
 async login(user,password,system,app,version){
  await this.open();
  const [hello]=await this.request(10,{153634:'3.9',131003:user,130004:password,130002:app,131803:version,153628:system,153621:2});
  const beat=()=>{if(this.ws.readyState===1)this.ws.send(pack(18))};beat();
  this.heartbeat=setInterval(beat,Math.max(1000,Math.min(15000,(hello(153633)||20)*500)));
  const [info]=await this.request(300);
  this.org={154013:info(154013,''),154014:info(154014,'')};
  const list=await this.request(302,{...this.org,154036:info(154036,3)});
  this.ids=new Set(list.map(m=>m(154008)).filter(Boolean));
  return [...this.ids].map(id=>({id,name:list.find(m=>m(154008)===id)(154002)||id}));
 }
 async fills(id){
  if(!this.ids.has(id))throw Error('账户不匹配');
  const now=Math.floor(Date.now()/1000);
  const data=await this.request(3512,{...this.org,154008:id,120001:'ssboe',153002:now-86400,153003:now});
  return data.map(m=>{
   if(m(154008)!==id||!m(110311))throw Error('缺少对应账户或成交标识');
   const side=String(m(112003)).toUpperCase();
   return {id:m(110300)+'/'+m(110311),contract:m(110100),qty:m(110308),price:m(110307),
    side:['BUY','B'].includes(side)?'Buy':['SELL','S'].includes(side)?'Sell':'',
    time:new Date((m(150400)||m(150100))*1000+Math.floor((m(150400)?m(150401,0):m(150101,0))/1000)).toISOString()};
  });
 }
 close(){
  clearInterval(this.heartbeat);this.fail(Error('连接已关闭'));
  if(this.ws?.readyState===1){try{this.ws.send(pack(12))}catch{}}
  this.ws?.close();
 }
}
