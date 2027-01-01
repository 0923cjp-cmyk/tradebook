/* TradeBook journal clock. All stored broker timestamps remain instants.
   Sessions as the owner trades them, each following its own city's clock changes (UTC+8, summer / winter):
     Asia     08:00-15:00 / 08:00-16:00   from 09:00 in Tokyo until London opens
     London   15:00-20:00 / 16:00-20:00   from 08:00 in London until 20:00 UTC+8
     New York 21:30-04:00 / 22:30-05:00   the stock market's core session, 09:30-16:00 in New York
   CME index futures run Sunday 18:00 to Friday 17:00 New York time with a pause at 17:00-18:00,
   and do not open on New Year's Day, Good Friday and Christmas (CME holiday calendar).
   Shortened holiday sessions are not modelled. */
(function(scope) {
  'use strict';
  const bj = new Intl.DateTimeFormat('en-CA',{
    timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',hourCycle:'h23'
  });
  const parts=(formatter,date)=>Object.fromEntries(formatter.formatToParts(date).map(p=>[p.type,p.value]));
  const pad=n=>String(n).padStart(2,'0');
  const walls=new Map();
  function wall(instant){
    if(typeof instant!=='string')return wallOf(instant);
    let text=walls.get(instant);
    if(text===undefined){
      if(walls.size>20000)walls.clear();
      walls.set(instant,text=wallOf(instant));
    }
    return text;
  }
  function wallOf(instant){
    if(instant==null||instant==='')return '';
    const d=new Date(instant);
    if(!Number.isFinite(+d))return '';
    // Beijing has kept UTC+8 all year since 1992, so plain arithmetic is exact and far quicker than Intl.
    if(+d>=694224000000&&+d<4102444800000)return new Date(+d+288e5).toISOString().slice(0,16);
    const p=parts(bj,d);
    return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
  }
  // datetime-local gives wall time, never interpret it in the device's zone.
  function instant(value,original) {
    if(!value)return original||null;
    if(original && wall(original)===value)return original;
    const d=new Date(value+'+08:00');
    return wall(d)===value?d.toISOString():null;
  }
  const names={asia:['亚洲盘','Asia','亞洲盤'],london:['伦敦盘','London','倫敦盤'],
    newyork:['纽约盘','New York','紐約盤'],before:['纽约盘前','New York pre-market','紐約盤前'],
    after:['纽约盘后','New York after hours','紐約盤後'],break:['维护时段','Daily break','維護時段'],
    weekend:['周末休市','Weekend','週末休市'],outside:['常规时段外','Outside hours','常規時段外']};
  const keys=['asia','london','newyork'];
  const label=(key,loc)=>loc(...(names[key]||names.outside));
  // Minutes after midnight in the city; `until` is a fixed minute of the UTC day instead.
  const cities={asia:{zone:'Asia/Tokyo',open:540},london:{zone:'Europe/London',open:480,until:720},
    newyork:{zone:'America/New_York',open:570,close:960}};
  const NY=cities.newyork.zone,DAY=864e5,MIN=6e4;

  // Minutes east of UTC. A zone is a fixed number of minutes or an IANA name.
  const formats=new Map(),offsets=new Map();
  function measure(zone,ms){
    if(!formats.has(zone))formats.set(zone,new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',
      day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}));
    const at=Math.floor(ms/MIN)*MIN,p=parts(formats.get(zone),new Date(at));
    return Math.round((Date.UTC(+p.year,p.month-1,+p.day,+p.hour,+p.minute)-at)/MIN);
  }
  function offset(zone,ms){
    if(typeof zone==='number')return zone;
    // Most months keep one offset from end to end. Only a month with a clock change is read day by day.
    const d=new Date(ms),y=d.getUTCFullYear(),m=d.getUTCMonth(),month=zone+y+'/'+m;
    if(!offsets.has(month)){
      const first=measure(zone,Date.UTC(y,m,1)),last=measure(zone,Date.UTC(y,m+1,1)-MIN);
      offsets.set(month,first===last?first:null);
    }
    const whole=offsets.get(month);
    if(whole!==null)return whole;
    const day=Math.floor(ms/DAY),key=zone+day;
    if(!offsets.has(key)){
      if(offsets.size>20000)offsets.clear();
      const first=measure(zone,day*DAY),last=measure(zone,(day+1)*DAY-MIN);
      offsets.set(key,first===last?first:null); // null: the clocks change during this day
    }
    return offsets.get(key)??measure(zone,ms);
  }
  // Civil fields in a zone, read through the UTC getters.
  const civil=(zone,ms)=>new Date(ms+offset(zone,ms)*MIN);
  function instantOf(zone,y,m,d,minute){
    const wanted=Date.UTC(y,m,d,0,minute);
    let at=wanted-offset(zone,wanted)*MIN;
    return wanted-offset(zone,at)*MIN;
  }
  const dayText=d=>d.toISOString().slice(0,10);

  // Full CME closures. A Saturday New Year's Day is not observed on Friday; a Saturday Christmas is.
  const closures=new Map();
  function closedDays(year){
    if(closures.has(year))return closures.get(year);
    const on=(m,d)=>new Date(Date.UTC(year,m,d)),shift=(day,n)=>new Date(+day+n*DAY),out=new Map();
    const a=year%19,b=Math.floor(year/100),c=year%100,h=(19*a+b-(b>>2)-Math.floor((b-Math.floor((b+8)/25)+1)/3)+15)%30;
    const l=(32+2*(b%4)+2*(c>>2)-h-c%4)%7,m=Math.floor((a+11*h+22*l)/451),n=h+l-7*m+114;
    const easter=on(Math.floor(n/31)-1,n%31+1),newYear=on(0,1),christmas=on(11,25);
    if(newYear.getUTCDay()!==6)out.set(dayText(newYear.getUTCDay()===0?shift(newYear,1):newYear),['元旦休市','New Year’s Day','元旦休市']);
    out.set(dayText(shift(easter,-2)),['耶稣受难日休市','Good Friday','耶穌受難日休市']);
    out.set(dayText(shift(christmas,{6:-1,0:1}[christmas.getUTCDay()]||0)),['圣诞节休市','Christmas','聖誕節休市']);
    closures.set(year,out);
    return out;
  }
  const closure=day=>closedDays(day.getUTCFullYear()).get(dayText(day));

  /* One label per moment, used to group trades. London takes over from Asia when it opens. Between
     London's end and the New York open a trade is pre-market; the hours between the futures
     reopening and Tokyo count as Asia. */
  const known=new Map();
  function session(instant) {
    const d=new Date(instant);
    if(instant==null||!Number.isFinite(+d))return null;
    const minute=Math.floor(+d/MIN);
    if(!known.has(minute)){
      if(known.size>20000)known.clear();
      known.set(minute,sessionAt(+d));
    }
    return {...known.get(minute)};
  }
  const minutes=d=>d.getUTCHours()*60+d.getUTCMinutes();
  function sessionAt(ms) {
    const ny=civil(NY,ms),m=minutes(ny),day=ny.getUTCDay(),dst=offset(NY,ms)===-240;
    if(day===6||(day===5&&m>=1020)||(day===0&&m<1080))return {key:'weekend',dst};
    if(m>=1020&&m<1080)return {key:'break',dst};
    const {london,newyork}=cities;
    if(m>=newyork.close&&m<1020)return {key:'after',dst};
    if(m>=newyork.open&&m<newyork.close)return {key:'newyork',dst};
    if(minutes(new Date(ms))>=london.until&&m<newyork.open)return {key:'before',dst};
    return {key:minutes(civil(london.zone,ms))>=london.open&&m<newyork.open?'london':'asia',dst};
  }
  /* Each session's current or next opening, with its hours on the clock of `zone`.
     Weekends and full holidays are skipped, so `start` is a real opening. */
  function schedule(instant=new Date(),zone=480) {
    const ms=+new Date(instant);
    return keys.map(key=>{
      const city=cities[key];
      for(let i=-1;i<15;i++){
        const day=new Date(+civil(city.zone,ms)+i*DAY);
        if([0,6].includes(day.getUTCDay())||closure(day))continue;
        const date=[day.getUTCFullYear(),day.getUTCMonth(),day.getUTCDate()];
        const start=instantOf(city.zone,...date,city.open);
        const {london}=cities;
        const end=key==='asia'?instantOf(london.zone,...date,london.open):
          city.until?Date.UTC(...date,0,city.until):instantOf(city.zone,...date,city.close);
        if(end<=ms)continue;
        const hour=t=>minutes(civil(zone,t))/60,text=t=>dayTime(civil(zone,t));
        return {key,start,end,live:start<=ms,from:hour(start),to:hour(end),range:text(start)+'–'+text(end),
          summer:offset(city.zone,start)!==offset(city.zone,Date.UTC(day.getUTCFullYear(),0,1))};
      }
    });
  }
  const dayTime=d=>d.toISOString().slice(11,16);
  // Why the market is closed right now, or null while it trades.
  function pause(instant=new Date()) {
    const ms=+new Date(instant),{key}=session(ms),ny=civil(NY,ms);
    const trade=new Date(+ny+(minutes(ny)>=1020?DAY:0)),holiday=closure(trade);
    if(key!=='weekend'&&holiday)return holiday;
    return ['weekend','break'].includes(key)?names[key]:null;
  }
  // The next day on which a city changes its clocks, and whether it moves to summer time.
  const turns=new Map();
  function nextTurn(key,instant=new Date()) {
    const zone=cities[key].zone,today=Math.floor(+new Date(instant)/DAY),id=key+today;
    if(!turns.has(id)){
      // Look a week at a time, then close in on the hour.
      let found=null,at=today*DAY;
      const end=at+380*DAY,first=measure(zone,at);
      while(at<end&&measure(zone,at+7*DAY)===first)at+=7*DAY;
      if(at<end){
        for(const step of [DAY,36e5])while(measure(zone,at+step)===first)at+=step;
        at+=36e5;
        found={date:dayText(new Date(at+measure(zone,at)*MIN)),summer:measure(zone,at)>first};
      }
      turns.set(id,found);
    }
    return turns.get(id);
  }
  function mount(host,loc,prefix='f') {
    let entry,exit,closed;
    host.classList.add('tb-clock');
    host.innerHTML=`<summary>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg>
      <span>UTC+8 <time></time></span>
      <b class="session-label"></b>
      <svg class="clock-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
    </summary>
    <div class="clock-body">

      <div class="clock-ranges"></div>
      <label>${loc('入场时间','Entry time','進場時間')}<input id="${prefix}-entry-date" type="datetime-local" class="form-input"></label>
      <label hidden>${loc('出场时间','Exit time','出場時間')}<input id="${prefix}-exit-date" type="datetime-local" class="form-input"></label>
      <small>${loc('夏令时、冬令时自动换算。伦敦盘结束到纽约开盘之间算纽约盘前。','Clock changes are applied automatically. Between the end of London and the New York open, a trade counts as pre-market.','夏令時、冬令時自動換算。倫敦盤結束到紐約開盤之間算紐約盤前。')}</small>
    </div>`;
    const find=q=>host.querySelector(q);
    const [start,end]=host.querySelectorAll('input');
    function read(now=new Date().toISOString()){
      const entryDate=instant(start.value,entry);
      const exitDate=closed?instant(end.value,exit||now):entryDate;
      return {entryDate,exitDate};
    }
    function draw(){
      const {entryDate}=read();
      const s=session(entryDate);
      const time=find('time'),badge=find('.session-label');
      time.dateTime=entryDate||'';
      time.textContent=wall(entryDate).slice(5).replace('T',' ').replace('-','/');
      badge.dataset.session=s?.key||'outside';
      badge.textContent=s?label(s.key,loc):'—';
      find('.clock-ranges').innerHTML=s?schedule(entryDate).map(o=>`<span class="${o.key===s.key?'current':''}">${label(o.key,loc)}<b>${o.range}</b></span>`).join(''):'';
    }
    function sync(isClosed) {
      if(closed===isClosed)return;
      closed=isClosed;
      end.parentElement.hidden=!closed;
      if(closed && !end.value){
        exit=exit||new Date().toISOString();
        end.value=wall(exit);
      }
    }
    function reset(row=null){
      entry=row?.entryDate||new Date().toISOString();
      exit=Number(row?.exit)>0?row.exitDate:null;
      host.open=false;
      start.value=wall(entry);
      end.value=wall(exit);
      closed=undefined;
      sync(Number(row?.exit)>0);
      draw();
    }
    start.oninput=draw;
    start.onchange=()=>{if(!start.value)start.value=wall(entry);draw()};
    end.onchange=()=>{if(!end.value)end.value=wall(exit||new Date())};
    return {reset,read,sync};
  }
  scope.TBClock={session,keys,schedule,pause,nextTurn,offset,wall,instant,mount,label};
})(typeof window==='undefined'?module.exports:window);
