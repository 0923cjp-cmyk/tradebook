/* TradeBook journal clock. All stored broker timestamps remain instants.
   The London label follows this journal's US clock, including UK/US mismatch weeks.
   Regular CME equity-index week only; not an exchange holiday or market-status feed. */
(function(scope) {
  'use strict';
  const chicago = new Intl.DateTimeFormat('en-US',{
    timeZone:'America/Chicago',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'
  });
  const bj = new Intl.DateTimeFormat('en-CA',{
    timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',hourCycle:'h23'
  });
  const parts=(formatter,date)=>Object.fromEntries(formatter.formatToParts(date).map(p=>[p.type,p.value]));
  const pad=n=>String(n).padStart(2,'0');
  function wall(instant){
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
    newyork:['纽约盘','New York','紐約盤'],break:['维护时段','Daily break','維護時段'],
    weekend:['周末休市','Weekend','週末休市'],outside:['常规时段外','Outside hours','常規時段外']};
  const keys=['asia','london','newyork'];
  const label=(key,loc)=>loc(...(names[key]||names.outside));
  // Edges are Chicago civil minutes in trading-day order, starting Sunday 17:00.
  const edges=[17*60,2*60,8*60+30,16*60];
  function schedule(dst) {
    const times=edges.map(m=>{
      const n=(m+(dst?13:14)*60)%1440;
      return pad(Math.floor(n/60))+':'+pad(n%60);
    });
    return keys.map((key,i)=>({key,start:times[i],end:times[i+1],range:times[i]+'–'+times[i+1]}));
  }
  const known=new Map();
  function session(instant) {
    const d=new Date(instant);
    if(instant==null||!Number.isFinite(+d))return null;
    const minute=Math.floor(+d/60000);
    if(!known.has(minute)){
      if(known.size>20000)known.clear();
      known.set(minute,sessionAt(d));
    }
    return {...known.get(minute)};
  }
  function sessionAt(d) {
    const p=parts(chicago,d),m=(+p.hour%24)*60+Number(p.minute);
    const dst=(d.getUTCHours()*60+d.getUTCMinutes()-m+1440)%1440===300;
    const weekend=p.weekday==='Sat'||(p.weekday==='Fri'&&m>=edges[3])||(p.weekday==='Sun'&&m<edges[0]);
    const key=weekend?'weekend':m>=edges[0]||m<edges[1]?'asia':m<edges[2]?'london':m<edges[3]?'newyork':'break';
    return {key,dst};
  }
  function mount(host,loc,prefix='f') {
    let entry,exit,closed;
    host.classList.add('tb-clock');
    host.innerHTML=`<summary>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg>
      <span>${loc('北京时间','Beijing','北京時間')} <time></time></span>
      <b class="session-label"></b>
      <svg class="clock-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
    </summary>
    <div class="clock-body">

      <div class="clock-ranges"></div>
      <label>${loc('入场时间','Entry time','進場時間')}<input id="${prefix}-entry-date" type="datetime-local" class="form-input"></label>
      <label hidden>${loc('出场时间','Exit time','出場時間')}<input id="${prefix}-exit-date" type="datetime-local" class="form-input"></label>
      <small>${loc('按 CME 股指期货常规时段划分，未计节假日临时调整。','Regular CME equity-index hours, excluding holiday adjustments.','按 CME 股指期貨常規時段劃分，未計節假日臨時調整。')}</small>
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
      find('.clock-ranges').innerHTML=s?schedule(s.dst).map(o=>`<span class="${o.key===s.key?'current':''}">${label(o.key,loc)}<b>${o.range}</b></span>`).join(''):'';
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
  scope.TBClock={session,keys,schedule,wall,instant,mount,label};
})(typeof window==='undefined'?module.exports:window);
