// node --test tests/curves.cjs · the arithmetic behind the strategy charts.
const assert=require('node:assert/strict'),test=require('node:test');
globalThis.document={createElement:()=>({})};
require('../curves.js');
const {scale,dates,spread,held,valueAt}=globalThis.TBCurves,day=(m,d,y=2026)=>Date.UTC(y,m-1,d),DAY=864e5;
test('axis steps are round, cover the data and always include zero',()=>{
 for(const [lo,hi] of [[0,49999],[-588,1660],[-3,-1],[0,0],[-1e6,20],[.2,.9],[0,1999]]){
  const s=scale(lo,hi,5);
  assert.ok(s.marks.includes(0),`${lo}..${hi}`);assert.ok(s.lo<=lo&&s.hi>=hi&&s.hi>s.lo);
  assert.ok(s.marks.length>=2&&s.marks.length<=8,`${s.marks.length} marks for ${lo}..${hi}`);
 }
});
test('a result holds until the day it changes',()=>{
 const line=held([[day(12,1),100],[day(12,5),40]],day(12,9));
 assert.deepEqual(line,[[day(11,30),0],[day(12,1),100],[day(12,4),100],[day(12,5),40],[day(12,9),40]]);
});
test('values read back on any day, and not before the first trade',()=>{
 const p=[[day(12,1),100],[day(12,5),40]];
 assert.equal(valueAt(p,day(11,30)),undefined);assert.equal(valueAt(p,day(12,3)),100);assert.equal(valueAt(p,day(12,5)),40);assert.equal(valueAt(p,day(12,30)),40);
});
test('end labels never touch and stay inside',()=>{
 const put=spread([100,101,102,300,301],30,20,310),order=[...put].sort((a,b)=>a-b);
 assert.deepEqual(put,order);
 for(let i=1;i<order.length;i++)assert.ok(order[i]-order[i-1]>=29.99);
 assert.ok(order[0]>=20-1e-6&&order.at(-1)<=310);
});
test('dates stay few for a day, a quarter and ten years',()=>{
 assert.deepEqual(dates(day(12,31),day(1,1,2027),5).days,[day(12,31),day(1,1,2027)]);
 for(const [a,b,n] of [[day(10,1),day(12,31),6],[day(1,1,2017),day(1,1,2027),6],[day(1,5,2026),day(12,20,2026),3]]){
  const d=dates(a,b,n);assert.ok(d.days.length>=2&&d.days.length<=n+1,`${d.days.length} labels`);
  assert.ok(d.days.every(t=>t>=a-1&&t<=b&&t%DAY===0));
 }
});
