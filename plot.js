/* Responsive SVG chart for the trading journal. Series share a categorical x axis. */
function plotJournalChart(host, {labels, series, bars, every, empty, reveal, split, format, compact, escape, onPick}) {
  const width = host.clientWidth, height = host.clientHeight;
  if (!width || !height) return;
  host.drawnSize = width+'x'+height;
  host.onpointermove = host.onpointerleave = host.onclick = host.onkeydown = null;
  if (!labels.length || !series.length) {
    host.innerHTML = '<div class="zero-plot">'+empty+'</div>';
    return;
  }
  const n = labels.length;
  let floor = 0, ceil = 0;
  for (const line of series) for (const num of line.data) {
    floor = Math.min(floor, num);
    ceil = Math.max(ceil, num);
  }
  if (ceil === floor) ceil = 1;
  const rawStep = (ceil - floor) / (height < 230 ? 4 : 5);
  const base = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const step = [1,1.25,1.5,2,2.5,3,4,5,6,8,10].find(s => s*base >= rawStep)*base;
  const hi = Math.ceil(ceil/step), lo = Math.floor(floor/step);
  const marks = Array.from({length:hi-lo+1}, (_,i) => (lo+i)*step);
  const left = Math.max(...marks.map(v => compact(v).length))*6.8+12;
  const right = width-11, top = 12, bottom = height-31;
  const gap = (right-left) / (bars ? n : Math.max(n-1,1));
  const x = i => n === 1 ? (left+right)/2 : left+gap*(i+(bars ? .5 : 0));
  const y = v => top+(hi*step-v)/(step*(hi-lo))*(bottom-top);
  const point = (i,v) => x(i).toFixed(2)+','+y(v).toFixed(2);
  // Beyond one point per pixel, keep each column's first, lowest, highest and last values: same picture, far less to draw.
  function thin(data) {
    const all = data.map((_,i)=>i), room = Math.floor((right-left)/1.5);
    if (data.length <= room*2) return all;
    const kept = [], size = data.length/room;
    for (let c=0;c<room;c++) {
      const from = Math.floor(c*size), to = Math.min(data.length,Math.floor((c+1)*size));
      let low = from, high = from;
      for (let i=from;i<to;i++) {if (data[i]<data[low]) low=i; if (data[i]>data[high]) high=i}
      for (const i of [...new Set([from,low,high,to-1])].sort((a,b)=>a-b)) kept.push(i);
    }
    return kept;
  }
  const id = 'fill-'+host.id;
  const color = series[0].color;
  // Split: profit above zero and loss below it each keep their own colour, in the line and under it.
  const turn = (y(0)-top)/(bottom-top), at = (offset,name,alpha) => '<stop offset="'+offset+'" stop-color="var(--'+name+')"'+(alpha===undefined?'':' stop-opacity="'+alpha+'"')+'/>';
  const span = 'gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="'+top+'" y2="'+bottom+'"';
  let markup = split
    ? '<defs><linearGradient id="'+id+'" '+span+'>'+at(0,'mint',.32)+at(turn,'mint',.03)+at(turn,'coral',.03)+at(1,'coral',.32)+'</linearGradient><linearGradient id="'+id+'-line" '+span+'>'+at(turn,'mint')+at(turn,'coral')+'</linearGradient></defs>'
    : '<defs><linearGradient id="'+id+'" x2="0" y2="1"><stop stop-color="'+color+'" stop-opacity=".25"/><stop offset="1" stop-color="'+color+'" stop-opacity=".015"/></linearGradient></defs>';
  for (const v of marks) {
    markup += '<path class="gridmark" d="M'+left+' '+y(v)+' H'+right+'"/><text x="'+(left-11)+'" y="'+(y(v)+4)+'" text-anchor="end">'+compact(v)+'</text>';
  }
  const numLabels = every ? Math.ceil(n/every) : Math.min(n,Math.max(2,Math.floor((right-left)/72)+1));
  for (let i=0;i<numLabels;i++) {
    const idx = every ? i*every : numLabels === 1 ? 0 : Math.round(i*(n-1)/(numLabels-1));
    const pos = Math.max(24, Math.min(width-24, x(idx)));
    markup += '<text x="'+pos+'" y="'+(height-5)+'" text-anchor="middle">'+escape(labels[idx].short)+'</text>';
  }
  markup += '<g class="'+(reveal?'drawn':'')+'">';
  if (bars) {
    const w = Math.min(34, Math.max(1,gap*.68));
    series[0].data.forEach((v,i) => {
      markup += '<rect x="'+(x(i)-w/2)+'" y="'+Math.min(y(v),y(0))+'" width="'+w+'" height="'+Math.max(1,Math.abs(y(0)-y(v)))+'" rx="'+Math.min(3,w/4)+'" fill="'+(v>0?'var(--mint)':v<0?'var(--coral)':'var(--text-3)')+'"/>';
    });
  } else {
    for (const line of series) {
      const points = thin(line.data).map(i => point(i,line.data[i]));
      const d = 'M'+points.join(' L');
      if (series.length===1) markup += '<path d="'+d+' L'+point(n-1,0)+' L'+point(0,0)+' Z" fill="url(#'+id+')"/>';
      markup += '<path d="'+d+'" fill="none" stroke="'+(split?'url(#'+id+'-line)':line.color)+'" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>';
      const last=line.data.length-1;
      const dot='cx="'+x(last)+'" cy="'+y(line.data[last])+'" fill="'+line.color+'"';
      markup += '<circle '+dot+' r="9" opacity=".14"/><circle '+dot+' r="4.8" stroke="var(--bg-1)" stroke-width="2"/>';
    }
  }
  markup += '</g>';
  host.innerHTML='<svg aria-hidden="true" width="'+width+'" height="'+height+'">'+markup+'<g class="cursor"></g></svg><div class="plot-tip" hidden></div>';
  const cursor = host.querySelector('.cursor'), tip = host.querySelector('.plot-tip');
  let idx = -1;
  function inspect(i) {
    i = Math.max(0, Math.min(n-1,i));
    if (i === idx) return;
    idx = i;
    const pos = x(idx);
    let html = '<path d="M'+pos+' '+top+' V'+bottom+'" stroke="var(--text-3)" stroke-dasharray="4 4"/>';
    let message = '<small>'+escape(labels[idx].full)+'</small>';
    for (const line of series) {
      if (idx >= line.data.length) continue;
      const ink = split ? (line.data[idx]<0?'var(--coral)':'var(--mint)') : line.color;
      html += '<circle cx="'+pos+'" cy="'+y(line.data[idx])+'" r="4.5" fill="'+ink+'" stroke="var(--bg-1)" stroke-width="2"/>';
      message += '<div><i style="background:'+ink+'"></i>'+escape(line.name)+' <b>'+format(line.data[idx])+'</b></div>';
    }
    cursor.innerHTML = html;
    tip.innerHTML = message;
    tip.hidden = false;
    const room = tip.offsetWidth;
    tip.style.transform = 'translateX('+Math.max(0,pos+room+14<=width ? pos+14 : pos-room-14)+'px)';
  }
  let frame = 0;
  function clear() {cancelAnimationFrame(frame);frame=0;idx=-1;cursor.innerHTML='';tip.hidden=true}
  function indexAt(e) {
    const px = e.clientX-host.getBoundingClientRect().left-left;
    return Math.round(px/gap-(bars?.5:0));
  }
  // At most one redraw per frame, however fast the pointer moves.
  host.onpointermove = e => {if (!frame) frame = requestAnimationFrame(() => {frame=0;inspect(indexAt(e))})};
  host.onpointerleave = host.onblur = clear;
  host.onkeydown = e => {
    if (e.key==='Escape') clear();
    if (e.key==='Enter' && idx>=0) onPick?.(idx);
    if (['ArrowRight','ArrowLeft'].includes(e.key)) {
      e.preventDefault();
      inspect(idx===-1 ? (e.key==='ArrowLeft' ? n-1 : 0) : idx+(e.key==='ArrowLeft'? -1:1));
    }
  };
  host.onclick = e => {
    inspect(indexAt(e));
    onPick?.(idx);
  };
}
