// node --test tests/reliable.cjs · invented trading with a known answer, delivered the way a bad day delivers it.
const test=require('node:test'),assert=require('node:assert/strict');
require('../vault.js');require('../link.js');require('../inbox.js');
const {market,closings,tradeDay,ledger,random,product}=require('./atas/market.cjs');
const specs={MNQ:{asset:'futures',contractSize:2},NQ:{asset:'futures',contractSize:20}};
// What the plugin writes for the fills it has seen so far.
function upload(docs,fills,{known=true,today='9999',closed=null}={}){
 const groups=new Map();
 for(const f of fills){const day=tradeDay(f.time),k=f.account+' '+day;if(!groups.has(k))groups.set(k,[f.account,day,[]]);groups.get(k)[2].push(f)}
 for(const [k,[account,day,list]] of groups){
  if((docs.get(k)?.count||0)>list.length)continue;
  const contracts=[...new Set(list.map(f=>f.contract))],net=c=>fills.filter(f=>f.account===account&&f.contract===c&&tradeDay(f.time)<=day).reduce((n,f)=>n+f.sign*f.qty,0);
  docs.set(k,{account,day,platform:'atas',format:2,count:list.length,fills:Object.fromEntries(list.map(f=>['x'+f.id,['atas',new Date(f.time).toISOString(),f.sign,f.qty,f.price,f.fee,f.contract,f.id].join('|')])),
   units:JSON.stringify(contracts.map(c=>{const [tick,point]=product[c.slice(0,-2)];return [c,tick,tick*point,'USD']})),
   ...(known?{positions:JSON.stringify(contracts.map(c=>[c,net(c)]))}:{}),
   ...(closed?{check:JSON.stringify(contracts.map(c=>[c,...closed(account,c,day)]))}:{})});
 }
}
async function open(journal,docs,{since='',fee=0,ignored=[]}={}){
 const out=await TBInbox.collect([...docs.values()],{fee,ignored},specs,journal,since);
 return {out,journal:journal.filter(t=>!out.gone.has(t.id)).map(t=>out.revised.get(t.id)||t).concat(out.fresh)};
}
test('Two hundred invented fortnights: every trade, price, lot and fee is right, and ATAS agrees',async()=>{
 let n=0;
 for(let seed=1;seed<=200;seed++){
  const m=market(seed),docs=new Map();upload(docs,m.fills,{closed:closings(m.fills)});
  const {out,journal}=await open([],docs);n+=journal.length;
  assert.deepEqual(ledger(journal),ledger(m.trades),'seed '+seed);
  assert.deepEqual(out.odd,[],'seed '+seed);assert.deepEqual(out.held,[]);assert.equal(out.pending,0);
  assert.ok(journal.every(t=>t.strategy===''&&!t.strategyId&&t.source==='ATAS'));
  const pnl=l=>l.reduce((s,t)=>s+(t.exit-t.entry)*t.qty*(t.side==='LONG'?1:-1)*(specs[t.contract.slice(0,-2)].contractSize)-t.fee,0);
  assert.ok(Math.abs(pnl(journal)-pnl(m.trades))<.01,'seed '+seed);
 }
 assert.ok(n>10000,String(n));
});
test('The page may look at any moment: what it wrote too early is put right, and nothing is counted twice',async()=>{
 for(let seed=1;seed<=50;seed++){
  const m=market(seed),r=random(seed+1e5),docs=new Map();let journal=[],seen=0;
  while(seen<m.fills.length){
   seen=Math.min(m.fills.length,seen+1+Math.floor(r()*14));
   upload(docs,m.fills.slice(0,seen));
   if(r()<.7)({journal}=await open(journal,docs));
   // the trader files and comments trades as they come in
   if(r()<.3)journal=journal.map(t=>r()<.3?{...t,strategy:'突破',strategyId:'s1',notes:t.notes||'n'+t.id.slice(3,9)}:t);
  }
  ({journal}=await open(journal,docs));
  assert.deepEqual(ledger(journal),ledger(m.trades),'seed '+seed);
  assert.equal(new Set(journal.map(t=>t.id)).size,journal.length);
  const again=await open(journal,docs);assert.equal(again.out.fresh.length+again.out.gone.size+again.out.revised.size,0,'seed '+seed);
 }
});
test('Fills that arrive late and out of order, without any position report, still end up right',async()=>{
 let fixed=0;
 for(let seed=1;seed<=150;seed++){
  const m=market(seed,{night:0,days:7}),r=random(seed+2e5),docs=new Map(),have=new Set();let journal=[];
  const order=m.fills.map((f,i)=>[i+r()*6,f]).sort((a,b)=>a[0]-b[0]).map(x=>x[1]);
  for(let i=0;i<order.length;){
   for(let k=1+Math.floor(r()*9);k--&&i<order.length;)have.add(order[i++]);
   upload(docs,m.fills.filter(f=>have.has(f)),{known:false});
   const step=await open(journal,docs);journal=step.journal;fixed+=step.out.gone.size;
  }
  assert.deepEqual(ledger(journal),ledger(m.trades),'seed '+seed);
 }
 assert.ok(fixed>30,'the test did produce early mistakes: '+fixed);
});
test('Notes, strategy, pictures and own edits survive a correction',async()=>{
 const T=Date.parse('2026-12-30T15:00:00Z'),f=(id,s,sign,qty,price,fee=1)=>({id,time:T+s*1000,sign,qty,price,fee,contract:'MNQH7',account:'A'});
 const all=[f('1',0,1,1,100),f('2',60,-1,1,110),f('3',120,1,1,105),f('4',180,-1,1,108)],docs=new Map();
 upload(docs,[all[0],all[3]],{known:false});
 let {journal}=await open([],docs);assert.deepEqual(journal.map(t=>[t.entry,t.exit]),[[100,108]]);
 journal=[{...journal[0],strategy:'回踩',strategyId:'s9',notes:'等确认',images:['data:image/png;base64,AAAA'],mood:5}];
 upload(docs,all,{known:false});const next=await open(journal,docs);
 assert.deepEqual(next.journal.map(t=>[t.entry,t.exit,t.strategy,t.notes,t.images.length]),[[100,110,'回踩','等确认',1],[105,108,'','',0]]);
 // commission that the broker reports later; a fee the trader typed stays
 const paid=all.map(x=>({...x,fee:2.5}));journal=next.journal.map((t,i)=>i?{...t,fee:9}:t);
 upload(docs,paid,{known:false});const late=await open(journal,docs);
 assert.deepEqual(late.journal.map(t=>t.fee),[5,9]);assert.equal(late.journal[0].notes,'等确认');
 // a deleted trade stays deleted
 const gone=late.journal[1].id;assert.equal((await open([late.journal[0]],docs,{ignored:[gone]})).journal.length,1);
});
test('Imported history: nights are read right from what ATAS counted, without any position report',async()=>{
 for(let seed=1;seed<=120;seed++){
  const m=market(seed,{night:.5}),docs=new Map();upload(docs,m.fills,{known:false,closed:closings(m.fills)});
  assert.deepEqual(ledger((await open([],docs)).journal),ledger(m.trades),'seed '+seed);
 }
});
test('Reading only recent weeks gives the same trades as reading everything',async()=>{
 for(let seed=1;seed<=25;seed++){
  const m=market(seed,{days:70}),docs=new Map();upload(docs,m.fills);
  const full=(await open([],docs)).journal,at=n=>new Date(Date.parse('2026-12-30')-n*864e5).toISOString().slice(0,10);
  const recent=new Map([...docs].filter(([,d])=>d.day>=at(45)));
  const quiet=await open(full,recent,{since:at(14)});
  assert.equal(quiet.out.fresh.length+quiet.out.gone.size+quiet.out.revised.size,0,'seed '+seed);
  const missing=full.filter(t=>tradeDay(Date.parse(t.exitDate))<at(14)),back=await open(missing,recent,{since:at(14)});
  assert.deepEqual(ledger(back.journal),ledger(m.trades),'seed '+seed);
 }
});
test('Contracts outside the table use the tick value of ATAS, other currencies wait, bad records stay alone',async()=>{
 const m=market(7,{contracts:['SILH7'],accounts:['A']}),docs=new Map();upload(docs,m.fills,{closed:closings(m.fills)});
 const a=await open([],docs);assert.deepEqual(ledger(a.journal),ledger(m.trades));assert.ok(a.journal.every(t=>t.point===1000));assert.equal(a.out.odd.length,0);
 const d=[...docs.values()][0];
 docs.set('eur',{...d,account:'B',units:JSON.stringify([['SILH7',.005,5,'EUR']])});
 docs.set('cut',{...d,account:'C',count:d.count+1});
 docs.set('bad',{...d,account:'D',fills:{x:'atas|nonsense'},count:1});
 docs.set('unit',{account:'E',day:'2026-12-30',platform:'atas',format:2,count:2,fills:{a:'atas|2026-12-30T15:00:00.000Z|1|1|100|0|MNQH7|1',b:'atas|2026-12-30T15:01:00.000Z|-1|1|101|0|MNQH7|2'},units:'[["MNQH7",0.25,1,"USD"]]',check:'[["MNQH7",1,3,1]]'});
 const b=await open(a.journal,docs);
 assert.deepEqual(b.out.held.map(h=>[h.account,h.reason]).sort(),[['B','product'],['C','format'],['D','format']]);
 assert.deepEqual(b.out.odd.map(h=>[h.account,h.reason,h.mine,h.theirs]),[['E','unit',2,4],['E','check',1,3]]);
 assert.equal(b.journal.length,a.journal.length+1);
});
test('A statement that lists a scaled position lot by lot is the same trade',async()=>{
 const docs=new Map(),T=Date.parse('2026-12-30T15:00:00Z'),f=(id,s,sign,qty,price)=>({id,time:T+s*1000,sign,qty,price,fee:1,contract:'MNQH7',account:'A'});
 upload(docs,[f('1',0,1,1,100),f('2',9,1,2,103),f('3',60,-1,3,110)]);
 const row=(id,qty,entry,s)=>({id,symbol:'MNQ',side:'LONG',qty,entry,exit:110,entryDate:new Date(T+s*1000).toISOString(),exitDate:new Date(T+6e4).toISOString()});
 assert.equal((await open([row('a',1,100,0),row('b',2,103,9)],docs)).out.fresh.length,0);
 assert.equal((await open([row('a',1,100,0)],docs)).out.fresh.length,1);
});
