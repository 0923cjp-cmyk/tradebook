(function() {
  'use strict';

  // ================================================================
  // Contract Specifications
  // ================================================================
  // Each spec defines how to convert price-move into USD pnl:
  //   pnl = (exit - entry) * sizeUnits * direction - fee
  // Where sizeUnits = qty * contractSize (for forex/futures/stock all unified)
  const CONTRACT_SPECS = {
    // ---- Forex majors (1 standard lot = 100,000 base units) ----
    // For USD-quote pairs like EURUSD: $10/pip for 1 lot -> per-unit pnl = price_change * 100000
    'EURUSD':  { asset: 'forex', contractSize: 100000, pipSize: 0.0001, name: 'EUR/USD' },
    'GBPUSD':  { asset: 'forex', contractSize: 100000, pipSize: 0.0001, name: 'GBP/USD' },
    'AUDUSD':  { asset: 'forex', contractSize: 100000, pipSize: 0.0001, name: 'AUD/USD' },
    'NZDUSD':  { asset: 'forex', contractSize: 100000, pipSize: 0.0001, name: 'NZD/USD' },
    'USDCAD':  { asset: 'forex', contractSize: 100000, pipSize: 0.0001, name: 'USD/CAD', quoteCcy: 'CAD' },
    'USDCHF':  { asset: 'forex', contractSize: 100000, pipSize: 0.0001, name: 'USD/CHF', quoteCcy: 'CHF' },
    'USDJPY':  { asset: 'forex', contractSize: 100000, pipSize: 0.01, name: 'USD/JPY', quoteCcy: 'JPY' },
    'EURJPY':  { asset: 'forex', contractSize: 100000, pipSize: 0.01, name: 'EUR/JPY', quoteCcy: 'JPY' },
    'GBPJPY':  { asset: 'forex', contractSize: 100000, pipSize: 0.01, name: 'GBP/JPY', quoteCcy: 'JPY' },
    'EURGBP':  { asset: 'forex', contractSize: 100000, pipSize: 0.0001, name: 'EUR/GBP', quoteCcy: 'GBP' },
    // ---- CME US Index Futures ----
    'ES':      { asset: 'futures', contractSize: 50, pipSize: 0.25, name: 'E-mini S&P 500' },
    'MES':     { asset: 'futures', contractSize: 5, pipSize: 0.25, name: 'Micro E-mini S&P 500' },
    'NQ':      { asset: 'futures', contractSize: 20, pipSize: 0.25, name: 'E-mini Nasdaq 100' },
    'MNQ':     { asset: 'futures', contractSize: 2, pipSize: 0.25, name: 'Micro E-mini Nasdaq' },
    'YM':      { asset: 'futures', contractSize: 5, pipSize: 1, name: 'E-mini Dow' },
    'MYM':     { asset: 'futures', contractSize: 0.5, pipSize: 1, name: 'Micro E-mini Dow' },
    'RTY':     { asset: 'futures', contractSize: 50, pipSize: 0.1, name: 'E-mini Russell 2000' },
    'M2K':     { asset: 'futures', contractSize: 5, pipSize: 0.1, name: 'Micro E-mini Russell' },
    // ---- Commodity Futures ----
    'GC':      { asset: 'futures', contractSize: 100, pipSize: 0.1, name: 'Gold' },
    'MGC':     { asset: 'futures', contractSize: 10, pipSize: 0.1, name: 'Micro Gold' },
    'SI':      { asset: 'futures', contractSize: 5000, pipSize: 0.005, name: 'Silver' },
    'CL':      { asset: 'futures', contractSize: 1000, pipSize: 0.01, name: 'Crude Oil' },
    'MCL':     { asset: 'futures', contractSize: 100, pipSize: 0.01, name: 'Micro Crude Oil' },
    'NG':      { asset: 'futures', contractSize: 10000, pipSize: 0.001, name: 'Natural Gas' },
  };

  // Default spec if symbol not recognized
  function getSpec(symbol, assetType) {
    const key = (symbol || '').toUpperCase().replace('/', '');
    if (CONTRACT_SPECS[key]) return CONTRACT_SPECS[key];
    // Defaults by asset type
    if (assetType === 'forex') {
      // Guess JPY pair
      const isJpy = key.includes('JPY');
      return { asset: 'forex', contractSize: 100000, pipSize: isJpy ? 0.01 : 0.0001, name: symbol };
    }
    if (assetType === 'futures') return { asset: 'futures', contractSize: 1, pipSize: 0.01, name: symbol };
    if (assetType === 'crypto') return { asset: 'crypto', contractSize: 1, pipSize: 0.01, name: symbol };
    return { asset: 'stock', contractSize: 1, pipSize: 0.01, name: symbol };
  }

  // Preset options for symbol dropdown, grouped by asset
  const PRESETS = {
    forex: ['EURUSD','GBPUSD','AUDUSD','NZDUSD','USDCAD','USDCHF','USDJPY','EURJPY','GBPJPY','EURGBP','CHFJPY','CADJPY','GBPAUD','GBPNZD'],
    futures: ['ES','MES','NQ','MNQ','YM','MYM','RTY','M2K','GC','MGC','SI','CL','MCL','NG'],
    stock: ['AAPL','TSLA','NVDA','MSFT','GOOGL','AMZN','META','SPY','QQQ','NFLX','AMD'],
    crypto: ['BTCUSD','ETHUSD','SOLUSD','XRPUSD','BNBUSD']
  };

  // ================================================================
  // Bundled SVG marks for instruments and issuers
  const CCY_TO_ISO2 = {
    USD: 'us', EUR: 'eu', GBP: 'gb', JPY: 'jp', CHF: 'ch',
    AUD: 'au', NZD: 'nz', CAD: 'ca', CNY: 'cn', CNH: 'cn',
    HKD: 'hk', SGD: 'sg', KRW: 'kr', INR: 'in', MXN: 'mx',
    ZAR: 'za', TRY: 'tr', RUB: 'ru', BRL: 'br', SEK: 'se',
    NOK: 'no', DKK: 'dk', PLN: 'pl',
  };

  const smallContracts={MNQ:'NQ',MES:'ES',MYM:'YM',M2K:'RTY',MGC:'GC',MCL:'CL'};
  function symbolIcon(sym,size=24){
    const marks=window.tradeMarks||{};
    const key=String(sym||'').toUpperCase().replace(/^[\w]+:/,'').replace(/[\/\-\.\s]/g,'');
    const first=CCY_TO_ISO2[key.slice(0,3)],second=CCY_TO_ISO2[key.slice(3)];
    const image=k=>`<img alt="" draggable="false" decoding="async" src="${marks[k]}">`;
    const badge=(type,content)=>`<span class="asset-mark ${type}" style="--size:${size}px" aria-hidden="true">${content}</span>`;
    if(first&&second&&marks[first]&&marks[second])return badge('fx-mark',image(first)+image(second));
    const root=key.replace(/([FGHJKMNQUVXZ]\d{1,4}|\d+!)$/,'');
    let base=CONTRACT_SPECS[root]?.asset==='futures'?root:key.replace(/(USDT|USDC|USD|EUR|BTC|PERP)$/,'')||key;
    const micro=smallContracts[base];
    const code=micro||({XAU:'GC',XAG:'SI',GOOG:'GOOGL',USOIL:'CL',NAS100:'NQ',US500:'ES',US30:'YM'})[base]||base;
    if(!Object.hasOwn(marks,code))return badge('unknown-mark',icon('ChartCandlestick'));
    const isIndex=['ES','YM','RTY'].includes(code);
    return badge((PRESETS.stock.includes(code)?'stock-mark ':'')+(micro?'micro-mark ':'')+(isIndex?'index-mark':''),image(code)+(isIndex?image('us'):''));
  }

  // ================================================================
  // i18n — 三语支持 (简体 / 繁體 / English), 默认简体
  // ================================================================
  const LANG_KEY = 'tradebook_lang';
  let currentLang = 'zh-CN';
  try { currentLang = localStorage.getItem(LANG_KEY) || 'zh-CN'; } catch(e) {}

  const I18N = {
    // ===== 导航 =====
    'nav.menu':        { 'zh-CN': '菜单',       'zh-TW': '選單',       'en': 'Menu' },
    'nav.dashboard':   { 'zh-CN': '交易总览',     'zh-TW': '交易總覽',     'en': 'Dashboard' },
    'nav.trades':      { 'zh-CN': '交易记录',   'zh-TW': '交易記錄',   'en': 'Trades' },
    'nav.calendar':    { 'zh-CN': '盈亏日历',       'zh-TW': '盈虧日曆',       'en': 'Calendar' },
    'nav.analytics':   { 'zh-CN': '数据分析',   'zh-TW': '數據分析',   'en': 'Analytics' },
    'nav.strategies':  { 'zh-CN': '策略管理',   'zh-TW': '策略管理',   'en': 'Strategy Manager' },
    'nav.learning':    { 'zh-CN': '学习中心',       'zh-TW': '學習中心',       'en': 'Learning' },
    'nav.leaderboard': { 'zh-CN': '排行榜',     'zh-TW': '排行榜',     'en': 'Leaderboard' },
    // ===== 页面标题 =====
    'page.dashboard.title':    { 'zh-CN': '交易总览',       'zh-TW': '交易總覽',       'en': 'Dashboard' },
    'page.dashboard.sub':      { 'zh-CN': '你的交易表现总览', 'zh-TW': '你的交易表現總覽', 'en': 'Your trading performance at a glance' },
    'page.trades.title':       { 'zh-CN': '交易记录',     'zh-TW': '交易記錄',     'en': 'Trades' },
    'page.calendar.title':     { 'zh-CN': '盈亏日历',         'zh-TW': '盈虧日曆',         'en': 'Calendar' },
    'page.calendar.sub':       { 'zh-CN': '每日盈亏热力图', 'zh-TW': '每日盈虧熱力圖', 'en': 'Daily P&L Heatmap' },
    'page.analytics.title':    { 'zh-CN': '数据分析',     'zh-TW': '數據分析',     'en': 'Analytics' },
    'page.analytics.sub':      { 'zh-CN': '分析你的交易表现', 'zh-TW': '分析你的交易表現', 'en': 'Analyze your trading performance' },
    'page.strategies.title':   { 'zh-CN': '策略管理',     'zh-TW': '策略管理',     'en': 'Strategy Manager' },
    'page.strategies.sub':     { 'zh-CN': '记录、追踪并优化你的交易策略', 'zh-TW': '記錄、追蹤並優化你的交易策略', 'en': 'Document, track and optimize your trading strategies' },
    'page.learning.title':     { 'zh-CN': '学习中心',         'zh-TW': '學習中心',         'en': 'Learning' },
    'page.leaderboard.title':  { 'zh-CN': '排行榜',       'zh-TW': '排行榜',       'en': 'Leaderboard' },
    'page.leaderboard.sub':    { 'zh-CN': '本机保存的排行榜 · 初始为示例数据', 'zh-TW': '本機保存的排行榜 · 初始為示例資料', 'en': 'Local leaderboard · starts with sample entries' },
    // ===== 通用按钮 =====
    'btn.newTrade':    { 'zh-CN': '新建交易',   'zh-TW': '新增交易',   'en': 'New Trade' },
    'btn.newStrategy': { 'zh-CN': '新建策略',   'zh-TW': '新增策略',   'en': 'New Strategy' },
    'btn.save':        { 'zh-CN': '保存',       'zh-TW': '儲存',       'en': 'Save' },
    'btn.saveTrade':   { 'zh-CN': '保存交易',   'zh-TW': '儲存交易',   'en': 'Save Trade' },
    'btn.cancel':      { 'zh-CN': '取消',       'zh-TW': '取消',       'en': 'Cancel' },
    'btn.reset':       { 'zh-CN': '重置',       'zh-TW': '重置',       'en': 'Reset' },
    'btn.manage':      { 'zh-CN': '管理',       'zh-TW': '管理',       'en': 'Manage' },
    'btn.today':       { 'zh-CN': '今天',       'zh-TW': '今天',       'en': 'Today' },
    'btn.viewAll':     { 'zh-CN': '查看全部',   'zh-TW': '查看全部',   'en': 'View All' },
    // ===== 交易表 & 过滤器 =====
    'th.date':         { 'zh-CN': '日期',       'zh-TW': '日期',       'en': 'Date' },
    'th.symbol':       { 'zh-CN': '品种',       'zh-TW': '品種',       'en': 'Symbol' },
    'th.direction':    { 'zh-CN': '方向',       'zh-TW': '方向',       'en': 'Direction' },
    'th.size':         { 'zh-CN': '手数',       'zh-TW': '手數',       'en': 'Size' },
    'th.entry':        { 'zh-CN': '入场价',     'zh-TW': '進場價',     'en': 'Entry' },
    'th.stop':         { 'zh-CN': '止损',       'zh-TW': '止損',       'en': 'Stop' },
    'th.exit':         { 'zh-CN': '出场价',     'zh-TW': '出場價',     'en': 'Exit' },
    'th.pnl':          { 'zh-CN': '盈亏',       'zh-TW': '盈虧',       'en': 'P&L' },
    'th.action':       { 'zh-CN': '操作',       'zh-TW': '操作',       'en': 'Action' },
    'filter.search':   { 'zh-CN': '搜索品种 / 备注...', 'zh-TW': '搜尋品種 / 備註...', 'en': 'Search symbol / notes...' },
    'filter.allSides': { 'zh-CN': '全部方向',   'zh-TW': '全部方向',   'en': 'All Sides' },
    'filter.allResults':{ 'zh-CN': '全部结果',  'zh-TW': '全部結果',   'en': 'All Results' },
    'filter.allAssets':{ 'zh-CN': '全部品种',   'zh-TW': '全部品種',   'en': 'All Assets' },
    'result.win':      { 'zh-CN': '盈利',       'zh-TW': '盈利',       'en': 'Win' },
    'result.loss':     { 'zh-CN': '亏损',       'zh-TW': '虧損',       'en': 'Loss' },
    'result.breakeven':{ 'zh-CN': '保本',       'zh-TW': '保本',       'en': 'Breakeven' },
    'result.open':     { 'zh-CN': '持仓中',     'zh-TW': '持倉中',     'en': 'Open' },
    // ===== 语言名 =====
    'lang.name':       { 'zh-CN': '简体',       'zh-TW': '繁體',       'en': 'EN' },
  };

  function t(key) {
    const entry = I18N[key];
    if (!entry) return key;
    return entry[currentLang] || entry['en'] || key;
  }

  // Apply translations to all [data-i18n] elements (textContent)
  // and [data-i18n-ph] elements (placeholder).
  function applyLang(draw = true) {
    document.documentElement.setAttribute('lang', currentLang === 'en' ? 'en' : (currentLang === 'zh-TW' ? 'zh-Hant' : 'zh-Hans'));
    document.querySelectorAll('[data-i18n]').forEach(el => {
      const key = el.getAttribute('data-i18n');
      const val = t(key);
      if (val) el.textContent = val;
    });
    document.querySelectorAll('[data-i18n-ph]').forEach(el => {
      const key = el.getAttribute('data-i18n-ph');
      const val = t(key);
      if (val) el.setAttribute('placeholder', val);
    });
    // Update language switch active state
    document.querySelectorAll('[data-lang-btn]').forEach(b => {
      b.classList.toggle('active', b.getAttribute('data-lang-btn') === currentLang);
    });
    refreshLabels();
    // An open sheet was written in the old language.
    if(draw&&$('utility').open)$('utility').close();
    // Re-render dynamic views so JS-generated text updates too
    if (draw) render();
  }

  function setLang(lang) {
    if (!['zh-CN', 'zh-TW', 'en'].includes(lang)) return;
    currentLang = lang;
    try { if(!demo)localStorage.setItem(LANG_KEY, lang); } catch(e) {}
    applyLang();
  }
  // Expose for inline onclick handlers (script runs inside an IIFE)
  window.setLang = setLang;

  // ================================================================
  // State & Storage
  // ================================================================
  const STORAGE_KEY = 'tradebook_v2';
  const THEME_KEY = 'tradebook_theme';
  let trades = [];
  let currentView = 'dashboard';
  let editingId = null;
  let calDate = calendarDate();
  
  let currentTheme = 'dark';

  // ================================================================
  // Utils
  // ================================================================
  const $ = (id) => document.getElementById(id);
  const $$ = (sel, parent = document) => parent.querySelectorAll(sel);

  function uid() {
    return 'tr_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  const formats = new Map();
  // Average prices of scaled positions carry endless decimals. Only the display is shortened.
  const tidy=v=>{const n=Number(v);return Math.abs(n)>=1&&(String(n).split('.')[1]||'').length>6?+n.toFixed(Math.abs(n)>=10?2:5):n};
  function figures(least, most = least) {
    const key = least * 100 + most;
    if (!formats.has(key)) formats.set(key, new Intl.NumberFormat('en-US', { minimumFractionDigits: least, maximumFractionDigits: most }));
    return formats.get(key);
  }
  function fmtMoney(n, withSign = false, decimals = 2) {
    if (n === null || n === undefined || isNaN(n)) return '—';
    const abs = figures(decimals).format(Math.abs(n));
    if (n < 0) return '-$' + abs;
    return (withSign ? '+' : '') + '$' + abs;
  }

  function fmtNum(n, decimals = 2) {
    if (n === null || n === undefined || isNaN(n)) return '—';
    return figures(decimals).format(n);
  }

  function fmtR(n) {
    if (n === null || n === undefined || isNaN(n) || !isFinite(n)) return '—';
    return (n >= 0 ? '+' : '') + n.toFixed(2) + 'R';
  }

  function fmtDate(iso) { return TBClock.wall(iso).replace('T',' ') || '—'; }
  function fmtDateOnly(iso) { return TBClock.wall(iso).slice(0,10) || '—'; }
  function calendarDate(d=new Date()) { return new Date(fmtDateOnly(d)+'T12:00:00'); }
  function dayKey(y,m,d) { return new Date(Date.UTC(y,m,d)).toISOString().slice(0,10); }
  function periodStart(range,today){
    const [y,m,d]=today.split('-').map(Number);
    if(range==='m')return dayKey(y,m-1,1);
    if(range==='ytd')return dayKey(y,0,1);
    return dayKey(y,m-1,d+1-Number(range));
  }

  // Compute PnL in USD - uses contract spec
  // A trade is "closed" only if it has a real exit price (> 0).
  // Open trades (exit unset / 0) must NOT be treated as a loss.
  function isClosed(trade) {
    const exit = Number(trade.exit);
    return isFinite(exit) && exit > 0;
  }

  function computePnL(trade) {
    // Open position has no realized P&L yet.
    if (!isClosed(trade)) return null;
    const qty = Number(trade.qty) || 0;
    const entry = Number(trade.entry) || 0;
    const exit = Number(trade.exit) || 0;
    const fee = Number(trade.fee) || 0;
    const spec = getSpec(trade.symbol, trade.asset);
    const mult = trade.side === 'SHORT' ? -1 : 1;
    // gross pnl in quote currency: price_change * qty * contractSize * direction
    const gross = (exit - entry) * qty * spec.contractSize * mult;
    return gross - fee;
  }

  // Compute risk in USD (using stop price)
  function computeRisk(trade) {
    const qty = Number(trade.qty) || 0;
    const entry = Number(trade.entry) || 0;
    const stop = Number(trade.stop) || 0;
    if (!stop || !entry || !qty) return 0;
    const spec = getSpec(trade.symbol, trade.asset);
    let riskPerUnit;
    if (trade.side === 'LONG') riskPerUnit = entry - stop;
    else riskPerUnit = stop - entry;
    if (riskPerUnit <= 0) return 0;
    return riskPerUnit * qty * spec.contractSize;
  }

  // R multiple = pnl / risk. Null if open, or if no valid stop.
  function computeR(trade) {
    if (!isClosed(trade)) return null;
    const risk = computeRisk(trade);
    if (!risk || risk <= 0) return null;
    const pnl = computePnL(trade);
    if (pnl === null) return null;
    return pnl / risk;
  }

  // Pips move (for forex). Null if open.
  function computePips(trade) {
    if (!isClosed(trade)) return null;
    const spec = getSpec(trade.symbol, trade.asset);
    if (spec.asset !== 'forex') return null;
    const entry = Number(trade.entry) || 0;
    const exit = Number(trade.exit) || 0;
    const mult = trade.side === 'SHORT' ? -1 : 1;
    return ((exit - entry) * mult) / spec.pipSize;
  }

  // For aggregation: open trades contribute 0 to realized totals.
  function pnlOrZero(trade) {
    const p = computePnL(trade);
    return (p === null || !isFinite(p)) ? 0 : p;
  }

  function showToast(msg, type = 'info') {
    const container = $('toast-container');
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    const icon = type === 'success' ? '✓' : type === 'error' ? '✕' : 'ℹ';
    el.innerHTML = `<span>${icon}</span><span>${escapeHtml(msg)}</span>`;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.2s';
      setTimeout(() => el.remove(), 200);
    }, 2800);
  }

  function escapeHtml(s) {
    if (s === null || s === undefined) return '';
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // ================================================================
  // Theme
  // ================================================================
  function applyTheme(theme) {
    currentTheme = theme;
    document.documentElement.setAttribute('data-theme', theme);
    document.querySelector('meta[name=theme-color]').content = theme === 'dark' ? '#000000' : '#f2f2f7';
    try { if(!demo)localStorage.setItem(THEME_KEY, theme); } catch (e) {}
    $$('#theme-toggle button').forEach(b => b.classList.toggle('active', b.dataset.themeVal === theme));
    // Re-render active view to update charts with new colors
    render();
  }

  // ================================================================
  // Persistence — Firestore
  // ================================================================
  let currentUser = null;

  function getTradeRef() {
    if (!currentUser || !window._db) return null;
    return window._db.collection('users').doc(currentUser.uid).collection('data').doc('trades');
  }

  let revision, strategyRevision, queue=Promise.resolve(), generation=0, session=null;
  const problems=new Map();
  let writing=0;
  // False while the journal on screen is the copy saved on this device and the cloud has not confirmed it.
  let live=true, offline=false, forgotten=false, openGate, gate=Promise.resolve(), noteTimer;
  const whenIdle=window.requestIdleCallback?f=>requestIdleCallback(f,{timeout:2500}):f=>setTimeout(f,200);
  function remember(){
    if(demo||!live||forgotten)return;
    clearTimeout(noteTimer);
    noteTimer=setTimeout(()=>whenIdle(()=>{
      if(!live||forgotten||writing||problems.size||revision===undefined||strategyRevision===undefined)return;
      const {uid,displayName,email,photoURL}=currentUser;
      TBLocal.write({user:{uid,displayName,email,photoURL},trades,strategies,days:dayNotes,revision,strategyRevision,shots:TBVault.remembered(storage(),trades)}).catch(()=>{});
      try{localStorage.setItem('tradebook_device','in')}catch{}
    }),600);
  }
  async function forget(){
    forgotten=true;
    clearTimeout(noteTimer);
    try{localStorage.setItem('tradebook_device','out')}catch{}
    await TBLocal.clear().catch(()=>{});
  }
  const storage=()=>window._db.collection('users').doc(currentUser.uid).collection('data');
  async function loadTrades(){
    const snap=await getTradeRef().get({source:'server'});
    revision=snap.data()?.updatedAt??null;
    return TBVault.read(storage(),snap.data()||{});
  }
  async function loadStrategies(){
    const snap=await getStrategyRef().get({source:'server'});
    strategyRevision=snap.data()?.updatedAt??null;
    const rows=snap.data()?.strategies??[];
    if(!Array.isArray(rows))throw Error('策略读取失败');
    return rows;
  }
  /* One note per trading day, in a cloud document of its own. A save sends only the days that changed,
     so notes written on two devices never replace each other. */
  let dayNotes={},noteTurn=0;
  const unsentNotes=new Map(),NOTE_MAX=4000;
  const noteOf=key=>dayNotes[key]?.text||'';
  const cleanNotes=v=>Object.fromEntries(Object.entries(v&&typeof v==='object'?v:{})
    .filter(([key,n])=>/^\d{4}-\d\d-\d\d$/.test(key)&&typeof n?.text==='string'&&n.text.trim())
    .map(([key,n])=>[key,{text:n.text.slice(0,NOTE_MAX),at:Number(n.at)||0}]));
  async function loadDays(){return cleanNotes((await storage().doc('days').get({source:'server'})).data()?.notes)}
  // What the cloud holds, with this device's unsent notes on top.
  function takeNotes(cloud){
    const next={...cloud};
    for(const key of unsentNotes.keys()){if(dayNotes[key])next[key]=dayNotes[key];else delete next[key]}
    if(JSON.stringify(next)===JSON.stringify(dayNotes))return false;
    dayNotes=next;noteTurn++;
    return true;
  }
  function saveNote(key,value){
    const text=value.trim().slice(0,NOTE_MAX);
    if(text===noteOf(key))return false;
    const next={...dayNotes};
    if(text)next[key]={text,at:Date.now()};else delete next[key];
    dayNotes=next;noteTurn++;
    if(currentView==='calendar'||currentView==='dashboard')render();
    if(demo)return true;
    unsentNotes.set(key,text);
    const owner=currentUser.uid;
    enqueue('days',async()=>{
      const sending=[...unsentNotes],ref=storage().doc('days');
      if(!sending.length)return;
      if(owner!==firebase.auth().currentUser?.uid)throw Error('账户已变化，请重新登录');
      const gone=firebase.firestore.FieldValue.delete();
      await window._db.runTransaction(async tx=>{
        await tx.get(ref);
        tx.set(ref,{notes:Object.fromEntries(sending.map(([day,text])=>[day,text?{text,at:Date.now()}:gone])),updatedAt:Date.now()},{merge:true});
      });
      for(const [day,text] of sending)if(unsentNotes.get(day)===text)unsentNotes.delete(day);
    });
    return true;
  }
  // Restoring or erasing a journal replaces every note at once.
  async function replaceNotes(next){
    if(!demo)await storage().doc('days').set({notes:next,updatedAt:Date.now()});
    unsentNotes.clear();dayNotes=next;noteTurn++;
  }
  function statusChange(){
    $('cloud-alert').hidden=!problems.size&&!writing&&!offline;
    $('cloud-info').textContent=problems.size
      ?'未能保存到云端，请先备份再刷新 · '+[...problems.values()][0]
      :offline?loc('网络不通，正在显示上次同步的记录','Offline. Showing the last synced journal','網路不通，正在顯示上次同步的記錄')
      :'正在保存到云端，请勿关闭页面…';
    $('emergency-export').hidden=!problems.size;
  }
  function enqueue(kind,work){
    writing++;statusChange();
    const job=queue.then(()=>gate).then(work);
    queue=job.then(()=>{if(kind)problems.delete(kind)},e=>{
      if(kind)problems.set(kind,e.message);
    }).finally(()=>{writing--;statusChange();remember()});
    return job;
  }
  window.addEventListener('beforeunload',e=>{
    if(!demo&&(writing||problems.size)){e.preventDefault();e.returnValue=''}
  });
  // Records are replaced, never edited in place, so a list of shallow copies is a true snapshot.
  const copyTrades=()=>trades.map(tr=>tr.images?{...tr,images:[...tr.images]}:{...tr});
  function saveTrades(){
    generation++;
    if(demo)return;
    const owner=currentUser.uid,snapshot=live?copyTrades():null;
    return enqueue('trades',()=>persist(snapshot||copyTrades(),owner));
  }
  function saveStrategies(){
    generation++;
    if(demo)return;
    const owner=currentUser.uid,snapshot=live?structuredClone(strategies):null;
    enqueue('strategies',()=>persist(null,owner,()=>true,snapshot||structuredClone(strategies)));
  }
  async function persist(snapshot,owner,active=()=>true,plans=null){
    const ref=getTradeRef(), plansRef=getStrategyRef();
    const valid=()=>active()&&owner===currentUser.uid&&owner===firebase.auth().currentUser?.uid;
    const guarded=()=>{if(!valid())throw Error('账户或数据已变化，请重新核对')};
    guarded();
    const packed=snapshot?await TBVault.pack(storage(),snapshot):null;
    const next=Math.max(Date.now(),(revision||0)+1), plansNext=Math.max(Date.now(),(strategyRevision||0)+1);
    await window._db.runTransaction(async tx=>{
      if(packed&&(revision===undefined||((await tx.get(ref)).data()?.updatedAt??null)!==revision))
        throw Error('云端交易有变化，请刷新后核对');
      if(plans&&(strategyRevision===undefined||((await tx.get(plansRef)).data()?.updatedAt??null)!==strategyRevision))
        throw Error('云端策略有变化，请刷新后核对');
      guarded();
      if(packed)tx.set(ref,{...packed,updatedAt:next},{merge:true});
      if(plans)tx.set(plansRef,{strategies:plans,updatedAt:plansNext},{merge:true});
    });
    if(packed)revision=next;
    if(plans)strategyRevision=plansNext;
  }

  function stopFeed(message) {
    clearTimeout(session?.timer);
    session = null;
    $('sync-info').textContent = message;
    window.TBPanel?.light('local',false);
  }

  function parseRow(row, source) {
    if (!/^sync-[a-f0-9]{64}$/.test(row.id) ||
        !/^(ES|MES|NQ|MNQ|YM|MYM|RTY|M2K|GC|MGC|SI|CL|MCL|NG)$/.test(row.symbol) ||
        !new RegExp('^'+row.symbol+'[FGHJKMNQUVXZ][0-9]{1,4}$').test(row.contract) ||
        !['LONG','SHORT'].includes(row.side) || !Number.isSafeInteger(row.qty) || row.qty<=0 ||
        ![row.entry,row.exit,row.fee].every(Number.isFinite) || row.entry<=0 || row.exit<=0 ||
        row.fee<0 || !(Date.parse(row.entryDate)<=Date.parse(row.exitDate))) throw Error('成交格式异常');
    return {id:row.id, symbol:row.symbol, asset:'futures', side:row.side, qty:row.qty,
      entry:row.entry, exit:row.exit, fee:row.fee, stop:null, tp:null,
      entryDate:new Date(row.entryDate).toISOString(), exitDate:new Date(row.exitDate).toISOString(),
      strategy:'', mood:3, notes:source+' · '+row.contract, contract:row.contract, source, images:[], updatedAt:new Date().toISOString()};
  }

  async function pollFeed(s) {
    try {
      const res = await fetch('http://127.0.0.1:18746/journal', {
        headers:{Authorization:'Bearer '+s.key}, cache:'no-store', signal:AbortSignal.timeout(12000)
      });
      if (!res.ok) throw Error(res.status===401?'配对码错误':'数据已过期，请检查本地程序');
      const data = await res.json();
      if (session!==s) return;
      if (!['Rithmic','Tradovate demo','Tradovate live'].includes(data.source) ||
          !Number.isSafeInteger(data.pending) || !Array.isArray(data.rows)) throw Error('来源异常');
      const rows = data.rows.map(r => parseRow(r,data.source));
      const job = queue.then(async () => {
        if (session!==s) return;
        const seen = new Set(trades.map(t=>t.id));
        const fresh = TBBrokers.merge(trades,{rows:rows.filter(t=>!seen.has(t.id) && seen.add(t.id)),duplicate:0}).fresh;
        if (fresh.length) {
          const version = generation;
          const merged = [...trades, ...fresh];
          await persist(merged,s.owner,()=>session===s && version===generation);
          if (version!==generation) {
            revision = undefined;
            throw Error('编辑冲突，请导出本地备份后刷新');
          }
          if (currentUser.uid===s.owner) { generation++; trades=merged; render(); remember(); }
        }
        if (session!==s) return;
        $('sync-info').textContent = data.source+' · '+new Date().toLocaleTimeString()+
          ' · 新增 '+fresh.length+' 条 · 未平 '+data.pending+' 手';
        window.TBPanel?.light('local',true);
        s.timer = setTimeout(()=>pollFeed(s),60000);
      });
      queue = job.catch(()=>{});
      await job;
    } catch(e) {
      if(session===s) stopFeed('暂停 · '+(e instanceof TypeError?'请检查本地程序和浏览器权限':e.message));
    }
  }

  let brokerLink,inbox,stopFollow,stopNotes;
  function setupFeed() {
    if(!window.TBLink){
      $('btn-sync').onclick=()=>showToast('同步服务未加载，请刷新后重试。','error');
      return;
    }
    const addTrades=(pick,active)=>{
        const owner=currentUser.uid,asked=generation;
        const work=async(retry=2)=>{
          if(!active()||firebase.auth().currentUser?.uid!==owner||problems.size)
            throw Error('日志有未完成的更改，请先保存并刷新。');
          const result=await pick(trades);
          if(!result.fresh.length)return result;
          const version=generation,merged=trades.concat(result.fresh);
          writing++;statusChange();
          try{
            await persist(merged,owner,()=>active()&&version===generation);
            if(version!==generation){
              revision=undefined;
              throw Error('同步期间发生编辑冲突，请备份本地日志后刷新。');
            }
            generation++;trades=merged;render();remember();
            return result;
          }catch(e){
            // Another open device saved first. Take its version, unless something is unsaved here.
            if(!retry||!/^云端交易有变化/.test(e.message)||generation!==asked)throw e;
            const latest=await loadTrades();
            if(generation!==asked||!active())throw e;
            trades=latest;render();
            return await work(retry-1);
          }finally{writing--;statusChange()}
        };
        const job=queue.then(()=>work());
        queue=job.catch(()=>{});
        return job;
    };
    // Follow saves made on other devices, so an edit here always starts from the latest journal.
    stopFollow=getTradeRef().onSnapshot(snap=>{
      if(snap.metadata?.hasPendingWrites||snap.metadata?.fromCache)return;
      const seen=snap.data()?.updatedAt??null;
      if(seen===revision)return;
      const owner=currentUser.uid,job=queue.then(async()=>{
        const asked=generation;
        if(revision===undefined||seen===revision||(revision&&seen&&seen<revision)||problems.size||owner!==firebase.auth().currentUser?.uid)return;
        const before=revision,latest=await loadTrades();
        // An edit made during the read is already queued against the old version. Let its own check decide.
        if(generation!==asked){revision=before;return}
        generation++;trades=latest;render();remember();
      });
      queue=job.catch(()=>{});
    },()=>{});
    stopNotes=storage().doc('days').onSnapshot(snap=>{
      if(snap.metadata?.hasPendingWrites||snap.metadata?.fromCache)return;
      if(!takeNotes(cleanNotes(snap.data()?.notes)))return;
      if(currentView==='calendar'||currentView==='dashboard')render();else refreshDay();
      remember();
    },()=>{});
    inbox=window.TBInbox?.start({owner:currentUser.uid,store:storage(),specs:CONTRACT_SPECS,
      getTrades:()=>trades,append:addTrades,notify:showToast});
    brokerLink=TBLink.start({owner:currentUser.uid,specs:CONTRACT_SPECS,append:addTrades,
      ignored:()=>inbox?.ignored()||[],notify:showToast});
    $('sync-stop').onclick=()=>stopFeed('已停止');
    $('sync-start').onclick=()=>{
      const key=$('sync-key').value.trim();
      if (!/^[A-Za-z0-9_-]{32}$/.test(key)) { $('sync-info').textContent='请输入完整的 32 位配对码'; return; }
      $('sync-key').value='';
      stopFeed('连接中');
      session={key,owner:currentUser.uid};
      pollFeed(session);
    };
  }
  // ================================================================
  // Strategies Persistence
  // ================================================================
  let strategies = [];

  function getStrategyRef() {
    if (!currentUser || !window._db) return null;
    return window._db.collection('users').doc(currentUser.uid).collection('data').doc('strategies');
  }

  // ================================================================
  // Strategy Modal
  // ================================================================
  let editingStrategyId = null;
  
  function openStrategyModal(id) {
    editingStrategyId = id || null;
    const modal = $('strategy-modal');
    const title = $('strategy-modal-title');
    if (id) {
      const s = strategies.find(x => x.id === id);
      if (!s) return;
      title.textContent = loc("编辑策略","Edit Strategy","編輯策略");
      $('s-name').value = s.name || '';
      $('s-description').value = s.description || '';
      $('s-entry').value = s.entry || '';
      $('s-exit').value = s.exit || '';
      $('s-risk').value = s.risk || '';
      $('s-rr').value = s.rr || '';
      $('s-notes').value = s.notes || '';
      $('s-market').value = s.market || 'any';
      const shown=planColors().get(s);
      $('s-color').value=PLAN_SLOTS.find(p=>p.includes(shown))?.[1]||s.color||'#d28e05';
    } else {
      title.textContent = loc("新建策略","New Strategy","新建策略");
      ['s-name','s-description','s-entry','s-exit','s-risk','s-rr','s-notes'].forEach(id => $(id).value = '');
      $('s-market').value = 'any';
      // A new strategy starts with a colour no other strategy uses.
      const used=[...planColors().values()];
      $('s-color').value=(PLAN_SLOTS.find(p=>!used.some(u=>colorGap(u,p[1])<70))||PLAN_SLOTS[strategies.length%PLAN_SLOTS.length])[1];
    }
    // Highlight selected color dot
    document.querySelectorAll('.color-dot').forEach(d => {
      d.classList.toggle('active', d.dataset.color === $('s-color').value);
    });
    modal.classList.add('open');
  }
  
  function closeStrategyModal() {
    if(planBusy)return;
    $('strategy-modal').classList.remove('open');
    editingStrategyId = null;
  }
  
  async function saveStrategy() {
    if(planBusy)return;
    const name = $('s-name').value.trim();
    if(strategies.some(s=>s.id!==editingStrategyId&&nameKey(s.name)===nameKey(name))){
      showToast(loc('已有同名策略，请使用其他名称','Choose a unique strategy name'),'error');return;
    }
    if (!name) { showToast(loc("请输入策略名称","Strategy name is required","請輸入策略名稱"), 'error'); return; }
    
    const data = {
      name,
      description: $('s-description').value.trim(),
      entry: $('s-entry').value.trim(),
      exit: $('s-exit').value.trim(),
      risk: parseFloat($('s-risk').value) || null,
      rr: parseFloat($('s-rr').value) || null,
      notes: $('s-notes').value.trim(),
      market: $('s-market').value,
      color: $('s-color').value,
      updatedAt: Date.now()
    };
    
    const original=strategies.find(s=>s.id===editingStrategyId);
    if(editingStrategyId&&!original)return;
    if(!original){data.id='st_'+uid();data.createdAt=Date.now()}
    const nextPlans=original?strategies.map(s=>s===original?{...s,...data}:s):[...strategies,data];
    const renamed=original&&original.name!==name;
    const nextTrades=renamed?trades.map(t=>resolvePlan(t)===original?{...t,strategyId:original.id,strategy:name}:t):null;
    const modal=$('strategy-modal');
    try{
      planBusy=true;modal.inert=true;
      await commitPlan(nextTrades,nextPlans);
      if(renamed&&conditions.strategy===original.name)conditions.strategy=name;
      planBusy=false;closeStrategyModal();
      if(!original&&currentView==='strategies')openPlan(data.id);
      showToast(loc('策略已保存','Strategy saved'),'success');
    }catch(e){showToast(e.message,'error')}
    finally{planBusy=false;modal.inert=false}
  }
  // A saved ID takes precedence. Resolve older name-only rows only when unambiguous.
  const nameKey=v=>String(v??'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
  function resolvePlan(tr){
    const id=tr.strategyId||tr.strategy;
    const found=id&&strategies.find(s=>s.id===id);
    if(found)return found;
    const key=nameKey(tr.strategy);
    if(!key)return null;
    const candidates=strategies.filter(s=>nameKey(s.name)===key);
    return candidates.length===1?candidates[0]:null;
  }
  const planName=tr=>resolvePlan(tr)?.name||String(tr.strategy||'').trim();
  let planBusy=false;
  async function commitPlan(next,plans=null){
    const owner=currentUser.uid,version=generation;
    const valid=()=>currentUser.uid===owner&&version===generation&&!problems.size;
    if(!demo)await enqueue(null,async()=>{
      if(!valid())throw Error(loc('日志已变化，请重新核对','Journal changed. Review again.'));
      await persist(next,owner,valid,plans);
    });
    if(!valid())throw Error(loc('记录已变化，请刷新核对','Journal changed. Please reload.'));
    generation++;
    if(next)trades=next;
    if(plans)strategies=plans;
    updateStrategyDropdown();
    render();
  }
  /* Strategies: every strategy on one chart, a ranking, and one page for the chosen strategy. Trades
     without a strategy wait in one place and are filed from there. On a phone the page slides over the list.
     planAt is the strategy on screen, or null for all of them together. */
  const INBOX='*',FEW=10,PLAN_SLOTS=[['#b87d00','#d28e05'],['#257de0','#338ced'],['#e0602a','#e76624'],['#009e80','#00a888'],['#6a4ce2','#9887ef'],['#008a17','#0aac23'],['#cf3a78','#e24d8b'],['#6f7f77','#8a9a92']];
  let planAt=null,planPicked=new Set(),planShown=40,planScroll=0,planUnit='$',planCut='session',planGrid='session';
  const narrow=()=>innerWidth<=989;
  const colorGap=(a,b)=>Math.hypot(...channels(a).map((v,i)=>v-channels(b)[i]));
  const channels=c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16));
  // A strategy keeps its own colour. One that looks like an earlier strategy's gets the next free colour,
  // so lines and lists stay apart.
  function planColors(){
    const dark=document.documentElement.dataset.theme==='dark'?1:0,used=[],out=new Map();
    const near=c=>used.some(u=>colorGap(c,u)<70);
    for(const s of strategies)if(/^#[a-f0-9]{6}$/i.test(s.color)&&!near(s.color)){out.set(s,s.color);used.push(s.color)}
    for(const s of strategies)if(!out.has(s)){
      const c=PLAN_SLOTS.map(p=>p[dark]).find(c=>!near(c))||PLAN_SLOTS[out.size%PLAN_SLOTS.length][dark];
      out.set(s,c);used.push(c);
    }
    return out;
  }
  // How the ranking can be ordered: the value, higher first.
  const PLAN_BY={net:b=>b.stats.total,rate:b=>b.stats.winRate,factor:b=>Math.min(b.stats.profitFactor||0,1e6),
    avg:b=>b.scored?b.stats.avgR:-1e9,exp:b=>b.stats.expectancy,dd:b=>-b.stats.maxDrawdown,count:b=>b.closed.length};
  function planBook(){
    const groups=new Map(strategies.map(s=>[s,[]])),loose=[];
    for(const tr of trades){const s=resolvePlan(tr);(s?groups.get(s):loose).push(tr)}
    const span=$('plan-span').value||'all',today=fmtDateOnly(new Date()),from=span==='all'?'':periodStart(span,today);
    const colors=planColors(),book=strategies.map((s,i)=>{
      const every=groups.get(s),rows=(from?every.filter(tr=>{const day=keyOf(tr);return day>=from&&day<=today}):every).sort(sortByTime),closed=rows.filter(isClosed);
      return {s,i,rows,closed,every:every.length,scored:closed.filter(tr=>computeR(tr)!==null).length,stats:calcStats(closed),color:colors.get(s)};
    });
    const by=PLAN_BY[$('plan-sort').value]||PLAN_BY.net;
    book.sort((a,b)=>(!!b.closed.length-!!a.closed.length)||(!!b.rows.length-!!a.rows.length)||(a.closed.length?by(b)-by(a):0)||a.i-b.i);
    return {book,loose:loose.sort(sortByTime).reverse(),spanned:!!from};
  }
  function sparkLine(rows){
    if(!rows.length)return '<i class="plan-flat"></i>';
    let net=0;const all=[0,...rows.map(t=>net+=pnlOrZero(t))],step=Math.max(1,(all.length-1)/40),points=[];
    for(let i=0;i<all.length-1;i+=step)points.push(all[Math.floor(i)]);
    points.push(net);
    const min=Math.min(...points),max=Math.max(...points),y=v=>max===min?14:25-22*(v-min)/(max-min);
    return `<svg viewBox="0 0 76 28" class="plan-spark ${tone(net)}" aria-hidden="true"><path d="${points.map((v,i)=>(i?'L':'M')+(2+i*72/(points.length-1)).toFixed(1)+' '+y(v).toFixed(1)).join('')}"/></svg>`;
  }
  function streakStat(stats){
    const run=stats.currentStreak;
    if(!stats.count||!run)return [loc('当前连续','Streak','當前連續'),'—'];
    return [run>0?loc('当前连胜','Win streak','當前連勝'):loc('当前连亏','Loss streak','當前連虧'),countText(Math.abs(run)),tone(run)];
  }
  const planLines=text=>String(text||'').split(/\n+/).map(x=>x.replace(/^\s*(?:[-*•·]|\d+[.、)）])\s*/,'').trim()).filter(Boolean);
  function renderStrategies(){
    const {book,loose,spanned}=planBook(),empty=!strategies.length;
    $('playbook').hidden=empty;$('strategies-empty').hidden=!empty;
    if(empty){
      $('strategies-empty').innerHTML=`${icon('Layers3')}<h2>${loc('还没有策略','No strategies yet','還沒有策略')}</h2><p>${loc('把您的入场规则写成一条策略，再关联已有交易，就能看出哪套打法真正赚钱。','Write down your entry rules as a strategy, then link trades to see which setup really pays.','把您的進場規則寫成一條策略，再關聯已有交易，就能看出哪套打法真正賺錢。')}</p><button class="btn primary" data-saction="create">${icon('Plus')}${loc('新建策略','New strategy','新建策略')}</button>`;
      return;
    }
    $('plan-sort-name').textContent=$('plan-sort').selectedOptions[0].text;
    $('plan-span-name').textContent=$('plan-span').selectedOptions[0].text;
    if(planAt===INBOX?!loose.length:planAt&&!book.some(b=>b.s.id===planAt))planAt=null;
    $('view-strategies').classList.toggle('reading',!!planAt);
    const used=book.filter(b=>b.rows.length),idle=book.filter(b=>!b.rows.length),closed=used.flatMap(b=>b.closed),net=totalOf(closed);
    const row=({s,closed,rows,stats,color})=>`<button class="plan-row" data-plan="${escapeHtml(s.id)}" aria-current="${planAt===s.id}" style="--c:${color}"><i></i>
        <span><b>${escapeHtml(s.name)}</b><small>${closed.length?countText(closed.length)+' · '+loc('胜率','wins','勝率')+' '+stats.winRate.toFixed(0)+'%':loc('持仓中','Open position','持倉中')}</small></span>
        ${sparkLine(closed)}<strong class="${closed.length?tone(stats.total):'quiet'}">${closed.length?brief(stats.total):'—'}</strong></button>`;
    $('plan-list').innerHTML=(used.length?`<button class="plan-row plan-all" data-plan="" aria-current="${!planAt}"><i>${icon('ChartNoAxesCombined')}</i>
        <span><b>${loc('全部策略','All strategies','全部策略')}</b><small>${loc('放在一起比较','Side by side','放在一起比較')}</small></span><strong class="${closed.length?tone(net):'quiet'}">${closed.length?brief(net):'—'}</strong></button>`:'')+
      (loose.length?`<button class="plan-row plan-inbox" data-plan="${INBOX}" aria-current="${planAt===INBOX}"><i>${icon('ListFilter')}</i>
        <span><b>${loc('待归类','Not filed yet','待歸類')}</b><small>${loc('选中交易，一键归入策略','Pick trades and file them','選中交易，一鍵歸入策略')}</small></span><em>${loose.length}</em></button>`:'')+
      used.map(row).join('')+
      (idle.length?`${used.length?`<h3 class="plan-rest">${spanned?loc('这段时间没有交易','No trades in this period','這段時間沒有交易'):loc('还没有交易','No trades yet','還沒有交易')}</h3>`:''}${idle.map(({s,color})=>`<button class="plan-row plan-idle" data-plan="${escapeHtml(s.id)}" aria-current="${planAt===s.id}" style="--c:${color}"><i></i><span><b>${escapeHtml(s.name)}</b></span>${icon('ChevronRight')}</button>`).join('')}`:'');
    const one=planAt&&planAt!==INBOX?book.find(b=>b.s.id===planAt):null;
    planChart=one||(planAt?null:used.filter(b=>b.closed.length));
    $('plan-page').innerHTML=one?planPage(one,loose,spanned):planAt?inboxPage(loose,book):comparePage(book,loose,spanned);
    for(const group of $('plan-page').querySelectorAll('.segments'))TBMotion.slide(group);
    drawPlanChart(true);
  }
  // Whole dollars, and thousands as k once the figure is long.
  const brief=v=>Math.abs(v)>=10000?(v>0?'+':'')+short(v):fmtMoney(v,v>0,0);
  const axis=v=>short(Math.abs(v)>=100?Math.round(v):v);
  // R is only offered where stops were recorded; otherwise the charts stay in money.
  const inR=list=>planUnit==='R'&&list.some(b=>b.scored);
  const fmtRs=v=>(v>.005?'+':v<-.005?'−':'')+Math.abs(v).toFixed(2)+'R',shortR=v=>(v<0?'−':'')+(+Math.abs(v).toFixed(2))+'R';
  const unitPick=list=>{
    const some=list.some(b=>b.scored),r=inR(list);
    return `<div class="segments plan-unit" role="group" aria-label="${loc('曲线单位','Chart unit','曲線單位')}"><button data-unit="$" aria-pressed="${!r}">${loc('金额','Money','金額')}</button><button data-unit="R" aria-pressed="${r}" ${some?'':`disabled title="${loc('交易填了止损才能算 R','R needs a stop on the trade','交易填了停損才能算 R')}"`}>${loc('R 倍数','R multiple','R 倍數')}</button></div>`;
  };
  const skipNote=list=>{
    const n=inR(list)?list.reduce((n,b)=>n+b.closed.length-b.scored,0):0;
    return `<p class="plan-note" id="plan-skip" ${n?'':'hidden'}>${loc(`${n} 笔没有填止损，算不出 R，没有计入`,`${countText(n)} without a stop left out`,`${n} 筆沒有填停損，算不出 R，沒有計入`)}</p>`;
  };
  const dayAt=key=>Date.parse(key+'T00:00:00Z');
  const dayText=(t,kind)=>{
    const d=new Date(t),m=d.getUTCMonth()+1,day=d.getUTCDate();
    if(kind==='full')return fmtDayTitle(t);
    return kind==='month'?(m===1||kind==='year'?String(d.getUTCFullYear())+'/':'')+(m===1?'1':loc(m+'月',d.toLocaleString('en',{month:'short',timeZone:'UTC'}))):String(m).padStart(2,'0')+'/'+String(day).padStart(2,'0');
  };
  const fmtDayTitle=t=>new Date(t).toLocaleDateString(currentLang,{timeZone:'UTC',year:'numeric',month:'short',day:'numeric',weekday:'short'});
  let planChart=null;
  function drawPlanChart(reveal){
    const host=$('plan-chart');
    if(!host||!planChart||currentView!=='strategies')return;
    if(Array.isArray(planChart)){
      const r=inR(planChart),worn=new Set();
      return TBCurves.compare(host,{reveal,tone,format:r?fmtRs:money,compact:r?shortR:axis,escape:escapeHtml,dateText:dayText,onPick:openPlan,
        lines:planChart.map(({s,closed,color},i)=>{
          const points=[];let sum=0;
          for(const tr of closed){
            const v=r?computeR(tr):computePnL(tr),day=dayAt(keyOf(tr));
            if(v===null)continue;
            sum+=v;
            if(points.length&&points[points.length-1][0]===day)points[points.length-1][1]=sum;else points.push([day,sum]);
          }
          // Eight colours are as many as the eye keeps apart. Later strategies stay grey until pointed at.
          const plain=i>=8||worn.has(color);
          worn.add(color);
          return {id:s.id,name:s.name,color:plain?'var(--text-2)':color,plain,points};
        })});
    }
    const r=inR([planChart]),rows=planChart.closed.filter(tr=>!r||computeR(tr)!==null),unit=r?fmtRs:money;
    TBCurves.trades(host,{reveal,color:planChart.color,places:rows.length<4?6:rows.length<9?10:rows.length,format:unit,compact:r?shortR:axis,escape:escapeHtml,
      words:{each:loc('逐笔盈亏','Each trade','逐筆盈虧'),one:loc('本笔','This trade','本筆'),sum:loc('累计','Total','累計'),below:loc('距高点','Below peak','距高點')},
      rows:rows.map((tr,i)=>({v:r?computeR(tr):computePnL(tr),short:keyOf(tr).slice(5).replace('-','/'),full:fmtDate(when(tr))+' · '+tr.symbol+' #'+(i+1)})),
      onPick:i=>openDetail(rows[i].id)});
  }
  // A trade belongs to one part of each split.
  const WEEK=['日','一','二','三','四','五','六'];
  const SPLITS={
    session:{name:()=>loc('时段','Session','時段'),key:tr=>TBClock.session(tr.entryDate)?.key||'outside',order:['asia','london','before','newyork','after','break','weekend','outside'],text:k=>TBClock.label(k,loc)},
    symbol:{name:()=>loc('品种','Symbol','品種'),key:tr=>tr.symbol,text:k=>k},
    side:{name:()=>loc('方向','Side','方向'),key:tr=>tr.side,order:['LONG','SHORT'],text:k=>sideText({side:k})},
    weekday:{name:()=>loc('星期','Weekday','星期'),key:tr=>String(new Date(dayAt(fmtDateOnly(tr.entryDate))).getUTCDay()),order:['1','2','3','4','5','6','0'],text:k=>loc('周'+WEEK[k],['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][k],'週'+WEEK[k])},
    month:{name:()=>loc('月份','Month','月份'),key:tr=>keyOf(tr).slice(0,7),text:k=>k.replace('-','/')}
  };
  function splitUp(list,kind){
    const {key,order}=SPLITS[kind],parts=new Map();
    for(const tr of list){const k=key(tr);if(!parts.has(k))parts.set(k,[]);parts.get(k).push(tr)}
    const rows=[...parts].map(([k,l])=>({k,n:l.length,net:totalOf(l),wins:l.filter(tr=>computePnL(tr)>0).length}));
    return order?rows.sort((a,b)=>order.indexOf(a.k)-order.indexOf(b.k)):kind==='month'?rows.sort((a,b)=>a.k<b.k?1:-1).slice(0,8):rows.sort((a,b)=>Math.abs(b.net)-Math.abs(a.net)).slice(0,8);
  }
  const splitPick=(name,kinds,now)=>`<div class="segments" role="group">${kinds.map(k=>`<button data-${name}="${k}" aria-pressed="${k===now}">${SPLITS[k].name()}</button>`).join('')}</div>`;
  // All strategies together: their curves, how they measure up, and where each one earns.
  function comparePage(book,loose,spanned){
    const list=book.filter(b=>b.closed.length);
    if(!list.length)return `<section class="tile plan-main plan-none">${icon('ChartNoAxesCombined')}<h2>${spanned?loc('这段时间没有已平仓的交易','No closed trades in this period','這段時間沒有已平倉的交易'):loc('还没有可以比较的策略','Nothing to compare yet','還沒有可以比較的策略')}</h2>
      <p>${spanned?loc('换一个时间范围再看。','Try a longer period.','換一個時間範圍再看。'):loose.length?loc('把已有交易归入策略，每条策略就会有自己的收益曲线。','File your trades under strategies and each one gets its own curve.','把已有交易歸入策略，每條策略就會有自己的收益曲線。'):loc('记下交易时选好策略，每条策略就会有自己的收益曲线。','Choose a strategy when you record a trade and each one gets its own curve.','記下交易時選好策略，每條策略就會有自己的收益曲線。')}</p>
      ${spanned?`<button class="btn" data-span-all>${loc('看全部时间','Show all time','看全部時間')}</button>`:loose.length?`<button class="btn primary" data-plan="${INBOX}">${loc(`归类 ${loose.length} 笔交易`,`File ${countText(loose.length)}`,`歸類 ${loose.length} 筆交易`)}</button>`:''}</section>`;
    return `<section class="tile plan-curves"><div class="tile-head"><h2>${loc('收益曲线','Equity curves','收益曲線')}</h2>${unitPick(list)}</div>
        <div class="plot" id="plan-chart" tabindex="0" role="group" aria-label="${loc('各策略累计盈亏曲线，可用左右箭头查看','Equity curve of every strategy','各策略累計盈虧曲線，可用左右箭頭查看')}"></div>
        <div class="plan-legend">${list.slice(0,8).map(b=>`<button type="button" data-show="${escapeHtml(b.s.id)}" aria-pressed="false" style="--c:${b.color}"><i></i>${escapeHtml(b.s.name)}</button>`).join('')}</div>
        ${skipNote(list)}</section>
      ${planMatrix(list)}${planHeat(list)}`;
  }
  function planMatrix(list){
    const sort=$('plan-sort').value,fair=list.filter(b=>b.closed.length>=FEW);
    const cols=[
      ['rate',loc('胜率','Win rate','勝率'),b=>b.stats.winRate,v=>v.toFixed(0)+'%',100],
      ['factor',loc('盈利因子','Profit factor'),b=>b.stats.profitFactor,ratio],
      ['avg',loc('平均 R','Avg R'),b=>b.scored?b.stats.avgR:null,fmtR],
      ['exp',loc('单笔期望','Expectancy','單筆期望'),b=>b.stats.expectancy,v=>Math.abs(v)>=1000?brief(v):money(v)],
      ['dd',loc('最大回撤','Drawdown'),b=>b.stats.maxDrawdown,v=>brief(-v),0,true],
      ['count',loc('笔数','Trades','筆數'),b=>b.closed.length,v=>v,0]
    ].map(([key,name,read,text,full,low])=>{
      const seen=fair.map(read).filter(v=>v!==null),top=Math.max(full||0,...list.map(read).filter(Number.isFinite).map(Math.abs))||1;
      return {key,name,read,text,top,best:fair.length>1&&key!=='count'&&seen.length?(low?Math.min(...seen):Math.max(...seen)):null};
    });
    // A narrow screen has room for one measure at a time: the one the ranking uses.
    const now=cols.some(c=>c.key===sort)?sort:'rate';
    return `<section class="tile plan-measure"><div class="tile-head"><h2>${loc('指标对比','How they measure up','指標對比')}</h2></div>
      <div class="gauges" role="table"><div class="gauges-head" role="row"><span role="columnheader">${loc('策略','Strategy','策略')}</span>${cols.map(c=>`<button role="columnheader" data-by="${c.key}" class="${now===c.key?'now':''}" aria-pressed="${sort===c.key}">${c.name}${sort===c.key?icon('ChevronDown'):''}</button>`).join('')}</div>
      ${list.map(b=>{const few=b.closed.length<FEW;return `<div class="gauges-row${few?' few':''}" role="row" data-row="${escapeHtml(b.s.id)}" style="--c:${b.color}"><button role="rowheader" data-plan="${escapeHtml(b.s.id)}"><i></i><b>${escapeHtml(b.s.name)}</b></button>${cols.map(c=>{
        const v=c.read(b),won=!few&&v!==null&&v===c.best;
        return `<div role="cell" data-name="${c.name}" class="${c.key}${now===c.key?' now':''}${won?' best':''}${v!==null&&v<0?' minus':''}"><strong>${v===null?'—':c.text(v)}${won?icon('Star'):''}</strong><u style="--w:${v===null?0:(Math.min(1,Math.abs(Number.isFinite(v)?v:c.top)/c.top)*100).toFixed(1)}%"></u></div>`}).join('')}</div>`}).join('')}</div>
      <p class="plan-note">${fair.length<list.length?loc(`灰色的不足 ${FEW} 笔，样本太少，先不参与评比`,`Grey: under ${FEW} trades, too few to judge`,`灰色的不足 ${FEW} 筆，樣本太少，先不參與評比`):loc('星标是这一列表现最好的策略','A star marks the best in each column','星標是這一列表現最好的策略')}</p></section>`;
  }
  function planHeat(list){
    const split=SPLITS[planGrid],rows=list.map(b=>({b,parts:new Map(splitUp(b.closed,planGrid).map(p=>[p.k,p]))}));
    const core=planGrid==='session'?['asia','london','newyork']:['1','2','3','4','5'],seen=new Set([...core,...rows.flatMap(r=>[...r.parts.keys()])]),keys=split.order.filter(k=>seen.has(k));
    const top=Math.max(1,...rows.flatMap(r=>[...r.parts.values()].map(p=>Math.abs(p.net))));
    const cell=p=>p?`<div role="cell" class="${tone(p.net)}" style="--a:${(10+Math.sqrt(Math.abs(p.net)/top)*50).toFixed(0)}%"><strong>${brief(p.net)}</strong><small>${loc(p.n+' 笔',p.n,p.n+' 筆')} · ${Math.round(p.wins/p.n*100)}%</small></div>`:'<div role="cell" class="nil"></div>';
    return `<section class="tile plan-where"><div class="tile-head"><h2>${planGrid==='session'?loc('时段表现','By session','時段表現'):loc('星期表现','By weekday','星期表現')}</h2>${splitPick('grid',['session','weekday'],planGrid)}</div>
      <div class="heat-scroll"><div class="heat" role="table" style="--n:${keys.length}"><div role="row"><span></span>${keys.map(k=>`<span role="columnheader">${k==='before'?loc('纽约盘前','NY pre','紐約盤前'):split.text(k)}</span>`).join('')}</div>
      ${rows.map(({b,parts})=>`<div role="row" data-row="${escapeHtml(b.s.id)}" style="--c:${b.color}"><button role="rowheader" data-plan="${escapeHtml(b.s.id)}"><i></i><b>${escapeHtml(b.s.name)}</b></button>${keys.map(k=>cell(parts.get(k))).join('')}</div>`).join('')}</div></div>
      <p class="plan-note">${loc('颜色越深，赚得或亏得越多。小字是笔数和胜率','Deeper colour means a larger result. Below it: trades and win rate','顏色越深，賺得或虧得越多。小字是筆數和勝率')}</p></section>`;
  }
  function splitRows(list){
    const parts=splitUp(list,planCut),peak=Math.max(1,...parts.map(p=>Math.abs(p.net)));
    return parts.map(p=>`<div ${planCut==='session'?`data-session="${p.k}"`:''}><b>${escapeHtml(SPLITS[planCut].text(p.k))}</b><strong class="${tone(p.net)}">${money(p.net)}</strong><i class="${tone(p.net)}"><u style="width:${(Math.abs(p.net)/peak*100).toFixed(1)}%"></u></i><small>${countText(p.n)} · ${loc('胜率','wins','勝率')} ${Math.round(p.wins/p.n*100)}%</small></div>`).join('');
  }
  // How far trades ran, in steps of one R. The shape tells whether wins are larger than losses.
  function spreadTile(list){
    const all=list.map(computeR).filter(v=>v!==null);
    if(all.length<5)return '';
    const names=['≤−2R','−1R','0','1R','2R','3R','≥4R'],counts=names.map(()=>0);
    for(const v of all)counts[Math.max(-2,Math.min(4,Math.round(v)))+2]++;
    const top=Math.max(...counts),mean=l=>l.length?Math.abs(l.reduce((a,b)=>a+b,0)/l.length).toFixed(2)+'R':'—';
    return `<section class="tile plan-spread"><div class="tile-head"><h2>${loc('R 倍数分布','R distribution','R 倍數分佈')}</h2></div>
      <p class="plan-pairing"><span>${loc('平均赚','Avg win','平均賺')}<b class="gain">${mean(all.filter(v=>v>0))}</b></span><span>${loc('平均亏','Avg loss','平均虧')}<b class="drop">${mean(all.filter(v=>v<0))}</b></span></p>
      <div class="r-bars">${counts.map((n,i)=>`<div class="${i<2?'drop':i>2?'gain':'even'}"><small>${n||''}</small><u style="height:${(n/top*100).toFixed(1)}%"></u><span>${names[i]}</span></div>`).join('')}</div></section>`;
  }
  const planBack=()=>`<button class="plan-back" data-plan-back>${icon('ChevronLeft')}${loc('策略管理','Strategies','策略管理')}</button>`;
  function planPage(one,loose,spanned){
    const {s,rows,closed,stats:a,color,every}=one;
    const k=escapeHtml(s.id),n=closed.length,act=(name,i,text,cls='btn')=>`<button class="${cls}" data-saction="${name}" data-sid="${k}" ${cls==='plain'?`aria-label="${text}" title="${text}"`:''}>${icon(i)}${cls==='plain'?'':text}</button>`;
    const market={trending:loc('趋势行情','Trending','趨勢行情'),ranging:loc('震荡行情','Ranging','震盪行情'),volatile:loc('高波动','Volatile','高波動')}[s.market];
    const tags=[market,s.risk&&loc(`单笔风险 ${s.risk}%`,`Risk ${s.risk}%`,`單筆風險 ${s.risk}%`),s.rr&&loc(`最低盈亏比 ${s.rr}`,`Min R:R ${s.rr}`,`最低盈虧比 ${s.rr}`)].filter(Boolean);
    const figures=[
      [loc('胜率','Win rate','勝率'),a.winRate.toFixed(1)+'%'],
      [loc('盈利因子','Profit factor'),a.wins||a.losses?ratio(a.profitFactor):'—'],
      [loc('平均 R','Avg R'),closed.some(tr=>computeR(tr)!==null)?fmtR(a.avgR):'—'],
      [loc('单笔期望','Expectancy','單筆期望'),money(a.expectancy)],
      [loc('最大回撤','Max drawdown'),fmtMoney(-a.maxDrawdown)],
      streakStat(a)
    ];
    const head=`<header class="plan-head"><div><h2 class="plan-name" style="--c:${color}">${escapeHtml(s.name)}</h2>${tags.length?`<p class="plan-tags">${tags.map(x=>`<span>${x}</span>`).join('')}</p>`:''}</div>
      <div class="plan-tools">${act('new','Plus',loc('记一笔','New trade','記一筆'))}${loose.length&&rows.length?act('assign','Layers3',loc('关联交易','Link trades','關聯交易')):''}${act('edit','Pencil',loc('编辑策略','Edit strategy','編輯策略'),'plain')}${act('delete','Trash2',loc('删除策略','Delete strategy','刪除策略'),'plain')}</div></header>`;
    const rules=[[loc('策略描述','Overview','策略描述'),s.description],[loc('入场条件','Entry','入場條件'),s.entry],[loc('离场条件','Exit','離場條件'),s.exit],[loc('复盘与改进','Lessons','覆盤與改進'),s.notes]].map(([name,text])=>[name,planLines(text)]).filter(r=>r[1].length);
    const ruleTile=`<section class="tile plan-rules"><div class="tile-head"><h2>${loc('交易规则','Rules','交易規則')}</h2>${rules.length?`<button class="text-link" data-saction="edit" data-sid="${k}">${loc('编辑','Edit','編輯')}</button>`:''}</div>
      ${rules.length?rules.map(([name,lines])=>`<h3>${name}</h3>${lines.length>1?`<ul>${lines.map(x=>`<li>${escapeHtml(x)}</li>`).join('')}</ul>`:`<p>${escapeHtml(lines[0])}</p>`}`).join(''):
        `<div class="plan-void"><p>${loc('写下入场和离场条件，复盘时就能对照自己有没有按规则做。','Write down when to enter and when to leave, then check each trade against it.','寫下進場和離場條件，覆盤時就能對照自己有沒有按規則做。')}</p>${act('edit','NotebookPen',loc('写规则','Write the rules','寫規則'))}</div>`}</section>`;
    if(!rows.length&&every)return planBack()+`<section class="tile plan-main">${head}<div class="plan-void big"><p>${loc('这段时间没有交易。','No trades in this period.','這段時間沒有交易。')}</p><button class="btn" data-span-all>${loc('看全部时间','Show all time','看全部時間')}</button></div></section><div class="plan-pair">${ruleTile}</div>`;
    if(!rows.length){
      const few=loose.slice(0,6);
      return planBack()+`<section class="tile plan-main">${head}<div class="plan-void big"><p>${loose.length?loc('这条策略还没有交易。从下面挑几笔归进来，就能看到它的曲线和胜率。','No trades yet. File a few from below to see its curve and win rate.','這條策略還沒有交易。從下面挑幾筆歸進來，就能看到它的曲線和勝率。'):loc('这条策略还没有交易。记下第一笔后，这里会显示它的曲线和胜率。','No trades yet. Record the first one to see its curve and win rate.','這條策略還沒有交易。記下第一筆後，這裡會顯示它的曲線和勝率。')}</p></div></section>
        <div class="plan-pair">${few.length?`<section class="tile plan-quick"><div class="tile-head"><h2>${loc('待归类交易','Trades to file','待歸類交易')}</h2>${loose.length>few.length?`<button class="text-link" data-saction="assign" data-sid="${k}">${loc('批量选择','Select many','批次選擇')}${icon('ArrowRight')}</button>`:''}</div>
          ${few.map(tr=>`<div class="plan-file">${compactRow(tr)}<button class="btn" data-saction="file" data-sid="${k}" data-tid="${escapeHtml(tr.id)}">${loc('归入','File','歸入')}</button></div>`).join('')}</section>`:''}${ruleTile}</div>`;
    }
    const spread=spreadTile(closed),kinds=['session','symbol','side','weekday','month'],sumR=one.scored?closed.reduce((n,tr)=>n+(computeR(tr)||0),0):null;
    // Beside the rules, the list is about as long as they are.
    const beside=spread?Math.min(6,3+Math.ceil(rules.reduce((m,r)=>m+1+r[1].length,0)/3)):6;
    const last=`<section class="tile plan-last"><div class="tile-head"><h2>${loc('最近交易','Recent trades','最近交易')}</h2><button class="text-link" data-saction="history" data-sid="${k}">${loc('全部 ','All ','全部 ')}${countText(every)}${icon('ArrowRight')}</button></div>
        <div>${rows.slice(-beside).reverse().map(compactRow).join('')}</div></section>`;
    return planBack()+`<section class="tile plan-main">${head}
        ${n?`<div class="plan-top"><div class="plan-net"><span>${loc('净盈亏','Net P&L','淨盈虧')}</span><strong class="${tone(a.total)}">${money(a.total)}</strong><small>${loc(`${n} 笔已平仓，${a.wins} 胜 ${a.losses} 负${a.breakeven?` ${a.breakeven} 平`:''}`,`${n} closed, ${a.wins} W ${a.losses} L`,`${n} 筆已平倉，${a.wins} 勝 ${a.losses} 負${a.breakeven?` ${a.breakeven} 平`:''}`)}${sumR!==null?loc(`，共 ${fmtRs(sumR)}`,`, ${fmtRs(sumR)}`,`，共 ${fmtRs(sumR)}`):''}${rows.length>n?loc(`，${rows.length-n} 笔持仓`,`, ${rows.length-n} open`,`，${rows.length-n} 筆持倉`):''}</small></div>${unitPick([one])}</div>
        <div class="plot" id="plan-chart" tabindex="0" role="group" aria-label="${loc('累计盈亏曲线，可用左右箭头查看','Equity curve','累計盈虧曲線，可用左右箭頭查看')}"></div>
        ${skipNote([one])}
        <dl class="plan-figures">${figures.map(([name,v,c=''])=>`<div><dt>${name}</dt><dd class="${c}">${v}</dd></div>`).join('')}</dl>
        ${n<20?`<div class="plan-sample"><i><u style="width:${n*5}%"></u></i><span>${loc(`目前 ${n} 笔，满 20 笔后这些数字才比较可靠`,`${n} of 20 trades. These figures settle with more trades`,`目前 ${n} 筆，滿 20 筆後這些數字才比較可靠`)}</span></div>`:''}`:`<div class="plan-void big"><p>${loc('有持仓，还没有平仓的交易。','Open positions only. Nothing closed yet.','有持倉，還沒有平倉的交易。')}</p></div>`}</section>
      <div class="plan-pair">${n?`<section class="tile plan-hours"><div class="tile-head"><h2>${loc('表现拆分','Breakdown','表現拆分')}</h2>${splitPick('cut',kinds,planCut)}</div><div id="plan-split">${splitRows(closed)}</div></section>`:''}${spread||ruleTile}</div>
      ${spread?`<div class="plan-pair">${ruleTile}${last}</div>`:last}`;
  }
  // Filing: tick trades, then press a strategy.
  function inboxPage(loose,book){
    const ids=new Set(loose.map(t=>t.id));
    planPicked=new Set([...planPicked].filter(id=>ids.has(id)));
    const list=loose.slice(0,planShown),all=loose.every(t=>planPicked.has(t.id));
    return planBack()+`<section class="tile plan-main plan-filing"><header class="plan-head"><div><h2>${loc('待归类','Not filed yet','待歸類')}</h2><p>${loc('先勾选交易，再点要归入的策略。','Tick trades, then press the strategy they belong to.','先勾選交易，再點要歸入的策略。')}</p></div>
        <div class="plan-tools"><button class="btn" data-pick-all>${all?loc('取消全选','Clear','取消全選'):loc('全选 ','Select all ','全選 ')+(all?'':loose.length)}</button></div></header>
      <div class="plan-targets" role="group" aria-label="${loc('归入策略','File under','歸入策略')}">${[...book].sort((a,b)=>a.i-b.i).map(b=>`<button style="--c:${b.color}" data-file-to="${escapeHtml(b.s.id)}" ${planPicked.size?'':'disabled'}><i></i>${escapeHtml(b.s.name)}</button>`).join('')}</div>
      <div class="plan-pick">${list.map(tr=>`<label><input type="checkbox" value="${escapeHtml(tr.id)}" ${planPicked.has(tr.id)?'checked':''}>${compactRow(tr).replace('<button','<div').replace('</button>','</div>').replace(/ data-trade="[^"]*"/,'')}</label>`).join('')}</div>
      ${loose.length>list.length?`<button class="btn plan-more-rows" data-more-rows>${loc(`再显示 ${Math.min(80,loose.length-list.length)} 笔`,`Show ${Math.min(80,loose.length-list.length)} more`,`再顯示 ${Math.min(80,loose.length-list.length)} 筆`)}</button>`:''}</section>`;
  }
  async function fileTrades(ids,s){
    if(planBusy||!ids.length||!s)return;
    const chosen=new Set(ids),page=$('playbook');
    try{
      planBusy=true;page.inert=true;
      await commitPlan(trades.map(t=>chosen.has(t.id)?{...t,strategy:s.name,strategyId:s.id,updatedAt:new Date().toISOString()}:t),strategies);
      chosen.forEach(id=>planPicked.delete(id));
      showToast(loc(`已归入 ${s.name} · ${countText(ids.length)}`,`Filed under ${s.name} · ${countText(ids.length)}`,`已歸入 ${s.name} · ${countText(ids.length)}`),'success');
    }catch(e){showToast(e.message,'error')}
    finally{planBusy=false;page.inert=false}
  }
  function openPlan(id){
    const from=planAt;
    planAt=id||null;planShown=40;
    if(narrow()){
      if(!from){planScroll=scrollY;history.pushState({plan:true},'')}
      renderStrategies();scrollTo(0,0);
    }else renderStrategies();
    $('plan-page').animate?.([{opacity:.2},{opacity:1}],{duration:200,easing:'ease-out'});
  }
  function closePlan(){
    if(!planAt||!narrow())return;
    planAt=null;renderStrategies();scrollTo(0,planScroll);
  }
  function wirePlaybook(){
    addEventListener('popstate',()=>{if(currentView==='strategies')closePlan()});
    $('plan-sort').onchange=$('plan-span').onchange=renderStrategies;
    const view=$('view-strategies');
    // Pointing at a strategy anywhere on the page brings out its curve.
    view.addEventListener('pointerover',e=>{
      if(planAt||e.pointerType==='touch'||e.target.closest('#plan-chart'))return;
      const row=e.target.closest('[data-row],[data-plan]');
      $('plan-chart')?.focusLine?.(row?row.dataset.row||row.dataset.plan||null:null);
    });
    view.addEventListener('pointerleave',()=>$('plan-chart')?.focusLine?.(null));
    const press=(btn,name)=>{for(const b of btn.parentElement.querySelectorAll(`[data-${name}]`))b.setAttribute('aria-pressed',b===btn)};
    view.addEventListener('change',e=>{
      if(!e.target.closest('.plan-pick'))return;
      if(e.target.checked)planPicked.add(e.target.value);else planPicked.delete(e.target.value);
      view.querySelectorAll('[data-file-to]').forEach(b=>b.disabled=!planPicked.size);
      const all=view.querySelector('[data-pick-all]'),total=trades.filter(t=>!resolvePlan(t)).length;
      all.textContent=planPicked.size?loc('已选 ','Selected ','已選 ')+planPicked.size:loc('全选 ','Select all ','全選 ')+total;
    });
    view.addEventListener('click',async e=>{
      const btn=e.target.closest('button');
      if(!btn||planBusy)return;
      const d=btn.dataset;
      if('plan' in d)return openPlan(d.plan);
      if(d.unit){if(planUnit===d.unit)return;planUnit=d.unit;press(btn,'unit');$('plan-skip').outerHTML=skipNote([].concat(planChart));return drawPlanChart(true)}
      if(d.cut){planCut=d.cut;press(btn,'cut');$('plan-split').innerHTML=splitRows(planChart.closed);return}
      if(d.grid){
        planGrid=d.grid;press(btn,'grid');
        const now=btn.closest('.tile'),next=document.createElement('div');next.innerHTML=planHeat(planChart);
        for(const part of ['h2','.heat-scroll'])now.querySelector(part).replaceWith(next.querySelector(part));
        return;
      }
      if(d.show){
        const on=btn.getAttribute('aria-pressed')!=='true';
        for(const b of btn.parentElement.children)b.setAttribute('aria-pressed',on&&b===btn);
        return $('plan-chart').focusLine?.(on?d.show:null);
      }
      if(d.by){$('plan-sort').value=d.by;return renderStrategies()}
      if('spanAll' in d){$('plan-span').value='all';return renderStrategies()}
      if('planBack' in d)return history.state?.plan?history.back():closePlan();
      if('moreRows' in d){planShown+=80;return renderStrategies()}
      if('pickAll' in d){
        const loose=trades.filter(t=>!resolvePlan(t));
        planPicked=planPicked.size?new Set():new Set(loose.map(t=>t.id));
        return renderStrategies();
      }
      if(d.fileTo)return fileTrades([...planPicked],strategies.find(s=>s.id===d.fileTo));
      if(d.saction==='create')return openStrategyModal();
      const plan=strategies.find(s=>s.id===d.sid);
      if(!d.saction||!plan)return;
      if(d.saction==='file')return fileTrades([d.tid],plan);
      if(d.saction==='history'||d.saction==='assign')return planList(plan,d.saction==='assign');
      if(d.saction==='new'){openTradeModal();$('f-strategy').value=plan.name;return}
      if(d.saction==='edit')return openStrategyModal(plan.id);
      if(d.saction==='delete'&&await confirmDialog(loc('删除策略','Delete strategy','刪除策略'),loc(`确认删除「${plan.name}」？已关联的交易会保留，并回到待归类。`,`Delete “${plan.name}”? Its trades stay in the journal.`,`確認刪除「${plan.name}」？已關聯的交易會保留，並回到待歸類。`))){
        strategies=strategies.filter(x=>x.id!==plan.id);
        planAt=null;
        saveStrategies();renderStrategies();
        showToast(loc('策略已删除','Strategy deleted','策略已刪除'),'success');
      }
    });
  }
  function planList(s,assign){
    const dlg=$('plan-sheet'),list=$('plan-items'),search=$('plan-search'),save=$('plan-apply'),selected=new Set();
    const available=trades.filter(t=>assign?!resolvePlan(t):resolvePlan(t)===s).sort(sortByTime).reverse();
    let shown=[],version=generation;
    const title=assign?loc('关联交易','Link trades'):loc('交易明细','Trade detail');
    $('plan-title').textContent=s.name+' · '+title;
    search.placeholder=loc('搜索品种、日期、原标签或笔记','Symbol, date, old tag or note');
    search.value='';
    $('plan-foot').hidden=!assign;
    $('plan-all').hidden=!assign;
    $('plan-error').textContent='';
    $('plan-close').onclick=()=>dlg.close();
    dlg.oncancel=e=>{if(planBusy)e.preventDefault()};
    function count(){
      save.textContent=loc('确认关联','Link selected')+' · '+selected.size;
      save.disabled=!selected.size||planBusy;
      $('plan-all').disabled=!shown.length||planBusy;
      $('plan-all').textContent=shown.length&&shown.every(t=>selected.has(t.id))?loc('取消全选','Deselect'):loc('全选结果','Select results');
      $('plan-note').textContent=assign?loc('仅列出未归类记录。确认后，所选交易的原标签将替换为「'+s.name+'」。','Only unlinked trades. Selected labels will be replaced by '+s.name+'.'):
        countText(shown.length)+' · '+loc('已平仓净盈亏','Closed net P&L')+' '+money(totalOf(shown.filter(isClosed)));
    }
    function draw(){
      const query=nameKey(search.value);
      shown=available.filter(t=>nameKey([t.symbol,t.contract,t.account,fmtDate(when(t)),fmtDate(t.entryDate),t.strategy,t.notes].join(' ')).includes(query));
      list.innerHTML=shown.map(t=>{
        const net=computePnL(t),id=escapeHtml(t.id);
        const content=`${symbolIcon(t.symbol,29)}<span><b>${escapeHtml(t.contract||t.symbol)} · ${sideText(t)} × ${escapeHtml(t.qty)}</b>
         <small>${fmtDate(when(t))} ${escapeHtml(t.account||'')}</small>
         <small>${tidy(t.entry)} → ${isClosed(t)?tidy(t.exit):'—'} ${assign&&t.strategy?' · '+escapeHtml(t.strategy):''}</small></span>
         <span class="plan-pnl"><b class="${tone(net)}">${net===null?loc('持仓中','Open'):money(net)}</b><small>${computeR(t)===null?'—':fmtR(computeR(t))}</small></span>`;
        return assign?`<label><input type="checkbox" value="${id}" ${selected.has(t.id)?'checked':''}>${content}</label>`:`<button data-trade="${id}">${content}${icon('ChevronRight')}</button>`;
      }).join('')||`<p>${loc('没有匹配的交易','No matching trades')}</p>`;
      count();
    }
    search.oninput=draw;
    list.onchange=e=>{if(e.target.checked)selected.add(e.target.value);else selected.delete(e.target.value);count()};
    list.onclick=e=>{if(e.target.closest('[data-trade]'))dlg.close()};
    $('plan-all').onclick=()=>{
      const action=shown.every(t=>selected.has(t.id))?'delete':'add';
      shown.forEach(t=>selected[action](t.id));draw();
    };
    save.onclick=async()=>{
      if(!selected.size||planBusy)return;
      if(generation!==version){$('plan-error').textContent=loc('日志已变化，请重新打开','Journal changed. Reopen the list.');return}
      const next=trades.map(t=>selected.has(t.id)?{...t,strategy:s.name,strategyId:s.id,updatedAt:new Date().toISOString()}:t);
      try{
        planBusy=true;dlg.inert=true;
        await commitPlan(next,strategies);
        dlg.close();showToast(loc('已关联 ','Linked ')+countText(selected.size),'success');
      }catch(e){$('plan-error').textContent=e.message}
      finally{dlg.inert=false;planBusy=false}
    };
    draw();dlg.showModal();list.scrollTop=0;
  }


  // Update strategy dropdown in trade modal to use user-created strategies
  function updateStrategyDropdown() {
    const sel = $('f-strategy');
    if (!sel) return;
    const current = sel.value;
    const userStrats = [...new Set([...strategies.map(s=>s.name), ...trades.map(planName).filter(Boolean)])];
    if (userStrats.length === 0) {
      sel.innerHTML = '<option value="">'+loc("未指定，可在策略管理中新建","-- No strategies yet. Create in Strategy Manager --","未指定，可在策略管理中新建")+'</option>';
    } else {
      sel.innerHTML = '<option value="">'+loc("未指定","-- None --","未指定")+'</option>' +
        userStrats.map(name => `<option value="${escapeHtml(name)}"${name === current ? ' selected' : ''}>${escapeHtml(name)}</option>`).join('');
    }
  }

  // ================================================================
  // Confirm dialog
  // ================================================================
  function confirmDialog(title, msg) {
    return new Promise((resolve) => {
      $('confirm-title').textContent = title;
      $('confirm-msg').textContent = msg;
      const modal = $('confirm-modal');
      modal.classList.add('open');
      const cleanup = () => {
        modal.classList.remove('open');
        $('confirm-ok').onclick = null;
        $('confirm-cancel').onclick = null;
      };
      $('confirm-ok').onclick = () => { cleanup(); resolve(true); };
      $('confirm-cancel').onclick = () => { cleanup(); resolve(false); };
    });
  }

  // ================================================================
  // Navigation
  // ================================================================
  function navTo(view) {
    closeNav();
    window.scrollTo(0,0);
    currentView = view;
    $$('.view').forEach(v => v.classList.remove('active'));
    const target = $('view-' + view);
    if (target) target.classList.add('active');
    $$('.nav-item[data-view]').forEach(b => {
      b.classList.toggle('active', b.dataset.view === view);
    });

    if(view==='strategies'&&planAt&&narrow()){planAt=null;drawn[view]=''}
    if(drawn[view]!==inputsOf(view))render();
  }
  // Everything a page is drawn from. Equal inputs mean the page on screen is still right.
  const drawn={};
  const inputsOf=view=>[generation,noteTurn,trades.length,strategies.length,currentLang,currentTheme,window.innerWidth,mode,
    +calDate,+(miniMonth||0),JSON.stringify(conditions),fmtDateOnly(new Date()),
    ...Array.from($('view-'+view)?.querySelectorAll('select,input')||[],el=>el.value)].join('|');

  // ===== Learning / Courses =====
  const LEARN_LINKS_KEY = 'tb_learn_links';
  function getLearnLinks() {
    if(demo)return {};
    try { return JSON.parse(localStorage.getItem(LEARN_LINKS_KEY) || '{}'); }
    catch(e) { return {}; }
  }
  function setLearnLinks(obj) {
    try { localStorage.setItem(LEARN_LINKS_KEY, JSON.stringify(obj || {})); } catch(e) {}
  }
  // ⚠️ 课程数据在这里编辑。改 title / desc / winRate / avgR / lessons 即可
  const LEARN_COURSES = [
    {
      title: 'London IFVG',
      tagline: 'London session inverse FVG master',
      desc: 'Precision entries on London kill zone using inverted fair value gaps. The setup that made our top trader 6 figures.',
      winRate: 72, avgR: 2.4, lessonCount: 6,
      lessons: ['Session bias framework', 'IFVG recognition', 'Entry precision & triggers'],
      extra: '+ 3 more lessons · cBot source · backtest data',
      theme: 'blue',
      hot: true,
    },
    {
      title: 'VWAP FVG',
      tagline: 'Institutional liquidity sniper',
      desc: 'Catch VWAP rejections paired with FVG confluence. Designed for prop firm funded accounts — tight risk, explosive upside.',
      winRate: 68, avgR: 3.1, lessonCount: 7,
      lessons: ['VWAP mechanics deep-dive', 'FVG + VWAP confluence', 'Risk sizing for prop firms'],
      extra: '+ 4 more lessons · cBot source · live trade replays',
      theme: 'purple',
      hot: false,
    },
    {
      title: 'Smart Money Concepts',
      tagline: 'Read the chart like an institution',
      desc: 'Market structure, order blocks, liquidity sweeps. The complete SMC framework used by the pros — no fluff.',
      winRate: 64, avgR: 2.8, lessonCount: 9,
      lessons: ['Market structure foundations', 'Order block identification', 'Liquidity & stop hunts'],
      extra: '+ 6 more lessons · templates · indicator pack',
      theme: 'green',
      hot: false,
    },
    {
      title: 'Auto-Trade cBot Pack',
      tagline: 'Hands-off signal execution',
      desc: 'Full cTrader bot source code for all strategies above. Plug in, backtest, go live. Copy trades while you sleep.',
      winRate: null, avgR: null, lessonCount: 8,
      lessons: ['cBot setup & deployment', 'Parameter optimization', 'Copy-trade infrastructure'],
      extra: '+ 5 more lessons · Premium Discord alerts',
      theme: 'gold',
      hot: false,
    },
  ];
  function renderLearning() {
    // Hero links
    const links = getLearnLinks();
    const btnTg = document.getElementById('learn-btn-tg');
    const btnWx = document.getElementById('learn-btn-wx');
    for(const [btn,url] of [[btnTg,links.telegram],[btnWx,links.wechat]]) {
      if (!btn) continue;
      btn.href=url||'#';
      btn.onclick=event=>{ if(!url || url==='#'){ event.preventDefault(); promptLearnLinks() } };
    }

    // Per-course theme palette (accent stripe, glow, badge, CTA, shadow)
    const THEMES = {
      blue: {
        accent: 'linear-gradient(90deg, #3B82F6, #06B6D4)',
        glow: 'radial-gradient(circle at top right, rgba(59,130,246,0.12), transparent 70%)',
        badgeBg: 'rgba(59,130,246,0.12)', badgeFg: '#1E40AF',
        badgeBgDark: 'rgba(59,130,246,0.2)', badgeFgDark: '#93C5FD',
        cta: 'linear-gradient(135deg, #3B82F6, #1E40AF)',
        ctaShadow: 'rgba(30,64,175,0.4)',
      },
      purple: {
        accent: 'linear-gradient(90deg, #8B5CF6, #EC4899)',
        glow: 'radial-gradient(circle at top right, rgba(139,92,246,0.12), transparent 70%)',
        badgeBg: 'rgba(139,92,246,0.12)', badgeFg: '#6B21A8',
        badgeBgDark: 'rgba(139,92,246,0.22)', badgeFgDark: '#D8B4FE',
        cta: 'linear-gradient(135deg, #8B5CF6, #6B21A8)',
        ctaShadow: 'rgba(107,33,168,0.4)',
      },
      green: {
        accent: 'linear-gradient(90deg, #10B981, #059669)',
        glow: 'radial-gradient(circle at top right, rgba(16,185,129,0.12), transparent 70%)',
        badgeBg: 'rgba(16,185,129,0.12)', badgeFg: '#065F46',
        badgeBgDark: 'rgba(16,185,129,0.22)', badgeFgDark: '#6EE7B7',
        cta: 'linear-gradient(135deg, #10B981, #047857)',
        ctaShadow: 'rgba(4,120,87,0.4)',
      },
      gold: {
        accent: 'linear-gradient(90deg, #F59E0B, #D97706)',
        glow: 'radial-gradient(circle at top right, rgba(245,158,11,0.14), transparent 70%)',
        badgeBg: 'rgba(245,158,11,0.15)', badgeFg: '#854F0B',
        badgeBgDark: 'rgba(245,158,11,0.2)', badgeFgDark: '#FCD34D',
        cta: 'linear-gradient(135deg, #F59E0B, #B45309)',
        ctaShadow: 'rgba(180,83,9,0.4)',
      },
    };

    // Course grid
    const grid = document.getElementById('learn-grid');
    if (!grid) return;
    grid.innerHTML = LEARN_COURSES.map((c, i) => {
      const theme = THEMES[c.theme] || THEMES.gold;
      const styleVars = [
        `--learn-accent:${theme.accent}`,
        `--learn-glow:${theme.glow}`,
        `--learn-badge-bg:${theme.badgeBg}`,
        `--learn-badge-fg:${theme.badgeFg}`,
        `--learn-badge-bg-dark:${theme.badgeBgDark}`,
        `--learn-badge-fg-dark:${theme.badgeFgDark}`,
        `--learn-cta:${theme.cta}`,
        `--learn-cta-shadow:${theme.ctaShadow}`,
      ].join(';');

      // Stats row
      const statsHtml = `
        <div class="learn-stat">
          <div class="learn-stat-value ${c.winRate ? 'green' : ''}">${c.winRate !== null ? c.winRate + '%' : '—'}</div>
          <div class="learn-stat-label">${loc("胜率","Win Rate","勝率")}</div>
        </div>
        <div class="learn-stat">
          <div class="learn-stat-value ${c.avgR ? 'green' : ''}">${c.avgR !== null ? '+' + c.avgR + 'R' : '—'}</div>
          <div class="learn-stat-label">${loc("平均 R","Avg R","平均 R")}</div>
        </div>
        <div class="learn-stat">
          <div class="learn-stat-value">${c.lessonCount}</div>
          <div class="learn-stat-label">Lessons</div>
        </div>
      `;

      const lessons = c.lessons.map((l, idx) => `
        <div class="learn-lesson">
          <span class="learn-lesson-num">${idx + 1}</span>
          ${escapeHtml(l)}
          <svg class="lk" viewBox="0 0 12 12" fill="currentColor"><path d="M3 5 L3 3.5 A3 3 0 0 1 9 3.5 L9 5 L10 5 L10 11 L2 11 L2 5 Z"/></svg>
        </div>`).join('');

      const hotBadge = c.hot ? `<span class="lbl lbl-hot">${loc('热门课程','Popular','熱門課程')}</span>` : `<span class="lbl">
          <svg width="9" height="9" viewBox="0 0 12 12" fill="currentColor"><path d="M3 5 L3 3.5 A3 3 0 0 1 9 3.5 L9 5 L10 5 L10 11 L2 11 L2 5 Z"/></svg>
          Premium
        </span>`;

      return `
        <div class="learn-card" style="${styleVars}">
          <div class="learn-card-top">
            ${hotBadge}
          </div>
          <h3>${escapeHtml(c.title)}</h3>
          <p class="desc">${escapeHtml(c.desc)}</p>
          <div class="learn-stats">${statsHtml}</div>
          <div class="learn-lessons">
            ${lessons}
            ${c.extra ? `<div class="learn-more">${escapeHtml(c.extra)}</div>` : ''}
          </div>
          <button class="learn-unlock" data-learn-unlock="${i}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M7 11V7a5 5 0 0 1 10 0v4"/><rect x="3" y="11" width="18" height="11" rx="2"/></svg>
            ${loc('加入社区','Join the community','加入社群')}
          </button>
        </div>`;
    }).join('');

    // Wire unlock buttons → open Telegram link (primary CTA)
    grid.querySelectorAll('[data-learn-unlock]').forEach(b => {
      b.addEventListener('click', () => {
        const l = getLearnLinks();
        const url = l.telegram || l.wechat;
        if (url && url !== '#') window.open(url, '_blank', 'noopener');
        else promptLearnLinks();
      });
    });
  }
  function promptLearnLinks() {
    if(demo)return showToast(loc('演示模式未连接社区','Community links are disabled in demo mode','演示模式未連接社群'));
    const cur = getLearnLinks();
    const tg = prompt('Telegram group/channel URL:', cur.telegram || '');
    if (tg === null) return;
    const wx = prompt('WeChat group QR/contact URL (or leave empty):', cur.wechat || '');
    if (wx === null) return;
    setLearnLinks({ telegram: tg.trim(), wechat: wx.trim() });
    renderLearning();
  }

  // ================================================================
  // Leaderboard
  // ================================================================
  const LB_STORAGE_KEY = 'tb_leaderboard_v1';
  // Country catalog: code, name, flag emoji. Used in dropdown + rendering.
  const LB_COUNTRIES = [
    { code: 'US', name: 'United States', flag: '🇺🇸' },
    { code: 'GB', name: 'United Kingdom', flag: '🇬🇧' },
    { code: 'CA', name: 'Canada', flag: '🇨🇦' },
    { code: 'AU', name: 'Australia', flag: '🇦🇺' },
    { code: 'DE', name: 'Germany', flag: '🇩🇪' },
    { code: 'FR', name: 'France', flag: '🇫🇷' },
    { code: 'IT', name: 'Italy', flag: '🇮🇹' },
    { code: 'ES', name: 'Spain', flag: '🇪🇸' },
    { code: 'NL', name: 'Netherlands', flag: '🇳🇱' },
    { code: 'BE', name: 'Belgium', flag: '🇧🇪' },
    { code: 'CH', name: 'Switzerland', flag: '🇨🇭' },
    { code: 'SE', name: 'Sweden', flag: '🇸🇪' },
    { code: 'NO', name: 'Norway', flag: '🇳🇴' },
    { code: 'DK', name: 'Denmark', flag: '🇩🇰' },
    { code: 'FI', name: 'Finland', flag: '🇫🇮' },
    { code: 'PL', name: 'Poland', flag: '🇵🇱' },
    { code: 'CZ', name: 'Czechia', flag: '🇨🇿' },
    { code: 'SK', name: 'Slovakia', flag: '🇸🇰' },
    { code: 'HU', name: 'Hungary', flag: '🇭🇺' },
    { code: 'RO', name: 'Romania', flag: '🇷🇴' },
    { code: 'BA', name: 'Bosnia and Herzegovina', flag: '🇧🇦' },
    { code: 'RS', name: 'Serbia', flag: '🇷🇸' },
    { code: 'HR', name: 'Croatia', flag: '🇭🇷' },
    { code: 'GR', name: 'Greece', flag: '🇬🇷' },
    { code: 'PT', name: 'Portugal', flag: '🇵🇹' },
    { code: 'IE', name: 'Ireland', flag: '🇮🇪' },
    { code: 'RU', name: 'Russia', flag: '🇷🇺' },
    { code: 'UA', name: 'Ukraine', flag: '🇺🇦' },
    { code: 'TR', name: 'Türkiye', flag: '🇹🇷' },
    { code: 'IL', name: 'Israel', flag: '🇮🇱' },
    { code: 'AE', name: 'United Arab Emirates', flag: '🇦🇪' },
    { code: 'SA', name: 'Saudi Arabia', flag: '🇸🇦' },
    { code: 'KW', name: 'Kuwait', flag: '🇰🇼' },
    { code: 'QA', name: 'Qatar', flag: '🇶🇦' },
    { code: 'JO', name: 'Jordan', flag: '🇯🇴' },
    { code: 'EG', name: 'Egypt', flag: '🇪🇬' },
    { code: 'MA', name: 'Morocco', flag: '🇲🇦' },
    { code: 'ZA', name: 'South Africa', flag: '🇿🇦' },
    { code: 'NG', name: 'Nigeria', flag: '🇳🇬' },
    { code: 'IN', name: 'India', flag: '🇮🇳' },
    { code: 'PK', name: 'Pakistan', flag: '🇵🇰' },
    { code: 'BD', name: 'Bangladesh', flag: '🇧🇩' },
    { code: 'ID', name: 'Indonesia', flag: '🇮🇩' },
    { code: 'MY', name: 'Malaysia', flag: '🇲🇾' },
    { code: 'SG', name: 'Singapore', flag: '🇸🇬' },
    { code: 'TH', name: 'Thailand', flag: '🇹🇭' },
    { code: 'VN', name: 'Vietnam', flag: '🇻🇳' },
    { code: 'PH', name: 'Philippines', flag: '🇵🇭' },
    { code: 'CN', name: 'China', flag: '🇨🇳' },
    { code: 'HK', name: 'Hong Kong', flag: '🇭🇰' },
    { code: 'TW', name: 'Taiwan', flag: '🇹🇼' },
    { code: 'KR', name: 'South Korea', flag: '🇰🇷' },
    { code: 'JP', name: 'Japan', flag: '🇯🇵' },
    { code: 'BR', name: 'Brazil', flag: '🇧🇷' },
    { code: 'AR', name: 'Argentina', flag: '🇦🇷' },
    { code: 'MX', name: 'Mexico', flag: '🇲🇽' },
    { code: 'CO', name: 'Colombia', flag: '🇨🇴' },
    { code: 'CL', name: 'Chile', flag: '🇨🇱' },
    { code: 'NZ', name: 'New Zealand', flag: '🇳🇿' },
    { code: 'BN', name: 'Brunei', flag: '🇧🇳' },
  ];

  const LB_COUNTRY_BY_CODE = Object.fromEntries(LB_COUNTRIES.map(c => [c.code, c]));

  // Default leaderboard. Diverse geography, natural profit distribution.
  // Data feels real: mixed account sizes, varied gains, names match countries.
  const LB_DEFAULT = [
    { id: 'lb1',  name: 'BeBee8',        country: 'SK', account: 400000, profit: 276304.82 },
    { id: 'lb2',  name: 'Antoine M.',    country: 'FR', account: 80000,  profit: 104537.15 },
    { id: 'lb3',  name: 'Zhou L.',       country: 'CN', account: 200000, profit: 98412.60 },
    { id: 'lb4',  name: 'Jason R.',      country: 'US', account: 400000, profit: 87653.24 },
    { id: 'lb5',  name: 'Hairol M.',     country: 'BN', account: 400000, profit: 63301.07 },
    { id: 'lb6',  name: 'Daco03',        country: 'BA', account: 300000, profit: 59822.45 },
    { id: 'lb7',  name: 'Nguyen T.',     country: 'VN', account: 100000, profit: 54189.33 },
    { id: 'lb8',  name: 'Ahmad A.',      country: 'KW', account: 400000, profit: 46377.90 },
    { id: 'lb9',  name: 'Saad T.',       country: 'JO', account: 200000, profit: 45184.12 },
    { id: 'lb10', name: 'Nicolas P.',    country: 'IT', account: 600000, profit: 44887.65 },
    { id: 'lb11', name: 'Michael B.',    country: 'US', account: 200000, profit: 43920.08 },
    { id: 'lb12', name: 'Kaj T.',        country: 'SE', account: 100000, profit: 42525.50 },
    { id: 'lb13', name: 'Li W.',         country: 'CN', account: 100000, profit: 39104.77 },
    { id: 'lb14', name: 'Takeshi H.',    country: 'JP', account: 200000, profit: 38940.21 },
    { id: 'lb15', name: 'Tran H.',       country: 'VN', account: 50000,  profit: 35276.44 },
    { id: 'lb16', name: 'Carlos M.',     country: 'MX', account: 150000, profit: 33215.89 },
    { id: 'lb17', name: 'Sarah K.',      country: 'US', account: 100000, profit: 30885.12 },
    { id: 'lb18', name: 'Wang J.',       country: 'CN', account: 400000, profit: 29453.70 },
    { id: 'lb19', name: 'Priya S.',      country: 'IN', account: 100000, profit: 28744.55 },
    { id: 'lb20', name: 'Liam O.',       country: 'IE', account: 200000, profit: 26188.03 },
    { id: 'lb21', name: 'Elena V.',      country: 'ES', account: 100000, profit: 24612.90 },
    { id: 'lb22', name: 'Pham D.',       country: 'VN', account: 25000,  profit: 21487.66 },
    { id: 'lb23', name: 'Marcus W.',     country: 'US', account: 50000,  profit: 19874.31 },
    { id: 'lb24', name: 'Chen Y.',       country: 'CN', account: 50000,  profit: 17329.45 },
    { id: 'lb25', name: 'Lukas F.',      country: 'DE', account: 100000, profit: 15803.22 },
    { id: 'lb26', name: 'Adrian D.',     country: 'RO', account: 50000,  profit: 13267.80 },
    { id: 'lb27', name: 'Fatima O.',     country: 'AE', account: 200000, profit: 11544.90 },
    { id: 'lb28', name: 'Emma L.',       country: 'GB', account: 100000, profit: 9876.05 },
    { id: 'lb29', name: 'Do V.',         country: 'VN', account: 25000,  profit: 7891.44 },
    { id: 'lb30', name: 'Aisha R.',      country: 'MA', account: 25000,  profit: 5342.18 },
  ];

  let leaderboard = [];

  function loadLeaderboard() {
    try {
      const raw = localStorage.getItem(LB_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch(e) {}
    return LB_DEFAULT.map(x => ({ ...x }));
  }

  function saveLeaderboard() {
    if(demo)return;
    try { localStorage.setItem(LB_STORAGE_KEY, JSON.stringify(leaderboard)); }
    catch(e) { /* ignore */ }
  }

  function resetLeaderboard() {
    leaderboard = LB_DEFAULT.map(x => ({ ...x }));
    saveLeaderboard();
  }

  // Sort by profit desc, return derived view with rank/equity/gain
  function lbSorted() {
    const list = [...leaderboard].sort((a, b) => (b.profit || 0) - (a.profit || 0));
    return list.map((t, i) => {
      const equity = (t.equity !== undefined && t.equity !== null && t.equity !== '') ? Number(t.equity) : (Number(t.account) + Number(t.profit));
      const gainPct = Number(t.account) > 0 ? (Number(t.profit) / Number(t.account)) * 100 : 0;
      return { ...t, rank: i + 1, equity, gainPct };
    });
  }

  function lbCountry(code) {
    return LB_COUNTRY_BY_CODE[code] || { code: code || '??', name: code || 'Unknown', flag: '🌐' };
  }

  // Render flag as real image from CDN — works identically on all OS
  // (emoji flags don't render on Windows by default).
  function lbFlagHtml(code, big = false) {
    const lo = (code || '').toLowerCase();
    if (!lo || lo === '??') return '<span class="lb-flag-img lb-flag-unknown">🌐</span>';
    const sizeCls = big ? 'lb-flag-img lb-flag-img-big' : 'lb-flag-img';
    return `<img src="https://flagcdn.com/w40/${lo}.png" srcset="https://flagcdn.com/w80/${lo}.png 2x" alt="${lo.toUpperCase()}" class="${sizeCls}" loading="lazy" onerror="this.hidden=true" />`;
  }

  // Deterministic avatar gradient from name
  function lbAvatarColors(name) {
    const palettes = [
      ['#667eea', '#764ba2'], ['#f093fb', '#f5576c'], ['#4facfe', '#00f2fe'],
      ['#43e97b', '#38f9d7'], ['#fa709a', '#fee140'], ['#30cfd0', '#330867'],
      ['#a8edea', '#fed6e3'], ['#ff9a9e', '#fecfef'], ['#f6d365', '#fda085'],
      ['#84fab0', '#8fd3f4'], ['#fbc2eb', '#a6c1ee'], ['#fdcbf1', '#e6dee9'],
    ];
    let hash = 0;
    for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
    return palettes[Math.abs(hash) % palettes.length];
  }

  function lbInitials(name) {
    const parts = (name || '').trim().split(/\s+/);
    if (parts.length === 0) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  // Currency formatter (shorter than fmtMoney for this context)
  function lbMoney(n) {
    const v = Number(n) || 0;
    return '$' + Math.round(v).toLocaleString('en-US');
  }

  // Randomized "last updated" tick that mimics a live feed
  function lbFormatAgo() {
    // Deterministic per-minute pseudo-random so UI doesn't jump mid-session
    const minutes = Math.floor(Date.now() / 60000);
    const seed = (minutes * 9301 + 49297) % 233280;
    const pseudo = seed / 233280;
    const secs = Math.floor(pseudo * 58) + 2;  // 2-59s
    return secs + 's ago';
  }

  function renderLeaderboard() {
    const dateEl = document.getElementById('lb-date');
    if (dateEl) {
      const d = new Date();
      const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      dateEl.textContent = `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
    }
    const agoEl = document.getElementById('lb-ago');
    if (agoEl) agoEl.textContent = lbFormatAgo();

    const sorted = lbSorted();
    const top3 = sorted.slice(0, 3);
    const rest = sorted.slice(3);

    // Stats strip
    const totalTraders = sorted.length;
    const totalProfit = sorted.reduce((s, t) => s + (Number(t.profit) || 0), 0);
    const countrySet = new Set(sorted.map(t => t.country));
    const avgGain = sorted.length > 0 ? (sorted.reduce((s, t) => s + t.gainPct, 0) / sorted.length) : 0;
    const setText = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    setText('lb-stat-traders', totalTraders.toLocaleString('en-US'));
    setText('lb-stat-countries', countrySet.size.toLocaleString('en-US'));
    setText('lb-stat-profit', lbMoney(totalProfit));
    setText('lb-stat-avggain', avgGain.toFixed(1) + '%');

    // Podium
    const podium = document.getElementById('lb-podium');
    if (podium) {
      const rankSuf = (n) => n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th';
      podium.innerHTML = top3.map(t => {
        const country = lbCountry(t.country);
        return `
          <div class="lb-podium-card rank-${t.rank}">
            <div class="lb-podium-head">
              <div class="lb-trophy">
                <svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M8 21h8M12 17v4" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/><path d="M5 4H2v2a3 3 0 0 0 3 3M19 4h3v2a3 3 0 0 1-3 3" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/></svg>
              </div>
              <div class="lb-rank-badge">${t.rank}<span class="lb-rank-badge-suf">${rankSuf(t.rank)}</span></div>
            </div>
            <h3 class="lb-podium-name">${escapeHtml(t.name)}</h3>
            <div class="lb-podium-country">
              ${lbFlagHtml(country.code, true)}
              <span>${escapeHtml(country.name)}</span>
            </div>
            <div class="lb-podium-stats">
              <div>
                <div class="lb-stat-label">Profit</div>
                <div class="lb-stat-value">${lbMoney(t.profit)}</div>
              </div>
              <div>
                <div class="lb-stat-label">Equity</div>
                <div class="lb-stat-value">${lbMoney(t.equity)}</div>
              </div>
              <div>
                <div class="lb-stat-label">Gain %</div>
                <div class="lb-stat-value green">${t.gainPct.toFixed(t.gainPct >= 100 ? 1 : 2)}%</div>
              </div>
            </div>
            <div class="lb-podium-acct">
              <span>Account size</span>
              <strong>${lbMoney(t.account)}</strong>
            </div>
          </div>
        `;
      }).join('');
    }

    // Table (ranks 4+)
    const tbody = document.getElementById('lb-tbody');
    if (tbody) {
      if (rest.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:40px 16px;color:var(--text-3);font-size:13px;">No additional traders. Add more in Manage.</td></tr>`;
      } else {
        tbody.innerHTML = rest.map(t => {
          const country = lbCountry(t.country);
          const [c1, c2] = lbAvatarColors(t.name);
          return `
            <tr>
              <td class="lb-rank-cell"><span class="lb-rank-num">${t.rank}</span></td>
              <td>
                <div class="lb-name-cell">
                  <div class="lb-avatar" style="--lb-ac-1:${c1};--lb-ac-2:${c2};">${lbInitials(t.name)}</div>
                  <span>${escapeHtml(t.name)}</span>
                </div>
              </td>
              <td class="lb-num lb-profit">${lbMoney(t.profit)}</td>
              <td class="lb-num">${lbMoney(t.equity)}</td>
              <td class="lb-num"><span class="lb-gain">${t.gainPct.toFixed(t.gainPct >= 100 ? 1 : 2)}%</span></td>
              <td class="lb-num">${lbMoney(t.account)}</td>
              <td>
                <div class="lb-country-cell">
                  ${lbFlagHtml(country.code)}
                  ${escapeHtml(country.code)}
                </div>
              </td>
            </tr>
          `;
        }).join('');
      }
    }
  }

  // Leaderboard manager modal
  function renderLbManagerList() {
    const list = document.getElementById('lb-mgr-list');
    if (!list) return;
    const sorted = lbSorted();
    if (sorted.length === 0) {
      list.innerHTML = `<div style="text-align:center;padding:30px 16px;color:var(--text-3);font-size:13px;">No traders. Click "Add Trader" to create one.</div>`;
      return;
    }
    list.innerHTML = sorted.map(t => {
      const country = lbCountry(t.country);
      return `
        <div class="lb-mgr-row">
          <div class="lb-mgr-rank">${t.rank}.</div>
          <div class="lb-mgr-info">
            <div class="lb-mgr-info-name">
              ${lbFlagHtml(t.country)}
              ${escapeHtml(t.name)}
              <span style="font-size:10px;color:var(--text-3);font-weight:500;">· ${country.code}</span>
            </div>
            <div class="lb-mgr-info-sub">
              Profit ${lbMoney(t.profit)} · Equity ${lbMoney(t.equity)} · Account ${lbMoney(t.account)} · ${t.gainPct.toFixed(t.gainPct >= 100 ? 1 : 2)}%
            </div>
          </div>
          <div class="lb-mgr-actions">
            <button data-lb-action="edit" data-lb-id="${t.id}" title="Edit">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            </button>
            <button class="danger" data-lb-action="delete" data-lb-id="${t.id}" title="Delete">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-2 14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L5 6"/></svg>
            </button>
          </div>
        </div>
      `;
    }).join('');
  }

  function openLbManager() {
    renderLbManagerList();
    document.getElementById('lb-modal').classList.add('open');
  }
  function closeLbManager() {
    document.getElementById('lb-modal').classList.remove('open');
  }

  // Edit modal
  let _lbEditingId = null;
  function populateCountrySelect() {
    const sel = document.getElementById('lb-f-country');
    if (!sel || sel.options.length > 0) return;
    sel.innerHTML = LB_COUNTRIES.map(c => `<option value="${c.code}">${c.name} (${c.code})</option>`).join('');
  }
  function openLbEdit(id) {
    populateCountrySelect();
    _lbEditingId = id || null;
    const title = document.getElementById('lb-edit-title');
    const entry = id ? leaderboard.find(x => x.id === id) : null;
    if (entry) {
      title.textContent = 'Edit Trader';
      document.getElementById('lb-f-name').value = entry.name || '';
      document.getElementById('lb-f-country').value = entry.country || 'US';
      document.getElementById('lb-f-account').value = entry.account || '';
      document.getElementById('lb-f-profit').value = entry.profit || '';
      document.getElementById('lb-f-equity').value = (entry.equity !== undefined && entry.equity !== null) ? entry.equity : '';
    } else {
      title.textContent = 'Add Trader';
      document.getElementById('lb-f-name').value = '';
      document.getElementById('lb-f-country').value = 'US';
      document.getElementById('lb-f-account').value = '';
      document.getElementById('lb-f-profit').value = '';
      document.getElementById('lb-f-equity').value = '';
    }
    document.getElementById('lb-edit-modal').classList.add('open');
  }
  function closeLbEdit() {
    document.getElementById('lb-edit-modal').classList.remove('open');
    _lbEditingId = null;
  }
  function saveLbEdit() {
    const name = document.getElementById('lb-f-name').value.trim();
    if (!name) { showToast('Name required', 'error'); return; }
    const country = document.getElementById('lb-f-country').value || 'US';
    const account = Number(document.getElementById('lb-f-account').value) || 0;
    const profit = Number(document.getElementById('lb-f-profit').value) || 0;
    const equityRaw = document.getElementById('lb-f-equity').value;
    const equity = (equityRaw === '' || equityRaw === null) ? null : Number(equityRaw);

    if (_lbEditingId) {
      const idx = leaderboard.findIndex(x => x.id === _lbEditingId);
      if (idx >= 0) {
        leaderboard[idx] = { ...leaderboard[idx], name, country, account, profit, equity };
        showToast('Trader updated', 'success');
      }
    } else {
      const id = 'lb' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      leaderboard.push({ id, name, country, account, profit, equity });
      showToast('Trader added', 'success');
    }
    saveLeaderboard();
    closeLbEdit();
    renderLbManagerList();
    renderLeaderboard();
  }
  async function deleteLbEntry(id) {
    const entry = leaderboard.find(x => x.id === id);
    if (!entry) return;
    const ok = await confirmDialog('Delete trader?', `Remove "${entry.name}" from the leaderboard?`);
    if (!ok) return;
    leaderboard = leaderboard.filter(x => x.id !== id);
    saveLeaderboard();
    renderLbManagerList();
    renderLeaderboard();
    showToast('Trader removed', 'success');
  }
  async function resetLbDefaults() {
    const ok = await confirmDialog('Reset leaderboard?', 'This replaces the current list with the default traders. Custom entries will be lost.');
    if (!ok) return;
    resetLeaderboard();
    renderLbManagerList();
    renderLeaderboard();
    showToast('Leaderboard reset', 'success');
  }

  // ================================================================
  // Stats
  // ================================================================
  function calcStats(list) {
    const n = list.length;
    if (n === 0) {
      return {
        total: 0, count: 0, wins: 0, losses: 0, breakeven: 0,
        winRate: 0, avgWin: 0, avgLoss: 0, profitFactor: 0,
        largestWin: 0, largestLoss: 0, bestDay: 0, worstDay: 0,
        expectancy: 0, avgRR: 0, avgR: 0, sumR: 0,
        longestWinStreak: 0, longestLossStreak: 0, currentStreak: 0,
        tradingDays: 0, avgTradesPerDay: 0, maxDrawdown: 0
      };
    }
    let total = 0, wins = 0, losses = 0, breakeven = 0;
    let sumWin = 0, sumLoss = 0;
    let largestWin = 0, largestLoss = 0;
    let sumR = 0, countR = 0;
    let closedCount = 0, openCount = 0;

    // Sort by exit date to compute streaks and drawdown
    const sorted = [...list].sort((a, b) => timeOf(a.exitDate || a.entryDate) - timeOf(b.exitDate || b.entryDate));
    let curWinStreak = 0, curLossStreak = 0;
    let longestWinStreak = 0, longestLossStreak = 0;
    let cum = 0, peak = 0, maxDrawdown = 0;

    sorted.forEach(t => {
      const pnl = computePnL(t);
      // Skip open trades entirely from realized stats
      if (pnl === null) { openCount++; return; }
      closedCount++;
      total += pnl;
      cum += pnl;
      if (cum > peak) peak = cum;
      const dd = peak - cum;
      if (dd > maxDrawdown) maxDrawdown = dd;

      if (pnl > 0.0001) {
        wins++; sumWin += pnl;
        if (pnl > largestWin) largestWin = pnl;
        curWinStreak++; curLossStreak = 0;
        if (curWinStreak > longestWinStreak) longestWinStreak = curWinStreak;
      } else if (pnl < -0.0001) {
        losses++; sumLoss += pnl;
        if (pnl < largestLoss) largestLoss = pnl;
        curLossStreak++; curWinStreak = 0;
        if (curLossStreak > longestLossStreak) longestLossStreak = curLossStreak;
      } else {
        breakeven++;
        curWinStreak = 0; curLossStreak = 0;
      }

      const r = computeR(t);
      if (r !== null && isFinite(r)) { sumR += r; countR++; }
    });

    const avgWin = wins > 0 ? sumWin / wins : 0;
    const avgLoss = losses > 0 ? sumLoss / losses : 0;
    const profitFactor = sumLoss < 0 ? Math.abs(sumWin / sumLoss) : (sumWin > 0 ? Infinity : 0);
    // Win rate & expectancy are based on CLOSED trades only
    const winRate = closedCount > 0 ? (wins / closedCount) * 100 : 0;
    const expectancy = closedCount > 0 ? total / closedCount : 0;
    const avgRR = avgLoss < 0 ? Math.abs(avgWin / avgLoss) : 0;
    const avgR = countR > 0 ? sumR / countR : 0;

    // By day
    const byDay = {};
    list.forEach(t => {
      const day = fmtDateOnly(t.exitDate || t.entryDate);
      byDay[day] = (byDay[day] || 0) + pnlOrZero(t);
    });
    const dayVals = Object.values(byDay);
    const bestDay = dayVals.length ? Math.max(...dayVals) : 0;
    const worstDay = dayVals.length ? Math.min(...dayVals) : 0;
    const tradingDays = Object.keys(byDay).length;
    const avgTradesPerDay = tradingDays > 0 ? n / tradingDays : 0;

    return {
      total, count: n, wins, losses, breakeven,
      winRate, avgWin, avgLoss, profitFactor,
      largestWin, largestLoss, bestDay, worstDay,
      expectancy, avgRR, avgR, sumR,
      longestWinStreak, longestLossStreak, currentStreak: curWinStreak-curLossStreak,
      tradingDays, avgTradesPerDay, maxDrawdown, countR
    };
  }

  function filterByPeriod(list, period) {
    if (!period || period === 'all') return list;
    const today=fmtDateOnly(new Date()),from=periodStart(period,today);
    return list.filter(t=>{const day=keyOf(t);return day>=from&&day<=today});
  }

  // Overview, journal navigation and calendar share the same trade records.
  const staging=location.hostname.endsWith('.tradebook-journal-d5n.pages.dev');
  const demo = staging || new URLSearchParams(location.search).get('demo') === '1';
  const loc = (cn,en,tw=cn) => currentLang==='en' ? en : currentLang==='zh-TW' ? tw : cn;
  const icon = n => `<svg class="ico" aria-hidden="true"><use href="#ic-${n}"/></svg>`;
  const money = v => fmtMoney(v,v>0);
  const tone = v => v>0.0001?'gain':v<-.0001?'drop':'neutral';
  const when = tr => isClosed(tr) ? tr.exitDate || tr.entryDate : tr.entryDate;
  const keyOf = tr => fmtDateOnly(when(tr));
  const times = new Map();
  const timeOf = iso => {
    let at = times.get(iso);
    if (at === undefined) {
      if (times.size > 20000) times.clear();
      times.set(iso, at = +new Date(iso));
    }
    return at;
  };
  const sortByTime = (a,b) => timeOf(when(a))-timeOf(when(b));
  const totalOf = list => list.reduce((sum,tr)=>sum+pnlOrZero(tr),0);
  const countText = n => loc(n+' 笔', n+(n===1?' trade':' trades'),n+' 筆');
  const ratio = v => !Number.isFinite(v) ? '∞' : v.toFixed(2);
  const short = v => {
    const n = Math.abs(v);
    return (v<0?'−':'')+'$'+(n>=1e6 ? +(n/1e6).toFixed(2)+'m' : n>=10000 ? +(n/1000).toFixed(2)+'k' : +n.toFixed(2));
  };
  const sideText = tr => tr.side==='LONG' ? loc('做多','Long') : loc('做空','Short');
  const monthly = d => d.toLocaleString(currentLang,{year:'numeric',month:'long'});
  const firstOf = key => new Date(key.slice(0,7)+'-01T12:00:00');
  let miniMonth, mode='net', conditions={}, dashboardList=[], breakdown=[], hints=[];
  const filters = ['symbol','side','strategy'];

  function overviewTrades() {
    const range=$('range').value, today=fmtDateOnly(new Date());
    const from=range==='all'?'':periodStart(range,today);
    return trades.filter(tr => {
      const date=keyOf(tr);
      return (range==='all' || (date>=from && date<=today)) &&
        filters.every(k=>!conditions[k] || (k==='strategy'?planName(tr):tr[k])===conditions[k]);
    }).sort(sortByTime);
  }
  function daily(list) {
    const map = new Map();
    for (const tr of list) {
      const date=keyOf(tr);
      if (!map.has(date)) map.set(date,[]);
      map.get(date).push(tr);
    }
    return map;
  }

  const barParts=[];
  function overviewMetrics(s,closed) {
    const valid=s.count>0,pf=s.wins||s.losses;
    const split=(a,b)=>`<div class="split"><i style="flex:${a||0}"></i><i style="flex:${b||0}"></i></div>`;
    const none='<div class="split single"></div>';
    let sum=0,high=0;
    for(const tr of closed){sum+=computePnL(tr);high=Math.max(high,sum)}
    const below=high-sum;
    const metrics=[
      [loc('净盈亏','Net P&L','淨盈虧'),valid?money(s.total):'—','','',
        loc('已平仓交易的盈亏总和，已扣除记录的手续费。','Realized profit less recorded fees. Open positions are excluded.','已平倉交易的盈虧總和，已扣除記錄的手續費。')],
      [loc('胜率','Win rate','勝率'),valid?s.winRate.toFixed(1)+'%':'—',
        `<span>${s.wins} ${loc('胜','wins','勝')}</span><span>${s.losses} ${loc('负','losses','負')}</span>`,valid?split(s.wins,s.losses):none,
        loc('盈利笔数 ÷ 已平仓笔数。保本单计入分母。','Winners divided by all closed trades, including breakevens.','盈利筆數 ÷ 已平倉筆數。保本單計入分母。')+' '+loc('保本','Breakeven','保本')+' '+countText(s.breakeven)],
      [loc('盈利因子','Profit factor'),pf?ratio(s.profitFactor):'—',
        `<span>${loc('平均每笔','Per trade','平均每筆')}</span><span>${valid?money(s.expectancy):'—'}</span>`,pf?split(s.avgWin*s.wins,-s.avgLoss*s.losses):none,
        loc('总盈利 ÷ 总亏损的绝对值。平均每笔等于净盈亏除以已平仓笔数。','Gross wins divided by absolute gross losses. Per trade is net P&L per closed trade.','總盈利 ÷ 總虧損的絕對值。平均每筆等於淨盈虧除以已平倉筆數。')],
      [loc('盈亏比','Avg win / loss','盈虧比'),!pf?'—':s.losses?ratio(s.avgRR):'∞',
        `<span>${loc('平均赚','Win','平均賺')} ${s.wins?fmtMoney(s.avgWin):'—'}</span><span>${loc('平均亏','Loss','平均虧')} ${s.losses?fmtMoney(-s.avgLoss):'—'}</span>`,pf?split(s.avgWin,-s.avgLoss):none,
        loc('平均每笔盈利 ÷ 平均每笔亏损的绝对值。','Average winning trade divided by absolute average losing trade.','平均每筆盈利 ÷ 平均每筆虧損的絕對值。')],
      [loc('最大回撤','Max drawdown'),valid?fmtMoney(s.maxDrawdown):'—',
        `<span>${loc('距最高点','Below peak','距最高點')}</span><span>${valid?(below>.005?fmtMoney(below):loc('正处最高点','At peak','正處最高點')):'—'}</span>`,
        `<div class="split single"><i style="width:${s.maxDrawdown?Math.min(100,100*below/s.maxDrawdown):0}%"></i></div>`,
        loc('累计盈亏从最高点回落的最大金额。横条表示目前回撤占它的比例。','Largest fall from a cumulative P&L peak. The bar shows the current drawdown against it.','累計盈虧從最高點回落的最大金額。橫條表示目前回撤占它的比例。')]
    ];
    hints=metrics;
    // Long figures take a smaller size instead of leaving the card, also while they count.
    const net=$('net-value'),final=valid?money(s.total).length:1;
    TBMotion.roll(net,valid?s.total:NaN,v=>{const text=Number.isFinite(v)?money(v):'—';net.style.setProperty('--n',Math.max(final,text.length));return text});
    $('net-value').className='net-value '+(s.total<-.0001?'drop':'');
    const streak=s.currentStreak;
    $('net-note').textContent=!valid?loc('导入或同步后，这里显示您的累计盈亏','Import or sync trades to see your result','匯入或同步後，這裡顯示您的累計盈虧'):
      loc(`${s.count} 笔已平仓，${s.tradingDays} 个交易日`,`${s.count} closed trades over ${s.tradingDays} days`,`${s.count} 筆已平倉，${s.tradingDays} 個交易日`)+
      (Math.abs(streak)>1?loc(`，目前连${streak>0?'胜':'亏'} ${Math.abs(streak)} 笔`,`, ${Math.abs(streak)} ${streak>0?'wins':'losses'} in a row`,`，目前連${streak>0?'勝':'虧'} ${Math.abs(streak)} 筆`):'');
    $('metrics').innerHTML=metrics.slice(1).map(([name,value,sub,graphic],i)=>`<article class="tile kpi t${i}">
      <div class="k-title"><i>${icon(['Trophy','ChartNoAxesCombined','ArrowRightLeft','Activity'][i])}</i><span>${name}</span><button class="plain" data-metric="${i+1}" aria-label="${name}">${icon('Info')}</button></div>
      <strong class="k-value">${value}</strong>${graphic}<div class="k-sub">${sub}</div></article>`).join('');
    $$('#metrics .split').forEach((bar,i)=>{
      const [a,b]=bar.children,single=bar.matches('.single');
      const part=!a?0:single?parseFloat(a.style.width)||0:(+a.style.flexGrow||0)/((+a.style.flexGrow||0)+(+b.style.flexGrow||0)||1);
      if(a&&single)TBMotion.grow(a,'width',barParts[i]===undefined?undefined:barParts[i]+'%',part+'%');
      if(a&&!single){a.style.flex=part;b.style.flex=1-part;TBMotion.grow(a,'flexGrow',barParts[i],part);TBMotion.grow(b,'flexGrow',barParts[i]===undefined?undefined:1-barParts[i],1-part)}
      barParts[i]=part;
    });
  }

  // The dial can be read on another clock. Everything else in the journal stays in UTC+8.
  const ZONE_KEY='tradebook_dial_zone',NEW_YORK='America/New_York';
  const zoneText=zone=>{
    const m=TBClock.offset(zone,Date.now()),h=Math.abs(m)/60;
    return 'UTC'+(m?(m<0?'−':'+')+h:'');
  };
  const dialZones=()=>{
    const here=-new Date().getTimezoneOffset(),list=[['480',480,''],['0',0,''],['ny',NEW_YORK,loc('纽约','New York','紐約')]];
    if(here%60===0&&!list.some(z=>TBClock.offset(z[1],Date.now())===here))list.push(['here',here,loc('本机','This device','本機')]);
    return list.map(([id,zone,name])=>({id,zone,text:zoneText(zone)+(name?' '+name:'')}));
  };
  let dialZone=null;
  function readZone(){
    if(!dialZone)try{dialZone=(!demo&&localStorage.getItem(ZONE_KEY))||'480'}catch{dialZone='480'}
    const list=dialZones();
    return list.find(z=>z.id===dialZone)||list[0];
  }
  let dialSeen=false,dialTurned=null,dialWeek='';
  /* The card covers one trading week, Monday to Sunday on the journal's own dates, so it adds up to
     the calendar's weekly total. Without a choice it shows this week, or the newest week with trades. */
  let weekAt=null,weekList=[];
  const weekKeys=new Map();
  const plusDays=(key,n)=>new Date(Date.parse(key)+n*864e5).toISOString().slice(0,10);
  function weekOf(key){
    let week=weekKeys.get(key);
    if(!week)weekKeys.set(key,week=plusDays(key,-(new Date(key).getUTCDay()+6)%7));
    return week;
  }
  function weekly(rows){
    const today=fmtDateOnly(new Date()),current=weekOf(today),groups=new Map([[current,[]]]);
    for(const tr of rows){
      const week=weekOf(keyOf(tr));
      if(!groups.has(week))groups.set(week,[]);
      groups.get(week).push(tr);
    }
    weekList=[...groups.keys()].sort();
    const newest=weekList.filter(w=>groups.get(w).length).pop();
    const from=groups.has(weekAt)?weekAt:groups.get(current).length||!newest?current:newest;
    return {from,current,today,rows:groups.get(from)};
  }
  const dayShort=key=>key.slice(5).replace(/^0/,'').replace('-0','-').replace('-','/');
  function weekHead({from,current}){
    const at=weekList.indexOf(from),end=plusDays(from,6),same=from.slice(0,7)===end.slice(0,7);
    $('week-label').textContent=from===current?loc('本周','This week','本週'):from===plusDays(current,-7)?loc('上周','Last week','上週'):
      dayShort(from)+'–'+(same?+end.slice(8):dayShort(end));
    $('week-label').title=dayShort(from)+'–'+dayShort(end);
    $$('[data-week]').forEach(b=>{if(+b.dataset.week)b.disabled=!weekList[at+ +b.dataset.week]});
  }
  function byHour(rows,zone){
    const hours=Array.from({length:24},()=>({net:0,count:0,wins:0,rows:[]}));
    for(const tr of rows){
      const at=timeOf(tr.entryDate),v=computePnL(tr);
      if(v===null||!Number.isFinite(at))continue;
      const h=hours[new Date(at+TBClock.offset(zone,at)*60000).getUTCHours()];
      h.net+=v;h.count++;h.wins+=v>0?1:0;h.rows.push(tr);
    }
    return hours;
  }
  function showHour(hour,title){
    const group=[...hour.rows].sort(sortByTime).reverse();
    $('day-detail').innerHTML=`<div class="day-summary"><span>${countText(group.length)}</span><strong class="${tone(totalOf(group))}">${money(totalOf(group))}</strong></div>`+group.map(compactRow).join('');
    openSheet('day',title);
  }
  function dialState(rows) {
    const {zone,text}=readZone(),hours=byHour(rows,zone);
    const now=Date.now(),wall=new Date(now+TBClock.offset(zone,now)*60000),closed=TBClock.pause(now);
    const sessions=TBClock.schedule(now,zone).map(o=>({...o,label:TBClock.label(o.key,loc)}));
    const open=sessions.filter(o=>o.live).map(o=>o.label);
    return {hours,sessions,closed,
      now:{hour:wall.getUTCHours(),minute:wall.getUTCMinutes(),text:wall.toISOString().slice(11,16),
        session:closed?loc(...closed):open.join(' · ')||TBClock.label(TBClock.session(now).key,loc)},
      money,tone,text:{best:loc('最赚钱的时段','Best hour','最賺錢的時段'),time:text,
        rate:loc('胜率','wins','勝率'),none:loc('没有交易','No trades','沒有交易'),count:countText}};
  }
  function marketHours({sessions,closed}) {
    const now=Date.now(),days=loc('日一二三四五六','Sun Mon Tue Wed Thu Fri Sat').split(currentLang==='en'?' ':'');
    const wait=o=>{
      if(o.live)return loc('进行中','Open now','進行中');
      const left=Math.ceil((o.start-now)/60000);
      if(left<60)return loc(`${left} 分钟后`,`in ${left} min`,`${left} 分鐘後`);
      if(left<1440)return loc(`${Math.round(left/60)} 小时后`,`in ${Math.round(left/60)} h`,`${Math.round(left/60)} 小時後`);
      const day=days[new Date(o.start+TBClock.offset(readZone().zone,o.start)*60000).getUTCDay()];
      return loc(`周${day}开盘`,`opens ${day}`,`週${day}開盤`);
    };
    $('market-hours').innerHTML=sessions.map(o=>`<div class="${o.live?'live':''}" data-session="${o.key}"><b>${o.label}</b><span>${o.range}</span><small>${wait(o)}</small></div>`).join('');
    const turn=key=>TBClock.nextTurn(key),us=turn('newyork'),uk=turn('london');
    const date=t=>t.date.slice(5).replace(/^0/,'').replace('-0','-').replace('-','/');
    const summer=sessions.find(o=>o.key==='newyork').summer,season=s=>s?loc('夏令时','summer time','夏令時'):loc('冬令时','winter time','冬令時');
    const same=summer===sessions.find(o=>o.key==='london').summer;
    const state=same?loc(`现为${season(summer)}`,`Now on ${season(summer)}`,`現為${season(summer)}`):
      loc(`纽约${season(summer)}，伦敦${season(!summer)}`,`New York ${season(summer)}, London ${season(!summer)}`,`紐約${season(summer)}，倫敦${season(!summer)}`);
    const next=[[us,loc('纽约','New York','紐約')],[uk,loc('伦敦','London','倫敦')]].filter(x=>x[0]).sort((a,b)=>a[0].date<b[0].date?-1:1)
      .map(([t,name])=>name+' '+date(t)).join(loc('、',', '));
    $('market-note').textContent=(closed?loc(...closed)+' · ':'')+state+(next?loc(`，${next} 换季`,`. Changes: ${next}`,`，${next} 換季`):'');
  }
  function drawDial(closed) {
    const week=weekly(closed),state=dialState(week.rows),offset=TBClock.offset(readZone().zone,Date.now());
    const turn=dialTurned===null?0:((dialTurned-offset)/60*15+540)%360-180;
    const shown=week.from+'|'+generation;
    weekHead(week);
    drawTradeDial($('dial'),{...state,animate:!dialSeen||(!turn&&shown!==dialWeek&&'fresh'),turn,
      onPick:(i,range)=>showHour(state.hours[i],range+' '+readZone().text)});
    dialTurned=offset;dialWeek=shown;
    marketHours(state);
    // The background takes the colour of the session that is trading, or of the one about to open.
    document.documentElement.dataset.mood=state.closed?'rest':state.sessions.filter(o=>o.live).pop()?.key||({before:'newyork',after:'newyork'}[TBClock.session(Date.now()).key]||'asia');
    const list=dialZones(),pick=$('dial-zone');
    pick.innerHTML=list.map(z=>`<option value="${z.id}">${z.text}</option>`).join('');
    pick.value=readZone().id;
    $('dial-zone-name').innerHTML=escapeHtml(readZone().text).replace(/^(UTC\S*)(\s.+)$/,'$1<i>$2</i>');
    dialSeen=true;
  }
  setInterval(()=>{
    if(document.hidden)return;
    if($('login-screen').hidden&&currentView==='dashboard'&&!$('dial').matches(':hover,:focus'))drawDial(dashboardList.filter(isClosed));
  },60000);

  function profileChart(s,list,dayPnls) {
    const winDays=dayPnls.filter(v=>v>.0001).length;
    const gross=s.wins*s.avgWin, net=Math.max(0,s.total);
    const divided=(v,d)=>d?100*v/d:0;
    const rules=[
      [loc('胜率','Win rate','勝率'),s.winRate,loc('盈利笔数 / 平仓笔数','Winners / closed trades','盈利筆數 / 平倉筆數')],
      [loc('盈利因子','Profit factor'),divided(gross,gross-s.avgLoss*s.losses),loc('总盈利 / 盈亏绝对值之和','Total wins / absolute P&L sum','總盈利 / 盈虧絕對值之和')],
      [loc('盈亏比','Payoff','盈虧比'),divided(s.avgWin,s.avgWin-s.avgLoss),loc('平均盈利 / 平均盈亏绝对值之和','Avg win / (avg win + absolute avg loss)','平均盈利 / 平均盈虧絕對值之和')],
      [loc('回撤恢复','Recovery','回撤恢復'),divided(net,net+s.maxDrawdown),loc('正净利润 / (正净利润 + 最大回撤)','Positive net / (positive net + max drawdown)','正淨利潤 / (正淨利潤 + 最大回撤)')],
      [loc('盈利天数','Win days','盈利天數'),divided(winDays,dayPnls.length),loc('盈利日 / 有平仓的交易日','Positive days / days with closed trades','盈利日 / 有平倉的交易日')],
      [loc('止损记录','Risk logs','止損記錄'),divided(list.filter(t=>computeRisk(t)>0).length,list.length),loc('有有效止损的笔数 / 平仓笔数','Trades with valid stops / closed trades','有有效止損的筆數 / 平倉筆數')]
    ];
    breakdown=rules;
    const score=rules.reduce((v,x)=>v+x[1],0)/6;
    $('score-value').textContent=list.length?score.toFixed(0):'—';
    $('score-ring').style.strokeDasharray=(list.length?score:0)+' 100';
    const marks=$('radar').children;
    if(marks.length!==rules.length)$('radar').innerHTML=rules.map(()=>'<div class="gauges"><div><span></span><b></b></div><i></i></div>').join('');
    rules.forEach(([label,v,rule],i)=>{
      const el=marks[i],[name,figure]=el.firstChild.children;
      el.className='measure'+(list.length&&v<40?' low':'');el.title=rule;
      name.textContent=label;figure.textContent=list.length?v.toFixed(0):'—';
      el.lastChild.style.setProperty('--v',(list.length?v/100:0));
    });
  }

  let plotted='';
  function drawPerformance() {
    if (currentView!=='dashboard') return;
    const dd=mode==='dd', bars=mode==='day', rows=dashboardList.filter(isClosed);
    const data=[], labels=[], keys=[];
    let sum=0, high=0;
    function push(key,value,full) {
      keys.push(key);
      labels.push({short:key.slice(5).replace('-','/'),full});
      data.push(value);
    }
    if (bars) {
      daily(rows).forEach((group,date)=>push(date,totalOf(group),date+' · '+countText(group.length)));
    } else {
      // An equity curve starts from zero, so even one trade draws a line.
      if(rows.length){push(keyOf(rows[0]),0,loc('起点','Start','起點'));if(rows.length<20)labels[0].short=''}
      rows.forEach((tr,i)=>{
        sum+=computePnL(tr); high=Math.max(sum,high);
        push(keyOf(tr),dd?sum-high:sum,fmtDate(when(tr))+' · '+tr.symbol+' #'+(i+1));
      });
    }
    const name=dd?loc('回撤','Drawdown'):bars?loc('每日盈亏','Daily P&L','每日盈虧'):loc('累计盈亏','Net P&L','累計盈虧');
    // The line is drawn in when it shows something new, not when the window is resized.
    const shown=[mode,$('range').value,JSON.stringify(conditions),generation].join('|'),reveal=shown!==plotted;
    plotted=shown;
    plotJournalChart($('performance'),{reveal,labels,bars,format:money,compact:short,escape:escapeHtml,
      empty:emptyNote(),series:[{data,name,color:dd||sum<0?'var(--coral)':'var(--mint)'}],
      onPick:i=>showDay(keys[i],rows)});
    $$('#chart-modes button').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.mode===mode)));
  }
  function emptyNote(){
    return loc('暂无符合条件的已平仓交易','No matching closed trades','暫無符合條件的已平倉交易');
  }
  function heldFor(tr) {
    const m=Math.round((new Date(tr.exitDate)-new Date(tr.entryDate))/60000);
    if(!isClosed(tr)||!(m>=0))return '';
    return m<60?loc('持仓 '+m+' 分钟',m+' min','持倉 '+m+' 分鐘'):m<1440?loc('持仓 '+(m/60).toFixed(1)+' 小时',(m/60).toFixed(1)+' h','持倉 '+(m/60).toFixed(1)+' 小時'):loc('持仓 '+Math.round(m/1440)+' 天',Math.round(m/1440)+' d','持倉 '+Math.round(m/1440)+' 天');
  }
  function compactRow(tr) {
    const val=computePnL(tr), r=computeR(tr), long=tr.side==='LONG';
    return `<button class="compact-row" data-trade="${escapeHtml(tr.id)}">
      ${symbolIcon(tr.symbol,32)}
      <span><b>${escapeHtml(tr.symbol)}</b><small>${fmtDate(when(tr)).slice(5).replace('-','/')}</small></span>
      <span class="direction ${long?'up':'down'}">${icon(long?'ArrowUpRight':'ArrowDownRight')}${sideText(tr)}</span>
      <span class="result"><b class="${tone(val)}">${val===null?t('result.open'):money(val)}</b><small>${r===null?heldFor(tr):fmtR(r)}</small></span>
    </button>`;
  }
  function overview(){
    dashboardList=overviewTrades();
    const closed=dashboardList.filter(isClosed);
    const s=calcStats(closed);
    const chips=filters.filter(k=>conditions[k]);
    $('range-name').textContent=$('range').selectedOptions[0].text;
    $('filter-count').hidden=!chips.length;
    $('filter-count').textContent=chips.length;
    $('dash-chips').hidden=!chips.length;
    $('dash-chips').innerHTML=chips.map(k=>`<button data-clear="${k}">${k==='side'?sideText(conditions):escapeHtml(conditions[k])}${icon('X')}</button>`).join('');
    $('first-use').hidden=!!trades.length;
    overviewMetrics(s,closed);
    drawDial(closed);
    profileChart(s,closed,Array.from(daily(closed).values(),totalOf));
    drawPerformance();
    if(!miniMonth)miniMonth=closed.length?firstOf(keyOf(closed[closed.length-1])):calendarDate();
    renderMonth(true);
    $('recent').innerHTML=dashboardList.slice(-6).reverse().map(compactRow).join('') ||
       `<div class="blank-state">${icon('NotebookText')}${loc('暂无交易记录','No matching trades','暫無交易記錄')}</div>`;
  }

  function renderCalendar(){ renderMonth(false); }
  function renderMonth(mini) {
    const date=mini?miniMonth:calDate, year=date.getFullYear(), m=date.getMonth();
    const offset=(new Date(year,m,1).getDay()+6)%7, days=new Date(year,m+1,0).getDate();
    const start=dayKey(year,m,1).slice(0,7);
    const rows=(mini?dashboardList:trades).filter(t=>isClosed(t) && keyOf(t).startsWith(start));
    const byDay=daily(rows), sum=totalOf(rows);
    const peak=Math.max(1,...Array.from(byDay.values(),g=>Math.abs(totalOf(g))));
    const today=fmtDateOnly(new Date());
    const dows=loc('一 二 三 四 五 六 日','Mon Tue Wed Thu Fri Sat Sun').split(' ');
    const weekday=dows.map(name=>`<div class="weekday">${name}</div>`).join('');
    const weeks=[];
    let body=weekday+(mini?'':`<div class="weekday week-cell">${loc('周合计','Week','週合計')}</div>`);
    for(let i=0;i<Math.ceil((days+offset)/7);i++){
      const week=[];
      for(let j=0;j<7;j++) {
        const d=i*7+j-offset+1, key=dayKey(year,m,d);
        if (d<1||d>days){body+=' <div class="cal-out">'+new Date(year,m,d).getDate()+'</div>'; continue}
        const list=byDay.get(key)||[], val=totalOf(list);
        week.push(...list);
        const noted=!!dayNotes[key],description=key+(list.length?' · '+money(val)+' · '+countText(list.length):'')+(noted?' · '+loc('有笔记','has a note','有筆記'):'');
        const size=Math.abs(val),amount=size<1?money(val):size>=10000?(val>0?'+$':'-$')+(size/1000).toFixed(size>=1e5?0:1)+'k':fmtMoney(val,val>0,0);
        body+=`<button class="cal-square ${list.length?tone(val):''} ${key===today?'now':''} ${noted?'noted':''}" ${list.length?'data-day="'+key+'" style="--heat:'+(Math.abs(val)/peak).toFixed(2)+'"':noted?'data-day="'+key+'"':'disabled'} aria-label="${description}" title="${description}">
          <span>${d}</span>${list.length?`<b style="--n:${amount.length}">${amount}</b><small>${countText(list.length)}</small>`:''}</button>`;
      }
      const weekTotal=totalOf(week);
      weeks.push(week);
      if(!mini)body+=`<div class="week-cell cal-square"><span>W${i+1}</span><b class="${tone(weekTotal)}">${week.length?fmtMoney(weekTotal,weekTotal>0,0):'—'}</b><small>${countText(week.length)}</small></div>`;
    }
    $(mini?'month-label':'cal-month').textContent=monthly(date);
    $(mini?'pocket-days':'calendar-grid').innerHTML=body;
    if(mini){
      $('pocket-total').className=tone(sum);
      $('pocket-total').textContent=rows.length?money(sum):'';
    }else{
      const values=Array.from(byDay.values(),totalOf);
      $('month-summary').innerHTML=`<strong style="--n:${money(sum).length}" class="${tone(sum)}">${rows.length?money(sum):'—'}</strong>
        <p>${countText(rows.length)} · ${byDay.size} ${loc('交易日','active days')}</p>
        <div class="duo-days"><span class="gain">${values.filter(v=>v>.0001).length} ${loc('天盈利','up')}</span><span class="drop">${values.filter(v=>v<-.0001).length} ${loc('天亏损','down','天虧損')}</span></div>`;
      $('week-list').innerHTML=weeks.map((w,i)=>`<div class="weekly-line"><span>${loc('第 '+(i+1)+' 周','Week '+(i+1),'第 '+(i+1)+' 週')}</span><small>${countText(w.length)}</small><b class="${tone(totalOf(w))}">${w.length?Math.abs(totalOf(w))>=10000?fmtMoney(totalOf(w),true,0):money(totalOf(w)):'—'}</b></div>`).join('');
    }
  }
  /* One trading day: result, curve, figures, note, trades. The arrows step through the days of the same list. */
  let dayOpen=null;
  const dayTitle=key=>{
    const d=new Date(key+'T12:00:00Z'),year=key.slice(0,4)===fmtDateOnly(new Date()).slice(0,4)?{}:{year:'numeric'};
    if(currentLang==='en')return d.toLocaleDateString('en-US',{timeZone:'UTC',weekday:'short',month:'short',day:'numeric',...year});
    return d.toLocaleDateString(currentLang,{timeZone:'UTC',month:'long',day:'numeric',...year})+' '+d.toLocaleDateString(currentLang,{timeZone:'UTC',weekday:'short'});
  };
  // The journal can change while the sheet is open, so the list is looked up each time.
  const dayList=()=>dayOpen.all?trades:dashboardList;
  function dayRows(){return dayList().filter(tr=>isClosed(tr)&&keyOf(tr)===dayOpen.date).sort(sortByTime)}
  function dayFigures(rows){
    const s=calcStats(rows),fees=rows.reduce((n,tr)=>n+(Number(tr.fee)||0),0),size=rows.reduce((n,tr)=>n+(Number(tr.qty)||0),0);
    const lots=rows.every(tr=>tr.asset==='futures'),best=rows.length?Math.max(...rows.map(computePnL)):0;
    return [
      [loc('总笔数','Total trades','總筆數'),s.count],
      [loc('毛盈亏','Gross P&L','毛盈虧'),money(s.total+fees),tone(s.total+fees)],
      [loc('盈利 / 亏损','Winners / Losers','盈利 / 虧損'),s.wins+' / '+s.losses],
      [loc('手续费','Commissions','手續費'),fmtMoney(fees)],
      [loc('胜率','Win rate','勝率'),s.winRate.toFixed(s.winRate%1?1:0)+'%'],
      [loc('成交量','Volume','成交量'),fmtNum(size,Number.isInteger(size)?0:2)+(lots?loc(' 手','',' 口'):'')],
      [loc('盈利因子','Profit factor','盈利因子'),s.wins||s.losses?ratio(s.profitFactor):'—'],
      [best<0?loc('最小亏损','Smallest loss','最小虧損'):loc('最佳一笔','Best trade','最佳一筆'),money(best),tone(best)]
    ];
  }
  function showDay(date,list,turn=0) {
    keepNote();
    dayOpen={date,all:list===trades,editing:false};
    drawDay(turn);
    if(!$('utility').open||$('day-detail').hidden)openSheet('day',dayTitle(date));
    else $('sheet-title').textContent=dayTitle(date);
    drawDayCurve(!turn);
  }
  function drawDay(turn=0){
    const {date}=dayOpen,rows=dayRows(),net=totalOf(rows);
    const keys=[...new Set([...dayList().filter(isClosed).map(keyOf),...Object.keys(dayNotes)])].sort(),at=keys.indexOf(date);
    const step=(to,name,sign)=>`<button class="plain" data-day-to="${keys[to]||''}" ${keys[to]?'':'disabled'} aria-label="${name}" title="${name}">${icon(sign)}</button>`;
    $('day-detail').innerHTML=`<div class="day-head">
        <div class="day-net"><span>${loc('净盈亏','Net P&L','淨盈虧')}</span><strong class="${tone(net)}">${rows.length?money(net):'—'}</strong></div>
        <div class="day-steps">${step(at-1,loc('前一个交易日','Previous day','前一個交易日'),'ChevronLeft')}${step(at+1,loc('后一个交易日','Next day','後一個交易日'),'ChevronRight')}</div>
        <button class="btn" id="day-write">${icon('NotebookPen')}<span></span></button>
      </div>
      <div id="day-note"></div>
      ${rows.length?`<div class="day-board">
        <div class="day-curve"><div class="plot" id="day-plot" tabindex="0" role="group" aria-label="${loc('当日盈亏曲线，可用左右箭头查看','Running P&L of the day. Use the arrow keys','當日盈虧曲線，可用左右箭頭查看')}"></div></div>
        <dl class="day-figures">${dayFigures(rows).map(([name,value,kind])=>`<div><dt>${name}</dt><dd class="${kind||''}">${value}</dd></div>`).join('')}</dl>
      </div>
      <h3 class="day-list">${loc('交易明细','Trades','交易明細')}</h3>`+rows.map(compactRow).join(''):''}`;
    drawNote();
    if(turn&&!TBMotion.still())$('day-detail').animate([{opacity:0,transform:`translateX(${turn*18}px)`},{opacity:1,transform:'none'}],{duration:260,easing:'cubic-bezier(.32,.72,0,1)'});
  }
  function drawNote(){
    const {date,editing}=dayOpen,text=noteOf(date),box=$('day-note'),write=$('day-write');
    write.hidden=editing;
    write.lastElementChild.textContent=text?loc('改笔记','Edit note','改筆記'):loc('写笔记','Add note','寫筆記');
    box.innerHTML=editing?`<textarea id="day-text" maxlength="${NOTE_MAX}" rows="4" placeholder="${loc('今天做对了什么，哪里要改','What worked today, and what to change','今天做對了什麼，哪裡要改')}"></textarea>
      <div><small>${loc('关掉窗口也会自动保存','Closing the window saves it too','關掉視窗也會自動儲存')}</small><button class="btn primary" id="day-done">${loc('完成','Done','完成')}</button></div>`:
      text?`<p>${escapeHtml(text)}</p>`:'';
    box.hidden=!editing&&!text;
    if(editing){$('day-text').value=text;$('day-text').focus({preventScroll:true})}
  }
  function keepNote(){
    if(!dayOpen?.editing)return;
    dayOpen.editing=false;
    saveNote(dayOpen.date,$('day-text')?.value??noteOf(dayOpen.date));
  }
  function refreshDay(){if(dayOpen&&!dayOpen.editing&&$('utility').open&&!$('day-detail').hidden){drawDay();drawDayCurve()}}
  function drawDayCurve(reveal=false){
    const host=$('day-plot');
    if(!host||!dayOpen)return;
    const rows=dayRows(),data=[0],labels=[{short:fmtDate(rows[0].entryDate).slice(11,16),full:loc('开始','Start','開始')}];
    let sum=0;
    for(const tr of rows){
      sum+=computePnL(tr);data.push(sum);
      labels.push({short:fmtDate(when(tr)).slice(11,16),full:fmtDate(when(tr)).slice(11,16)+' · '+tr.symbol+' '+money(computePnL(tr))});
    }
    plotJournalChart(host,{reveal,labels,split:true,format:money,compact:short,escape:escapeHtml,empty:emptyNote(),
      series:[{data,name:loc('累计','Running','累計'),color:sum<0?'var(--coral)':'var(--mint)'}]});
  }

  // Report views use the same local SVG renderer, even when external CDNs are unavailable.
  function renderSymbolChart() {
    const buckets=new Map();
    for(const tr of getAnalyticsList())buckets.set(tr.symbol,(buckets.get(tr.symbol)||0)+pnlOrZero(tr));
    const ordered=[...buckets].sort((a,b)=>Math.abs(b[1])-Math.abs(a[1])).slice(0,12);
    const max=Math.max(1,...ordered.map(([,v])=>Math.abs(v)));
    $('symbol-chart').innerHTML=ordered.map(([sym,v])=>`<div class="symbol-line"><b>${escapeHtml(sym)}</b><div><i style="width:${100*Math.abs(v)/max}%" class="${tone(v)}"></i></div><strong class="${tone(v)}">${money(v)}</strong></div>`).join('')||emptyNote();
  }
  const mutedStrategies=new Set();
  function renderStrategyCompareChart() {
    if (currentView!=='analytics') return;
    const buckets=new Map();
    const colors=planColors(),dark=document.documentElement.dataset.theme==='dark'?1:0;
    let next=strategies.length;
    for (const tr of getAnalyticsList().filter(t=>isClosed(t)&&planName(t)).sort(sortByTime)) {
      if(!buckets.has(planName(tr))) buckets.set(planName(tr),[0]);
      const a=buckets.get(planName(tr));
      a.push(a[a.length-1]+computePnL(tr));
    }
    const lines=[...buckets].map(([name,data],i)=>{
      return {name,data,color:colors.get(strategies.find(s=>s.name===name))||PLAN_SLOTS[next++%PLAN_SLOTS.length][dark]};
    });
    $('legend').innerHTML=lines.map(l=>`<button data-line="${escapeHtml(l.name)}" aria-pressed="${!mutedStrategies.has(l.name)}"><i style="background:${l.color}"></i>${escapeHtml(l.name)}</button>`).join('');
    const series=lines.filter(l=>!mutedStrategies.has(l.name));
    const total=Math.max(0,...series.map(l=>l.data.length));
    const labels=Array.from({length:total},(_,i)=>({short:'#'+i,full:'#'+i}));
    const empty=lines.length?loc('点选上方策略显示曲线','Select a strategy above','點選上方策略顯示曲線'):loc('给已平仓交易添加策略后即可对比','Tag closed trades with strategies to compare them','給已平倉交易新增策略後即可比較');
    plotJournalChart($('strategy-compare-chart'),{series,labels,format:money,compact:short,escape:escapeHtml,empty});
  }

  let prepareWipe=()=>{};
  function openSheet(name,title) {
    closeNav();
    const titles={
      settings:loc('数据与设置','Preferences','資料與設定'),filter:loc('筛选总览','Filter dashboard','篩選總覽'),
      wipe:loc('清除数据','Erase data','清除資料'),
      score:loc('评分详情','Score details','評分詳情'),econ:loc('财经日历','Market events','財經日曆')
    };
    if(name==='filter'){
      for(const k of filters) {
        const el=$('by-'+k);
        if(k!=='side') {
          const values=new Set(trades.map(tr=>k==='strategy'?planName(tr):tr[k]).filter(Boolean));
          el.replaceChildren(new Option(loc('全部','All'),''),...[...values].sort().map(v=>new Option(v,v)));
        }
        el.value=conditions[k]||'';
      }
    }
    if(name==='score') {
      $('score-explain').innerHTML='<p>'+loc('六项等权平均，满分 100。只统计筛选后的已平仓交易，分母为零时该项计 0 分。该分数仅用于个人复盘。','Equal average of six percentages for filtered closed trades. Zero denominators score zero. For personal review only.','六項等權平均，滿分 100。只統計篩選後的已平倉交易，分母為零時該項計 0 分。僅供個人複盤。')+'</p>'+
        breakdown.map(([label,v,rule])=>`<div class="rule"><span>${label}<small>${rule}</small></span><b>${v.toFixed(1)}</b></div>`).join('');
    }
    if(name==='econ')loadEconCalendar();
    if(name==='wipe')prepareWipe();
    $('sheet-title').textContent=title||titles[name];
    $$('[data-sheet]').forEach(el=>el.hidden=el.dataset.sheet!==name);
    $('utility').showModal();
    $('utility').scrollTop=0;
  }

  function closeNav() {
    document.body.classList.remove('show-nav');
    $('nav-open').setAttribute('aria-expanded','false');
  }
  function refreshLabels() {
    $$('[data-placeholder]').forEach(el=>el.placeholder=loc(...el.dataset.placeholder.split('|')));
    $$('[data-label]').forEach(el=>el.textContent=loc(...el.dataset.label.split('|')));
    if(currentUser)TBFirms.pass();
    $$('.nav-item[data-view]').forEach(el=>el.title=t('nav.'+el.dataset.view));
    if (currentUser) {
      $('user-name').textContent=demo?loc('演示账户','Demo account','演示帳戶'):currentUser.displayName||'Trader';
      $('user-note').hidden=!demo;
      $('user-note').textContent=loc('仅本次体验','Temporary session','僅本次體驗');
    }
  }
  function wireOverview() {
    TBFirms.start({loc,icon,escape:escapeHtml,notify:showToast,open:()=>navTo('firms')});
    TBMotion.start();
    const utility=$('utility');
    utility.addEventListener('close',()=>{keepNote();dayOpen=null});
    $('shade').onclick=closeNav;
    $('dial-zone').onchange=e=>{
      dialZone=e.target.value;
      try{if(!demo)localStorage.setItem(ZONE_KEY,dialZone)}catch{}
      drawDial(dashboardList.filter(isClosed));
    };
    $('fold').onclick=()=>{
      if(matchMedia('(max-width: 800px)').matches)return closeNav();
      TBMotion.swap(()=>document.body.classList.toggle('slim'),'fold');
    };
    $('nav-open').onclick=()=>{
      document.body.classList.add('show-nav');
      $('nav-open').setAttribute('aria-expanded','true');
      $('fold').focus();
    };
    $('sheet-x').onclick=()=>utility.close();
    utility.onclick=e=>{
      if(e.target!==utility)return;
      const bounds=utility.getBoundingClientRect();
      if(e.clientX<bounds.left||e.clientX>bounds.right||e.clientY<bounds.top||e.clientY>bounds.bottom)utility.close();
    };
    document.addEventListener('keydown',e=>{if(e.key==='Escape')closeNav()});
    $('dash-import').onclick=()=>$('btn-import').click();
    $('btn-sync').addEventListener('click',closeNav);
    $('range').onchange=()=>{miniMonth=weekAt=null;overview()};
    $('reset-dash').onclick=()=>{conditions={};miniMonth=weekAt=null;utility.close();overview()};
    $('use-dash').onclick=()=>{
      conditions=Object.fromEntries(filters.map(k=>[k,$('by-'+k).value]));
      miniMonth=weekAt=null;utility.close();overview();
    };
    $('full-month').onclick=()=>{calDate=new Date(miniMonth);navTo('calendar')};
    $('detail-edit').onclick=()=>{
      $('detail-modal').classList.remove('open');
      openTradeModal($('detail-edit').dataset.editId);
    };
    document.addEventListener('click',e=>{
      const btn=e.target.closest('button');
      if(!btn)return;
      const d=btn.dataset;
      if(btn.closest('[data-sheet="settings"]') && !btn.hasAttribute('data-lang-btn'))utility.close();
      if(d.task==='signout')signOutUser();
      if(d.task==='add')openTradeModal();
      if(d.task==='import')$('btn-import').click();
      if(d.pop)openSheet(d.pop);
      if(d.mode){mode=d.mode;drawPerformance()}
      if(d.shift){
        miniMonth=+d.shift?new Date(miniMonth.getFullYear(),miniMonth.getMonth()+Number(d.shift),1):calendarDate();
        renderMonth(true);
      }
      if(d.week){
        const at=weekList.indexOf(weekly(dashboardList.filter(isClosed)).from);
        weekAt=+d.week?weekList[at+ +d.week]??weekAt:null;
        drawDial(dashboardList.filter(isClosed));
      }
      if(d.day)showDay(d.day,btn.closest('#pocket-days')?dashboardList:trades);
      if(d.dayTo)showDay(d.dayTo,dayList(),d.dayTo>dayOpen.date?1:-1);
      if(btn.id==='day-write'){dayOpen.editing=true;drawNote()}
      if(btn.id==='day-done'){keepNote();refreshDay()}
      if(d.trade){
        utility.close();openDetail(d.trade);
      }
      if(d.metric){
        const [name,value,,,help]=hints[+d.metric];
        $('metric-help').innerHTML=`<strong>${value}</strong><p>${help}</p>`;
        openSheet('metric',name);
      }
      if(d.clear){delete conditions[d.clear];miniMonth=weekAt=null;overview()}
      if(d.line){
        if(mutedStrategies.has(d.line))mutedStrategies.delete(d.line);
        else mutedStrategies.add(d.line);
        renderStrategyCompareChart();
      }
    });
    const resize=new ResizeObserver(entries=>{
      for(const entry of entries) if(entry.contentRect.width) {
        if(entry.target.drawnSize===entry.target.clientWidth+'x'+entry.target.clientHeight)continue;
        if(entry.target.id==='performance')drawPerformance();
        else if(entry.target.id==='day-detail')drawDayCurve();
        else if(entry.target.id==='hour-chart')hoursSoon();
        else if(entry.target.id==='playbook'){if($('plan-chart')&&$('plan-chart').drawnSize!==$('plan-chart').clientWidth+'x'+$('plan-chart').clientHeight)drawPlanChart(false)}
        else renderStrategyCompareChart();
      }
    });
    resize.observe($('performance'));
    resize.observe($('strategy-compare-chart'));
    resize.observe($('hour-chart'));
    resize.observe($('playbook'));
    resize.observe($('day-detail'));
  }

  // ================================================================
  // Render: Trades table
  // ================================================================
  function getFilteredTrades() {
    const search = ($('filter-search')?.value || '').trim().toLowerCase();
    const side = $('filter-side')?.value || '';
    const result = $('filter-result')?.value || '';
    const asset = $('filter-asset')?.value || '';
    const sort = $('filter-sort')?.value || 'date-desc';

    let list = trades.filter(t => {
      if (side && t.side !== side) return false;
      if (asset && t.asset !== asset) return false;
      if (search) {
        const hay = ([t.symbol,t.contract,t.source,t.account].filter(Boolean).join(' ') + ' ' + (t.notes || '') + ' ' + planName(t)).toLowerCase();
        if (!hay.includes(search)) return false;
      }
      if (result) {
        const pnl = computePnL(t);
        // Open trades have no result — exclude from win/loss/breakeven filters
        if (pnl === null) return result === 'open';
        if (result === 'open') return false;
        if (result === 'win' && pnl <= 0.0001) return false;
        if (result === 'loss' && pnl >= -0.0001) return false;
        if (result === 'breakeven' && Math.abs(pnl) > 0.0001) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sort === 'date-desc') return timeOf(b.exitDate || b.entryDate) - timeOf(a.exitDate || a.entryDate);
      if (sort === 'date-asc') return timeOf(a.exitDate || a.entryDate) - timeOf(b.exitDate || b.entryDate);
      if (sort === 'pnl-desc') return pnlOrZero(b) - pnlOrZero(a);
      if (sort === 'pnl-asc') return pnlOrZero(a) - pnlOrZero(b);
      if (sort === 'r-desc') return (computeR(b) ?? -999) - (computeR(a) ?? -999);
      if (sort === 'r-asc') return (computeR(a) ?? 999) - (computeR(b) ?? 999);
      return 0;
    });

    return list;
  }

  // Long journals are drawn a screen or two at a time; the rest follows as the reader scrolls.
  let tradeList=[], rowsShown=0, rowsKey='';
  const rowsEnd=$('rows-end');
  const rowWatch=new IntersectionObserver(([end])=>{if(end.isIntersecting)addRows(30)},{rootMargin:'1400px 0px'});
  let dayTotals=null;
  function dayRow(key){
    const list=dayTotals.get(key)||[],net=totalOf(list),d=new Date(key+'T12:00:00Z');
    const name=key===fmtDateOnly(new Date())?loc('今天','Today','今天'):d.toLocaleDateString(currentLang,{timeZone:'UTC',month:'long',day:'numeric',...(key.slice(0,4)===fmtDateOnly(new Date()).slice(0,4)?{}:{year:'numeric'})})+' '+d.toLocaleDateString(currentLang,{timeZone:'UTC',weekday:'short'});
    return `<tr class="day-row"><td colspan="10"><b>${name}</b><span class="${tone(net)}">${list.some(isClosed)?money(net):''}</span></td></tr>`;
  }
  function addRows(count){
    const next=tradeList.slice(rowsShown,rowsShown+count);
    rowsShown+=next.length;
    // Sorted by date, a phone shows the list day by day with each day's result. Wider screens hide these rows.
    let last=rowsShown>next.length?keyOf(tradeList[rowsShown-next.length-1]):'';
    if(next.length)$('trades-tbody').insertAdjacentHTML('beforeend',next.map(t=>{
      const key=keyOf(t),head=dayTotals&&key!==last?dayRow(key):'';
      last=key;
      return head+tradeRow(t);
    }).join(''));
    rowWatch.disconnect();
    if(rowsShown<tradeList.length)rowWatch.observe(rowsEnd);
  }
  function renderTrades() {
    const tbody = $('trades-tbody');
    const list = getFilteredTrades();
    $('trades-subtitle').textContent = loc('当前 '+countText(list.length)+' / 共 '+countText(trades.length),list.length+' of '+trades.length+' trades','目前 '+countText(list.length)+' / 共 '+countText(trades.length));
    const s=calcStats(list.filter(isClosed));
    $('list-summary').innerHTML=[[loc('净盈亏','Net P&L','淨盈虧'),s.count?money(s.total):'—',tone(s.total)],[t('result.win'),countText(s.wins),'gain'],[t('result.loss'),countText(s.losses),'drop'],[t('result.open'),countText(list.length-s.count),'']].map(([key,value,c])=>`<div>${key}<strong class="${c}">${value}</strong></div>`).join('');

    if (list.length === 0) {
      tbody.innerHTML = `<tr><td colspan="10"><div class="empty">
        <svg class="empty-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <h3>${loc("暂无符合条件的交易","No matching trades","暫無符合條件的交易")}</h3>
        <p>${trades.length === 0 ? loc("记录你的第一笔交易","Add your first trade","記錄你的第一筆交易") : loc("试试重置筛选条件","Try adjusting filters","試試重置篩選條件")}</p>
      </div></td></tr>`;
      tradeList=[];rowsShown=0;rowWatch.disconnect();
      return;
    }
    // After an edit the same rows stay on the page, so the reader keeps their place.
    const key=Array.from($$('#view-trades .filters :is(input,select)'),el=>el.value).join('|');
    const count=key===rowsKey?Math.max(40,rowsShown):40;
    rowsKey=key;tradeList=list;rowsShown=0;
    dayTotals=$('filter-sort').value.startsWith('date')?daily(list):null;
    $('trades-table').classList.toggle('by-day',!!dayTotals);
    tbody.textContent='';
    addRows(count);
  }
  function tradeRow(t) {
      const pnl = computePnL(t);
      const r = computeR(t);
      const open = !isClosed(t);
      const priceDec=t.asset==='forex'?5:2;
      const qtyDec = t.asset==='forex'?2:t.asset==='futures'?0:Math.min(8,(String(t.qty).split('.')[1]||'').length);
      const [day,time]=fmtDate(when(t)).split(' ');
      return `<tr>
        <td class="mono when"><span>${day} </span>${time||''}</td>
        <td>
          <div style="display:flex;align-items:center;gap:10px;">
            ${symbolIcon(t.symbol, 26)}
            <span class="symbol">${escapeHtml(t.symbol)}</span>
          </div>
        </td>
        <td><span class="side-badge ${t.side === 'LONG' ? 'long' : 'short'}">${sideText(t)}</span></td>
        <td class="mono">${fmtNum(Number(t.qty), qtyDec)}</td>
        <td class="mono">${figures(priceDec,10).format(tidy(t.entry))}</td>
        <td class="mono" style="color:var(--text-2);">${t.stop ? figures(priceDec,10).format(Number(t.stop)) : '—'}</td>
        <td class="mono">${open ? '<span style="color:var(--text-3);">—</span>' : figures(priceDec,10).format(tidy(t.exit))}</td>
        <td>${r !== null ? `<span class="r-badge ${r >= 0 ? 'pos' : 'neg'}">${fmtR(r)}</span>` : '<span style="color:var(--text-3);">—</span>'}</td>
        <td class="pnl ${pnl === null ? '' : (pnl >= 0 ? 'pos' : 'neg')}">${pnl === null ? '<span class="pill-open">' + loc('持仓中','Open','持倉中') + '</span>' : fmtMoney(pnl, true)}</td>
        <td>
          <div class="row-actions">
            <button class="icon-btn" title="View" data-action="view" data-id="${escapeHtml(t.id)}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
            </button>
            <button class="icon-btn" title="Edit" data-action="edit" data-id="${escapeHtml(t.id)}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            </button>
            <button class="icon-btn danger" title="Delete" data-action="delete" data-id="${escapeHtml(t.id)}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-2 14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L5 6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
            </button>
          </div>
        </td>
      </tr>`;
  }
  function renderLongShort() {
    const body = $('longshort-body');
    if (!body) return;
    const list = getAnalyticsList().filter(t => isClosed(t));

    function calc(side) {
      const arr = list.filter(t => t.side === side);
      const total = arr.reduce((s, t) => s + pnlOrZero(t), 0);
      const wins = arr.filter(t => pnlOrZero(t) > 0).length;
      const losses = arr.filter(t => pnlOrZero(t) < 0).length;
      const decided = arr.length;
      const winRate = decided > 0 ? (wins / decided * 100) : null;
      const rVals = arr.map(t => computeR(t)).filter(r => r !== null && isFinite(r));
      const avgR = rVals.length ? rVals.reduce((a, b) => a + b, 0) / rVals.length : null;
      return { count: arr.length, total, wins, losses, winRate, avgR };
    }

    const L = calc('LONG');
    const S = calc('SHORT');
    const maxAbs = Math.max(Math.abs(L.total), Math.abs(S.total), 1);

    function sideBlock(name, d, accent) {
      const barPct = Math.min(100, Math.abs(d.total) / maxAbs * 100);
      const netColor = d.total > 0 ? 'var(--green)' : d.total < 0 ? 'var(--red)' : 'var(--text-3)';
      return `
        <div class="ls-block">
          <div class="ls-head">
            <span class="ls-name"><span class="ls-dot" style="background:${accent};"></span>${name}</span>
            <span class="ls-count">${countText(d.count)}</span>
          </div>
          <div class="ls-net" style="color:${netColor};">${d.count === 0 ? '—' : fmtMoney(d.total, true, 0)}</div>
          <div class="ls-bar-track"><div class="ls-bar-fill" style="width:${barPct}%;background:${netColor};"></div></div>
          <div class="ls-metrics">
            <div><span>${loc("胜率","Win Rate","勝率")}</span><strong>${d.winRate === null ? '—' : d.winRate.toFixed(0) + '%'}</strong></div>
            <div><span>${loc("平均 R","Avg R","平均 R")}</span><strong>${d.avgR === null ? '—' : (d.avgR >= 0 ? '+' : '') + d.avgR.toFixed(2) + 'R'}</strong></div>
            <div><span>${loc('胜 / 负','W / L','勝 / 負')}</span><strong>${d.wins} / ${d.losses}</strong></div>
          </div>
        </div>`;
    }

    if (L.count === 0 && S.count === 0) {
      body.innerHTML = `<div style="padding:20px;text-align:center;color:var(--text-3);font-size:13px;">${loc("暂无已平仓交易","No closed trades yet.","暫無已平倉交易")}</div>`;
      return;
    }

    // Verdict line: which side is your edge
    let verdict = '';
    if (L.count > 0 && S.count > 0) {
      const better = L.total >= S.total ? loc('做多','Long') : loc('做空','Short');
      const betterColor = L.total >= S.total ? 'var(--green)' : 'var(--blue)';
      verdict = `<div class="ls-verdict">${loc("净盈亏较高的方向","Higher net P&L","淨盈虧較高的方向")} · <strong style="color:${betterColor};">${better}</strong></div>`;
    }

    body.innerHTML = `
      <div class="ls-grid">
        ${sideBlock(loc('做多','Long'), L, 'var(--green)')}
        ${sideBlock(loc('做空','Short'), S, 'var(--blue)')}
      </div>
      ${verdict}
    `;
  }

  // ================================================================
  // Analytics
  // ================================================================
  function getAnalyticsList() {
    const period = $('analytics-period')?.value || 'all';
    return filterByPeriod(trades.filter(isClosed), period);
  }

  // ================================================================
  // Session performance (by trading session × symbol)
  // ================================================================
  // Below the fold, so it is drawn once the page itself is on screen.
  let hoursDue=false;
  function hoursSoon(){
    if(hoursDue)return;
    hoursDue=true;
    whenIdle(()=>{hoursDue=false;renderHours()});
  }
  function renderHours() {
    if(currentView!=='analytics')return;
    const hours=byHour(getAnalyticsList(),480),clock=h=>String(h%24).padStart(2,'0')+':00';
    const any=hours.some(h=>h.count);
    plotJournalChart($('hour-chart'),{bars:true,every:$('hour-chart').clientWidth<560?4:2,format:money,compact:short,escape:escapeHtml,empty:emptyNote(),
      labels:any?hours.map((h,i)=>({short:clock(i),full:clock(i)+'–'+clock(i+1)+' · '+(h.count?countText(h.count)+' · '+loc('胜率','wins','勝率')+' '+Math.round(h.wins/h.count*100)+'%':loc('没有交易','no trades','沒有交易'))})):[],
      series:[{data:hours.map(h=>h.net),name:loc('净盈亏','Net P&L','淨盈虧'),color:'var(--mint)'}],
      onPick:i=>{if(hours[i].count)showHour(hours[i],clock(i)+'–'+clock(i+1)+' UTC+8')}});
  }
  function renderSessionPerformance() {
    const grid = $('session-grid');
    if (!grid) return;
    const list = getAnalyticsList();
    const hoursNow=TBClock.schedule();
    const SESSIONS=TBClock.keys.map((key,i)=>({
      key,name:TBClock.label(key,loc),color:['var(--orange)','var(--accent)','var(--indigo)'][i],now:hoursNow[i]
    }));
    const outside=new Map();

    // Group trades by session, then by symbol
    const buckets = {};
    SESSIONS.forEach(s => { buckets[s.key] = { trades: [], bySymbol: Object.create(null) }; });

    list.forEach(t => {
      const k = TBClock.session(t.entryDate)?.key;
      if (!buckets[k]) {
        const other=k==='before'||k==='after'?k:'outside';
        outside.set(other,[...(outside.get(other)||[]),t]);
        return;
      }
      buckets[k].trades.push(t);
      const sym = t.symbol || 'Unknown';
      if (!buckets[k].bySymbol[sym]) buckets[k].bySymbol[sym] = { pnl: 0, count: 0, wins: 0 };
      const pnl = computePnL(t);
      if (pnl === null) return; // skip open trades in session stats
      buckets[k].bySymbol[sym].pnl += pnl;
      buckets[k].bySymbol[sym].count += 1;
      if (pnl > 0) buckets[k].bySymbol[sym].wins += 1;
    });

    // Find total (for contribution %) and best session (positive pnl with max)
    const totalPnl = totalOf(list);
    let bestKey = null;
    let bestPnl = -Infinity;
    SESSIONS.forEach(s => {
      const p = buckets[s.key].trades.reduce((a, t) => a + pnlOrZero(t), 0);
      if (p > 0 && p > bestPnl) { bestPnl = p; bestKey = s.key; }
    });

    grid.innerHTML = SESSIONS.map(s => {
      const bucket = buckets[s.key];
      const count = bucket.trades.length;
      const sPnl = bucket.trades.reduce((a, t) => a + pnlOrZero(t), 0);
      const wins = bucket.trades.filter(t => pnlOrZero(t) > 0).length;
      const winRate = count > 0 ? (wins / count * 100) : 0;
      const pctOfTotal = (totalPnl !== 0) ? Math.round((sPnl / totalPnl) * 100) : 0;
      const isBest = s.key === bestKey;
      const pnlColor = sPnl >= 0 ? 'var(--green)' : 'var(--red)';

      // Symbol rows sorted by |pnl| desc
      const syms = Object.entries(bucket.bySymbol)
        .map(([sym, d]) => ({ sym, ...d }))
        .sort((a, b) => Math.abs(b.pnl) - Math.abs(a.pnl));
      const maxAbs = syms.length > 0 ? Math.max(...syms.map(x => Math.abs(x.pnl))) : 1;

      const symRows = syms.length === 0
        ? `<div class="session-empty">${loc('暂无已平仓交易','No closed trades','暫無已平倉交易')}</div>`
        : syms.map(x => {
            const pct = maxAbs > 0 ? Math.max(4, (Math.abs(x.pnl) / maxAbs) * 100) : 0;
            const barColor = x.pnl >= 0 ? 'var(--green)' : 'var(--red)';
            const textColor = x.pnl >= 0 ? 'var(--green)' : 'var(--red)';
            return `<div class="session-sym-row">
              <div class="session-sym-top">
                <span class="sym">${escapeHtml(x.sym)}</span>
                <span style="color:${textColor};font-weight:600;">${fmtMoney(x.pnl, true)}</span>
              </div>
              <div class="session-bar"><div class="session-bar-f" style="width:${pct}%;background:${barColor};"></div></div>
            </div>`;
          }).join('');

      return `<div class="session-card ${isBest ? 'best' : ''}" style="--session-color:${s.color};">
        <div class="session-head">
          <div class="session-name">
            ${s.name}
            ${isBest ? `<span class="session-badge">${loc('净利最高','Top net P&L','淨利最高')}</span>` : ''}
            <small class="session-hours">${s.now.range}</small>
          </div>
          <span class="session-pct">${pctOfTotal >= 0 ? '+' : ''}${pctOfTotal}%</span>
        </div>
        <div class="session-pnl" style="color:${pnlColor};">${fmtMoney(sPnl, true)}</div>
        <div class="session-meta">${countText(count)} · ${loc("胜率","Wins","勝率")} ${winRate.toFixed(0)}%</div>
        <div class="session-sym-list">${symRows}</div>
      </div>`;
    }).join('');
    const others=['before','after','outside'].filter(k=>outside.has(k)).map(k=>{
      const rows=outside.get(k),net=totalOf(rows),wins=rows.filter(tr=>computePnL(tr)>0).length;
      return `<div data-session="${k}"><b>${TBClock.label(k,loc)}</b><span>${countText(rows.length)} · ${loc('胜率','Wins','勝率')} ${Math.round(wins/rows.length*100)}%</span><strong class="${tone(net)}">${money(net)}</strong></div>`;
    });
    if(others.length)grid.insertAdjacentHTML('beforeend',`<div class="session-extra">${others.join('')}</div>`);
  }

  function renderAnalyticsStats() {
    const list = getAnalyticsList();
    const stats = calcStats(list);
    const grid1 = $('analytics-stats');
    const cards1 = [
      { label: loc("净盈亏","Net P&L","淨盈虧"), value: fmtMoney(stats.total, true), color: stats.total >= 0 ? 'var(--green)' : 'var(--red)', sub: `${countText(stats.count)} / ${stats.tradingDays} ${loc('天','days')}` },
      { label: loc("胜率","Win Rate","勝率"), value: stats.count?stats.winRate.toFixed(1) + '%':'—', color: 'var(--text-0)', sub: loc(`${stats.wins} 胜 ${stats.losses} 负 ${stats.breakeven} 平`,`${stats.wins} W ${stats.losses} L ${stats.breakeven} BE`,`${stats.wins} 勝 ${stats.losses} 負 ${stats.breakeven} 平`) },
      { label: loc("盈利因子","Profit Factor","盈利因子"), value: stats.profitFactor === Infinity ? '∞' : stats.profitFactor.toFixed(2), color: 'var(--text-0)', sub: `${loc('盈亏比','Win / loss','盈虧比')} ${stats.avgRR.toFixed(2)}` },
      { label: loc("单笔期望","Expectancy","單筆期望"), value: fmtMoney(stats.expectancy, true), color: 'var(--text-0)', sub: loc('平均每笔净盈亏','Per closed trade','平均每筆淨盈虧') }
    ];
    grid1.innerHTML = cards1.map(c => cardHtml(c)).join('');

    const grid2 = $('analytics-stats-2');
    const cards2 = [
      { label: loc("平均盈利","Avg Win","平均盈利"), value: fmtMoney(stats.avgWin), color: 'var(--green)', sub: `${loc("最佳","Best")} ${fmtMoney(stats.largestWin)}` },
      { label: loc("平均亏损","Avg Loss","平均虧損"), value: fmtMoney(stats.avgLoss), color: 'var(--red)', sub: `${loc("最差","Worst")} ${fmtMoney(stats.largestLoss)}` },
      { label: loc("平均 R 倍数","Avg R Multiple","平均 R 倍數"), value: stats.countR?fmtR(stats.avgR):'—', color: !stats.countR?'var(--text-0)':stats.avgR >= 0 ? 'var(--green)' : 'var(--red)', sub: stats.countR?`${loc("累计","Total","累計")} ${fmtR(stats.sumR)}`:loc('填写止损价后计算','Add stop prices to calculate','填寫止損價後計算') },
      { label: loc("最大回撤","Max Drawdown","最大回撤"), value: fmtMoney(-stats.maxDrawdown), color: 'var(--red)', sub: `${loc('最长连胜','Max win streak','最長連勝')} ${stats.longestWinStreak} · ${loc('最长连亏','Max loss streak','最長連虧')} ${stats.longestLossStreak}` }
    ];
    grid2.innerHTML = cards2.map(c => cardHtml(c)).join('');
  }

  function cardHtml(c) {
    return `<div class="stat-card" style="--stat-color:${c.color}">
      <div class="stat-label">${c.label}</div>
      <div class="stat-value" style="color:${c.color}">${c.value}</div>
      <div class="stat-sub">${escapeHtml(c.sub)}</div>
    </div>`;
  }

  function renderSymbolsTable() {
    const list = getAnalyticsList();
    const bySym = {};
    list.forEach(t => {
      if (!bySym[t.symbol]) bySym[t.symbol] = [];
      bySym[t.symbol].push(t);
    });
    const entries = Object.entries(bySym).sort((a, b) => {
      const totalA = a[1].reduce((s, t) => s + pnlOrZero(t), 0);
      const totalB = b[1].reduce((s, t) => s + pnlOrZero(t), 0);
      return totalB - totalA;
    });
    const tbody = $('symbols-tbody');
    if (entries.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5"><div class="empty"><h3>${loc("暂无数据","No data yet","暫無數據")}</h3></div></td></tr>`;
      return;
    }
    tbody.innerHTML = entries.map(([sym, tradeList]) => {
      const s = calcStats(tradeList);
      return `<tr>
        <td class="symbol">${escapeHtml(sym)}</td>
        <td class="mono">${s.count}</td>
        <td class="mono">${s.winRate.toFixed(1)}%</td>
        <td class="pnl ${s.total >= 0 ? 'pos' : 'neg'}">${fmtMoney(s.total, true)}</td>
        <td class="mono" style="color:${!s.countR?'var(--text-2)':s.avgR >= 0 ? 'var(--green)' : 'var(--red)'};">${s.countR?fmtR(s.avgR):'—'}</td>
      </tr>`;
    }).join('');
  }


  // ================================================================
  // Main render
  // ================================================================
  function render() {
    paint();
    drawn[currentView]=inputsOf(currentView);
    refreshDay();
  }
  function paint() {
    if(currentView==='firms')return TBFirms.draw();
    if(currentView==='learning')return renderLearning();
    if(currentView==='leaderboard')return renderLeaderboard();
    if (currentView === 'strategies') { renderStrategies(); return; }
    if (currentView === 'dashboard') {
      overview();
    } else if (currentView === 'trades') {
      renderTrades();
    } else if (currentView === 'calendar') {
      renderCalendar();
    } else if (currentView === 'analytics') {
      renderAnalyticsStats();
      renderLongShort();
      renderSymbolsTable();
      renderSessionPerformance();
      renderSymbolChart();
      // The charts read their own size, so they come after everything that moves the page.
      renderStrategyCompareChart();
      hoursSoon();
    }
  }

  // ================================================================
  // Modal: symbol presets + asset type hints
  // ================================================================
  // ================================================================
  // Custom rich symbol dropdown (with logos)
  // ================================================================
  function renderSymbolDropdown(asset, selectedValue) {
    const menu = $('sym-dd-menu');
    const current = $('sym-dd-current');
    if (!menu || !current) return;
    const presets = PRESETS[asset] || [];
    const names={AAPL:'Apple',TSLA:'Tesla',NVDA:'NVIDIA',MSFT:'Microsoft',GOOGL:'Alphabet',AMZN:'Amazon',META:'Meta',SPY:'SPDR S&P 500 ETF',QQQ:'Invesco QQQ',NFLX:'Netflix',AMD:'AMD',BTCUSD:'Bitcoin',ETHUSD:'Ethereum',SOLUSD:'Solana',XRPUSD:'XRP',BNBUSD:'BNB'};
    const items = presets.map(sym => {
      const spec = CONTRACT_SPECS[sym];
      const label = names[sym] || spec?.name || '';
      return { value: sym, logo: symbolIcon(sym, 28), label: sym, sub: label.replaceAll('/','')!==sym ? label : '' };
    });

    menu.innerHTML = items.map(it => `
      <div class="sym-dd-opt" data-sym-val="${it.value}" role="option">
        ${it.logo}
        <span class="sym-dd-opt-label">${it.label}</span>
        ${it.sub ? `<span class="sym-dd-opt-sub">${escapeHtml(it.sub)}</span>` : ''}
      </div>
    `).join('') + `
      <div class="sym-dd-opt sym-dd-custom" data-sym-val="__custom__" role="option">
        ${loc("自定义品种","Custom symbol","自訂品種")}
      </div>
    `;

    // Update trigger face
    if (!selectedValue || selectedValue === '') {
      current.innerHTML = `<span class="sym-dd-placeholder">${loc("选择交易品种","Select symbol","選擇交易品種")}</span>`;
    } else if (selectedValue === '__custom__') {
      current.innerHTML = `<span class="sym-dd-placeholder" style="color:var(--accent);">${loc("在下方输入品种","Enter a custom symbol below","在下方輸入品種")}</span>`;
    } else {
      const it = items.find(x => x.value === selectedValue);
      if (it) {
        current.innerHTML = `${it.logo}<span class="sym-label">${escapeHtml(it.label)}</span>${it.sub ? `<span class="sym-sub">${escapeHtml(it.sub)}</span>` : ''}`;
      } else {
        // Symbol isn't in preset list — probably custom value
        current.innerHTML = `${symbolIcon(selectedValue, 26)}<span class="sym-label">${escapeHtml(selectedValue)}</span>`;
      }
    }

    // Mark active
    menu.querySelectorAll('.sym-dd-opt').forEach(o => {
      o.classList.toggle('active', o.dataset.symVal === selectedValue);
    });
  }

  function openSymDropdown() {
    const dd = $('sym-dd');
    const menu = $('sym-dd-menu');
    const btn = $('sym-dd-btn');
    if (!dd || !menu || !btn) return;
    dd.classList.add('open');
    menu.style.display = '';
    btn.setAttribute('aria-expanded', 'true');
  }
  function closeSymDropdown() {
    const dd = $('sym-dd');
    const menu = $('sym-dd-menu');
    const btn = $('sym-dd-btn');
    if (!dd || !menu || !btn) return;
    dd.classList.remove('open');
    menu.style.display = 'none';
    btn.setAttribute('aria-expanded', 'false');
  }
  function toggleSymDropdown() {
    const dd = $('sym-dd');
    if (!dd) return;
    if (dd.classList.contains('open')) closeSymDropdown();
    else openSymDropdown();
  }

  function selectSymFromDropdown(value) {
    const sel = $('f-symbol-preset');
    const customInput = $('f-symbol');
    if (!sel || !customInput) return;

    if (value === '__custom__') {
      sel.value = '__custom__';
      customInput.style.display = '';
      customInput.value = '';
      renderSymbolDropdown($('f-asset').value, '__custom__');
      setTimeout(() => customInput.focus(), 50);
    } else {
      sel.value = value;
      customInput.style.display = 'none';
      customInput.value = value;
      renderSymbolDropdown($('f-asset').value, value);
    }
    closeSymDropdown();
    // Trigger change on hidden select so preview-wiring still works
    sel.dispatchEvent(new Event('change'));
    updatePreview();
  }


  function updateSymbolPresets() {
    const asset = $('f-asset').value;
    const sel = $('f-symbol-preset');
    const presets = PRESETS[asset] || [];
    const currentSym = $('f-symbol').value.trim().toUpperCase();
    sel.innerHTML = '<option value="">-- Select symbol --</option>' +
      presets.map(s => {
        const spec = CONTRACT_SPECS[s];
        const label = spec ? spec.name : s;
        return `<option value="${s}">${label}</option>`;
      }).join('') +
      '<option value="__custom__">✏️ Other (type custom symbol)</option>';

    // Re-sync dropdown + custom input state with current symbol value
    const customInput = $('f-symbol');
    if (presets.includes(currentSym)) {
      sel.value = currentSym;
      customInput.style.display = 'none';
    } else if (currentSym) {
      // Current symbol exists but isn't in preset list → treat as custom
      sel.value = '__custom__';
      customInput.style.display = '';
    } else {
      sel.value = '';
      customInput.style.display = 'none';
    }

    // Sync custom rich dropdown (logos)
    renderSymbolDropdown(asset, sel.value);

    $('qty-label').textContent = {
      forex:loc('手数','Lots','手數'),futures:loc('合约数量','Contracts','合約數量'),
      stock:loc('股数','Shares','股數'),crypto:loc('数量','Size','數量')
    }[asset];
    updatePreview();
  }

  // ================================================================
  // Image handling for trade screenshots
  // ================================================================
  window._tradeImages = [];

  function renderImagePreviews() {
    $('shot-box').classList.toggle('filled',window._tradeImages.length>0);
    $('shot-count').textContent=window._tradeImages.length?window._tradeImages.length+' / 3':loc('最多 3 张','Up to 3','最多 3 張');
    $('image-previews').innerHTML=window._tradeImages.map((src,i)=>`<div><img src="${escapeHtml(src)}" alt="${loc('交易截图','Screenshot','交易截圖')} ${i+1}" data-zoom>
      <button type="button" data-img-remove="${i}" aria-label="${loc('移除截图','Remove screenshot','移除截圖')}">${icon('X')}</button></div>`).join('');
  }

  /* A screenshot keeps its size in pixels (up to 4K). Large files are stored as high-quality WebP, about a
     fifth of the PNG the clipboard delivers, so that saving and opening the journal stay quick. */
  async function readPicture(file){
    let blob=file;
    if(file.size>300000&&/^image\/(png|jpeg|bmp|webp)$/.test(file.type))try{
      const art=await createImageBitmap(file),k=Math.min(1,3840/Math.max(art.width,art.height)),canvas=document.createElement('canvas');
      canvas.width=Math.round(art.width*k);canvas.height=Math.round(art.height*k);
      canvas.getContext('2d').drawImage(art,0,0,canvas.width,canvas.height);
      art.close();
      const light=await new Promise(done=>canvas.toBlob(done,'image/webp',.92));
      if(light?.type==='image/webp'&&light.size<file.size*.85)blob=light;
    }catch{}
    const src=await new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onerror=reader.onabort=()=>reject(Error(loc('图片读取失败，请重新选择','The picture could not be read. Try again','圖片讀取失敗，請重新選擇')));
      reader.onload=()=>resolve(reader.result);
      reader.readAsDataURL(blob);
    });
    try{TBVault.picture(src)}catch{throw Error(loc('图片格式有误，请选择完整的截图文件','This picture is not usable. Choose another file','圖片格式有誤，請選擇完整的截圖檔案'))}
    return src;
  }
  async function addScreenshots(files){
    const target=window._tradeImages,room=3-target.length,error=$('form-error'),buttons=['modal-save','btn-upload-image','btn-paste-image'].map($);
    files=files.filter(f=>f.type.startsWith('image/'));
    if(!files.length||buttons[0].disabled)return;
    const fail=text=>{error.textContent=text;error.classList.add('show');error.scrollIntoView({block:'nearest'})};
    const full=loc('每笔交易最多 3 张截图','Up to 3 screenshots per trade','每筆交易最多 3 張截圖');
    if(room<1)return fail(full);
    buttons.forEach(b=>b.disabled=true);
    try{
      const added=await Promise.all(files.slice(0,room).map(readPicture));
      if(target!==window._tradeImages)return;
      target.push(...added);
      renderImagePreviews();
      error.classList.remove('show');
      $('image-previews').lastElementChild.scrollIntoView({block:'nearest'});
      if(files.length>room)fail(full);
    }catch(e){if(target===window._tradeImages)fail(e.message)}
    finally{if(target===window._tradeImages)buttons.forEach(b=>b.disabled=false)}
  }
  function wireScreenshots(){
    const modal=$('trade-modal'),picker=$('f-images'),paste=$('btn-paste-image'),notes=$('f-notes');
    const ready=()=>modal.classList.contains('open')&&!document.querySelector('dialog[open]');
    $('btn-upload-image').onclick=()=>picker.click();
    picker.onchange=()=>{const files=[...picker.files];picker.value='';addScreenshots(files)};
    $('image-previews').onclick=e=>{
      const b=e.target.closest('[data-img-remove]');
      if(b){window._tradeImages.splice(+b.dataset.imgRemove,1);renderImagePreviews()}
    };
    // Ctrl+V works anywhere in the ticket. Copied text still goes into the field as text.
    document.addEventListener('paste',e=>{
      if(!ready()||e.clipboardData.getData('text/plain'))return;
      const files=[...e.clipboardData.files].filter(f=>f.type.startsWith('image/'));
      if(files.length){e.preventDefault();addScreenshots(files)}
    });
    paste.hidden=!navigator.clipboard?.read;
    paste.onclick=async()=>{
      const files=[];
      try{
        for(const item of await navigator.clipboard.read()){
          const type=item.types.find(x=>x.startsWith('image/'));
          if(type)files.push(new File([await item.getType(type)],'screenshot',{type}));
        }
      }catch{return showToast(loc('浏览器没有允许读取剪贴板，请点一下笔记框再按 Ctrl+V','Clipboard access is off. Click the notes and press Ctrl+V','瀏覽器沒有允許讀取剪貼簿，請點一下筆記框再按 Ctrl+V'),'error')}
      if(files.length)addScreenshots(files);
      else{notes.focus();showToast(loc('剪贴板里没有图片，请先截图','No picture on the clipboard yet','剪貼簿裡沒有圖片，請先截圖'),'info')}
    };
    const holds=e=>ready()&&[...e.dataTransfer?.types||[]].includes('Files');
    modal.addEventListener('dragover',e=>{if(holds(e)){e.preventDefault();modal.classList.add('dropping')}});
    modal.addEventListener('dragleave',e=>{if(!modal.contains(e.relatedTarget))modal.classList.remove('dropping')});
    modal.addEventListener('drop',e=>{modal.classList.remove('dropping');if(holds(e)){e.preventDefault();addScreenshots([...e.dataTransfer.files])}});
  }

  // ================================================================
  // Modal: Add / Edit
  // ================================================================
  let tradeClock;
  function openTradeModal(id = null) {
    $('btn-upload-image').disabled=$('btn-paste-image').disabled=$('modal-save').disabled=false;
    editingId = id;
    $('modal-title').textContent = id ? loc("编辑交易","Edit Trade","編輯交易") : loc("新建交易","New Trade","新建交易");
    $('form-error').classList.remove('show');
    $('form-error').textContent = '';

    const form = $('trade-form');
    form.reset();
    closeSymDropdown();
    tradeClock=TBClock.mount($('ticket-clock'),loc);
    tradeClock.reset(id?trades.find(t=>t.id===id):null);
    // Sync strategy dropdown so newly-created strategies show up
    updateStrategyDropdown();
    window._tradeImages = [];
    renderImagePreviews();

    if (id) {
      const t = trades.find(x => x.id === id);
      if (!t) return;
      $('f-asset').value = t.asset || 'stock';
      updateSymbolPresets();
      $('f-symbol').value = t.symbol || '';
      const isPreset = PRESETS[t.asset]?.includes(t.symbol);
      if (isPreset) {
        $('f-symbol-preset').value = t.symbol;
        $('f-symbol').style.display = 'none';
      } else if (t.symbol) {
        // Custom symbol — show input and set dropdown to __custom__
        $('f-symbol-preset').value = '__custom__';
        $('f-symbol').style.display = '';
      } else {
        $('f-symbol-preset').value = '';
        $('f-symbol').style.display = 'none';
      }
      setSide(t.side || 'LONG');
      $('f-qty').value = t.qty ?? '';
      $('f-fee').value = t.fee ?? 0;
      $('f-entry').value = t.entry ?? '';
      $('f-stop').value = t.stop ?? '';
      $('f-exit').value = (t.exit && Number(t.exit) > 0) ? t.exit : '';
      $('f-strategy').value = planName(t);
      window._tradeImages = Array.isArray(t.images) ? [...t.images] : [];
      renderImagePreviews();
      setMood(t.mood ?? 3);
      $('f-notes').value = t.notes || '';
    } else {
      $('f-asset').value = 'futures';
      updateSymbolPresets();
      $('f-symbol-preset').value = '';
      $('f-symbol').value = '';
      $('f-symbol').style.display = 'none';
      setSide('LONG');
      $('f-fee').value = 1;
      setMood(3);
    }
    updatePreview();
    renderSymbolDropdown($('f-asset').value,$('f-symbol-preset').value);
    wizardGoto(1);
    $('trade-modal').classList.add('open');
    // Focus the preset dropdown (cleaner UX than focusing hidden input)
    if(!matchMedia('(pointer: coarse)').matches)requestAnimationFrame(()=>$('sym-dd-btn').focus({preventScroll:true}));
  }

  function closeTradeModal() {
    $('trade-modal').classList.remove('open');
    editingId = null;
  }

  // ================================================================
  // Single-step form (wizardGoto kept as no-op for compatibility with existing call sites)
  // ================================================================
  function wizardGoto(step) {
    // Single-page form — always show everything. Scroll to top on open.
    const modal = $('trade-modal');
    if (modal) {
      const body = modal.querySelector('.modal-body');
      if (body) body.scrollTop = 0;
    }
    $('form-error').classList.remove('show');
  }

  function setMood(v) {
    $('f-mood').value=[1,2,3,4,5].includes(Number(v))?Number(v):3;
    $$('#seg-mood button').forEach(b=>b.classList.toggle('active',b.dataset.value===$('f-mood').value));
  }
  function setSide(s) {
    $('f-side').value = s;
    $$('#seg-side button').forEach(b => b.classList.toggle('active', b.dataset.value === s));
    updatePreview();
  }

  function getFormTrade() {
    return {
      symbol: $('f-symbol').value.trim().toUpperCase(),
      asset: $('f-asset').value,
      side: $('f-side').value,
      qty: parseFloat($('f-qty').value),
      entry: parseFloat($('f-entry').value),
      stop: parseFloat($('f-stop').value) || null,
      exit: parseFloat($('f-exit').value),
      fee: parseFloat($('f-fee').value) || 0
    };
  }

  function updatePreview() {
    const t=getFormTrade();
    const ready=t.symbol && t.entry>0 && t.qty>0 && t.fee>=0;
    const risk=ready?computeRisk(t):0,pnl=ready?computePnL(t):null;
    const r=ready?computeR(t):null;
    $('calc-risk').textContent=risk?fmtMoney(risk):'—';
    $('calc-realized-pnl').textContent=pnl===null?'—':money(pnl);
    $('calc-realized-pnl').className=tone(pnl);
    $('calc-r').textContent=fmtR(r);
    $('calc-r').className=tone(r);
    tradeClock?.sync(isClosed(t));
  }

  function saveTrade() {
    if($('modal-save').disabled)return;
    const raw = getFormTrade();
    tradeClock.sync(isClosed(raw));
    const {entryDate,exitDate}=tradeClock.read();
    const strategy = $('f-strategy').value;
    const mood = parseInt($('f-mood').value, 10) || 3;
    const notes = $('f-notes').value.trim();

    const err = $('form-error');
    const fail = (msg) => { err.textContent = msg; err.classList.add('show'); err.scrollIntoView({block:'nearest'}); return false; };

    if (!raw.symbol) return fail(loc("请选择交易品种","Symbol is required","請選擇交易品種"));
    if (!entryDate||!exitDate) {
      $('ticket-clock').open=true;
      return fail(loc('请核对时间（UTC+8）','Check the time (UTC+8)','請核對時間（UTC+8）'));
    }
    if (isNaN(raw.qty) || raw.qty <= 0) return fail(loc("数量必须大于零","Size must be greater than 0","數量必須大於零"));
    if (isNaN(raw.entry) || raw.entry <= 0) return fail(loc("入场价必须大于零","Entry price must be > 0","入場價必須大於零"));
    // Exit is optional (empty = still open). If provided, must be > 0.
    if (!isNaN(raw.exit) && raw.exit <= 0) return fail(loc("出场价必须大于零，持仓请留空","Exit price must be greater than 0 (or leave empty for open position)","出場價必須大於零，持倉請留空"));
    if(raw.exit>0 && new Date(exitDate)<new Date(entryDate)){
      $('ticket-clock').open=true;
      return fail(loc('出场时间不能早于入场时间','Exit must follow entry','出場時間不能早於進場時間'));
    }
    if (raw.fee < 0) return fail(loc("手续费不能为负数","Fee cannot be negative","手續費不能爲負數"));
    if (raw.side !== 'LONG' && raw.side !== 'SHORT') return fail('Invalid direction');
    // Validate stop if provided
    if (raw.stop !== null && !isNaN(raw.stop) && raw.stop > 0) {
      if (raw.side === 'LONG' && raw.stop >= raw.entry) return fail(loc("多单止损价应低于入场价","Long: stop must be below entry price","多單止損價應低於入場價"));
      if (raw.side === 'SHORT' && raw.stop <= raw.entry) return fail(loc("空单止损价应高于入场价","Short: stop must be above entry price","空單止損價應高於入場價"));
    }

    const trade = {
      ...trades.find(t=>t.id===editingId),
      id: editingId || uid(),
      symbol: raw.symbol, asset: raw.asset, side: raw.side,
      entryDate,exitDate,
      qty: raw.qty, fee: raw.fee,
      entry: raw.entry, stop: raw.stop, exit: raw.exit || 0,
      strategy, strategyId:strategies.find(s=>s.name===strategy)?.id||'', mood, notes, images: window._tradeImages || [],
      updatedAt: new Date().toISOString()
    };

    if (editingId) {
      const idx = trades.findIndex(t => t.id === editingId);
      if (idx >= 0) {
        trade.createdAt = trades[idx].createdAt || trade.updatedAt;
        trades[idx] = trade;
      } else {
        trade.createdAt = trade.updatedAt;
        trades.push(trade);
      }

    } else {
      trade.createdAt = trade.updatedAt;
      trades.push(trade);

    }

    const notice=editingId?loc('交易已更新','Trade updated','交易已更新'):loc('已添加交易','Trade added','已添加交易');
    Promise.resolve(saveTrades()).then(()=>showToast(notice,'success'),()=>{});
    closeTradeModal();
    render();
    return true;
  }

  // ================================================================
  // Detail Modal
  // ================================================================
  function openDetail(id) {
    const tr=trades.find(row=>String(row.id)===String(id));
    if(!tr)return;
    const pnl=computePnL(tr), r=computeR(tr), risk=computeRisk(tr), pips=computePips(tr);
    const num=n=>Number(n)>0?tidy(n).toLocaleString('en-US',{maximumFractionDigits:10}):'—';

    const asset={stock:loc('股票','Stock'),futures:loc('期货','Futures','期貨'),forex:loc('外汇','Forex','外匯'),crypto:loc('加密货币','Crypto','加密貨幣')};
    const mood=['',loc('恐慌','Panic'),loc('焦虑','Anxious','焦慮'),loc('平静','Neutral','平靜'),loc('积极','Positive','積極'),loc('兴奋','Excited','興奮')];
    const fields=[
      [t('th.entry'),num(tr.entry)],[t('th.exit'),num(tr.exit)],[t('th.size'),num(tr.qty)],
      [t('th.stop'),num(tr.stop)],[loc('入场时段','Entry session','進場時段'),TBClock.label(TBClock.session(tr.entryDate)?.key,loc)],[loc('手续费','Fees','手續費'),fmtMoney(+tr.fee||0)],
      [loc('风险金额','Risk','風險金額'),risk?fmtMoney(risk):'—'],[loc('策略','Strategy'),planName(tr)||'—'],[loc('情绪','Mood','情緒'),mood[tr.mood]||'—']
    ];
    if(tr.source)fields.push([loc('来源','Source','來源'),tr.source]);
    if(tr.account)fields.push([loc('账户','Account','帳戶'),tr.account]);
    if(tr.contract)fields.push([loc('合约','Contract','合約'),tr.contract]);
    if (pips!==null)fields.push(['Pips',fmtNum(pips,1)]);
    const images=Array.isArray(tr.images)?tr.images:[];
    $('detail-body').innerHTML=`<div class="trade-hero">
      ${symbolIcon(tr.symbol,40)}
      <div><strong>${escapeHtml(tr.symbol)}</strong><small>${asset[tr.asset]||''} · ${sideText(tr)}</small></div>
      <div><strong class="${tone(pnl)}">${pnl===null?t('result.open'):money(pnl)}</strong><small>${fmtR(r)}</small></div>
      </div>
      <div class="time-line"><span>${loc('入场 · UTC+8','Entry · UTC+8','進場 · UTC+8')}<b>${fmtDate(tr.entryDate)}</b></span>${icon('ArrowRight')}<span>${loc('出场','Exit','出場')}<b>${isClosed(tr)?fmtDate(tr.exitDate):'—'}</b></span></div>
      <div class="trade-fields">${fields.map(([label,value])=>`<div>${label}<b>${escapeHtml(value)}</b></div>`).join('')}</div>
      ${tr.notes?`<div class="trade-note"><b>${loc('复盘笔记','Notes','複盤筆記')}</b><p>${escapeHtml(tr.notes)}</p></div>`:''}
      <div class="trade-images">${images.map(src=>`<img src="${escapeHtml(src)}" alt="交易截图" data-zoom>`).join('')}</div>`;
    $('detail-edit').dataset.editId=$('detail-delete').dataset.id=id;
    $('detail-modal').classList.add('open');
    $('detail-body').scrollTop=0;
  }

  document.addEventListener('click',e=>{
    const img=e.target.closest('img[data-zoom]');
    if (!img) return;
    const viewer=$('image-viewer');
    viewer.querySelector('img').src=img.src;
    viewer.showModal();
    viewer.onclick=()=>viewer.close();
  });
  // Import / Export
  // ================================================================
  function setupTransfers(){
    const box=$('transfer'),picker=$('file-import'),apply=$('apply-report'),ok=$('match-ok');
    let file=null,serial=0,plan=null,busy=false,overrideZone=false;
    const localZone=Intl.DateTimeFormat().resolvedOptions().timeZone;
    if(!Array.from($('import-zone').options).some(o=>o.value===localZone))
      $('import-zone').add(new Option(localZone,localZone));
    $('import-zone').value=localZone;
    const counts=(pairs)=>pairs.map(([label,n])=>`<div><b>${escapeHtml(n)}</b><small>${label}</small></div>`).join('');
    const totals=(rows,plans,days)=>counts([['交易记录',rows.length],['原始截图',TBVault.count(rows)],['交易策略',plans?.length??'保留'],['每日笔记',days?Object.keys(days).length:'保留']]);
    function status(msg,error=false){
      const el=$('transfer-status');
      el.hidden=!msg;el.textContent=msg;el.classList.toggle('bad',error);
      if(msg)el.scrollIntoView({block:'nearest'});
    }
    function lock(state){
      busy=state;
      box.querySelectorAll('button,select,input').forEach(b=>b.disabled=state);
      if(!state)apply.disabled=!ok.checked;
    }
    function clear(){
      file=plan=null;serial++;
      picker.value='';$('filename').textContent=loc('选择文件，或拖放到这里','Choose or drop a file','選擇檔案，或拖放到這裡');
      $('preview').hidden=$('sheet-wrap').hidden=true;
      $('format-help').hidden=$('report-settings').hidden=false;
      status('');
    }
    function show(out){
      if(busy)return;
      clear();
      closeNav();
      if($('utility').open)$('utility').close();
      $('transfer-demo').hidden=!demo;
      $('transfer-in').hidden=out;$('transfer-out').hidden=!out;
      $('tab-in').setAttribute('aria-pressed',!out);$('tab-out').setAttribute('aria-pressed',out);
      $('backup-counts').innerHTML=totals(trades,strategies,dayNotes);
      if(!box.open)box.showModal();
      box.querySelector('.transfer-content').scrollTop=0;
    }
    $('tab-in').onclick=$('btn-import').onclick=()=>show(false);
    $('tab-out').onclick=$('btn-export').onclick=$('emergency-export').onclick=()=>show(true);
    $$('[data-backup]').forEach(b=>b.onclick=()=>show(true));
    $('transfer-x').onclick=()=>box.close();
    box.oncancel=e=>{if(busy)e.preventDefault()};
    box.onclose=clear;

    async function backup(zip,prefix='',say=status){
      const rows=structuredClone(trades),plans=structuredClone(strategies),days=structuredClone(dayNotes);
      say('正在打包，并逐张校验截图…');
      const data=await TBVault.create(rows,plans,zip,days);
      const check=await TBVault.restore(data,zip);
      if(JSON.stringify(check.trades)!==JSON.stringify(rows)||JSON.stringify(check.strategies)!==JSON.stringify(plans)||JSON.stringify(check.days)!==JSON.stringify(days))
        throw Error('回读核对失败，请保留当前页面');
      const a=document.createElement('a'),ext=zip?'zip':'json';
      a.download='TradeBook-'+prefix+new Date().toISOString().slice(0,19).replace(/[T:]/g,'-')+'.'+ext;
      a.href=URL.createObjectURL(new Blob([data],{type:'application/'+ext}));
      document.body.append(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(a.href),60000);
      say('校验通过，已请求下载 · '+rows.length+' 笔交易 · '+check.screenshots+' 张截图');
    }
    setupWipe(backup);
    for(const id of ['save-zip','save-json'])$(id).onclick=async()=>{
      lock(true);
      try{await backup(id==='save-zip')}catch(e){status('备份失败 · '+e.message,true)}
      finally{lock(false)}
    };
    const modes={orders:'订单成交',fills:'逐笔成交',journal:'交易明细',performance:'Performance',balance:'账户汇总'};
    async function analyze(changed=false){
      if(!file||busy)return;
      const version=++serial,selected=file;
      plan=null;ok.checked=false;apply.disabled=true;
      $('preview').hidden=$('format-help').hidden=true;
      $('filename').textContent=file.name;
      if(changed)$('sheet-wrap').hidden=true;
      $('report-settings').hidden=/\.zip$/i.test(file.name);
      status('正在读取文件…');
      try{
        const parsed=await TBBrokers.parse(selected,{
          overrideZone,zone:$('import-zone').value,dateOrder:$('import-order').value,fee:$('import-fee').value,
          sheet:changed?'':$('excel-sheet').value
        },CONTRACT_SPECS);
        if(serial!==version)return;
        status('');
        if(parsed.zone)$('import-zone').value=parsed.zone;
        const b=parsed.backup;
        $('report-settings').hidden=!!b;
        $('sheet-wrap').hidden=!parsed.sheets;
        if(parsed.sheets){
          $('excel-sheet').replaceChildren(...parsed.sheets.map(s=>new Option(s,s)));
          $('excel-sheet').value=parsed.sheet;
        }
        const {fresh,duplicates}=b?{fresh:b.trades,duplicates:0}:TBBrokers.merge(trades,parsed);
        const replace=!!b&&(trades.length>0||b.strategies&&strategies.length>0||b.days&&Object.keys(dayNotes).length>0);
        const blocked=!fresh.length&&(!b||!b.strategies?.length&&!Object.keys(b.days||{}).length);
        plan={version:generation,rows:fresh,b,replace,blocked,owner:currentUser.uid};
        $('report-name').textContent=b?(b.legacy?'旧版 TradeBook · 格式已检查，无历史校验码':'TradeBook · SHA-256 校验通过'):
          [parsed.source,modes[parsed.mode],parsed.accounts?.length?parsed.accounts.length+' 个账户':''].filter(Boolean).join('  ·  ');
        $('preview-counts').innerHTML=b?totals(fresh,b.strategies,b.days):counts([['新增交易',fresh.length],['重复或相似',duplicates],['跳过行数',parsed.skipped]]);
        const net=totalOf(fresh),fees=fresh.reduce((sum,t)=>sum+(Number(t.fee)||0),0);
        $('preview-net').hidden=!fresh.length;
        $('preview-net').innerHTML=`<span>已平仓净盈亏 <b class="${net>0?'gain':net<0?'drop':'neutral'}">${fmtMoney(net,true)}</b></span><span>手续费合计 <b>${fmtMoney(fees)}</b></span>`;
        const rows=$('preview-rows');
        rows.innerHTML=fresh.map(t=>`<div><span><b>${escapeHtml(t.contract||t.symbol)} · ${t.side==='LONG'?'多':'空'} × ${escapeHtml(t.qty)}</b>
          <small>${escapeHtml(t.account||'')} ${escapeHtml(fmtDate(t.entryDate))}</small></span>
          <span>${tidy(t.entry)} → ${t.exit?tidy(t.exit):'—'}</span>
          <b class="${!isClosed(t)?'neutral':computePnL(t)>=0?'gain':'drop'}">${isClosed(t)?fmtMoney(computePnL(t),true):'持仓中'}</b></div>`).join('');
        rows.hidden=!fresh.length;
        $('preview-note').textContent=b?(replace?'恢复将替换当前 '+trades.length+' 笔交易'+(b.strategies?'和策略':'，保留现有策略')+'。请先保存恢复前的备份。':'保留原图、时间和交易编号。'):
          [...parsed.warnings,duplicates?'已排除同编号或时间、品种、方向、数量及价格相同的记录。':'',
           blocked?'没有可新增的交易，原日志保持不变。':'时间按本机时区显示。仅追加已核对的记录。'].filter(Boolean).join(' ');
        $('confirm-text').textContent=b?(replace?'我已保存恢复前的文件，确认替换当前数据':'我已核对备份，确认恢复'):
          parsed.fills?'我确认报表从空仓开始，已核对时间、手续费和配对结果':'我已核对方向、时间、数量和手续费';
        $('confirm-wrap').hidden=blocked||!!replace;
        apply.hidden=blocked;
        apply.disabled=!replace;
        apply.textContent=replace?'先下载当前日志备份':b?'恢复完整日志':'确认追加 '+fresh.length+' 笔';
        $('preview').hidden=false;
        if(changed)$('report-name').scrollIntoView({block:'nearest'});
      }catch(e){if(version===serial)status(e.message,true)}
    }
    function take(f){
      if(!f||busy)return;
      if(!box.open)show(false);
      overrideZone=false;file=f;analyze(true);
    }
    $('choose-file').onclick=()=>picker.click();
    picker.onchange=()=>{take(picker.files[0]);picker.value=''};
    const drop=$('choose-file');
    drop.ondragover=e=>{e.preventDefault();drop.classList.add('hover')};
    drop.ondragleave=()=>drop.classList.remove('hover');
    drop.ondrop=e=>{
      e.preventDefault();drop.classList.remove('hover');
      if(busy)return;
      if(e.dataTransfer.files.length!==1){clear();status('请每次选择一个完整报表或备份文件',true);return}
      take(e.dataTransfer.files[0]);
    };
    for(const id of ['import-zone','import-order','import-fee','excel-sheet'])$(id).oninput=()=>{if(id==='import-zone')overrideZone=true;analyze()};
    ok.onchange=()=>{apply.disabled=!ok.checked};
    apply.onclick=async()=>{
      const p=plan;
      if(!p||p.blocked||busy||(!p.replace&&!ok.checked))return;
      lock(true);
      try{
        if(p.version!==generation||currentUser.uid!==p.owner)throw Error('日志已变化，请重新选择文件');
        if(p.replace){
          await backup(true,'恢复前-');
          p.replace=false;$('confirm-wrap').hidden=false;apply.textContent='确认替换并恢复';
          return;
        }
        if(session)stopFeed('已暂停同步，请在导入后重新连接');
        status('正在保存并核对云端版本…');
        const next=p.b?p.rows:trades.concat(p.rows);
        const active=()=>p.version===generation&&p.owner===currentUser.uid&&plan===p&&!problems.size;
        if(!demo)await enqueue(null,async()=>{
          if(!active())throw Error('云端版本或保存状态变化，请先备份再核对');
          await persist(next,p.owner,active,p.b?.strategies??null);
          if(p.b?.days)await replaceNotes(cleanNotes(p.b.days));
        });
        else if(p.b?.days)await replaceNotes(cleanNotes(p.b.days));
        generation++;
        trades=next;
        if(p.b?.strategies)strategies=p.b.strategies;
        miniMonth=weekAt=null;conditions={};$('range').value='all';
        if(currentView==='trades')$('btn-reset-filter').click();
        if(trades.length)calDate=firstOf(keyOf([...trades].sort(sortByTime).pop()));
        box.close();updateStrategyDropdown();render();
        showToast((p.b?'已恢复 ':'已追加 ')+p.rows.length+' 笔交易 · '+TBVault.count(p.rows)+' 张截图'+(demo?' · 仅本次演示':''),'success');
      }catch(e){status('操作中止 · '+e.message,true)}
      finally{lock(false)}
    };
  }

  /* Erasing takes two presses: the first needs the passcode and downloads a verified backup, the second
     erases. The passcode stops slips, not intruders. The journal itself is behind the Google sign-in. */
  const WIPE_CODE='7b3e202ec99027f74eb9f91c74dce6841d02849fb83e7d2fba550ed7979a94e2';
  function setupWipe(backup){
    const form=$('wipe'),go=$('wipe-go'),code=$('wipe-code'),plans=$('wipe-plans'),sheet=$('utility');
    let armed=null,busy=false;
    const say=(text='',bad=false)=>{$('wipe-say').hidden=!text;$('wipe-say').textContent=text;$('wipe-say').classList.toggle('bad',bad)};
    const noted=()=>Object.keys(dayNotes).length;
    const some=()=>trades.length||noted()||plans.checked&&strategies.length;
    function label(){
      go.textContent=armed?loc('确认清除','Erase now','確認清除'):loc('备份并继续','Back up and continue','備份並繼續');
      go.classList.toggle('filled',!!armed);
      go.disabled=busy||!some()||!code.value;
    }
    function lock(state){busy=state;code.disabled=plans.disabled=state||!!armed;label()}
    prepareWipe=()=>{
      form.reset();armed=null;say();lock(false);
      const shots=TBVault.count(trades),notes=noted();
      const parts=[[trades.length,' 笔交易',' trades',' 筆交易'],[shots,' 张截图',' screenshots',' 張截圖'],[notes,' 条每日笔记',' daily notes',' 條每日筆記']].filter(p=>p[0]);
      const list=i=>parts.map(p=>p[0]+p[i]);
      $('wipe-what').textContent=parts.length?loc(`将清除全部 ${list(1).join('、')}。清除前会先下载一份完整备份，以后可以用它恢复。`,
        `This erases all ${list(2).join(', ')}. A full backup is downloaded first, and it can bring everything back.`,
        `將清除全部 ${list(3).join('、')}。清除前會先下載一份完整備份，以後可以用它還原。`):loc('目前没有交易记录。','There are no trades.','目前沒有交易記錄。');
    };
    code.oninput=()=>{say();label()};
    plans.onchange=label;
    sheet.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
    sheet.addEventListener('close',()=>{code.value='';armed=null});
    form.onsubmit=async e=>{
      e.preventDefault();
      if(busy||!some())return;
      lock(true);
      try{
        if(await TBVault.sha('tradebook-erase:'+code.value.trim())!==WIPE_CODE){
          say(loc('密码不对','Wrong passcode','密碼不對'),true);
          code.animate?.([0,-7,7,-4,4,0].map(x=>({transform:`translateX(${x}px)`})),{duration:320});
          lock(false);code.select();return;
        }
        if(!demo&&!live)throw Error(loc('还没连上云端，请稍后再试','Not connected to the cloud yet. Try again shortly','還沒連上雲端，請稍後再試'));
        if(!armed||armed.version!==generation||armed.owner!==currentUser.uid){
          armed=null;
          await backup(true,'清除前-',say);
          if(!sheet.open)return;
          armed={version:generation,owner:currentUser.uid};
          say(loc('备份已下载，请先确认文件在下载列表里。再按一次就会清除。','Backup downloaded. Check that the file is there, then press again to erase.','備份已下載，請先確認檔案在下載清單裡。再按一次就會清除。'));
          lock(false);return;
        }
        const plan=armed,erasePlans=plans.checked;
        const active=()=>plan===armed&&plan.version===generation&&plan.owner===currentUser.uid&&!problems.size;
        say(loc('正在清除…','Erasing…','正在清除…'));
        if(session)stopFeed('已暂停同步');
        // Uploads from the computer that are already journalled must not bring the trades back.
        inbox?.forget(trades.map(tr=>tr.id));
        if(!demo)await enqueue(null,async()=>{
          if(!active())throw Error(loc('日志刚刚有变化，请重新操作','The journal just changed. Please start again','日誌剛剛有變化，請重新操作'));
          const pieces=await TBVault.pieces(storage()).catch(()=>[]);
          await persist([],plan.owner,active,erasePlans?[]:null);
          await replaceNotes({});
          await TBVault.discard(pieces).catch(()=>{});
        });
        else await replaceNotes({});
        generation++;
        trades=[];
        if(erasePlans)strategies=[];
        miniMonth=weekAt=null;conditions={};$('range').value='all';
        busy=false;sheet.close();
        updateStrategyDropdown();render();remember();
        showToast(loc('数据已清除','Data erased','資料已清除'),'success');
      }catch(err){armed=null;say(loc('没有清除 · ','Nothing was erased · ','沒有清除 · ')+err.message,true);lock(false)}
    };
  }

  function wireEvents() {
    $$('.nav-item[data-view]').forEach(b => b.addEventListener('click', () => navTo(b.dataset.view)));
    $$('[data-nav]').forEach(b => b.addEventListener('click', () => navTo(b.dataset.nav)));

    // Econ calendar refresh
    const econRefresh = document.getElementById('econ-refresh');
    if (econRefresh) econRefresh.addEventListener('click', (e) => {
      // Shift+click → set/change API key; plain click → refresh
      if (e.shiftKey) promptFinnhubKey();
      else if (!getFinnhubKey()) promptFinnhubKey();
      else loadEconCalendar();
    });

    // Learning links settings
    const learnSettings = document.getElementById('learn-btn-settings');
    if (learnSettings) learnSettings.addEventListener('click', (e) => { e.preventDefault(); promptLearnLinks(); });

    $('btn-add-trade').addEventListener('click', () => openTradeModal());
    $('btn-add-trade-2').addEventListener('click', () => openTradeModal());

    // Theme
    $$('#theme-toggle button').forEach(b => {
      b.addEventListener('click', () => {if(b.dataset.themeVal!==currentTheme)TBMotion.swap(()=>applyTheme(b.dataset.themeVal),'theme')});
    });

    // Trade modal
    $('modal-close').addEventListener('click', closeTradeModal);
    $('modal-cancel').addEventListener('click', closeTradeModal);
    $('modal-save').addEventListener('click', saveTrade);
    $('trade-modal').addEventListener('click', (e) => { if (e.target.id === 'trade-modal') closeTradeModal(); });

    // Side segment
    $$('#seg-side button').forEach(b => b.addEventListener('click', () => setSide(b.dataset.value)));
    $$('#seg-mood button').forEach(b => b.addEventListener('click', () => setMood(b.dataset.value)));

    // Asset change
    $('f-asset').addEventListener('change', ()=>{
      $('f-symbol').value='';closeSymDropdown();updateSymbolPresets();
    });

    // Symbol preset -> fill input (and toggle custom input visibility)
    $('f-symbol-preset').addEventListener('change', (e) => {
      const val = e.target.value;
      const customInput = $('f-symbol');
      if (val === '__custom__') {
        // User wants to type their own — show input, clear it, focus
        customInput.style.display = '';
        // Only clear if not from programmatic sync
        if (!customInput.value || !PRESETS[$('f-asset').value]?.includes(customInput.value)) {
          // keep value if set, else clear
        }
        customInput.focus();
      } else if (val) {
        // Preset chosen — hide custom input, fill hidden value
        customInput.style.display = 'none';
        customInput.value = val;
      } else {
        // Nothing selected — hide input, clear
        customInput.style.display = 'none';
        customInput.value = '';
      }
      // Keep rich dropdown face in sync if change came from elsewhere
      renderSymbolDropdown($('f-asset').value, val);
      updatePreview();
    });

    // Custom rich symbol dropdown wiring
    const ddBtn = $('sym-dd-btn');
    const ddMenu = $('sym-dd-menu');
    if (ddBtn) {
      ddBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleSymDropdown();
      });
    }
    if (ddMenu) {
      ddMenu.addEventListener('click', (e) => {
        const opt = e.target.closest('[data-sym-val]');
        if (!opt) return;
        selectSymFromDropdown(opt.dataset.symVal);
      });
    }
    // Close on outside click
    document.addEventListener('click', (e) => {
      const dd = $('sym-dd');
      if (dd && dd.classList.contains('open') && !dd.contains(e.target)) {
        closeSymDropdown();
      }
    });
    // Close on ESC
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeSymDropdown();
    });

    // Live preview wiring
    ['f-qty', 'f-entry', 'f-exit', 'f-fee', 'f-stop', 'f-symbol'].forEach(id => {
      const el = $(id);
      if (el) el.addEventListener('input', () => {
        updatePreview();
        // Auto-clear any previous validation error as user types
        const err = $('form-error');
        if (err && err.classList.contains('show')) {
          err.classList.remove('show');
          err.textContent = '';
        }
      });
    });

    // BE (break-even) button: set exit = entry
    const beBtn = $('f-exit-be');
    if (beBtn) beBtn.addEventListener('click', () => {
      const entry = $('f-entry').value;
      if (!entry || parseFloat(entry) <= 0) {
        showToast(loc("请先输入入场价","Enter an entry price first","請先輸入入場價"), 'error');
        return;
      }
      $('f-exit').value = entry;
      updatePreview();
    });

    // Detail
    $('detail-close').addEventListener('click', () => $('detail-modal').classList.remove('open'));
    $('detail-close-btn').addEventListener('click', () => $('detail-modal').classList.remove('open'));
    $('detail-modal').addEventListener('click', (e) => { if (e.target.id === 'detail-modal') $('detail-modal').classList.remove('open'); });

    $('confirm-modal').addEventListener('click', (e) => { if (e.target.id === 'confirm-modal') $('confirm-modal').classList.remove('open'); });

    // Row actions
    $('trades-tbody').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-action]') || e.target.closest('tr')?.querySelector('[data-action="view"]');
      if (!btn) return;
      const action = btn.dataset.action;
      const id = btn.dataset.id;
      if (action === 'view') openDetail(id);
      else if (action === 'edit') openTradeModal(id);
      else if (action === 'delete') removeTrade(id);
    });
    $('detail-delete').onclick=async()=>{
      $('detail-modal').classList.remove('open');
      if(!await removeTrade($('detail-delete').dataset.id))openDetail($('detail-delete').dataset.id);
    };
    async function removeTrade(id){
        const t = trades.find(x => x.id === id);
        if (!t) return false;
        const ok = await confirmDialog(loc("删除交易","Delete Trade","刪除交易"), loc('确认删除交易？','Delete trade?','確認刪除交易？')+' '+t.symbol+' · '+keyOf(t));
        if (ok) {
          trades = trades.filter(x => x.id !== id);
          inbox?.forget([id]);
          saveTrades();
          render();
          showToast(loc("已删除交易","Trade deleted","已刪除交易"), 'success');
        }
        return ok;
    }

    // Filters
    ['filter-search', 'filter-side', 'filter-result', 'filter-asset', 'filter-sort'].forEach(id => {
      const el = $(id);
      el.addEventListener(id === 'filter-search' ? 'input' : 'change', renderTrades);
    });
    $('btn-reset-filter').addEventListener('click', () => {
      $('filter-search').value = '';
      $('filter-side').value = '';
      $('filter-result').value = '';
      $('filter-asset').value = '';
      $('filter-sort').value = 'date-desc';
      renderTrades();
    });

    // Analytics period
    $('analytics-period').addEventListener('change', () => {
      renderAnalyticsStats();
      renderLongShort();
      renderSymbolsTable();
      renderSessionPerformance();
      renderSymbolChart();
      renderStrategyCompareChart();
    });

    // Calendar
    $('cal-prev').addEventListener('click', () => {
      calDate = new Date(calDate.getFullYear(), calDate.getMonth() - 1, 1);
      renderCalendar();
    });
    $('cal-next').addEventListener('click', () => {
      calDate = new Date(calDate.getFullYear(), calDate.getMonth() + 1, 1);
      renderCalendar();
    });
    $('cal-today').addEventListener('click', () => {
      calDate = calendarDate();
      renderCalendar();
    });

    // Data actions
    const signoutBtn = document.getElementById('btn-signout');
    if (signoutBtn) signoutBtn.addEventListener('click', () => signOutUser());
    
    // Strategy manager
    const addStrategyBtn = $('btn-add-strategy');
    if (addStrategyBtn) addStrategyBtn.addEventListener('click', () => openStrategyModal());
    const stratSaveBtn = $('strategy-modal-save');
    if (stratSaveBtn) stratSaveBtn.addEventListener('click', saveStrategy);
    const stratCloseBtn = $('strategy-modal-close');
    if (stratCloseBtn) stratCloseBtn.addEventListener('click', closeStrategyModal);
    const stratCancelBtn = $('strategy-modal-cancel');
    if (stratCancelBtn) stratCancelBtn.addEventListener('click', closeStrategyModal);
    document.querySelectorAll('.color-dot').forEach(d => {
      d.addEventListener('click', () => {
        document.querySelectorAll('.color-dot').forEach(x => x.classList.remove('active'));
        d.classList.add('active');
        $('s-color').value = d.dataset.color;
      });
    });
    wirePlaybook();

    setupTransfers();
    wireScreenshots();

    // Keyboard
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (document.querySelector('dialog[open]'))return;
        if ($('strategy-modal').classList.contains('open'))closeStrategyModal();
        if ($('trade-modal').classList.contains('open')) closeTradeModal();
        if ($('detail-modal').classList.contains('open')) $('detail-modal').classList.remove('open');
        if ($('confirm-modal').classList.contains('open')) $('confirm-modal').classList.remove('open');
      }
      if (document.querySelector('dialog[open]'))return;
      if ((e.ctrlKey || e.metaKey) && e.key === 'n' && !$('trade-modal').classList.contains('open')) {
        e.preventDefault();
        openTradeModal();
      }
    });

    // ===== Leaderboard wiring =====
    const btnLbManage = document.getElementById('btn-lb-manage');
    if (btnLbManage) btnLbManage.addEventListener('click', openLbManager);
    const lbModalClose = document.getElementById('lb-modal-close');
    if (lbModalClose) lbModalClose.addEventListener('click', closeLbManager);
    const lbAddBtn = document.getElementById('lb-add-btn');
    if (lbAddBtn) lbAddBtn.addEventListener('click', () => openLbEdit(null));
    const lbResetBtn = document.getElementById('lb-reset-btn');
    if (lbResetBtn) lbResetBtn.addEventListener('click', resetLbDefaults);
    const lbEditClose = document.getElementById('lb-edit-close');
    if (lbEditClose) lbEditClose.addEventListener('click', closeLbEdit);
    const lbEditCancel = document.getElementById('lb-edit-cancel');
    if (lbEditCancel) lbEditCancel.addEventListener('click', closeLbEdit);
    const lbEditSave = document.getElementById('lb-edit-save');
    if (lbEditSave) lbEditSave.addEventListener('click', saveLbEdit);

    // Delegate edit/delete buttons inside manager list
    const mgrList = document.getElementById('lb-mgr-list');
    if (mgrList) {
      mgrList.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-lb-action]');
        if (!btn) return;
        const action = btn.dataset.lbAction;
        const id = btn.dataset.lbId;
        if (action === 'edit') openLbEdit(id);
        else if (action === 'delete') deleteLbEntry(id);
      });
    }

    // Auto-update equity when profit/account change (only if equity empty)
    const accEl = document.getElementById('lb-f-account');
    const profEl = document.getElementById('lb-f-profit');
    const eqEl = document.getElementById('lb-f-equity');
    function syncEqHint() {
      if (!accEl || !profEl || !eqEl) return;
      if (eqEl.value === '' || eqEl.value === null) {
        const a = Number(accEl.value) || 0;
        const p = Number(profEl.value) || 0;
        eqEl.placeholder = 'auto = ' + (a + p).toLocaleString('en-US');
      }
    }
    if (accEl) accEl.addEventListener('input', syncEqHint);
    if (profEl) profEl.addEventListener('input', syncEqHint);

    // Click-outside-to-close for lb modals
    const lbModal = document.getElementById('lb-modal');
    if (lbModal) lbModal.addEventListener('click', (e) => { if (e.target === lbModal) closeLbManager(); });
    const lbEditModal = document.getElementById('lb-edit-modal');
    if (lbEditModal) lbEditModal.addEventListener('click', (e) => { if (e.target === lbEditModal) closeLbEdit(); });
  }

  // Reproducible examples. This path never starts Firebase or a broker connection.
  function exampleJournal(){
    const strategies=[
      {id:'or',name:loc('开盘突破','Opening range','開盤突破'),description:loc('记录开盘区间、突破方向和成交量。','Track range, direction and volume at the open.','記錄開盤區間、突破方向和成交量。'),color:'#7960eb'},
      {id:'pb',name:loc('趋势回踩','Trend pullback','趨勢回踩'),description:loc('跟踪顺势回踩后的表现与止损执行。','Review trend entries and stop execution.','追蹤順勢回踩後的表現與止損執行。'),color:'#13b592'},
      {id:'rr',name:loc('区间反转','Range reversal','區間反轉'),description:loc('观察区间边缘的反转和持仓时间。','Study edge reversals and holding time.','觀察區間邊緣的反轉和持倉時間。'),color:'#f4a544'}
    ];
    const days=[], cursor=calendarDate();
    cursor.setDate(cursor.getDate()-1);
    while(days.length<66) {
      if(cursor.getDay()%6) days.unshift(new Date(cursor));
      cursor.setDate(cursor.getDate()-1);
    }
    let seed=588;
    function random(){seed=seed*16807%2147483647;return seed/2147483647}
    const rows=[];
    const products=[['NQ',20750,.25,1],['MNQ',20750,.25,3],['ES',5840,.25,1],['GC',2710,.1,1],['MES',5840,.25,3]];
    for(const d of days) {
      const n=random()>.65?3:random()>.4?2:1;
      for(let i=0;i<n;i++){
        const [symbol,base,tick,qty]=products[Math.floor(random()*5)];
        const entry=Math.round((base+(random()-.5)*base*.01)/tick)*tick;
        const mult=qty*getSpec(symbol,'futures').contractSize;
        const side=random()>.45?'LONG':'SHORT', sign=side==='LONG'?1:-1;
        const risk=Math.round((80+random()*125)/(mult*tick))*tick;
        const profit=random()>.43?(.3+random()*1.95):-(.52+random()*.48);
        const exit=entry+sign*Math.round(profit*risk/tick)*tick;
        // Spread demo rows across the three sessions on any device.
        const hour=[10,18,23][i];
        const entryDate=new Date(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate(),hour-8,Math.floor(random()*36)));
        const exitDate=new Date(+entryDate+60000*(Math.floor(random()*18)+4));
        rows.push({id:'example_'+rows.length,asset:'futures',symbol,entry:+entry.toFixed(2),exit:+exit.toFixed(2),qty,side,
          entryDate:entryDate.toISOString(),exitDate:exitDate.toISOString(),stop:random()>.1?+(entry-sign*risk).toFixed(2):null,
          fee:qty*3.86,strategy:strategies[Math.floor(random()*3)].name,mood:3,notes:''});
      }
    }
    return [rows,strategies];
  }

  // The installed Android app passes a fixed shortcut, never a user-supplied URL.
  function initAndroid() {
    const url=new URL(location.href);
    if(url.searchParams.get('app')!=='android')return;
    const view=url.searchParams.get('view');
    if(view) {
      url.searchParams.delete('view');
      history.replaceState(history.state,'',url);
    }
    if(view==='calendar'||view==='strategies')navTo(view);
    if(view==='entry')openTradeModal();

    // System Back dismisses the top sheet first. Native dialogs handle Back themselves.
    if(!window.CloseWatcher)return;
    let watcher=null,dirty=false;
    const ticket=$('trade-modal');
    ticket.addEventListener('input',()=>{dirty=true});
    ticket.addEventListener('change',()=>{dirty=true});
    ticket.addEventListener('click',e=>{
      if(e.target.closest('[data-sym-val],#f-exit-be,#seg-side button,#seg-mood button'))dirty=true;
    });
    async function backFromTicket(){
      if(!dirty&&!window._tradeImages?.length){closeTradeModal();return}
      if(await confirmDialog(loc('放弃编辑？','Discard edits?','放棄編輯？'),
        loc('尚未保存的内容将丢失。','Unsaved changes will be lost.','尚未儲存的內容將遺失。')))closeTradeModal();
    }
    const layers=[
      ['confirm-modal',()=>$('confirm-cancel').click()],
      ['sym-dd',closeSymDropdown],['trade-modal',backFromTicket],
      ['strategy-modal',closeStrategyModal],['detail-modal',()=>$('detail-close').click()],
      ['lb-edit-modal',closeLbEdit],['lb-modal',closeLbManager]
    ];
    function topLayer(){
      if(document.querySelector('dialog[open]'))return null;
      return layers.find(([id])=>$(id).classList.contains('open'))?.[1]
        ||(document.body.classList.contains('show-nav')?closeNav:null);
    }
    function syncBack(){
      if(!ticket.classList.contains('open'))dirty=false;
      if(!topLayer()){watcher?.destroy();watcher=null;return}
      if(watcher)return;
      watcher=new CloseWatcher();
      watcher.onclose=()=>{
        watcher=null;
        topLayer()?.();
        syncBack();
      };
    }
    // A hardware Escape key also signals CloseWatcher. Avoid a second dismissal.
    document.addEventListener('keydown',e=>{
      if(e.key==='Escape'&&watcher)e.stopImmediatePropagation();
    },true);
    const observer=new MutationObserver(syncBack);
    for(const [id] of layers)observer.observe($(id),{attributes:true,attributeFilter:['class']});
    observer.observe(document.body,{attributes:true,attributeFilter:['class']});
    for(const dialog of document.querySelectorAll('dialog'))
      observer.observe(dialog,{attributes:true,attributeFilter:['open']});
    syncBack();
  }


  async function initApp(user,copy=null) {
    saved=copy;
    currentUser=user;
    const av=$('user-avatar');
    $('user-initial').textContent=(user.displayName||'T').slice(0,1).toUpperCase();
    if (user.photoURL) {
      av.onload=()=>{av.hidden=false;$('user-initial').hidden=true};
      av.src=user.photoURL;
    }
    let theme='light';
    try { theme=localStorage.getItem(THEME_KEY)||'light' }catch{}
    if(saved){
      live=false;
      gate=new Promise(done=>openGate=done);
      ({trades,strategies,revision,strategyRevision}=saved);
      dayNotes=cleanNotes(saved.days);
      saved.held=trades.slice();
    }else if(demo)[trades,strategies]=exampleJournal();
    else [trades,strategies,dayNotes]=await Promise.all([loadTrades(),loadStrategies(),loadDays().catch(()=>({}))]);
    leaderboard=demo?LB_DEFAULT.map(x=>({...x})):loadLeaderboard();
    wireEvents();
    wireOverview();
    if(demo) {
      $('demo-note').hidden=false;
      if(staging)$('demo-note').querySelector('a').hidden=true;
      $('btn-sync').onclick=()=>showToast(loc('演示账户不连接交易平台','Broker sync is off in the demo','演示帳戶不連接交易平台'));
      $('learn-btn-settings')?.setAttribute('hidden','');
      window.signOutUser=()=>location.assign('?');
    }else if(saved)$('btn-sync').onclick=()=>showToast(loc('正在连接云端，请稍等一两秒再点','Connecting. Try again in a moment','正在連接雲端，請稍等一兩秒再點'));
    else {setupFeed();remember()}
    updateStrategyDropdown();
    refreshLabels();
    $('app').hidden=false;
    const intro=$('login-screen');
    if(!demo) {
      intro.style.transition='opacity .22s ease';
      intro.style.opacity=0;
      intro.inert=true;
      setTimeout(()=>{intro.hidden=true},220);
    } else intro.hidden=true;
    applyLang(false); // applyTheme draws the page once, below
    if(demo&&new URLSearchParams(location.search).get('theme')==='dark')theme='dark';
    applyTheme(theme);
    if (trades.length)calDate=firstOf(keyOf([...trades].sort(sortByTime).pop()));
    initAndroid();
    if(demo&&location.hash==='#strategies'){
      for(const row of trades.slice(-6))row.strategy='';
      navTo('strategies');
    }
    if(demo&&location.hash==='#sessions'){navTo('analytics');$('session-grid').parentElement.scrollIntoView({block:'start'})}
    if(demo&&location.hash==='#entry'){
      openTradeModal();
      selectSymFromDropdown('MNQ');
    }
    if(demo&&location.hash==='#symbols'){
      openTradeModal();
      openSymDropdown();
    }
  }
  // The copy saved on this device is on screen. Confirm it with the cloud, then allow saving and syncing.
  let saved=null;
  async function goLive(user,wait=3000){
    currentUser=user;
    try{
      const [book,plans,notes]=await Promise.all([getTradeRef().get({source:'server'}),getStrategyRef().get({source:'server'}),loadDays().catch(()=>null)]);
      const seen=book.data()?.updatedAt??null,plansSeen=plans.data()?.updatedAt??null;
      if(saved?.shots)TBVault.adopt(storage(),saved.held,saved.shots);
      const edited=generation>0,newBook=seen!==revision,newPlans=plansSeen!==strategyRevision;
      const base=edited&&(newBook||newPlans)&&await TBLocal.read().catch(()=>null)||{trades:[],strategies:[]};
      const latest=newBook?await TBVault.read(storage(),book.data()||{}):null;
      const latestPlans=newPlans?plans.data()?.strategies??[]:null;
      if(latestPlans&&!Array.isArray(latestPlans))throw Error('策略读取失败');
      if(latest)trades=edited?TBLocal.merge(base.trades,trades,latest):latest;
      if(latestPlans)strategies=edited?TBLocal.merge(base.strategies,strategies,latestPlans):latestPlans;
      revision=seen;strategyRevision=plansSeen;
      const noted=notes&&takeNotes(notes);
      if(latest||latestPlans||noted){if(latest||latestPlans)generation++;updateStrategyDropdown();render()}
      offline=false;live=true;openGate();
      saved=null;
      refreshLabels();
      setupFeed();
      statusChange();
      remember();
    }catch(e){
      console.warn('Cloud not reached yet',e);
      offline=true;statusChange();
      await new Promise(done=>{setTimeout(done,wait);window.addEventListener('online',done,{once:true})});
      return goLive(user,Math.min(wait*2,60000));
    }
  }

  // ===== Econ Calendar (Finnhub) =====
  const FINNHUB_KEY_STORAGE = 'tb_finnhub_key';
  function getFinnhubKey() {
    try { return localStorage.getItem(FINNHUB_KEY_STORAGE) || ''; } catch(e) { return ''; }
  }
  function setFinnhubKey(k) {
    try { localStorage.setItem(FINNHUB_KEY_STORAGE, k || ''); } catch(e) {}
  }
  async function loadEconCalendar() {
    const list = document.getElementById('econ-list');
    if (!list) return;
    const key = demo?'':getFinnhubKey();
    if(demo){list.textContent=loc('登录后可连接 Finnhub 查看财经事件。','Sign in to connect Finnhub.','登入後可連接 Finnhub。');return}
    if (!key) {
      list.innerHTML = `<div class="econ-hint">
        Add your free <a id="econ-setup-key">Finnhub API key</a> to see today's high-impact news.
      </div>`;
      const link = document.getElementById('econ-setup-key');
      if (link) link.addEventListener('click', promptFinnhubKey);
      return;
    }
    list.innerHTML = '<div class="econ-empty">Loading…</div>';
    try {
      // Get today's date range
      const today = new Date();
      const from = today.toISOString().slice(0,10);
      const to = new Date(today.getTime() + 7*86400000).toISOString().slice(0,10);
      const url = `https://finnhub.io/api/v1/calendar/economic?from=${from}&to=${to}&token=${encodeURIComponent(key)}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      const events = (data.economicCalendar || []).filter(e => (e.impact || '').toLowerCase() === 'high');
      if (events.length === 0) {
        list.innerHTML = '<div class="econ-empty">No high-impact events this week.</div>';
        return;
      }
      // Sort by time
      events.sort((a,b) => new Date(a.time) - new Date(b.time));
      const now = Date.now();
      list.innerHTML = events.slice(0, 30).map(e => {
        const t = new Date(e.time);
        const timeStr = t.toLocaleString('en-US', { weekday:'short', hour:'2-digit', minute:'2-digit', hour12:false });
        const isLive = Math.abs(t.getTime() - now) < 30*60000;
        const country = e.country || '';
        const est = e.estimate !== undefined && e.estimate !== null && e.estimate !== '' ? `Est: ${e.estimate}` : '';
        const prev = e.prev !== undefined && e.prev !== null && e.prev !== '' ? `Prev: ${e.prev}` : '';
        const meta = [country, est, prev].filter(Boolean).join(' · ');
        return `<div class="econ-item ${isLive ? 'live' : ''}" title="${escapeHtml(e.event || '')}">
          <span class="econ-time">${timeStr}</span>
          <span class="econ-title">${escapeHtml(e.event || '')}</span>
          ${meta ? `<span class="econ-meta">${escapeHtml(meta)}</span>` : ''}
        </div>`;
      }).join('');
    } catch (err) {
      console.error('Finnhub load failed:', err);
      list.innerHTML = `<div class="econ-hint">
        Couldn't load calendar. <a id="econ-setup-key">Check your API key</a>.
      </div>`;
      const link = document.getElementById('econ-setup-key');
      if (link) link.addEventListener('click', promptFinnhubKey);
    }
  }
  function promptFinnhubKey() {
    if(demo)return;
    const current = getFinnhubKey();
    const k = prompt('Enter your free Finnhub API key (finnhub.io/register):', current);
    if (k === null) return;
    setFinnhubKey(k.trim());
    loadEconCalendar();
  }

  // Keep the sign-in action available even when a provider script fails to load.
  const loginButton=$('ls-google-btn'), loginText=$('ls-btn-text');
  const issue=$('ls-error');
  function loginMessage(text) {
    document.documentElement.classList.remove('returning');
    issue.textContent=text;
    issue.hidden=!text;
    issue.style.display=text?'block':'none';
    loginButton.disabled=false;
    loginText.textContent=loc('用 Google 账号登录','Continue with Google','用 Google 帳號登入');
  }
  function failed() {
    loginMessage(loc('暂时无法连接登录服务，请检查网络后重试。','Unable to connect. Check your connection and try again, or explore the demo.','暫時無法連接登入服務，請重試或先體驗演示帳戶。'));
  }
  function loadSDK() {
    return new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src=$('sdk').href;
      script.onload=resolve;
      script.onerror=reject;
      document.head.append(script);
    });
  }
  async function connect() {
    await loadSDK();
      var config = {
    apiKey: "AIzaSyC_1hZJTUXpG_TarigKDCKyXkLIE3TCLNQ",
    authDomain: "jp-journal-c7ab9.firebaseapp.com",
    projectId: "jp-journal-c7ab9",
    storageBucket: "jp-journal-c7ab9.firebasestorage.app",
    messagingSenderId: "834821188740",
    appId: "1:834821188740:web:1647f58f1ef51895d0e6d1"
  };

    firebase.initializeApp(config);
    const auth=firebase.auth();
    window._db=firebase.firestore();
    window.signOutUser=async()=>{inbox?.stop();stopFollow?.();stopNotes?.();brokerLink?.pause();if(location.origin==='https://tradebook-journal-d5n.pages.dev')try{await fetch('/api/broker',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'exit'}),signal:AbortSignal.timeout(3000)})}catch{}
      await forget();
      return auth.signOut().then(()=>location.reload()).catch(()=>showToast(loc('退出失败，请重试','Unable to sign out'),'error'));};
    loginButton.onclick=()=>{
      loginButton.disabled=true;
      issue.hidden=true;
      issue.style.display='none';
      loginText.textContent=loc('正在连接…','Connecting…','正在連接…');
      auth.signInWithPopup(new firebase.auth.GoogleAuthProvider()).catch(e=>{
        if(e.code==='auth/popup-closed-by-user')loginMessage(loc('已取消登录','Sign-in cancelled','已取消登入'));
        else if(e.code==='auth/popup-blocked')loginMessage(loc('请允许浏览器弹出登录窗口','Allow sign-in popups in your browser','請允許瀏覽器彈出登入視窗'));
        else loginMessage(loc('登录失败，请重试','Sign-in failed','登入失敗')+' ('+e.code+')');
      });
    };
    auth.onAuthStateChanged(async user=>{
      if(currentUser){
        if(user?.uid!==currentUser.uid){await forget();location.reload()}
        else if(!live&&currentUser!==user)goLive(user);
        return;
      }
      if(!user){document.documentElement.classList.remove('returning');return}
      loginButton.disabled=true;
      document.documentElement.classList.add('returning');
      try { await initApp(user) }
      catch(e) {
        console.error(e);
        loginMessage(loc('交易记录未能完整加载。点击重试。','Unable to load journal. Click to retry.','交易記錄未能完整載入。點選重試。'));
        loginButton.onclick=()=>location.reload();
      }
    },failed);
  }
  const localStorageSays=key=>{try{return localStorage.getItem(key)}catch{return null}};
  refreshLabels();
  // Keep the site itself on this device and say when a newer version is ready.
  if('serviceWorker' in navigator&&window.isSecureContext)window.addEventListener('load',()=>whenIdle(async()=>{
    try{
      const known=!!navigator.serviceWorker.controller;
      navigator.serviceWorker.addEventListener('message',e=>{if(e.data==='tradebook-update')$('update-note').hidden=false});
      await navigator.serviceWorker.register('sw.js',{updateViaCache:'none'});
      const ask=()=>navigator.serviceWorker.controller?.postMessage('check');
      if(known)setTimeout(ask,1500);
      document.addEventListener('visibilitychange',()=>{if(!document.hidden)ask()});
    }catch{}
  }));
  $('update-note').onclick=()=>location.reload();
  if(demo)initApp({displayName:'Demo',uid:'demo'});
  else {
    loginButton.onclick=()=>{
      loginText.textContent=loc('正在连接…','Connecting…','正在連接…');
      setTimeout(()=>{if(!window._db)failed();else if(!currentUser)loginMessage(loc('请再次点击登录','Click to sign in','請再次點選登入'))},4500);
    };
    window.signOutUser=async()=>{await forget();location.reload()};
    (async()=>{
      const saved=localStorageSays('tradebook_device')==='in'?await TBLocal.read().catch(()=>null):null;
      if(saved)await initApp(saved.user,saved).catch(async e=>{console.error(e);await forget();location.reload()});
      const start=(wait=4000)=>connect().catch(()=>{
        if(!saved){failed();loginButton.onclick=()=>location.reload();return}
        offline=true;statusChange();
        setTimeout(()=>start(Math.min(wait*2,60000)),wait);
      });
      // Let the saved journal reach the screen before the sign-in library is compiled.
      if(saved)await new Promise(done=>requestAnimationFrame(()=>setTimeout(done,60)));
      start();
    })();
  }
})();
