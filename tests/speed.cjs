const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),{execFileSync}=require('node:child_process');
const root=path.join(__dirname,'..'),local=require('../local.js');

const clock=require('../session-clock.js').TBClock;

test('fast Beijing time equals the calendar library, minute by minute',()=>{
  const slow=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const text=d=>{const p=Object.fromEntries(slow.formatToParts(d).map(x=>[x.type,x.value]));return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`};
  let seed=7;const next=()=>seed=(seed*16807)%2147483647;
  for(let i=0;i<4000;i++){
    const at=new Date(Date.UTC(1985,0,1)+next()/2147483647*(Date.UTC(2060,0,1)-Date.UTC(1985,0,1)));
    assert.equal(clock.wall(at.toISOString()),text(at));
  }
  for(const s of ['1991-12-31T15:59:00Z','1992-01-01T00:00:00Z','2026-12-31T16:00:00Z'])assert.equal(clock.wall(s),text(new Date(s)));
});
test('a remembered session is the same answer each time and cannot be altered by a caller',()=>{
  const a=clock.session('2026-07-01T14:00:00Z');assert.deepEqual(a,{key:'newyork',dst:true});
  a.key='changed';assert.equal(clock.session('2026-07-01T14:00:00Z').key,'newyork');
});
const row=(id,v=1)=>({id,v});
test('edits on the saved copy are replayed on a newer cloud list',()=>{
  const base=[row('a'),row('b'),row('c')];
  const mine=[row('a',2),row('c'),row('new')];           // edited a, deleted b, added new
  const theirs=[row('a'),row('b'),row('c',9),row('d')];  // changed c, added d
  assert.deepEqual(local.merge(base,mine,theirs),[row('a',2),row('c',9),row('d'),row('new')]);
  assert.deepEqual(local.merge(base,base,theirs),theirs);
  assert.deepEqual(local.merge(base,mine,base),[row('a',2),row('c'),row('new')]);
  assert.deepEqual(local.merge([],[row('a',2)],[row('a'),row('z')]),[row('a',2),row('z')]);
});
test('a tab that is behind never replaces a newer copy',()=>{
  const copy=(uid,revision,strategyRevision=1)=>({user:{uid},revision,strategyRevision});
  assert.equal(local.newer(null,copy('u',1)),true);
  assert.equal(local.newer(copy('u',5),copy('u',4)),false);
  assert.equal(local.newer(copy('u',5,3),copy('u',6,2)),false);
  assert.equal(local.newer(copy('u',5),copy('u',5)),true);
  assert.equal(local.newer(copy('u',5),copy('other',null)),true);
});
test('every loaded file carries the hash of its current content',()=>{
  execFileSync(process.execPath,[path.join(root,'tools/stamp.mjs'),'--check'],{stdio:'pipe'});
});
