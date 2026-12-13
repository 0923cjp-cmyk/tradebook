const {test}=require('node:test');
const assert=require('node:assert/strict');
const {session,wall,instant,schedule}=require('../session-clock.js').TBClock;
function at(day,time) {return session(day+'T'+time+':00+08:00')}
for(const [name,day,dst,expected,cases] of [
  ['summer','2026-07-08',true,['06:00–15:00','15:00–21:30','21:30–05:00'],{
    '00:00':'newyork','04:59':'newyork','05:00':'break','05:59':'break','06:00':'asia',
    '14:59':'asia','15:00':'london','21:29':'london','21:30':'newyork','23:59':'newyork'
  }],
  ['winter','2026-12-15',false,['07:00–16:00','16:00–22:30','22:30–06:00'],{
    '00:00':'newyork','05:59':'newyork','06:00':'break','06:59':'break','07:00':'asia',
    '15:59':'asia','16:00':'london','22:29':'london','22:30':'newyork','23:59':'newyork'
  }]
]){
  test(name+' Beijing windows and inclusive/exclusive edges',()=>{
    assert.deepEqual(schedule(dst).map(s=>s.range),expected);
    for(const [time,key] of Object.entries(cases))assert.deepEqual(at(day,time),{key,dst},time);
  });
}
test('US and UK change on different dates; all labels follow the Chicago clock',()=>{
  for(const [day,dst] of [['2026-03-06',false],['2026-03-09',true],['2026-03-26',true],
    ['2026-10-29',true],['2026-11-02',false],['2027-03-15',true],['2027-11-08',false]]) {
    assert.deepEqual(at(day,'15:15'),{key:dst?'london':'asia',dst});
    assert.deepEqual(at(day,'21:30'),{key:dst?'newyork':'london',dst});
  }
});
test('weekend closure through Monday reopening, including both DST weekends',()=>{
  for(const [day,time,key] of [
    ['2026-03-07','05:59','newyork'],['2026-03-07','06:00','weekend'],['2026-03-08','16:35','weekend'],
    ['2026-03-09','05:59','weekend'],['2026-03-09','06:00','asia'],['2026-10-31','04:59','newyork'],
    ['2026-10-31','05:00','weekend'],['2026-11-01','14:30','weekend'],['2026-11-02','06:59','weekend'],
    ['2026-11-02','07:00','asia'],['2026-12-14','01:09','weekend']
  ])assert.equal(at(day,time).key,key,day+' '+time);
});
test('Beijing corrections, second precision and offset-aware imported fills',()=>{
  const src='2026-07-07T13:29:59.981Z';
  assert.equal(wall(src),'2026-07-07T21:29');
  assert.equal(instant(wall(src),src),src);
  assert.equal(instant('2026-07-07T21:30',src),'2026-07-07T13:30:00.000Z');
  assert.equal(session(src).key,'london');
  assert.equal(session('2026-07-07T08:30:00-05:00').key,'newyork');
  assert.equal(wall('2026-12-31T16:01:00Z'),'2027-01-01T00:01');
  assert.equal(instant('2027-01-01T00:01'),'2026-12-31T16:01:00.000Z');
  assert.equal(instant('2027-02-29T10:00'),null);
  assert.equal(session(null),null);
});
