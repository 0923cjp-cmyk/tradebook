/* Futures prop firms and their offers, as listed on PropFirmMatch.
   Everything here was read from the firms' own pages there on the CHECKED day. An offer disappears by
   itself when it ends, and after STALE days without a new check no offer is shown at all.
   To update: change the rows and CHECKED. Logos live in firms.webp, in the order of this list. */
(function(scope){
  'use strict';
  const CHECKED='2027-01-01',STALE=21,CODE='JP',REF='a_aid=a2ky9';
  const HOME='https://propfirmmatch.com/futures?'+REF,CLAIM='https://help.propfirmmatch.com/en/articles/9854771-loyalty-program-on-prop-firm-match';
  // The community button stays hidden until this holds an invite, such as https://discord.gg/…
  const DISCORD='';
  const FIRMS=[
    {"id":"aquafunded-futures","name":"AquaFunded Futures","score":3.8,"votes":89,"kinds":"1i","max":750000,"apps":["Tradovate","Deepcharts","NinjaTrader","TradingView"],"noCN":1,"offers":[{"off":"35%","code":"MATCH","cn":"全部账户","en":"All accounts","own":1,"until":"2027-01-02T04:59:00Z"}]},
    {"id":"blueberry-futures","name":"Blueberry Futures","score":3,"votes":4,"kinds":"1","max":450000,"apps":["BlackArrow"],"offers":[{"off":"60%","code":"MATCH","cn":"Ascent 考核，出金后再送一个同等账户","en":"Ascent challenges, plus a free account of the same size after a payout","gift":1,"own":1},{"off":"60%","code":"MATCH","cn":"全部考核","en":"All evaluations","own":1}]},
    {"id":"blusky","name":"BluSky","score":5,"votes":1,"kinds":"12i","max":900000,"apps":["BlackArrow","Jigsaw Daytradr","Tradovate","MotiveWave","Quantower","Bookmap","Tradesea","ATAS Orderflow Trading","Tickblaze","ONYX","NinjaTrader","WealthCharts","Rithmic","Volumetrica Trading","Sierra Chart","TradingView"],"offers":[{"off":"$100","code":"MATCH","cn":"全部 Propel EOD 账户，一口价 $100","en":"All Propel EOD accounts for a flat $100","own":1,"until":"2027-01-02T04:59:59Z"},{"off":"-$300","code":"MATCH","cn":"Instant Funded 账户","en":"Instant Funded accounts","own":1,"until":"2027-01-02T04:59:59Z"},{"off":"-$120","code":"MATCH","cn":"$200K、$300K 的 Propel Static 账户","en":"$200K and $300K Propel Static accounts","own":1,"until":"2027-01-02T04:59:59Z"},{"off":"-$70","code":"MATCH","cn":"$150K 的 Propel Static 账户","en":"$150K Propel Static accounts","own":1,"until":"2027-01-02T04:59:59Z"},{"off":"20%","code":"MATCH","cn":"Direct 2 Funded 账户","en":"Direct 2 Funded accounts","own":1,"until":"2027-01-02T04:59:59Z"},{"off":"-$20","code":"MATCH","cn":"Launch 账户","en":"Launch accounts","own":1,"until":"2027-01-02T04:59:59Z"},{"off":"-$10","code":"MATCH","cn":"Orbit 账户","en":"Orbit accounts","own":1,"until":"2027-01-02T04:59:59Z"}]},
    {"id":"brightfunded-futures","name":"BrightFunded Futures","score":0,"votes":0,"kinds":"1","max":750000,"apps":["Tradovate","NinjaTrader","TradingView"],"offers":[]},
    {"id":"daytraders","name":"DayTraders","score":4.7,"votes":12,"kinds":"1i","max":4500000,"apps":["Jigsaw Daytradr","Finamark","MotiveWave","Quantower","Bookmap","ATAS Orderflow Trading","VolFix","R Trader Pro","WealthCharts","Sierra Chart","ArcTrader"],"noCN":1,"offers":[{"off":"bulk","code":"MATCH","cn":"EOD、Trail、Static 账户，买得越多折扣越大","en":"Buy more, save more on EOD, Trail and Static accounts","own":1}]},
    {"id":"e8-futures","name":"E8 Futures","score":4.7,"votes":22,"kinds":"1","max":1150000,"apps":["Tradovate","TradingView"],"noCN":1,"offers":[{"off":"35%","code":"MATCH","cn":"E8 Zero 账户","en":"E8 Zero accounts","own":1},{"off":"25%","code":"MATCH","cn":"E8 Signature 账户","en":"E8 Signature accounts","own":1}]},
    {"id":"earn2trade","name":"Earn2Trade","score":4.3,"votes":36,"kinds":"1","max":1000000,"apps":["BlackArrow","Jigsaw Daytradr","Finamark","Tradovate","Inside Edge Trader","MotiveWave","Deepcharts","Quantower","MultiCharts","Investor/RT","Trade Navigator","Bookmap","ATAS Orderflow Trading","QScalp","Photon","R Trader","QSI-Quick Screen Trading","VolFix","NinjaTrader","R Trader Pro","Scalp Tool","Sierra Chart","TradingView"],"offers":[]},
    {"id":"finotive-futures","name":"Finotive Futures","score":5,"votes":2,"kinds":"1i","max":1000000,"apps":["Tradovate","Deepcharts","Quantower","ATAS Orderflow Trading","NinjaTrader","TradingView"],"offers":[{"off":"60%","code":"NEW","cn":"Instant 账户","en":"Instant accounts"},{"off":"45%","code":"NEW","cn":"One Step 账户","en":"One Step accounts"}]},
    {"id":"ftmo-futures","name":"FTMO Futures","score":5,"votes":3,"kinds":"1","max":450000,"apps":["Tradovate","NinjaTrader","TradingView"],"noCN":1,"offers":[{"off":"20%","code":"MATCH","cn":"50K 的 Growth、Pro 计划，限新购","en":"50K Growth and Pro plans, new purchases only","own":1,"until":"2027-01-04T22:59:00Z"},{"off":"15%","code":"MATCH","cn":"全部 100K 账户，限前 3 单","en":"All 100K accounts, first 3 orders only","own":1,"until":"2027-01-04T16:00:00Z"},{"off":"10%","code":"MATCH","cn":"全部 150K 账户，限前 3 单","en":"All 150K accounts, first 3 orders only","own":1,"until":"2027-01-04T16:00:00Z"}]},
    {"id":"funded-family-one","name":"Funded Family One","score":3.3,"votes":94,"kinds":"1i","max":750000,"apps":["Tradovate","TruTik","NinjaTrader","WealthCharts","TradingView"],"offers":[{"off":"90%","code":"MATCH","cn":"Velocity、S2F Payday 账户。前 5 个减 90%，之后减 80%","en":"Velocity and S2F Payday accounts. 90% off the first 5, then 80%","own":1}]},
    {"id":"fundednext-futures","name":"FundedNext Futures","score":4.4,"votes":107,"kinds":"1","max":750000,"apps":["Tradovate","NinjaTrader","TradingView"],"offers":[]},
    {"id":"futureselite","name":"FuturesElite","score":3.7,"votes":29,"kinds":"1i","max":1500000,"apps":["Deepmap","Tradovate","Deepcharts","Quantower","ATAS Orderflow Trading","NinjaTrader","WealthCharts","Volumetrica Trading"],"offers":[]},
    {"id":"goat-funded-futures","name":"Goat Funded Futures","score":3.6,"votes":30,"kinds":"1i","max":4200000,"apps":["Deepmap","Tradovate","Deepcharts","Quantower","Tradesea","ATAS Orderflow Trading","Tickblaze","NinjaTrader","WealthCharts","TradingView"],"offers":[]},
    {"id":"hola-prime-futures","name":"Hola Prime Futures","score":3.1,"votes":10,"kinds":"1i","max":500000,"apps":["Tradovate","NinjaTrader","WealthCharts","TradingView"],"noCN":1,"offers":[]},
    {"id":"legends-trading","name":"Legends Trading","score":1,"votes":1,"kinds":"1","max":750000,"apps":["Tradovate","NinjaTrader","Rithmic","TradingView"],"offers":[{"off":"40%","code":"MATCH","cn":"Apprentice 账户，限首月","en":"Apprentice accounts, first month only","own":1,"until":"2027-01-04T04:59:00Z"},{"off":"25%","code":"MATCH","cn":"Elite 账户","en":"Elite accounts","own":1,"until":"2027-01-04T04:59:00Z"}]},
    {"id":"lucid-trading","name":"Lucid Trading","score":4.4,"votes":186,"kinds":"1i","max":750000,"apps":["Jigsaw Daytradr","Tradovate","MotiveWave","Quantower","MultiCharts","Bookmap","Tradesea","ATAS Orderflow Trading","NinjaTrader","R Trader Pro","Sierra Chart","TradingView"],"noPoints":1,"offers":[{"off":"30%","code":"VAULT","cn":"全部账户","en":"All accounts"}]},
    {"id":"my-funded-futures","name":"My Funded Futures","score":4.5,"votes":270,"kinds":"1","max":450000,"apps":["Tradovate","Deepcharts","Quantower","ATAS Orderflow Trading","NinjaTrader","DeepDom","Volumetrica Trading","TradingView","Hyperprop"],"noCN":1,"offers":[{"off":"50%","code":"CLUB","cn":"新用户全部账户，之后不限次数减 40%","en":"All accounts for new users, then 40% off with no limit"}]},
    {"id":"take-profit-trader","name":"Take Profit Trader","score":3.3,"votes":22,"kinds":"1","max":750000,"apps":["Jigsaw Daytradr","Finamark","Tradovate","MotiveWave","Quantower","MultiCharts","Investor/RT","Trade Navigator","Bookmap","ATAS Orderflow Trading","R Trader","VolFix","NinjaTrader","TradingView"],"offers":[{"off":"40%","code":"NOFEE40","cn":"全部考核，免激活费","en":"All evaluations, no activation fee"}]},
    {"id":"the-trading-pit-futures","name":"The Trading Pit Futures","score":4.3,"votes":12,"kinds":"12","max":750000,"apps":["Jigsaw Daytradr","Tradovate","MotiveWave","Deepcharts","Quantower","ATAS Orderflow Trading","R Trader","VolFix","NinjaTrader","R Trader Pro","Volsys","Sierra Chart","TradingView"],"offers":[]},
    {"id":"the5ers-futures","name":"The5ers Futures","score":4.4,"votes":9,"kinds":"1","max":375000,"apps":["BlackArrow"],"offers":[{"off":"10%","code":"MATCH10","cn":"全部账户。出金后返还额度，等于再送一个同等账户","en":"All accounts, plus credits worth a free account of the same size after a payout","gift":1,"own":1}]},
    {"id":"top-one-futures","name":"Top One Futures","score":4.7,"votes":112,"kinds":"1","max":4200000,"apps":["Tradovate","Deepcharts","BlackArrow Pro","NinjaTrader","WealthCharts","TradingView","Hyperprop"],"offers":[{"off":"bogo","code":"MATCH","cn":"Elite Access 账户买一送一，最多 20 个","en":"Buy 1, get 1 free on Elite Access, up to 20 accounts","gift":1,"own":1},{"off":"30%","code":"MATCH","cn":"$100K 至 $150K 的 Instant Sim Funded 账户","en":"$100K to $150K Instant Sim Funded accounts","own":1}]},
    {"id":"topstep","name":"Topstep","score":4.4,"votes":145,"kinds":"1","max":750000,"apps":["Quantower","TopstepX"],"offers":[]},
    {"id":"trade-the-pool","name":"Trade The Pool","score":4.8,"votes":5,"kinds":"1","max":450000,"apps":["TraderEvolution","TradingView"],"stocks":1,"offers":[{"off":"20%","code":"","cn":"全部账户，出金后再送一个同等账户。限首单，不含 $100K、$200K 的 Flex","en":"All accounts, plus a free account of the same size after a payout. First order only, $100K and $200K Flex excluded","gift":1,"own":1},{"off":"20%","code":"","cn":"$100K、$200K 购买力的 Flex 账户","en":"Flex accounts with $100K and $200K buying power","own":1}]},
    {"id":"tradeday","name":"TradeDay","score":4.5,"votes":19,"kinds":"1","max":750000,"apps":["Jigsaw Daytradr","Finamark","Tradovate","MotiveWave","Quantower","MultiCharts","EdgeProX","Bookmap","ATAS Orderflow Trading","OverCharts","VolFix","NinjaTrader","R Trader Pro","WealthCharts","Sierra Chart","TradingView"],"offers":[]},
    {"id":"tradeify","name":"Tradeify","score":4.5,"votes":230,"kinds":"1i","max":1200000,"apps":["Tradovate","Quantower","Tradesea","R Trader","NinjaTrader","WealthCharts","Sierra Chart","TradingView"],"noPoints":1,"offers":[{"off":"30%","code":"DEC","cn":"全部账户","en":"All accounts","until":"2027-01-02T04:59:00Z"}]},
    {"id":"traders-launch","name":"Traders Launch","score":4.8,"votes":75,"kinds":"1","max":1500000,"apps":["Quantower","Volumetrica Trading","TradingView","Hyperprop"],"offers":[{"off":"30%","code":"MATCH","cn":"全部考核","en":"All evaluations","own":1}]},
    {"id":"ylos-trading","name":"Ylos Trading","score":4.9,"votes":9,"kinds":"1i","max":6000000,"apps":["BlackArrow Pro","WealthCharts"],"offers":[{"off":"90%","code":"MATCH","cn":"Standard、Static Prime 账户","en":"Standard and Static Prime accounts","own":1},{"off":"70%","code":"MATCH","cn":"Freedom 账户","en":"Freedom accounts","own":1},{"off":"60%","code":"MATCH","cn":"No Activation 账户","en":"No Activation accounts","own":1},{"off":"40%","code":"MATCH","cn":"Instant Funding 账户","en":"Instant Funding accounts","own":1}]}
  ];
  FIRMS.forEach((f,i)=>{f.at=i});

  const TW={户:'戶',账:'帳',买:'買',卖:'賣',减:'減',额:'額',还:'還',价:'價',后:'後',费:'費',计:'計',划:'劃',单:'單',个:'個',折:'折',资:'資',从:'從',这:'這',开:'開',赠:'贈',续:'續',数:'數',总:'總',赢:'贏',锁:'鎖',选:'選',须:'須',限:'限',购:'購',审:'審',规:'規',则:'則',评:'評',启:'啟',现:'現',发:'發',证:'證',积:'積',领:'領',码:'碼',转:'轉',网:'網',为:'為',准:'準',们:'們',实:'實',间:'間',当:'當',经:'經',时:'時',对:'對',结:'結',动:'動',显:'顯',优:'優',类:'類',权:'權',营:'營',专:'專',属:'屬',链:'鏈',接:'接',获:'獲',内:'內',应:'應',认:'認',条:'條',区:'區',国:'國',团:'團',广:'廣',进:'進',财:'財',务:'務',风:'風',险:'險',过:'過',两:'兩',复:'複',标:'標',册:'冊',没:'沒',写:'寫',带:'帶',换:'換',与:'與',亏:'虧',产:'產',见:'見',别:'別',变:'變',试:'試',传:'傳',凭:'憑',仅:'僅',问:'問'};
  const tw=s=>s.replace(/[一-鿿]/g,c=>TW[c]||c);
  let ui,open=()=>{},show='all',wants=new Set();
  const say=(cn,en,other)=>ui.loc(cn,en,other??tw(cn));
  const esc=s=>ui.escape(String(s));
  const ico=n=>ui.icon(n);

  const fresh=now=>now-Date.parse(CHECKED+'T00:00:00+08:00')<STALE*864e5;
  const live=(f,now=Date.now())=>fresh(now)?f.offers.filter(o=>!o.until||Date.parse(o.until)>now):[];
  const groupOf=(f,now)=>{const list=live(f,now);return !list.length?'none':list[0].gift?'gift':list[0].own?'match':'open'};
  // A few reviews say little, so a score counts in proportion to how many people gave it.
  const trust=f=>(f.score*f.votes+3.6*18)/(f.votes+18);
  const linkTo=f=>'https://propfirmmatch.com/futures/prop-firms/'+f.id+'?'+REF;
  const logo=(f,size)=>`<i class="firm-logo" style="--x:${f.at%6};--y:${Math.floor(f.at/6)};--s:${size}px" role="img" aria-label="${esc(f.name)}"></i>`;
  const GROUPS=()=>[
    ['match',say('专属折扣','Exclusive offers'),say('PropFirmMatch 专属，结账填 MATCH','Only through PropFirmMatch. Enter MATCH at checkout')],
    ['gift',say('折扣加送账户','Discount and a free account'),say('买一送一，或者出金后再送一个','Buy one get one, or another account after a payout')],
    ['open',say('公开折扣','Public offers'),say('每家用自己的折扣码','Each firm has its own code')],
    fresh(Date.now())?['none',say('暂无折扣','No offer right now'),say('可以先看规则和真实评价','Rules and verified reviews are worth a look first')]:
      ['none',say('全部公司','All firms'),say('最新优惠请看各家页面','See each firm for its current offers')]
  ];
  const WANTS=()=>[
    ['tradovate',say('支持 Tradovate','Tradovate'),f=>f.apps.includes('Tradovate')],
    ['instant',say('直通资金','Instant funding'),f=>f.kinds.includes('i')],
    ['china',say('未限制中国','China not restricted'),f=>!f.noCN]
  ];

  function figure(o){
    if(o.off==='bulk')return [say('多买多减','Bulk'),''];
    if(o.off==='bogo')return [say('买一送一','BOGO'),''];
    if(o.off.startsWith('-$'))return ['−'+o.off.slice(1),''];
    if(o.off.startsWith('$'))return [o.off,say('一口价','flat')];
    return [o.off,'OFF'];
  }
  function ends(o){
    if(!o.until)return '';
    const d=new Date(o.until),hours=(d-Date.now())/36e5;
    const day=d.toLocaleDateString(document.documentElement.lang||'zh-CN',{month:'short',day:'numeric'}),time=d.toTimeString().slice(0,5);
    return `<span class="ends${hours<24?' soon':''}">${ico('Clock3')}${say(`${day} ${time} 截止`,`Ends ${day}, ${time}`)}</span>`;
  }
  const copyButton=(code,kind='')=>`<button type="button" class="code ${kind}" data-copy="${esc(code)}" aria-label="${say('复制折扣码','Copy code')} ${esc(code)}"><b>${esc(code)}</b>${ico('Copy')}</button>`;
  const moneyShort=n=>n>=1e6?'$'+ +(n/1e6).toFixed(2)+'M':'$'+Math.round(n/1e3)+'K';

  function card(f){
    const list=live(f),[first,...rest]=list,many=f.votes>=10;
    const kinds=[f.kinds.includes('1')&&say('一步考核','1 step'),f.kinds.includes('2')&&say('两步考核','2 steps'),f.kinds.includes('i')&&say('直通资金','Instant')].filter(Boolean);
    const known=['Tradovate','NinjaTrader','TradingView','Quantower'],apps=[...known.filter(a=>f.apps.includes(a)),...f.apps.filter(a=>!known.includes(a))];
    const notes=[
      f.noCN&&`<span class="warn">${ico('TriangleAlert')}${say('限制地区含中国','Restricted in China')}</span>`,
      f.stocks&&`<span>${say('主做股票和 ETF','Mainly stocks and ETFs')}</span>`,
      f.noPoints&&first&&`<span>${say('不参与积分','No loyalty points')}</span>`
    ].filter(Boolean).join('');
    const line=o=>{const [n,unit]=figure(o);return `<li><b>${n}${unit==='OFF'?'':unit?' '+unit:''}</b><span>${esc(say(o.cn,o.en))}</span></li>`};
    const [big,unit]=first?figure(first):[];
    return `<article class="firm-card${first?'':' bare'}">
      <header>${logo(f,54)}<div><h3>${esc(f.name)}</h3>
        <p class="stars">${many?`${ico('Star')}<b>${f.score.toFixed(1)}</b><span>${say(f.votes+' 条评价',f.votes+' reviews')}</span>`:`<span>${say('评价不足 10 条','Fewer than 10 reviews')}</span>`}</p></div>
        ${first?`<strong class="off${/^[\d−$]/.test(big)?'':' word'}">${big}${unit?`<small>${unit}</small>`:''}</strong>`:''}
      </header>
      ${first?`<p class="terms">${esc(say(first.cn,first.en))}</p>`:''}
      ${rest.length?`<details><summary>${say(`还有 ${rest.length} 个优惠`,`${rest.length} more offer${rest.length>1?'s':''}`)}${ico('ChevronDown')}</summary><ul>${rest.map(line).join('')}</ul></details>`:''}
      <dl class="facts"><div><dt>${say('账户','Program')}</dt><dd>${kinds.join(say('、',', '))}${say('，最高 ',', up to ')}${moneyShort(f.max)}</dd></div>
        <div title="${esc(f.apps.join(', '))}"><dt>${say('平台','Platform')}</dt><dd>${esc(apps.slice(0,2).join(say('、',', ')))}${apps.length>2?say(` 等 ${apps.length} 个`,` +${apps.length-2}`):''}</dd></div></dl>
      ${notes||first?.until?`<p class="notes">${first?ends(first):''}${notes}</p>`:''}
      <footer>${first?(first.code?copyButton(first.code):`<span class="code none">${say('自动减，不用填码','Applied automatically')}</span>`):''}
        <a class="btn ${first?'primary':''}" href="${linkTo(f)}" target="_blank" rel="noopener sponsored">${first?say('去领优惠','Get offer'):say('看详情','Details')}${ico('ArrowUpRight')}</a></footer>
    </article>`;
  }

  function sortedSets(now){
    // Readers of Simplified Chinese see the firms open to China first; the others keep their tag and follow.
    const shut=f=>f.noCN?say(1,0,0):0;
    const sorted=[...FIRMS].sort((a,b)=>shut(a)-shut(b)||trust(b)-trust(a));
    return {sorted,sets:new Map(['match','gift','open','none'].map(key=>[key,sorted.filter(f=>groupOf(f,now)===key)]))};
  }
  // Only the list changes with a filter, so the bar keeps its place and its moving highlight.
  function drawList(){
    const {sets}=sortedSets(Date.now()),tests=WANTS(),match=f=>tests.every(([key,,test])=>!wants.has(key)||test(f));
    document.getElementById('firm-list').innerHTML=GROUPS().filter(([key])=>show==='all'||show===key).map(([key,name,about])=>{
      const list=sets.get(key).filter(match);
      return list.length?`<section class="firm-group"><div class="group-head"><h2>${name}<span>${list.length}</span></h2><p>${about}</p></div><div class="firm-grid">${list.map(card).join('')}</div></section>`:'';
    }).join('')||`<div class="blank-state">${say('没有同时符合这些条件的公司','No firm meets all of these','沒有同時符合這些條件的公司')}<button type="button" class="btn" data-want="">${say('清除条件','Clear filters','清除條件')}</button></div>`;
    for(const b of document.querySelectorAll('[data-firms]'))b.setAttribute('aria-pressed',show===b.dataset.firms);
    for(const b of document.querySelectorAll('.firm-wants [data-want]')){
      const on=wants.has(b.dataset.want);
      b.setAttribute('aria-pressed',on);b.querySelector('use').setAttribute('href','#ic-'+(on?'Check':'Plus'));
    }
  }
  function draw(){
    const host=document.getElementById('firms');
    if(!host)return;
    const now=Date.now(),groups=GROUPS(),tests=WANTS(),{sorted,sets}=sortedSets(now);
    if(show!=='all'&&!sets.get(show).length)show='all';
    const total=FIRMS.filter(f=>live(f,now).length).length;
    const day=new Date(CHECKED+'T12:00:00+08:00').toLocaleDateString(document.documentElement.lang||'zh-CN',{year:'numeric',month:'long',day:'numeric'});
    host.innerHTML=`<section class="pass pass-wide">
        <div class="pass-main"><h2>${say('买考核之前，先拿折扣','Get the discount before you buy')}</h2>
          <p>${total?say(`${FIRMS.length} 家期货自营公司，${total} 家现在有优惠。评分、平台和限制地区都列在卡片上。`,`${FIRMS.length} futures prop firms, ${total} with an offer today. Ratings, platforms and restricted regions are on each card.`):say(`${FIRMS.length} 家期货自营公司的评分、平台和限制地区。优惠以官网为准。`,`Ratings, platforms and restricted regions of ${FIRMS.length} futures prop firms. See each site for current offers.`)}</p>
          <ol><li>${say('挑一家，从卡片进去','Pick a firm and open it from its card')}</li><li>${say('结账时填卡片上的折扣码','Enter the code on the card at checkout')}</li><li>${say(`上传凭证领积分，首次购买用 ${CODE} 翻倍`,`Claim loyalty points. ${CODE} doubles them on a first purchase`)}</li></ol>
          <div class="pass-wall" aria-hidden="true">${sorted.slice().sort((a,b)=>(groupOf(a,now)==='none')-(groupOf(b,now)==='none')).map(f=>logo(f,42)).join('')}</div></div>
        <div class="pass-code"><span>${say('推荐码','Referral code')}</span><b class="foil">${CODE}</b><p>${say('首次购买，积分翻倍','Double points on your first purchase')}</p>
          <button type="button" class="pass-copy" data-copy="${CODE}">${ico('Copy')}<span>${say('复制','Copy')}</span></button>
          <a href="${CLAIM}" target="_blank" rel="noopener">${say('积分怎么领','How points work')}</a></div>
      </section>
      <p class="ad-note"><b>${say('推广','Ad')}</b>${say(`从这里购买，本站可能获得佣金。优惠核对于 ${day}，以结账页为准。`,`We may earn a commission on purchases made from here. Offers checked ${day}. The checkout page decides.`)}</p>
      <div class="firm-bar">
        <div class="segments firm-tabs" role="group" aria-label="${say('按优惠分类','Filter by offer')}">${[['all',say('全部','All'),FIRMS.length],...groups.filter(([key])=>total||key!=='none').map(([key,name])=>[key,name,sets.get(key).length])].filter(([,,n])=>n).map(([key,name,n])=>`<button type="button" data-firms="${key}" aria-pressed="${show===key}">${name}<small>${n}</small></button>`).join('')}</div>
        <div class="firm-wants">${tests.map(([key,name])=>`<button type="button" data-want="${key}" aria-pressed="${wants.has(key)}">${ico(wants.has(key)?'Check':'Plus')}${name}</button>`).join('')}</div>
      </div>
      <div id="firm-list"></div>
      <p class="risk-note">${say('自营考核有亏损和淘汰的风险。规则、限制地区和出金条件请以各公司官网为准，以上不是投资建议。','Evaluations can be failed and fees lost. Rules, restricted regions and payout terms are set by each firm. This is not investment advice.')}</p>`;
    drawList();
    scope.TBMotion?.slide(host.querySelector('.firm-tabs'));
  }

  // The pass in the sidebar: the best-reviewed firms with an offer, and the code.
  function pass(){
    const host=document.getElementById('promo');
    if(!host)return;
    const now=Date.now(),best=[...FIRMS].sort((a,b)=>trust(b)-trust(a)),offer=best.filter(f=>live(f,now).length),faces=(offer.length>3?offer:best).slice(0,4);
    host.innerHTML=`<button type="button" class="promo-open" data-view="firms" aria-label="${say('自营公司优惠','Prop firm offers')}"></button>
      <div class="promo-top"><strong>${say('自营公司优惠','Prop firm offers')}</strong><small>${say('推广','Ad')}</small></div>
      <div class="promo-faces" aria-hidden="true">${faces.map(f=>logo(f,32)).join('')}<span>+${FIRMS.length-faces.length}</span></div>
      <div class="promo-code"><div><small>${say('推荐码','Code')}</small><b class="foil">${CODE}</b></div><button type="button" data-copy="${CODE}" aria-label="${say('复制推荐码','Copy code')} ${CODE}">${ico('Copy')}<span>${say('复制','Copy')}</span></button></div>
      <p>${say('首次购买，积分翻倍','Double points, first purchase')}</p>`;
    for(const el of document.querySelectorAll('[data-discord]')){el.hidden=!DISCORD;if(DISCORD)el.href=DISCORD}
  }

  async function copy(text){
    try{await navigator.clipboard.writeText(text)}
    catch{
      const t=document.createElement('textarea');t.value=text;t.style.cssText='position:fixed;opacity:0';
      document.body.append(t);t.select();
      const done=document.execCommand('copy');t.remove();
      if(!done)return ui.notify(say('没能复制，请手动输入 ','Could not copy. Type ')+text,'error');
    }
    ui.notify(say('已复制 ','Copied ')+text,'success');
  }

  function start(tools){
    ui=tools;open=tools.open;
    pass();
    document.addEventListener('click',e=>{
      const b=e.target.closest('button');
      if(!b)return;
      if(b.dataset.copy)copy(b.dataset.copy);
      else if(b.matches('.promo-open'))open();
      else if(b.dataset.firms){show=b.dataset.firms;drawList();b.scrollIntoView({block:'nearest',inline:'center',behavior:'smooth'})}
      else if(b.dataset.want!==undefined){
        const key=b.dataset.want;
        if(!key)wants.clear();else if(!wants.delete(key))wants.add(key);
        drawList();
        if(!key)document.querySelector('.firm-wants button')?.focus({preventScroll:true});
      }
    });
  }
  const api={start,draw,pass,FIRMS,live,groupOf,CHECKED,STALE};
  if(typeof module!=='undefined')module.exports=api;
  scope.TBFirms=api;
})(typeof window!=='undefined'?window:globalThis);
