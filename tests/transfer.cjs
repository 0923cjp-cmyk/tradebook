// Node 22+ · node tests/transfer.cjs · synthetic statements only, no credentials.
const assert=require('node:assert/strict'), test=require('node:test'), {randomBytes}=require('node:crypto');
globalThis.fflate=require('../vendor/fflate.min.js');
globalThis.XLSX=require('../vendor/xlsx.full.min.js');
require('../vault.js');require('../brokers.js');
const specs={NQ:{asset:'futures',contractSize:20},MNQ:{asset:'futures',contractSize:2},ES:{asset:'futures',contractSize:50}};
const parse=(input,name='test.csv',options={})=>TBBrokers.parse(new File([input],name),{zone:'UTC',...options},specs);
const report=`Account,Symbol,Buy/Sell,Fill Size,Fill Price,Fill Time,Fill ID,Commission
A,MNQZ6,Buy,3,21000,2026-12-11 11:00:00,11,3
B,MNQZ6,Sell,2,21001,2026-12-11 11:00:01,12,2
A,MNQH7,Sell,1,21001,2026-12-11 11:00:02,13,1
A,MNQZ6,Sell,1,21002,2026-12-11 11:00:03,14,1
A,MNQZ6,Sell,4,21003,2026-12-11 11:00:04,15,4
A,MNQZ6,Buy,2,21000,2026-12-11 11:00:05,16,2
A,MNQZ6,Buy,2,21000,2026-12-11 11:00:05,16,2`;
test('Rithmic Fill History isolates accounts and expiries, allocates fees through reductions and reversals',async()=>{
 const r=await parse(report);
 assert.equal(r.source,'Rithmic');assert.equal(r.pending,3);assert.equal(r.duplicate,1);
 assert.deepEqual(r.rows.map(t=>[t.qty,t.side,t.fee,t.entry,t.exit]),[[1,'LONG',2,21000,21002],[2,'LONG',4,21000,21003],[2,'SHORT',4,21003,21000]]);
 assert.equal(TBBrokers.merge(r.rows,await parse(report)).fresh.length,0);
 await assert.rejects(parse(report.replace('21000,2026-12-11 11:00:05','21001,2026-12-11 11:00:05')),/重复/);
});
test('Rithmic Order History uses filled quantity, per-side fees, central time and no rejected fills',async()=>{
 const r=await parse(`Account,Symbol,Buy/Sell,Status,Qty Filled,Qty,Avg Fill Price,Order Number,Last Fill Time (CDT),Commission Fill Rate
A,NQU6,Buy,"Partially Filled, Balance Cancelled",2,5,22100,10,06/12/26 09:15:00.120,1.25
A,NQU6,Sell,Rejected,0,1,,11,06/12/26 09:16:00,1.25
A,NQU6,Sell,Filled,2,2,22101,12,06/12/26 09:17:01,1.25`);
 assert.equal(r.rows[0].entryDate,'2026-06-12T14:15:00.120Z');assert.equal(r.skipped,1);assert.equal(r.rows[0].qty,2);assert.equal(r.rows[0].fee,5);
});
test('Rithmic Performance parses total fees without charging twice',async()=>{
 const r=await parse(`Performance report
Symbol,Entry Buy/Sell,Exit Buy/Sell,Entry Price,Exit Price,Fill Size,Entry Time,Exit Time,Entry Order Number,Exit Order Number,Commission & Fees
NQZ6,Sell,Buy,20001,20000,3,12/10/2026 9:02 AM,12/10/2026 10:22 AM,14,15,($7.50)`);
 assert.equal(r.rows[0].side,'SHORT');assert.equal(r.rows[0].fee,7.5);
});
test('Tradovate performance resolves sell-first, buy-first and fees',async()=>{
 const r=await parse(`symbol,_priceFormat,_priceFormatType,_tickSize,buyFillId,sellFillId,qty,buyPrice,sellPrice,pnl,boughtTimestamp,soldTimestamp,duration
MNQZ6,2,0,0.25,42,41,1,"20,000.00",20005,$10,12/10/26 9:05:00,12/10/26 9:01:00,4m
MNQZ6,2,0,0.25,43,44,2,20005,20000,$(20),12/10/26 9:06:00,12/10/26 9:07:00,1m`,'perf.csv',{zone:'America/New_York',fee:1.1});
 assert.equal(r.source,'Tradovate');assert.equal(r.rows[0].entryDate,'2026-12-10T14:01:00.000Z');
 assert.deepEqual(r.rows.map(t=>[t.entry,t.exit,t.side,t.fee]),[[20005,20000,'SHORT',2.2],[20005,20000,'LONG',4.4]]);
});
test('Tradovate Orders and Fills, rejected, empty and missing-quantity orders',async()=>{
 const r=await parse(`orderId,Account,B/S,Contract,Product,avgPrice,filledQty,Fill Time,Status
9,X,Buy,MNQZ6,MNQ,21001,2,12/01/2026 09:42:07,Filled
10,X,Sell,MNQZ6,MNQ,21002,2,12/01/2026 10:27:05,Filled`);
 assert.equal(r.rows[0].qty,2);assert.equal(r.source,'Tradovate');
 const fills=await parse('Contract,B/S,Qty,Price,Timestamp,Fill ID\nESZ6,B,1,6100,2026-12-11T10:00:00Z,188\nESZ6,S,1,6101,2026-12-11T10:01:00Z,189');
 assert.equal(fills.rows[0].exit,6101);
 const bad='Symbol,Side,Type,Qty,Remaining Qty,Filled Qty,Limit Price,Avg Fill Price,Status,Update Time,Order ID\nMNQZ6,Sell,Limit,1,,,21000,,Rejected,2026-12-04 01:01:20,1';
 assert.equal((await parse(bad)).rows.length,0);
 await assert.rejects(parse(bad.replace('Rejected','Filled')),/数量/);
 assert.equal((await parse('Total P/L,Net Liq\n0,50000')).rows.length,0);
});
test('ATAS Journal and Executions · XLSX, XLS and multilingual CSV',async()=>{
 const book=XLSX.utils.book_new();
 const journal=[['Account','Instrument','Open Time','Open Price','Open volume','Close time','Close price','Close volume','Price PnL','Profit (Ticks)','PnL','Comment'],['A','NQZ6',46000.5,21990,1,46000.625,22000,1,-10,-40,-200,'复盘笔记']];
 const executions=[['Account','Instrument','Direction','Volume','Price','Time','ExtId','Order ID'],['A','NQZ6','Sell',1,21990,46000.5,111,101],['A','NQZ6','Buy',1,22000,46000.625,112,102]];
 for(const [k,v] of [['Journal',journal],['Executions',executions]])XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet(v),k);
 for(const ext of ['xlsx','xls']){
   const data=XLSX.write(book,{bookType:ext,type:'buffer'});
   const a=await parse(data,'atas.'+ext),b=await parse(data,'atas.'+ext,{sheet:'Journal'});
   assert.equal(a.sheet,'Executions');assert.equal(a.rows.length,1);assert.equal(b.rows[0].notes,'复盘笔记');
   for(const t of [a.rows[0],b.rows[0]]){assert.equal(t.side,'SHORT');assert.equal(t.entryDate,'2025-12-09T12:00:00.000Z')}
 }
 const result=await parse('\uFEFF账户;合约;方向;数量;价格;时间;成交编号\nX;NQZ6;买;1;21900;12.12.2026 10:15:00;10\nX;NQZ6;卖;1;21901;12.12.2026 10:16:00;11','ATAS.csv');
 assert.equal(result.rows[0].side,'LONG');
});
test('Bad times, incomplete orders and unknown contract multipliers cannot silently pass',async()=>{
 for(const when of ['03/08/26 02:10:00','11/01/26 01:20:00','02/31/26 12:01:00'])assert.throws(()=>TBBrokers.stamp(when,null,{zone:'America/New_York'}));
 await assert.rejects(parse(report.replace('MNQZ6','FAKEZ6')),/乘数/);
 await assert.rejects(parse('Account,Instrument,Side,Price,Volume,Time,Remaining\nX,NQZ6,Buy,22000,1,2026-12-11 11:00:00,1'));
});
const fixture=async()=>{
 const rows=(await parse(report)).rows,plans=[{name:'测试',id:'s1',color:'#12abcd',description:'保留说明'}];
 const img='data:image/png;base64,'+randomBytes(1300000).toString('base64');
 rows[0].images=[img,'data:image/webp;base64,AQIDBA=='];rows[1].images=[img];
 rows[0].notes='截图 & 内容 😀\\n汉字';rows[0].custom={label:'preserve metadata'};
 return {rows,plans};
};
test('Full fidelity ZIP, inline JSON, old JSON, duplicate screenshots, corrupted and missing image rejection',async()=>{
 const {rows,plans}=await fixture();
 for(const zip of [true,false]){
   const bytes=await TBVault.create(rows,plans,zip);
   const data=await parse(bytes,'journal.'+(zip?'zip':'json'));
   assert.deepEqual(data.backup.trades,rows);assert.deepEqual(data.backup.strategies,plans);
   assert.equal(data.backup.screenshots,3);
   if(zip){
     const files=fflate.unzipSync(bytes),k=Object.keys(files).find(k=>k.endsWith('.png'));
     assert.equal(Object.keys(files).length,3);files[k][2]^=1;
     await assert.rejects(TBVault.restore(fflate.zipSync(files)),/损坏/);
     delete files[k];await assert.rejects(TBVault.restore(fflate.zipSync(files)),/缺失/);
   }else{
     const doc=JSON.parse(new TextDecoder().decode(bytes));doc.body.trades[0].notes='unexpected';
     await assert.rejects(TBVault.restore(doc,false),/校验失败/);
   }
 }
 assert.deepEqual((await parse(JSON.stringify(rows),'old.json')).backup.trades,rows);
});
test('Firestore-sized pieces, large journal, reassembly and unavailable cloud chunks',async()=>{
 const docs=new Map(),store={doc(path){return {path,async set(d){assert(d.payload.length<=560000);docs.set(path,d)},async get(){return {data:()=>docs.get(path)}}}}};
 const {rows}=await fixture();
 const many=Array.from({length:4200},(_,i)=>({...rows[2],id:'r-'+i}));
 const data=await TBVault.pack(store,rows.concat(many));
 assert(data.pages.length>0);assert(docs.size>=5);
 assert.deepEqual(await TBVault.read(store,structuredClone(data)),rows.concat(many));
 docs.delete(docs.keys().next().value);
 await assert.rejects(TBVault.read(store,structuredClone(data)),/不完整/);
});
test('an unchanged screenshot is stored once, and erased pieces are never taken for granted',async()=>{
 const docs=new Map();let uploads=0;
 const col=()=>({path:'users/u/data',doc(path){return {path,async set(d){uploads++;docs.set(path,d)},async get(){return {data:()=>docs.get(path)}},async delete(){docs.delete(path)}}}});
 const shot=n=>'data:image/webp;base64,'+randomBytes(450000).fill(n,0,9).toString('base64');
 const row=(id,images)=>({id,symbol:'NQ',side:'LONG',qty:1,entry:1,exit:2,entryDate:'2026-12-11T11:00:00Z',images});
 const a=shot(1),b=shot(2),rows=[row('a',[a]),row('b',[b,a])];
 const first=await TBVault.pack(col(),rows);
 assert.equal(first.trades[1]._tbImages.length,2);
 const sent=uploads;assert(sent>=2);
 const again=await TBVault.pack(col(),[...rows,row('c',[])]);
 assert.equal(uploads,sent,'nothing is uploaded twice');
 assert.deepEqual(again.trades.slice(0,2),first.trades);
 assert.deepEqual(await TBVault.read(col(),structuredClone(again)),[...rows,row('c',[])]);
 // The next visit starts from the copy on this device, which remembers the piece numbers.
 const held=structuredClone(TBVault.remembered(col(),rows));
 await TBVault.read(col(),{trades:[]});
 assert.deepEqual(TBVault.remembered(col(),rows),[['a',[null]],['b',[null,null]]]);
 TBVault.adopt(col(),structuredClone(rows),held);
 await TBVault.pack(col(),rows);assert.equal(uploads,sent);
 // Another device erased everything; this one learns of it by reading, then restores a backup.
 docs.clear();
 await TBVault.read(col(),{trades:[]});
 const restored=await TBVault.pack(col(),rows);
 assert(uploads>sent,'the pieces are uploaded again');
 assert.deepEqual(await TBVault.read(col(),structuredClone(restored)),rows);
 await assert.rejects(TBVault.pack(col(),[row('x',['data:image/png;base64,'+'*'.repeat(700000)])]),/截图/);
});
