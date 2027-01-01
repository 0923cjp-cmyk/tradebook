const {test}=require('node:test');
const assert=require('node:assert/strict');
const {session,wall,instant,schedule,pause,nextTurn}=require('../session-clock.js').TBClock;
const utc8=(day,time)=>day+'T'+time+':00+08:00';
const ranges=(day,time='12:00',zone=480)=>schedule(utc8(day,time),zone).map(s=>s.range);

// Hours set by the owner: London 15-20 / 16-20, New York from 21:30 / 22:30 (09:30 in New York) to its 16:00 close.
test('the hours he trades, winter and summer, in UTC+8 and UTC',()=>{
  assert.deepEqual(ranges('2026-12-15'),['08:00–16:00','16:00–20:00','22:30–05:00']);
  assert.deepEqual(ranges('2026-07-08'),['08:00–15:00','15:00–20:00','21:30–04:00']);
  assert.deepEqual(ranges('2026-12-15','12:00',0),['00:00–08:00','08:00–12:00','14:30–21:00']);
  assert.deepEqual(ranges('2026-07-08','12:00',0),['00:00–07:00','07:00–12:00','13:30–20:00']);
});
test('New York reads 09:30-16:00 on its own clock all year',()=>{
  for(const day of ['2026-12-15','2026-07-08','2026-03-17','2026-10-28'])assert.equal(ranges(day,'12:00','America/New_York')[2],'09:30–16:00');
});
test('the weeks when only one side has changed its clocks',()=>{
  // US on summer time from 8 March 2026, UK from 29 March; UK back 25 October, US 1 November.
  assert.deepEqual(ranges('2026-03-17'),['08:00–16:00','16:00–20:00','21:30–04:00']);
  assert.deepEqual(ranges('2026-10-28'),['08:00–16:00','16:00–20:00','21:30–04:00']);
  assert.deepEqual(ranges('2026-04-01'),['08:00–15:00','15:00–20:00','21:30–04:00']);
  assert.deepEqual(ranges('2026-11-04'),['08:00–16:00','16:00–20:00','22:30–05:00']);
});
for(const [name,day,dst,cases] of [
  ['winter','2026-12-15',false,{'00:00':'newyork','04:59':'newyork','05:00':'after','05:59':'after','06:00':'break','06:59':'break',
    '07:00':'asia','08:00':'asia','15:59':'asia','16:00':'london','19:59':'london','20:00':'before','22:29':'before','22:30':'newyork','23:59':'newyork'}],
  ['summer','2026-07-08',true,{'00:00':'newyork','03:59':'newyork','04:00':'after','05:00':'break','05:59':'break','06:00':'asia',
    '14:59':'asia','15:00':'london','19:59':'london','20:00':'before','21:29':'before','21:30':'newyork','23:59':'newyork'}]
]){
  test(name+': every trade gets one session, with exact edges',()=>{
    for(const [time,key] of Object.entries(cases))assert.deepEqual(session(utc8(day,time)),{key,dst},time);
  });
}
test('weekend closure through the Monday reopening, across both US clock changes',()=>{
  for(const [day,time,key] of [
    ['2026-03-07','05:59','after'],['2026-03-07','06:00','weekend'],['2026-03-08','16:35','weekend'],
    ['2026-03-09','05:59','weekend'],['2026-03-09','06:00','asia'],['2026-10-31','04:59','after'],
    ['2026-10-31','05:00','weekend'],['2026-11-01','14:30','weekend'],['2026-11-02','06:59','weekend'],
    ['2026-11-02','07:00','asia'],['2026-12-14','01:09','weekend']
  ])assert.equal(session(utc8(day,time)).key,key,day+' '+time);
});
test('full CME holidays: closed today, and the next opening skips them',()=>{
  assert.equal(pause('2027-01-01T04:51:00Z')[0],'元旦休市');
  assert.deepEqual(schedule('2027-01-01T04:51:00Z').map(s=>[s.live,new Date(s.start).toISOString()]),[
    [false,'2027-01-04T00:00:00.000Z'],[false,'2027-01-04T08:00:00.000Z'],[false,'2027-01-04T14:30:00.000Z']]);
  assert.equal(pause('2027-03-26T14:00:00Z')[0],'耶稣受难日休市');
  assert.equal(pause('2026-04-03T14:00:00Z')[0],'耶稣受难日休市');
  assert.equal(pause('2027-12-24T15:00:00Z')[0],'圣诞节休市');
  assert.equal(pause('2027-12-31T15:00:00Z'),null);          // CME: New Year's Eve 2027 is open
  assert.equal(pause('2023-01-02T15:00:00Z')[0],'元旦休市');  // Sunday holiday, closed Monday
  assert.equal(pause('2027-01-02T12:00:00Z')[0],'周末休市');
  assert.equal(pause('2026-12-15T22:30:00Z')[0],'维护时段');
  assert.equal(pause('2026-12-15T14:00:00Z'),null);
});
test('one session at a time: London opens the moment Asia ends',()=>{
  const open=t=>schedule(t).filter(s=>s.live).map(s=>s.key);
  assert.deepEqual(open('2026-12-15T13:30:00Z'),[]);
  assert.deepEqual(open('2026-12-15T14:30:00Z'),['newyork']);
  assert.deepEqual(open('2026-12-15T07:59:00Z'),['asia']);
  assert.deepEqual(open('2026-12-15T08:00:00Z'),['london']);
  assert.deepEqual(open('2026-07-08T06:59:00Z'),['asia']);
  assert.deepEqual(open('2026-07-08T07:00:00Z'),['london']);
  assert.deepEqual(open('2026-12-15T18:00:00Z'),['newyork']);
  assert.deepEqual(open('2026-12-12T18:00:00Z'),[]);
});
test('next clock changes: 2027 dates for the US and the UK, none for Tokyo',()=>{
  assert.deepEqual(nextTurn('newyork','2027-01-01T00:00:00Z'),{date:'2027-03-14',summer:true});
  assert.deepEqual(nextTurn('london','2027-01-01T00:00:00Z'),{date:'2027-03-28',summer:true});
  assert.deepEqual(nextTurn('newyork','2027-06-01T00:00:00Z'),{date:'2027-11-07',summer:false});
  assert.deepEqual(nextTurn('london','2027-06-01T00:00:00Z'),{date:'2027-10-31',summer:false});
  assert.equal(nextTurn('asia','2027-01-01T00:00:00Z'),null);
});
test('UTC+8 corrections, second precision and offset-aware imported fills',()=>{
  const src='2026-07-07T13:29:59.981Z';
  assert.equal(wall(src),'2026-07-07T21:29');
  assert.equal(instant(wall(src),src),src);
  assert.equal(instant('2026-07-07T21:30',src),'2026-07-07T13:30:00.000Z');
  assert.equal(session(src).key,'before'); // 21:29:59, one moment before the summer open
  assert.equal(session('2026-07-07T13:30:00Z').key,'newyork');
  assert.equal(session('2026-07-07T06:59:00-05:00').key,'london');
  assert.equal(wall('2026-12-31T16:01:00Z'),'2027-01-01T00:01');
  assert.equal(instant('2027-01-01T00:01'),'2026-12-31T16:01:00.000Z');
  assert.equal(instant('2027-02-29T10:00'),null);
  assert.equal(session(null),null);
});
