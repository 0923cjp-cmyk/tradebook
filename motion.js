/* Movement that explains a change: what was selected, where a card went, which number moved.
   Everything runs on transforms and opacity, stops for people who prefer less motion, and the
   background rests when the device cannot keep up. */
(function(scope){
  'use strict';
  const quiet=matchMedia('(prefers-reduced-motion: reduce)'),root=document.documentElement;
  const SPRING='cubic-bezier(.32,.72,0,1)';
  const still=()=>quiet.matches||root.classList.contains('calm');

  // Once per frame: every measurement first, then every change, so the page is laid out only once.
  const jobs=new Set();
  let frame=0;
  function later(job){
    jobs.add(job);
    frame||=requestAnimationFrame(()=>{
      frame=0;
      const now=[...jobs];jobs.clear();
      for(const write of now.map(read=>read()))write?.();
    });
  }

  // One highlight per group slides from the old choice to the new one.
  function slide(group){
    const mark=document.createElement('span');
    mark.className='thumb';mark.setAttribute('aria-hidden','true');
    group.prepend(mark);group.classList.add('sliding');
    let shown=false;
    function place(){
      const on=[...group.children].find(el=>el!==mark&&(el.matches('.active')||el.getAttribute('aria-pressed')==='true'));
      const w=on?.offsetWidth,h=on?.offsetHeight,x=on?.offsetLeft,y=on?.offsetTop;
      return ()=>{
        if(!w){mark.style.opacity=0;shown=false;return}
        if(!shown){mark.style.transition='none';requestAnimationFrame(()=>requestAnimationFrame(()=>{mark.style.transition=''}))}
        shown=true;
        mark.dataset.value=on.dataset.value||'';
        Object.assign(mark.style,{opacity:1,width:w+'px',height:h+'px',transform:`translate(${x}px,${y}px)`});
      };
    }
    const soon=()=>later(place);
    new MutationObserver(soon).observe(group,{subtree:true,attributes:true,attributeFilter:['class','aria-pressed','hidden']});
    const size=new ResizeObserver(()=>{shown=false;soon()});size.observe(group);
    for(const el of group.children)if(el!==mark)size.observe(el);
  }

  // When a window change moves cards into other columns, each card arrives from the side it was on.
  // The distance is short, so cards never pass over one another.
  const cards=()=>[...document.querySelectorAll('.view.active :is(.tile,.panel,.stat-card,.strat-card,.calendar-wrap,.week-summary)')];
  function layout(){
    const boxes=new Map(cards().map(el=>{
      let x=0,y=0;for(let n=el;n;n=n.offsetParent){x+=n.offsetLeft;y+=n.offsetTop}
      return [el,{x,y}];
    }));
    const lefts=[...new Set([...boxes.values()].map(b=>b.x))].sort((a,b)=>a-b);
    return {boxes,shape:[...boxes.values()].map(b=>lefts.indexOf(b.x)).join('')};
  }
  let last=null;
  function measure(){last=layout()}
  function settle(){
    const now=layout(),moves=[];
    if(last&&!still()&&now.shape!==last.shape&&now.shape.length===last.shape.length)for(const [el,box] of now.boxes){
      const was=last.boxes.get(el);if(!was)continue;
      const dx=was.x-box.x,dy=was.y-box.y;
      const near=v=>Math.max(-36,Math.min(36,v));
      if(dx||dy)moves.push(()=>el.animate([{transform:`translate(${near(dx)}px,${near(dy)}px)`,opacity:0},{transform:'none',opacity:1}],{duration:480,easing:SPRING}));
    }
    last=now;
    return ()=>moves.forEach(move=>move());
  }

  // Sheets on a phone follow the finger and close when pulled down.
  function pull(e){
    if(innerWidth>800||e.button)return;
    const grip=e.target.closest('.modal-header,#rail');
    if(!grip||e.target.closest('input,select,a')||(grip.id!=='rail'&&e.target.closest('button')))return;
    const sheet=grip.id==='rail'?grip:grip.closest('.modal,.sheet');
    if(!sheet)return;
    const from=e.clientY;let dy=0,at=e.timeStamp,speed=0,moved=false;
    function move(ev){
      if(ev.pointerId!==e.pointerId)return;
      const next=ev.clientY-from;
      speed=(next-dy)/Math.max(1,ev.timeStamp-at);at=ev.timeStamp;dy=next;
      if(!moved){if(Math.abs(dy)<7)return;moved=true;sheet.style.transition='none'}
      sheet.style.transform=`translateY(${dy>0?dy:dy/8}px)`;
    }
    function end(ev){
      if(ev.pointerId!==e.pointerId)return;
      for(const [type,f] of [['pointermove',move],['pointerup',end],['pointercancel',end]])removeEventListener(type,f);
      if(!moved)return;
      addEventListener('click',stop,{capture:true,once:true});setTimeout(()=>removeEventListener('click',stop,true),60);
      sheet.style.transition='';sheet.style.transform='';
      if(ev.type==='pointerup'&&(dy>Math.min(160,sheet.offsetHeight*.3)||speed>.6&&dy>24))
        (grip.id==='rail'?document.getElementById('shade'):sheet.querySelector('.modal-header button'))?.click();
    }
    const stop=ev=>{if(ev.isTrusted){ev.stopPropagation();ev.preventDefault()}};
    for(const [type,f] of [['pointermove',move],['pointerup',end],['pointercancel',end]])addEventListener(type,f);
  }

  // Whole-page changes cross-fade in one step.
  function swap(change,kind){
    if(still()||document.hidden||!document.startViewTransition)return change();
    root.dataset.swap=kind;
    const view=document.startViewTransition(change);
    view.finished.finally(()=>delete root.dataset.swap);
    view.ready.catch(()=>{});
    return view;
  }

  // A figure counts from its previous value, so the eye sees the difference. First sight is immediate.
  const figures=new WeakMap();
  function roll(el,to,format){
    const was=figures.get(el);
    cancelAnimationFrame(was?.frame);
    if(!was||was.to===to||still()||document.hidden||!Number.isFinite(to)||!Number.isFinite(was.to)){el.textContent=format(to);figures.set(el,{to});return}
    const state={to,at:was.now??was.to},from=state.at,start=performance.now();
    figures.set(el,state);
    (function step(now){
      const t=Math.min(1,Math.max(0,(now-start)/480)),k=1-Math.pow(1-t,4);
      state.now=from+(to-from)*k;
      el.textContent=format(t<1?state.now:to);
      if(t<1)state.frame=requestAnimationFrame(step);else delete state.now;
    })(start);
  }
  function grow(el,key,from,to){
    if(from!==undefined&&from!==to&&!still())el.animate([{[key]:from},{[key]:to}],{duration:480,easing:SPRING});
  }

  // Sampled once the page has settled: below about 48 frames a second, the background stops moving.
  function watchFrames(){
    if(quiet.matches)return;
    const gaps=[];let before=0;
    requestAnimationFrame(function tick(now){
      if(document.hidden){before=0;gaps.length=0}
      else{if(before)gaps.push(now-before);before=now}
      if(gaps.length<50)return requestAnimationFrame(tick);
      if(gaps.sort((a,b)=>a-b)[25]>21)root.classList.add('calm');
    });
  }

  function start(){
    document.querySelectorAll('.segments,.segment,.theme-toggle,.sidebar .nav,.tabbar').forEach(slide);
    addEventListener('resize',()=>{jobs.delete(measure);later(settle)});
    new MutationObserver(()=>{if(!jobs.has(settle))later(measure)}).observe(document.querySelector('.main'),{attributes:true,subtree:true,attributeFilter:['class','hidden']});
    addEventListener('pointerdown',pull);
    later(measure);
    setTimeout(watchFrames,2500);
    // Another window has the attention: leave the graphics card to it.
    const rest=()=>root.classList.toggle('away',!document.hasFocus());
    addEventListener('blur',rest);addEventListener('focus',rest);
  }
  scope.TBMotion={start,slide,swap,roll,grow,still};
})(window);
