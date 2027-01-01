/* The two charts of the strategy page, drawn as SVG.
   compare: every strategy's running result on one calendar, named at the end of its line.
   trades:  one strategy's running result with its drawdowns, and each trade's own result below it. */
(function(scope){
  'use strict';
  const DAY=864e5,px=v=>v.toFixed(1);

  // Round steps that cover the range, with zero always on a line.
  function scale(low,high,count){
    low=Math.min(0,low);high=Math.max(0,high);
    if(high===low)high=1;
    const raw=(high-low)/count,base=Math.pow(10,Math.floor(Math.log10(raw)));
    const step=[1,2,2.5,5,10].find(s=>s*base>=raw*.999)*base;
    const lo=Math.floor(low/step+1e-9),hi=Math.ceil(high/step-1e-9);
    return {lo:lo*step,hi:hi*step,marks:Array.from({length:hi-lo+1},(_,i)=>+((lo+i)*step).toPrecision(12))};
  }
  // Days for a short range, the first of a month for a long one. Days are UTC midnights, free of time zones.
  function dates(from,to,room){
    const span=Math.round((to-from)/DAY),out=[];
    if(span<=room*28){
      const step=[1,2,3,5,7,10,14,21].find(s=>span/s<=room)||28;
      for(let t=to;t>=from-1;t-=step*DAY)out.unshift(t);
      return {days:out,unit:'day'};
    }
    // The closest spacing that still fits: every month, then quarters, then years.
    const a=new Date(from),b=new Date(to),months=(b.getUTCFullYear()-a.getUTCFullYear())*12+b.getUTCMonth()-a.getUTCMonth();
    for(const step of [1,2,3,6,12,24,60,120]){
      out.length=0;
      for(let m=0;m<=months;m++){
        const t=Date.UTC(a.getUTCFullYear(),a.getUTCMonth()+m,1),d=new Date(t);
        if(t>=from&&t<=to&&(d.getUTCFullYear()*12+d.getUTCMonth())%step===0)out.push(t);
      }
      if(out.length<=room)break;
    }
    return {days:out,unit:'month'};
  }
  // Labels keep their order and stay a fixed distance apart, as near to their lines as that allows.
  function spread(at,gap,top,bottom){
    const order=at.map((y,i)=>i).sort((a,b)=>at[a]-at[b]),out=[];
    let y=-Infinity;
    for(const i of order)out[i]=y=Math.max(at[i],y+gap,top);
    y=bottom+gap;
    for(const i of order.reverse())out[i]=y=Math.min(out[i],y-gap);
    return out;
  }
  // A result holds until the day it changes, so a quiet week is flat and never looks like slow growth.
  function held(points,to){
    const out=[[points[0][0]-DAY,0]];
    points.forEach(([day,v],i)=>{
      if(i&&day-points[i-1][0]>DAY)out.push([day-DAY,points[i-1][1]]);
      out.push([day,v]);
    });
    const last=points[points.length-1];
    if(last[0]<to)out.push([to,last[1]]);
    return out;
  }
  function valueAt(points,day){
    let a=0,b=points.length-1,v;
    while(a<=b){const m=(a+b)>>1;if(points[m][0]<=day){v=points[m][1];a=m+1}else b=m-1}
    return v;
  }
  const pen=document.createElement?.('canvas').getContext?.('2d');
  function wide(text,font){if(!pen)return text.length*8;pen.font=font;return pen.measureText(text).width}

  // Pointer, touch and arrow keys all move the same cursor. At most one redraw per frame.
  function follow(host,{count,at,show,hide,pick}){
    let frame=0,now=-1,touch=false;
    const clear=()=>{cancelAnimationFrame(frame);frame=0;now=-1;hide()};
    host.onpointermove=e=>{touch=e.pointerType==='touch';const x=e.clientX,y=e.clientY;
      if(!frame)frame=requestAnimationFrame(()=>{frame=0;const r=host.getBoundingClientRect();show(now=at(x-r.left),y-r.top)})};
    host.onpointerdown=e=>{touch=e.pointerType==='touch'};
    host.onpointerleave=host.onblur=clear;
    host.onclick=e=>{
      if(e.target.closest('button'))return;
      const r=host.getBoundingClientRect();
      show(now=at(e.clientX-r.left),e.clientY-r.top);
      if(!touch)pick?.(now);
    };
    host.onkeydown=e=>{
      if(e.target!==host)return;
      if(e.key==='Escape')clear();
      if(e.key==='Enter'&&now>=0)pick?.(now);
      if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
        e.preventDefault();
        now=now<0?count-1:Math.max(0,Math.min(count-1,now+(e.key==='ArrowLeft'?-1:1)));
        show(now);
      }
    };
  }
  function place(tip,x,width){
    tip.hidden=false;
    const room=tip.offsetWidth;
    tip.style.transform=`translateX(${Math.max(0,x+room+14<=width?x+14:x-room-14)}px)`;
  }

  function compare(host,o){
    const W=host.clientWidth,H=host.clientHeight,lines=o.lines.filter(l=>l.points.length);
    if(!W||!H||!lines.length)return;
    host.drawnSize=W+'x'+H;
    const from=Math.min(...lines.map(l=>l.points[0][0]))-DAY,to=Math.max(...lines.map(l=>l.points[l.points.length-1][0]));
    const all=lines.flatMap(l=>l.points.map(p=>p[1]));
    let low=0,high=0;for(const v of all){if(v<low)low=v;if(v>high)high=v}
    const {lo,hi,marks}=scale(low,high,H<260?4:5);
    const named=lines.filter(l=>!l.plain),tags=W>=600&&named.length>0;
    const room=tags?Math.min(168,Math.max(...named.map(l=>Math.max(wide(l.name,'600 14px Inter,sans-serif'),wide(o.format(l.points[l.points.length-1][1]),'500 13px Inter,sans-serif')))))+34:12;
    const left=Math.max(...marks.map(v=>o.compact(v).length))*7+14,right=W-room,top=12,bottom=H-30;
    const x=t=>left+(t-from)/(to-from)*(right-left),y=v=>top+(hi-v)/(hi-lo)*(bottom-top);
    let svg=marks.map(v=>`<path class="gridmark${v?'':' zero'}" d="M${left} ${px(y(v))}H${px(right)}"/><text x="${left-12}" y="${px(y(v)+4)}" text-anchor="end">${o.compact(v)}</text>`).join('');
    const axis=dates(from,to,Math.max(2,Math.floor((right-left)/76)));
    for(const t of axis.days){if(t<from+DAY*.5&&axis.unit==='day'&&to-from<=DAY)continue;svg+=`<text x="${px(Math.max(left+14,Math.min(right,x(t))))}" y="${H-5}" text-anchor="${t===to&&tags?'end':'middle'}">${o.escape(o.dateText(t,axis.unit))}</text>`}
    const ends=lines.map(l=>y(l.points[l.points.length-1][1]));
    svg+=`<g class="${o.reveal?'drawn':''}">`+lines.map((l,i)=>({l,i})).reverse().map(({l,i})=>{
      const d='M'+held(l.points,to).map(([t,v])=>px(x(t))+' '+px(y(v))).join('L');
      return `<g class="curve${l.plain?' plain':''}" data-curve="${o.escape(l.id)}" style="--c:${l.color}"><path class="halo" d="${d}"/><path d="${d}"/><circle cx="${px(right)}" cy="${px(ends[i])}" r="4.5"/></g>`}).join('')+'</g>';
    let labels='';
    if(tags){
      const both=named.length*37<=bottom-top+14,gap=both?37:20,half=both?17:9;
      const own=named.map(l=>ends[lines.indexOf(l)]),put=spread(own,gap,top+half-8,bottom-half+12);
      svg+=named.map((l,i)=>`<path class="lead" data-curve="${o.escape(l.id)}" style="--c:${l.color}" d="M${px(right+8)} ${px(own[i])}L${px(right+20)} ${px(put[i])}"/>`).join('');
      labels=named.map((l,i)=>`<button type="button" class="curve-tag" data-curve="${o.escape(l.id)}" data-plan="${o.escape(l.id)}" style="left:${px(right+25)}px;top:${px(put[i])}px;max-width:${room-25}px"><b>${o.escape(l.name)}</b>${both?`<small class="${o.tone(l.points[l.points.length-1][1])}">${o.format(l.points[l.points.length-1][1])}</small>`:''}</button>`).join('');
    }
    host.innerHTML=`<svg aria-hidden="true" width="${W}" height="${H}">${svg}<g class="cursor"></g></svg>${labels}<div class="plot-tip" hidden></div>`;
    const cursor=host.querySelector('.cursor'),tip=host.querySelector('.plot-tip'),days=[...new Set(lines.flatMap(l=>l.points.map(p=>p[0])))].sort((a,b)=>a-b);
    let near=null,lit=null;
    host.focusLine=id=>{
      const known=id!=null&&lines.some(l=>l.id===id);
      if(lit===(lit=known?id:null))return;
      host.classList.toggle('focus',known);
      for(const el of host.querySelectorAll('[data-curve]'))el.classList.toggle('on',known&&el.dataset.curve===id);
    };
    follow(host,{count:days.length,
      at:left0=>{const t=from+(left0-left)/(right-left)*(to-from);let a=0,b=days.length-1;while(a<b){const m=(a+b)>>1;if((days[m]+days[m+1])/2<t)a=m+1;else b=m}return a},
      show(i,py){
        const day=days[i],here=lines.map(l=>({l,v:valueAt(l.points,day)})).filter(r=>r.v!==undefined).sort((a,b)=>b.v-a.v);
        near=null;
        if(py!==undefined){const best=here.map(r=>[Math.abs(y(r.v)-py),r.l]).sort((a,b)=>a[0]-b[0])[0];if(best&&best[0]<46)near=best[1].id}
        host.focusLine(near);
        cursor.innerHTML=`<path d="M${px(x(day))} ${top}V${bottom}" stroke="var(--text-3)" stroke-dasharray="4 4"/>`+here.filter(r=>!r.l.plain||r.l.id===near).map(r=>`<circle cx="${px(x(day))}" cy="${px(y(r.v))}" r="4" style="fill:${r.l.color}"/>`).join('');
        tip.innerHTML=`<small>${o.escape(o.dateText(day,'full'))}</small>`+here.slice(0,8).map(r=>`<div class="${r.l.id===near?'on':''}"><i style="background:${r.l.color}"></i><span>${o.escape(r.l.name)}</span><b>${o.format(r.v)}</b></div>`).join('');
        place(tip,x(day),right);
      },
      hide(){cursor.innerHTML='';tip.hidden=true;near=null;host.focusLine(null)},
      pick:()=>{if(near!=null)o.onPick(near)}
    });
  }

  // One bar, rounded at the end that carries the value.
  function bar(x,w,zero,end){
    const r=Math.min(w/2,4,Math.abs(end-zero)),s=end<zero?1:-1;
    return w<5?`M${px(x)} ${px(zero)}V${px(end)}h${px(w)}V${px(zero)}Z`:
      `M${px(x)} ${px(zero)}V${px(end+s*r)}q0 ${px(-s*r)} ${px(r)} ${px(-s*r)}h${px(w-2*r)}q${px(r)} 0 ${px(r)} ${px(s*r)}V${px(zero)}Z`;
  }
  function trades(host,o){
    const W=host.clientWidth,H=host.clientHeight,n=o.rows.length;
    if(!W||!H||!n)return;
    host.drawnSize=W+'x'+H;
    let sum=0,peak=0,low=0,high=0,worst=0,best=0;
    const at=o.rows.map(r=>{sum+=r.v;peak=Math.max(peak,sum);low=Math.min(low,sum);high=Math.max(high,sum);best=Math.max(best,r.v);worst=Math.min(worst,r.v);return {sum,peak}});
    const tall=H>=300,strip=tall?84:62,bottom=H-26,stripTop=bottom-strip,top=12,floor=stripTop-(tall?44:36);
    const {lo,hi,marks}=scale(low,high,tall?4:3),reach=Math.max(best,-worst)||1;
    const left=Math.max(...marks.map(v=>o.compact(v).length),o.compact(best).length,o.compact(worst).length)*7+14,right=W-12;
    // A young strategy keeps empty places for the trades to come, so one trade never fills the whole chart.
    const places=Math.max(n,o.places||1),band=(right-left)/places,x=i=>left+band*(i+.5);
    const y=v=>top+(hi-v)/(hi-lo)*(floor-top),up=best>0?best:0,down=worst<0?-worst:0,part=strip/((up+down)||1),zero=stripTop+up*part,yb=v=>zero-v*part;
    let svg=marks.map(v=>`<path class="gridmark${v?'':' zero'}" d="M${left} ${px(y(v))}H${right}"/><text x="${left-12}" y="${px(y(v)+4)}" text-anchor="end">${o.compact(v)}</text>`).join('');
    svg+=`<path class="gridmark zero" d="M${left} ${px(zero)}H${right}"/><text class="strip-name" x="${left}" y="${px(stripTop-12)}">${o.escape(o.words.each)}</text>`;
    if(up*part>18||!down)svg+=`<text x="${left-12}" y="${px(yb(up)+10)}" text-anchor="end">${o.compact(up)}</text>`;
    if(down*part>18||!up)svg+=`<text x="${left-12}" y="${px(yb(-down))}" text-anchor="end">${o.compact(-down)}</text>`;
    // Beyond one trade per pixel, each column keeps its extremes: the same picture with far less to draw.
    let keep=at.map((_,i)=>i);
    const columns=Math.floor(right-left);
    if(n>columns*2){
      const some=new Set([n-1]),size=n/columns;
      for(let c=0;c<columns;c++){
        const a=Math.floor(c*size),b=Math.min(n,Math.floor((c+1)*size));let l=a,h=a,g=a,w=a;
        for(let i=a;i<b;i++){if(at[i].sum<at[l].sum)l=i;if(at[i].sum>at[h].sum)h=i;if(o.rows[i].v>o.rows[g].v)g=i;if(o.rows[i].v<o.rows[w].v)w=i}
        [a,l,h,g,w].forEach(i=>some.add(i));
      }
      keep=[...some].sort((a,b)=>a-b);
    }
    const line=`M${left} ${px(y(0))}L`+keep.map(i=>px(x(i))+' '+px(y(at[i].sum))).join('L');
    const crest=keep.map(i=>px(x(i))+' '+px(y(at[i].peak)));
    const id='fade-'+host.id,end=x(n-1);
    const size=Math.max(1,Math.min(34,band*.62)),bars=[[],[]];
    for(const i of keep){const v=o.rows[i].v;if(v)bars[v>0?0:1].push(bar(x(i)-size/2,size,zero,Math.abs(yb(v)-zero)<1.5?zero-Math.sign(v)*1.5:yb(v)))}
    svg+=`<defs><linearGradient id="${id}" x2="0" y2="1"><stop style="stop-color:${o.color}" stop-opacity=".26"/><stop offset="1" style="stop-color:${o.color}" stop-opacity=".02"/></linearGradient></defs>`;
    for(let i=n;i<places;i++)svg+=`<circle class="place" cx="${px(x(i))}" cy="${px(zero)}" r="2"/>`;
    svg+=`<g class="${o.reveal?'drawn':''}" style="--c:${o.color}"><path d="${line}L${px(end)} ${px(y(0))}Z" fill="url(#${id})"/>`+
      (n>1?`<path class="dip" d="M${left} ${px(y(0))}L${crest.join('L')}L${keep.slice().reverse().map(i=>px(x(i))+' '+px(y(at[i].sum))).join('L')}Z"/><path class="crest" d="M${left} ${px(y(0))}L${crest.join('L')}"/>`:'')+
      `<path class="main" d="${line}"/>${n<=40?at.slice(0,-1).map((p,i)=>`<circle class="step" cx="${px(x(i))}" cy="${px(y(p.sum))}" r="2.6"/>`).join(''):''}<circle class="end" cx="${px(end)}" cy="${px(y(at[n-1].sum))}" r="5"/>`+
      `<path class="bar-up" d="${bars[0].join('')}"/><path class="bar-down" d="${bars[1].join('')}"/></g>`;
    const shown=Math.min(n,Math.max(1,Math.floor((end-left)/74)+1));
    let before='';
    for(let k=0;k<shown;k++){
      const i=shown===1?n-1:Math.round(k*(n-1)/(shown-1)),text=o.rows[i].short;
      if(text===before)continue;before=text;
      svg+=`<text x="${px(Math.max(left+12,Math.min(right-14,x(i))))}" y="${H-5}" text-anchor="middle">${o.escape(text)}</text>`;
    }
    host.innerHTML=`<svg aria-hidden="true" width="${W}" height="${H}">${svg}<g class="cursor"></g></svg><div class="plot-tip" hidden></div>`;
    const cursor=host.querySelector('.cursor'),tip=host.querySelector('.plot-tip');
    follow(host,{count:n,at:p=>Math.max(0,Math.min(n-1,Math.round((p-left)/band-.5))),
      show(i){
        const r=o.rows[i],{sum,peak}=at[i];
        cursor.innerHTML=`<path d="M${px(x(i))} ${top}V${bottom}" stroke="var(--text-3)" stroke-dasharray="4 4"/><circle cx="${px(x(i))}" cy="${px(y(sum))}" r="4.5" style="fill:${o.color}"/>`;
        tip.innerHTML=`<small>${o.escape(r.full)}</small><div><span>${o.escape(o.words.one)}</span><b class="${r.v>0?'gain':r.v<0?'drop':''}">${o.format(r.v)}</b></div><div><span>${o.escape(o.words.sum)}</span><b>${o.format(sum)}</b></div>`+(peak-sum>1e-9?`<div><span>${o.escape(o.words.below)}</span><b>${o.format(sum-peak)}</b></div>`:'');
        place(tip,x(i),W);
      },
      hide(){cursor.innerHTML='';tip.hidden=true},
      pick:i=>o.onPick?.(i)
    });
  }
  scope.TBCurves={compare,trades,scale,dates,spread,held,valueAt};
})(globalThis);
