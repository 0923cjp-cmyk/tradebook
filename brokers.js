/* Offline statement reader. Separate completed trades, executions and order summaries.
   No broker credentials or statements are sent to a parsing service. */
(function(root){
 'use strict';
 const clean=v=>String(v??'').trim(), key=v=>clean(v).toLowerCase().replace(/\((?:c[ds]t|e[ds]t|utc|gmt)\)$/i,'').replace(/[\s/.#:_()&-]/g,'');
 const check=(condition,msg)=>{if(!condition)throw Error(msg)};
 const number=v=>{
   let s=clean(v).replace(/[$€£\s\u00a0]/g,'').replace(/^\((.*)\)$/,'-$1');
   if(!s)return NaN;
   if(/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s))s=s.replaceAll(',','');
   else if(s.includes(',')&&!s.includes('.'))s=s.replace(',','.');
   return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s)?Number(s):NaN;
 };
 function csv(text,sep){
   const rows=[];let row=[],s='',quoted=false;
   function field(){row.push(s.trim());s=''}
   function line(){field();if(row.some(Boolean))rows.push(row);row=[]}
   for(let i=0;i<text.length;i++){
     const c=text[i];
     if(quoted){
       if(c==='"' && text[i+1]==='"'){s+=c;i++}
       else if(c==='"')quoted=false;
       else s+=c;
     }else if(c==='"'&&!s.trim())quoted=true;
     else if(c===sep)field();
     else if(c==='\r'||c==='\n'){line();if(c==='\r'&&text[i+1]==='\n')i++}
     else s+=c;
   }
   check(!quoted,'CSV 引号未闭合');
   line();return rows;
 }
 function decode(data){
   if(data[0]===255&&data[1]===254)return new TextDecoder('utf-16le').decode(data);
   if(data[0]===254&&data[1]===255)return new TextDecoder('utf-16be').decode(data);
   try{return new TextDecoder('utf-8',{fatal:true}).decode(data)}
   catch{return new TextDecoder('gb18030').decode(data)}
 }
 const alias={
   symbol:'contract|symbol|instrument|instrumentname|ticker|security|合约|合约名称|品种|商品|合約|代码|交易品种|инструмент',
   account:'account|accountid|accountnumber|acct|accountname|accountno|账户|账号|帳戶|счет',
   side:'entrybuysell|buysell|bs|side|direction|action|positiontype|tradeaction|方向|买卖|買賣|交易方向|направление',
   qty:'fillsize|fillqty|fillquantity|fillvolume|execqty|quantity|qty|volume|size|成交数量|成交量|数量|手数|數量|объем',
   price:'fillprice|executionprice|execprice|price|成交价格|成交价|价格|成交價|цена',
   time:'filltimestamp|filldatetime|filltime|executiontime|executedat|datetime|timestamp|time|成交时间|时间|時間|время',
   date:'filldate|executiondate|tradedate|date|成交日期|日期',
   filled:'qtyfilled|filledqty|filledquantity|filledsize|totalfilled|filledvolume|cumqty|filled|已成交数量|已成交量|已成交',
   avg:'avgfillprice|averagefillprice|avgprice|averageprice|avgfill|成交均价|平均成交价',
   status:'orderstatus|status|state|订单状态|状态',
   order:'ordernumber|orderid|orderno|订单编号|委托编号',
   exec:'fillid|executionid|execid|extid|exchangefillid|fillnumber|成交编号|成交id',
   last:'lastfilltime|filltime|updatetime|lastupdatetime|timestamp|datetime|time|更新时间|成交时间',
   entry:'entryprice|openprice|entry|开仓价格|开仓价|入场价格|入场价|開倉價|ценаоткрытия',
   exit:'exitprice|closeprice|exit|平仓价格|平仓价|出场价|平倉價|ценазакрытия',
   start:'entrydatetime|entrytime|opentime|opendatetime|entrytimestamp|entrydate|开仓时间|入场时间|開倉時間|времяоткрытия',
   end:'exitdatetime|exittime|closetime|closedatetime|exittimestamp|exitdate|平仓时间|出场时间|平倉時間|времязакрытия',
   opened:'openvolume|entryqty|openqty|entrysize|openquantity|开仓数量|开仓量|開倉量|объемоткрытия',
   closed:'closevolume|exitqty|closeqty|exitsize|closequantity|平仓数量|平仓量|平倉量|объемзакрытия',
   totalFee:'commissionfees|commissionsfees|totalcommissionfees|totalfees|feescommissions|commissionandfees|手续费合计',
   commission:'commission|commissions|comm|佣金|комиссия',
   fee:'fee|fees|手续费|手續費',
   rate:'commissionfillrate|commissionrate|feepercontract',
   note:'comment|comments|note|notes|备注|注释|комментарий'
 };
 const list=k=>(alias[k]||k).split('|');
 function identify(header){
   const keys=header.map(key), has=k=>list(k).some(v=>keys.includes(v));
   if(has('netliq')||has('netliquidation'))return 'balance';
   if(!has('symbol'))return '';
   if(['buyprice','sellprice','boughttimestamp','soldtimestamp'].every(has))return 'performance';
   if(has('entry')&&has('start')&&(has('exit')||has('opened')))return 'journal';
   if((has('filled')||has('avg')) && (has('side')||has('status')))return 'orders';
   if(has('side')&&has('price')&&has('qty')&&has('time')){
     if(['remaining','remainingqty','triggerprice','limitprice','orderstate'].some(has))return '';
     return 'fills';
   }
   return '';
 }
 const zones=new Map();
 function zoneWall(instant,zone){
   if(!zones.has(zone))zones.set(zone,new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}));
   const n=zones.get(zone).format(instant).match(/\d+/g).map(Number);
   return Date.UTC(n[2],n[1]-1,n[0],n[3],n[4],n[5])+((instant%1000)+1000)%1000;
 }
 function stamp(raw,date,options){
   const {zone='America/Chicago',dateOrder='mdy',epoch1904}=options;
   let s=clean(raw),wall,offset;
   if(typeof raw==='number' && raw<1 && typeof date==='number')raw+=Math.floor(date);
   if(typeof raw==='number'&&raw>1&&raw<100000){
     wall=Math.round((raw-25569+(epoch1904?1462:0))*86400000);
   }else{
     if(/^\d{1,2}:/.test(s)&&date){
       const prefix=typeof date==='number'?new Date((date-25569+(epoch1904?1462:0))*86400000).toISOString().slice(0,10):clean(date);
       s=prefix+' '+s;
     }
     const m=s.match(/^(\d{1,4})([-./])(\d{1,2})[-./](\d{1,4})(?:[T ,]+(\d{1,2}):(\d\d)(?::(\d\d)(?:[.,](\d+))?)?\s*(am|pm)?)?\s*(Z|UTC|GMT|[+-]\d\d:?\d\d|[EC][SD]T)?$/i);
     check(m,'时间无法识别 · '+s.slice(0,46));
     let year=+m[1],month=+m[3],day=+m[4],hour=+(m[5]||0),min=+(m[6]||0),sec=+(m[7]||0);
     if(m[1].length<4){
       const dmy=m[2]==='.'||dateOrder==='dmy';
       year=+m[4];if(year<100)year+=2000;
       day=+(dmy?m[1]:m[3]);month=+(dmy?m[3]:m[1]);
     }
     if(m[9]){
       check(hour>=1&&hour<=12,'十二小时制时间错误');
       hour=hour%12+(/pm/i.test(m[9])?12:0);
     }
     wall=Date.UTC(year,month-1,day,hour,min,sec,+((m[8]||'')+'000').slice(0,3));
     check(new Date(wall).getUTCDate()===day&&year>=1970&&month>=1&&month<=12&&hour<=23&&min<=59&&sec<=59,'日期无效，检查月日顺序');
     if(m[10]){
       const z=m[10].toUpperCase().replace(':','');
       offset=({UTC:0,GMT:0,Z:0,CST:-360,CDT:-300,EST:-300,EDT:-240})[z]??((z[0]==='-'?-1:1)*(Number(z.slice(1,3))*60+Number(z.slice(3))));
       check(Math.abs(offset)<=840,'时区偏移错误');
     }
   }
   if(offset!=null)return wall-offset*60000;
   if(zone==='UTC')return wall;
   const search=new Set();
   for(const near of [wall-43200000,wall+43200000])search.add(wall+near-zoneWall(near,zone));
   const valid=Array.from(search).filter(t=>zoneWall(t,zone)===wall);
   check(valid.length===1,'夏令时切换时刻不明确，请使用含 UTC 偏移的成交时间');
   return valid[0];
 }
 const sideOf=v=>/^(b|buy|long|bot|买|买入|多|做多|買入|покупка|1)$/i.test(clean(v))?'LONG':
   /^(s|sell|short|sld|卖|卖出|空|做空|賣出|продажа|-1)$/i.test(clean(v))?'SHORT':'';
 function contractOf(raw,specs,generic){
   const contract=clean(raw).toUpperCase().replace(/^\/|^@/,'').replace(/^(CME|COMEX|CBOT|NYMEX|CME_MINI):/,'').replace(/\s*(?:@|\.|:|\s)(?:CME|COMEX|CBOT|NYMEX|GLOBEX)$/,'').replace(/\s+/g,'');
   let symbol=contract;
   const m=contract.match(/^([A-Z0-9]+?)(?:[FGHJKMNQUVXZ]\d{1,4}|-?\d{2}[-/]\d{2,4}|(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\d{1,4})$/);
   if(m&&specs[m[1]]?.asset==='futures')symbol=m[1];
   check(/^[A-Z0-9./^_-]{1,40}$/.test(contract) && (specs[symbol]?.asset==='futures'||(generic&&!m)), '无法确认合约乘数 · '+contract);
   return {symbol,contract};
 }
 function platform(mode,header,name){
   const k=header.map(key);
   if(mode==='performance'||/tradovate/i.test(name)||k.includes('boughtTimestamp'.toLowerCase())||k.includes('remainingqty')||k.includes('bs')||k.includes('priceformat'))return 'Tradovate';
   if(/rithmic|rtrader/i.test(name)||k.some(n=>['entrybuysell','lastfilltime','ordernumber','buysell','qtyfilled','fillsize'].includes(n)))return 'Rithmic';
   if(/atas/i.test(name)||k.some(n=>['instrument','extid','openvolume','pricepnl','合约','开仓量'].includes(n)))return 'ATAS';
   return mode==='journal'?'TradeBook':'成交报表';
 }
 function parseSheet(table,options,specs,name=''){
   const start=table.slice(0,80).findIndex(row=>identify(row));
   check(start!==-1,'未找到成交表头，请选择交易明细或成交报表');
   const header=table[start], mode=identify(header), keys=header.map(key);
   let source=platform(mode,header,name);
   const res={source,mode,rows:[],skipped:0,pending:0,duplicate:0,missing:0,warnings:[],accounts:[],fills:0};
   if(mode==='balance'){res.skipped=table.length-start-1;res.warnings.push('账户汇总没有成交明细');return res}
   const accounts=new Set(), fills=[], byId=new Map(), warn=msg=>{if(!res.warnings.includes(msg))res.warnings.push(msg)};
   const fallback=Number(options.fee||0);
   check(Number.isFinite(fallback)&&fallback>=0,'请检查单边手续费');
   if(mode==='orders')warn('订单汇总按实际成交量、均价和成交时间配对。分批成交请优先使用逐笔明细。');
   const zoneHint=header.map(v=>clean(v).match(/(?:time|timestamp)\s*\(([EC][DS]T|UTC|GMT)\)/i)?.[1]?.toUpperCase()).find(Boolean);
   if(zoneHint){
     const zone=zoneHint.startsWith('C')?'America/Chicago':zoneHint.startsWith('E')?'America/New_York':'UTC';
     if(!options.overrideZone){
       options={...options,zone};
       res.zone=zone;
     }
     warn('表头标注 '+zoneHint+'，按 '+options.zone+' 换算。');
   }
   const date=(value,day)=>stamp(value,day,options);
   const add=(a,b,qty,fee,ids,extras={})=>{
     check(a.time<=b.time && a.price>0 && b.price>0 && [a.price,b.price,qty,fee].every(Number.isFinite) && qty>0 && a.side && b.side!==a.side,'方向、价格或开平时间有误');
     res.rows.push({symbol:a.symbol,contract:a.contract,account:a.account,asset:'futures',side:a.side,qty,entry:a.price,exit:b.price,
       entryDate:new Date(a.time).toISOString(),exitDate:new Date(b.time).toISOString(),fee:+fee.toFixed(10),
       strategy:'',mood:3,stop:null,tp:null,notes:a.note||'',images:[],source,...extras,sourceIds:ids});
   };
   for(let i=start+1;i<table.length;i++)try{
     const cells=table[i];
     if(!cells.some(x=>clean(x))||identify(cells)===mode)continue;
     if(/^(total|grand total|合计|总计|итого)$/i.test(clean(cells.find(v=>clean(v))))){res.skipped++;continue}
     check(cells.length===keys.length||options.excel,'列数与表头不一致');
     const fields=Object.create(null);
     keys.forEach((k,j)=>{if(clean(cells[j])!=='')fields[k]=cells[j]});
     const val=(...args)=>{for(const k of args)for(const field of list(k))if(fields[field]!=null)return fields[field];return ''};
     const num=(...args)=>number(val(...args)),str=(...args)=>clean(val(...args));
     const status=str('status'), filled=num('filled');
     if(/reject|denied|拒绝|拒单|未成交|未成交订单|unfilled|^(working|pending|inactive|submitted|new|挂单中)$/i.test(status) ||
        (mode==='orders' && source==='Rithmic' && keys.includes('status') && !/filled|已成交|部分成交/i.test(status)) ||
        (mode==='orders'&&(!str('filled')||filled===0)&&!/^filled$|^complete$|^已成交$/i.test(status))||
        (mode!=='orders'&&/cancel|expire|pending|working|撤单/i.test(status))){res.skipped++;continue}
     const generic=mode==='journal'&&keys.includes('entry')&&keys.includes('entrydate');
     const info=contractOf(str('symbol'),specs,generic);
     const asset=generic?(str('asset')||specs[info.symbol]?.asset||'stock'):'futures';
     check(['stock','forex','crypto','futures'].includes(asset)&&(asset!=='futures'||specs[info.symbol]?.asset==='futures'),'未知品种');
     const account=str('account'),base={...info,account,note:str('note')};accounts.add(account);
     const dir=sideOf(val('side'));
     const q=mode==='orders'?filled:mode==='journal'?num('opened','qty'):num('qty');
     const qty=mode==='journal'?Math.abs(q):q;
     check(qty>0&&Number.isFinite(qty)&&(asset!=='futures'||Number.isSafeInteger(qty)),'缺少有效成交数量，不使用挂单量');
     const paired=mode==='journal'||mode==='performance';
     let fee=0;
     if(str('totalFee'))fee=Math.abs(num('totalFee'));
     else if(str('commission')||str('fee')||str('rate')){
       fee=(str('commission')?Math.abs(num('commission')):str('rate')?Math.abs(num('rate'))*qty*(paired?2:1):0)+(str('fee')?Math.abs(num('fee')):0);
     }else{fee=fallback*qty*(paired?2:1);res.missing++}
     check(Number.isFinite(fee),'手续费格式错误');
     if(mode==='performance'){
       const buy=date(val('boughttimestamp')),sell=date(val('soldtimestamp'));
       const buyId=str('buyfillid'),sellId=str('sellfillid');
       check(buy!==sell||dir,'买卖时间相同，无法确定先后，请导入逐笔成交');
       const long=buy===sell?dir==='LONG':buy<sell;
       const a={...base,side:'LONG',time:buy,price:num('buyprice')}, b={...base,side:'SHORT',time:sell,price:num('sellprice')};
       add(long?a:b,long?b:a,qty,fee,long?[buyId,sellId]:[sellId,buyId]);
     }else if(mode==='journal'){
       if(!str('exit')&&!generic){res.pending+=qty;continue}
       check(!str('closed')||Math.abs(num('closed'))===qty,'开平数量不一致，请使用逐笔成交');
       const entry=num('entry'),exit=num('exit')||0;
       let side=dir;
       if(!side&&q<0)side='SHORT';
       if(!side){
         let diff=num('pricepnl','profitticks','pnlticks','profitpoints','价格盈亏','盈利跳数');
         const money=num('pnl','profitloss','盈亏'),gross=Math.abs(exit-entry)*qty*specs[info.symbol]?.contractSize;
         if(!Number.isFinite(diff)&&Number.isFinite(money)&&Math.abs(Math.abs(money)-gross)<0.005)diff=money;
         if(Number.isFinite(diff)&&diff!==0&&exit!==entry){
           side=diff*(exit-entry)>0?'LONG':'SHORT';
           if(Number.isFinite(money)&&Math.sign(money)!==Math.sign(diff)&&Math.abs(money)>fee)
             throw Error('方向与报表盈亏不一致，请用 Executions 明细');
           warn('部分方向由价差与盈亏符号推算，请核对多空。');
         }
       }
       check(side,'缺少多空方向，请导入含 Direction 的 Executions 明细');
       const t0=date(val('start'),val('entrydate','opendate','date'));
       const t1=generic&&!exit?t0:date(val('end'),val('exitdate','closedate','date'));
       check(!str('exitbuysell')||sideOf(val('exitbuysell'))===(side==='LONG'?'SHORT':'LONG'),'出场方向与入场冲突');
       check(exit>0||generic&&(!str('exit')||num('exit')===0),'平仓价格无效');
       add({...base,time:t0,side,price:entry},{time:t1,price:exit||entry},qty,fee,[str('entryordernumber','entryorderid','id'),str('exitordernumber','exitorderid')],
         {asset,exit,stop:num('stop','stoploss')||null,tp:num('tp','takeprofit')||null,strategy:str('strategy'),mood:num('mood')||3});
     }else{
       const price=mode==='orders'?num('avg'):num('price');
       check(dir&&Number.isFinite(price)&&price>0,'缺少买卖方向或实际成交价，不使用限价');
       const time=date(val(mode==='orders'?'last':'time'),val('date'));
       const id=str(mode==='orders'?'order':'exec');
       if(typeof val(mode==='orders'?'order':'exec')==='number')check(Number.isSafeInteger(Number(id)),'成交编号超出 Excel 精度，请使用 CSV');
       const item={...base,price,time,qty,side:dir,fee,id,index:i};
       if(id){
         const k=JSON.stringify([account,info.contract,id]), signature=JSON.stringify([qty,price,dir,time,fee]);
         if(byId.has(k)){check(byId.get(k)===signature,'成交编号重复但数量、时间或价格不同，请改用逐笔成交');res.duplicate++;continue}
         byId.set(k,signature);
       }
       fills.push(item);
     }
   }catch(e){throw Error('第 '+(i+1)+' 行 · '+e.message)}
   res.accounts=Array.from(accounts);
   check(!(accounts.size>1&&accounts.has('')),'有交易缺少账户，无法安全分组');
   res.fills=fills.length;
   const books=new Map();
   fills.sort((a,b)=>a.time-b.time||a.index-b.index);
   for(const f of fills){
     const k=JSON.stringify([f.account,f.contract]);
     if(!books.has(k))books.set(k,[]);
     const book=books.get(k);
     let left=f.qty;
     while(left>0&&book.length&&book[0].f.side!==f.side){
       const lot=book[0], open=lot.f, n=Math.min(left,lot.left);
       if(f.time===open.time)warn('同一毫秒的成交按原始行序配对，请核对买卖顺序。');
       add(open,f,n,n*(open.fee/open.qty+f.fee/f.qty),[open.id,f.id]);
       left-=n;lot.left-=n;
       if(!lot.left)book.shift();
     }
     if(left>0)book.push({f,left});
   }
   for(const book of books.values())for(const lot of book)res.pending+=lot.left;
   if(res.pending)warn('有 '+res.pending+' 手未配对，不生成平仓记录。请尽量覆盖完整持仓周期。');
   if(res.missing)warn(res.missing+' 行未提供手续费，按单边每手 $'+fallback+' 计算。');
   if(accounts.has(''))warn('表内没有账户编号，请确认只包含一个账户。');
   if(!accounts.size&&res.skipped)warn('未找到有效成交，已跳过未成交订单。');
   return res;
 }
 let lazy;
 async function excel(data){
   if(!root.XLSX){
     if(!lazy)lazy=new Promise((resolve,reject)=>{
       const s=document.createElement('script');s.src='vendor/xlsx.full.min.js';
       s.onload=resolve;s.onerror=()=>{lazy=null;reject(Error('Excel 组件加载失败，请重试'))};
       document.head.append(s);
     });
     await lazy;
   }
   const wb=XLSX.read(data,{type:'array',cellFormula:false,cellHTML:false,cellStyles:false,bookVBA:false});
   const choices=[];
   for(const name of wb.SheetNames){
     const table=XLSX.utils.sheet_to_json(wb.Sheets[name],{header:1,raw:true,blankrows:false,defval:''});
     const mode=table.slice(0,80).map(identify).find(Boolean);
     if(mode)choices.push({name,table,mode});
   }
   check(choices.length,'Excel 中没有可识别的交易或成交明细表');
   choices.sort((a,b)=>['fills','journal','performance','orders','balance'].indexOf(a.mode)-['fills','journal','performance','orders','balance'].indexOf(b.mode));
   return {choices,epoch1904:!!wb.Workbook?.WBProps?.date1904};
 }
 async function parse(file,options,specs){
   const data=new Uint8Array(await file.arrayBuffer()),name=file.name||'';
   check(data.length>0,'文件为空');
   let result;
   if(/\.xls[xmb]?$/i.test(name)){
     const {choices,epoch1904}=await excel(data);
     const chosen=choices.find(c=>c.name===options.sheet)||choices[0];
     result=parseSheet(chosen.table,{...options,excel:true,epoch1904},specs,name+' '+chosen.name);
     result.sheets=choices.map(c=>c.name);result.sheet=chosen.name;
   }else if(/\.zip$/i.test(name)){
     result={backup:await TBVault.restore(data)};
   }else{
     const text=decode(data).trim();
     if(/^[\[{]/.test(text)){
       const doc=JSON.parse(text);
       if(doc?.body||doc?.sha256)result={backup:await TBVault.restore(doc,false)};
       else if(Array.isArray(doc)&&doc[0]?.id&&doc[0]?.entryDate){
         TBVault.verify(doc,[]);
         result={backup:{trades:doc,screenshots:TBVault.count(doc),legacy:true}};
       }else{
         const rows=Array.isArray(doc)?doc:doc.trades?.length?doc.trades:doc.orders?.length?doc.orders:doc.accountInfo;
         check(Array.isArray(rows)&&rows.length,'没有可用交易记录');
         const header=[...new Set(rows.flatMap(x=>Object.keys(x)))];
         if(rows.some(t=>t.images?.length)&&!rows.every(t=>t.id&&t.symbol&&t.entryDate&&t.side))throw Error('含截图的日志缺少必要字段，已中止以保护原图');
         if(doc.trades?.length&&rows.every(t=>t.id&&t.symbol&&t.entryDate&&t.side)){
           const incoming=rows.map(t=>{
             const info=contractOf(t.contract||t.symbol,specs,t.asset!=='futures');
             return t.symbol===info.symbol?t:{...t,...info};
           });
           TBVault.verify(incoming,[]);
           result={source:'TradeBook',rows:incoming,mode:'journal',skipped:0,pending:0,duplicate:0,warnings:[],accounts:[]};
         }else{
           result=parseSheet([header,...rows.map(r=>header.map(k=>r[k]??''))],options,specs,name);
         }
       }
     }else{
       let table;
       for(const sep of [',','\t',';','|']){
         const head=text.split(/\r\n|\r|\n/,80);
         if(!head.some(line=>identify(line.split(sep).map(s=>s.replaceAll('"','')))))continue;
         const trial=csv(text,sep);
         if(trial.slice(0,80).some(identify)){table=trial;break}
       }
       check(table,'请检查文件表头，选择包含实际成交的明细报表');
       result=parseSheet(table,options,specs,name);
     }
   }
   if(!result.backup){
     const occurrences=new Map();
     for(const row of result.rows){
       if(row.id)continue;
       // Stable exchange IDs detect corrections even if the import timezone or quantities change.
       const signature=JSON.stringify([row.source,row.account,row.contract,row.sourceIds,
         ...(row.sourceIds?.length===2&&row.sourceIds.every(Boolean)?[]:[row.side,row.entryDate,row.exitDate,row.entry,row.exit,row.qty])]);
       const n=(occurrences.get(signature)||0)+1;
       occurrences.set(signature,n);
       row.id='file-'+await TBVault.sha(signature+'#'+n);
     }
     TBVault.verify(result.rows,[]);
   }
   return result;
 }
 function merge(existing,report){
   const seen=new Map(existing.map(r=>[r.id,r]));
   const fp=r=>JSON.stringify([r.symbol,r.side,Date.parse(r.entryDate),Date.parse(r.exitDate),+r.qty,+r.entry,+r.exit]);
   const old=new Map();
   for(const t of existing){
     const k=fp(t);
     if(!old.has(k))old.set(k,[]);
     old.get(k).push(t);
   }
   const fresh=[];let duplicates=report.duplicate;
   for(const row of report.rows){
     const j=seen.get(row.id);
     if(j){
       check(fp(row)===fp(j)&&Number(row.fee||0)===Number(j.fee||0),'同编号记录与现有交易或手续费冲突，请核对');
       duplicates++;continue;
     }
     const matches=old.get(fp(row))||[];
     const collision=matches.some(prev=>(!prev.account||!row.account||row.account===prev.account)&&(!prev.contract||!row.contract||prev.contract===row.contract));
     if(collision){duplicates++;continue}
     fresh.push(row);
   }
   return {fresh,duplicates};
 }
 root.TBBrokers={parse,parseSheet,merge,stamp,csv};
})(globalThis);
