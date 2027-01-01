/* Trading dial, one week at a time. Each hour's net result grows outward (profit) or inward (loss) from the
   base circle; the outer rings mark the sessions, with London on the inner lane so its overlap
   with Asia stays visible; the hand is the current time. Midnight is at the top.
   Hours arrive already counted in the chosen time zone; `turn` is the angle the face moved by. */
function drawTradeDial(host,{hours,sessions,now,money,tone,text,onPick,animate,turn=0}) {
  const C=250,BASE=112,OUT=44,IN=26,LANE={asia:224,london:211,newyork:224},TAU=Math.PI*2;
  const at=(r,h)=>{const a=h/24*TAU-Math.PI/2;return [C+r*Math.cos(a),C+r*Math.sin(a)]};
  const p=(r,h)=>at(r,h).map(n=>n.toFixed(2)).join(' ');
  const arc=(r,a,b,back)=>{
    const big=(b-a+24)%24>12?1:0;
    return back?`M${p(r,b)}A${r} ${r} 0 ${big} 0 ${p(r,a)}`:`M${p(r,a)}A${r} ${r} 0 ${big} 1 ${p(r,b)}`;
  };
  const clock=h=>String((h+24)%24).padStart(2,'0')+':00';
  const used=hours.map((h,i)=>({...h,i})).filter(h=>h.count);
  const up=Math.max(0,...used.map(h=>h.net)),down=Math.max(0,...used.map(h=>-h.net));
  const unit=Math.min(up?OUT/up:Infinity,down?IN/down:Infinity);
  const best=used.filter(h=>h.net>0).sort((a,b)=>b.net-a.net)[0];
  let hourTicks='',ticks='',numbers='',bars='',zones='',rings='';
  for(let i=0;i<96;i++){
    if(i%4)ticks+=`M${p(190,i/4)}L${p(195,i/4)}`;else hourTicks+=`M${p(185,i/4)}L${p(195,i/4)}`;
  }
  for(let h=0;h<24;h+=2){
    const [x,y]=at(167,h);
    numbers+=`<text class="numeral" x="${x.toFixed(1)}" y="${y.toFixed(1)}" dy=".35em">${h}</text>`;
  }
  // A name sits at the middle of the longest stretch its session has to itself.
  const inside=(s,q)=>((q-s.from+24)%24)<((s.to-s.from+24)%24);
  function ownMiddle(s){
    const span=(s.to-s.from+24)%24;
    let run=0,best=0,end=0;
    for(let i=0;i<span*4;i++){
      const q=s.from+i/4+.125;
      run=sessions.some(o=>o!==s&&inside(o,q))?0:run+1;
      if(run>best){best=run;end=i+1}
    }
    return best?s.from+(end-best/2)/4:s.from+span/2;
  }
  sessions.forEach((s,i)=>{
    const r=LANE[s.key],mid=ownMiddle(s)%24,low=mid>6&&mid<18;
    rings+=`<path class="zone ${s.live?'live':''}" data-session="${s.key}" d="${arc(r,s.from+.22,s.to-.22)}"/>
      <path id="dial-zone-${i}" d="${arc(low?254:238,mid-3.5,mid+3.5,low)}" fill="none"/>
      <text class="zone-name ${s.live?'live':''}"><textPath href="#dial-zone-${i}" startOffset="50%">${s.label}</textPath></text>`;
  });
  hours.forEach((h,i)=>{
    const mid=i+.5;
    if(h.count){
      const size=Math.max(3,Math.abs(h.net)*unit),to=h.net>=0?BASE+size:BASE-size;
      bars+=`<path class="bar ${h.net>=0?'up':'down'}" data-hour="${i}" pathLength="1" d="M${p(BASE,mid)}L${p(to,mid)}"/>`;
    }
    zones+=`<path class="hit" data-hour="${i}" d="M${p(70,i)}L${p(199,i)}A199 199 0 0 1 ${p(199,i+1)}L${p(70,i+1)}A70 70 0 0 0 ${p(70,i)}Z"/>`;
  });
  const hand=now.hour+now.minute/60;
  host.innerHTML=`<svg viewBox="0 0 500 500" class="${animate===true?'arrive':animate||''}${turn?' turning':''}" style="--from:${turn}deg" aria-hidden="true">
    <circle class="face" cx="${C}" cy="${C}" r="199"/><path class="tick" d="${ticks}"/><path class="tick hour" d="${hourTicks}"/>${numbers}
    <circle class="base" cx="${C}" cy="${C}" r="${BASE}"/>
    <g class="wheel">${rings}${bars}<g class="hand" style="--turn:${hand/24*360}deg"><path d="M${C} ${C-88}V${C-194}"/><circle class="tip" cx="${C}" cy="${C-88}" r="5"/></g></g>${zones}</svg>
    <div class="dial-read" aria-live="polite"><small></small><strong></strong><span></span></div>`;
  const [label,value,note]=host.querySelector('.dial-read').children,svg=host.firstElementChild;
  let picked=-1;
  function show(i=-1){
    picked=i;
    svg.classList.toggle('reading',i>=0);
    svg.querySelectorAll('.bar').forEach(b=>b.classList.toggle('on',+b.dataset.hour===i));
    const h=i>=0?hours[i]:best;
    if(!h){
      label.textContent=text.time;value.className='';value.textContent=now.text;note.textContent=now.session;return;
    }
    label.textContent=i>=0?clock(i)+'–'+clock(i+1):text.best;
    value.className=i>=0?(h.count?tone(h.net):'quiet'):'';
    value.textContent=i>=0?(h.count?money(h.net):'—'):clock(best.i);
    note.textContent=i>=0?(h.count?text.count(h.count)+' · '+text.rate+' '+Math.round(h.wins/h.count*100)+'%':text.none):money(h.net)+' · '+text.count(h.count);
  }
  const hourOf=e=>{const n=e.target.closest?.('.hit');return n?+n.dataset.hour:-1};
  host.onpointermove=e=>{const i=hourOf(e);if(i!==picked)show(i)};
  host.onpointerleave=host.onblur=()=>show();
  host.onclick=e=>{const i=hourOf(e);if(i<0)return;show(i);if(hours[i].count)onPick(i,clock(i)+'–'+clock(i+1))};
  host.onkeydown=e=>{
    if(e.key==='Escape')show();
    if(e.key==='Enter'&&picked>=0&&hours[picked].count)onPick(picked,clock(picked)+'–'+clock(picked+1));
    if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
      e.preventDefault();
      show(picked<0?(best?best.i:now.hour):(picked+(e.key==='ArrowRight'?1:23))%24);
    }
  };
  show();
}
