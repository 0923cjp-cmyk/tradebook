/* Read-only execution panel; separate from manually saved trades. */
(function () {
  'use strict';
  let unsubscribe = [];
  let dialog;
  function close() {
    unsubscribe.splice(0).forEach(fn => fn());
    if (dialog) { dialog.remove(); dialog = null; }
  }
  function el(tag, text, style) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (style) node.style.cssText = style;
    return node;
  }
  function open(uid) {
    close();
    const user = firebase.auth().currentUser;
    if (!user || user.uid !== uid) return;
    dialog = el('dialog', undefined, 'color:var(--text-0);background:var(--bg-1);border:1px solid var(--border);border-radius:14px;width:min(92vw,880px);max-height:85vh;padding:20px;overflow:auto;');
    const head = el('div', undefined, 'display:flex;justify-content:space-between;align-items:center;gap:12px');
    head.append(el('h2','Rithmic · 成交同步'));
    const button = el('button','关闭'); button.className='btn ghost'; button.onclick=close; head.append(button);
    const status = el('p','正在读取同步状态…');
    const count = el('p','正在读取成交…');
    const note = el('p','这里只显示已同步的原始成交（含分批成交）。平仓配对及盈亏统计尚未启用；不会改写手动日志。');
    const wrap = el('div',undefined,'overflow-x:auto');
    const table=el('table',undefined,'width:100%;border-collapse:collapse;white-space:nowrap');
    const header=el('tr');
    ['时间','账户','合约','方向','数量','成交价'].forEach(v=>header.append(el('th',v,'text-align:left;padding:8px')));
    const thead=el('thead');thead.append(header);table.append(thead);
    const tbody=el('tbody');table.append(tbody);wrap.append(table);
    dialog.append(head,status,note,count,wrap);document.body.append(dialog);
    dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
    dialog.showModal();
    const root=window._db.collection('users').doc(uid);
    unsubscribe.push(root.collection('rithmicSync').doc('status').onSnapshot(s=>{
      if(!s.exists){status.textContent='未连接或尚未完成首次同步';return;}
      const d=s.data(); const t=d.lastSuccess;
      status.textContent=t && typeof t.toDate==='function' ? '最近成功同步：'+t.toDate().toLocaleString() : '尚未完成同步';
    },()=>{status.textContent='无法读取同步状态，请检查权限或网络';}));
    unsubscribe.push(root.collection('rithmicFills').orderBy('timestamp','desc').limit(100).onSnapshot(s=>{
      tbody.replaceChildren();
      count.textContent=s.empty?'暂无同步成交':'最近 '+s.size+' 条成交（最多 100 条）';
      s.forEach(doc=>{
        const d=doc.data(); const tr=el('tr');
        const time=d.timestamp && typeof d.timestamp.toDate==='function'?d.timestamp.toDate().toLocaleString():'—';
        [time,d.account,d.symbol,d.side,d.qty,d.price].forEach(v=>tr.append(el('td',String(v??'—'),'padding:8px;border-top:1px solid var(--border)')));
        tbody.append(tr);
      });
    },()=>{count.textContent='无法读取成交，请检查权限或网络';}));
  }
  window.TradeBookRithmic={open,close};
  window.addEventListener('pagehide',close);
})();
