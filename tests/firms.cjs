// node --test tests/firms.cjs · the prop-firm list: every row complete, every logo in its place.
const assert=require('node:assert/strict'),test=require('node:test'),fs=require('node:fs'),path=require('node:path');
const at=f=>path.join(__dirname,'..',f),src=fs.readFileSync(at('firms.js'),'utf8');
const rows=JSON.parse(src.match(/const FIRMS=(\[[\s\S]*?\n {2}\]);/)[1]);
const pick=n=>src.match(new RegExp(`${n}='([^']*)'`))[1];
test('firms are in logo order, one each, and the sprite has a cell for every one',()=>{
 const ids=rows.map(f=>f.id);
 assert.deepEqual(ids,[...new Set(ids)].sort());
 const b=fs.readFileSync(at('firms.webp')),kind=b.toString('latin1',12,16);
 const wide=kind==='VP8X'?1+b.readUIntLE(24,3):kind==='VP8L'?1+(b.readUInt32LE(21)&0x3fff):b.readUInt16LE(26)&0x3fff;
 const high=kind==='VP8X'?1+b.readUIntLE(27,3):kind==='VP8L'?1+(b.readUInt32LE(21)>>14&0x3fff):b.readUInt16LE(28)&0x3fff;
 assert.equal(wide/6,high/5);assert.ok(ids.length<=30);
});
test('every offer says what it covers, and only Trade The Pool needs no code',()=>{
 for(const f of rows)for(const o of f.offers){
  assert.ok(o.off&&o.cn&&o.en,f.id);assert.match(o.code,/^[A-Z0-9]*$/);
  if(!o.code)assert.equal(f.id,'trade-the-pool');
  if(o.until)assert.ok(Number.isFinite(Date.parse(o.until)),f.id);
 }
});
test('referral code, link and community address are well formed',()=>{
 assert.equal(pick('CODE'),'JP');assert.equal(pick('REF'),'a_aid=a2ky9');
 assert.ok(Number.isFinite(Date.parse(pick('CHECKED'))));
 const d=pick('DISCORD');assert.ok(d===''||/^https:\/\/(discord\.gg|discord\.com\/invite)\/[\w-]+$/.test(d));
});
