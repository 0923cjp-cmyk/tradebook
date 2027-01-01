// Invented trading with a known answer. Every position is planned first and cut into fills afterwards,
// so the expected trades do not come from the code that is being tested.
const product={MNQ:[.25,2],NQ:[.25,20],SIL:[.005,1000]};
function random(seed){return()=>{seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
const chicago=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'});
const tradeDay=ms=>chicago.format(new Date(ms+7*36e5));
function market(seed,{days=12,end=Date.parse('2026-12-31T00:00:00Z'),accounts=['LTE-1','LTE-2'],contracts=['MNQH7','NQH7'],night=.15}={}){
 const r=random(seed),pick=a=>a[Math.floor(r()*a.length)],int=(a,b)=>a+Math.floor(r()*(b-a+1)),fills=[],trades=[];let id=0;
 for(const account of accounts)for(const contract of contracts){
  const root=contract.slice(0,-2),[tick,point]=product[root],price=()=>+((root==='SIL'?6000+int(-400,400):84000+int(-900,900))*tick).toFixed(6);
  let open=null,last=0;
  for(let n=days;n>0;n--){
   const start=end-n*864e5+14*36e5;if([0,6].includes(new Date(start).getUTCDay()))continue;
   let at=Math.max(start+int(0,3e6),last+1000);
   const step=()=>at+=pick([0,40,900,7e3,65e3]);
   const fill=(sign,qty,p)=>{const f={id:'E'+(++id),time:at,sign,qty,price:p,fee:+(qty*.62).toFixed(2),contract,account};fills.push(f);last=at;return f};
   const grow=(t,sign,qty)=>{const p=price(),f=fill(sign,qty,p);t.in+=p*qty;t.qty+=qty;t.net+=qty;t.fee+=f.fee};
   const shrink=(t,qty,more=0)=>{const p=price(),f=fill(-t.side,qty+more,p);t.out+=p*qty;t.net-=qty;t.fee+=f.fee*qty/(qty+more);if(!t.net)close(t,f);return [p,f,more]};
   const begin=side=>({account,contract,side,qty:0,net:0,in:0,out:0,fee:0,from:at});
   const close=(t,f)=>{trades.push({account,contract,side:t.side>0?'LONG':'SHORT',qty:t.qty,entry:t.in/t.qty,exit:t.out/t.qty,fee:t.fee,entryDate:new Date(t.from).toISOString(),exitDate:new Date(f.time).toISOString(),point})};
   const count=int(0,4);
   for(let k=0;k<count||open;k++){
    let t=open||begin(pick([1,-1]));
    if(!open){grow(t,t.side,int(1,3));for(let i=int(0,2);i--;){step();grow(t,t.side,int(1,2))}}
    open=null;
    const over=k>=count-1&&r()<night&&n>2;
    while(t.net&&!over){
     step();
     if(r()<.15)grow(t,t.side,1);
     const q=int(1,t.net);
     // now and then one order closes the position and opens the opposite one
     if(q===t.net&&r()<.15&&k<count-1){const more=int(1,2),[p,f]=shrink(t,q,more);t=begin(-t.side);t.in=p*more;t.qty=t.net=more;t.fee=f.fee*more/(q+more);continue}
     shrink(t,q);
    }
    if(over){open=t;break}
    at+=int(2e3,24e5);
   }
  }
  if(open){at:{const t=open,p=price(),f={id:'E'+(++id),time:last+5e3,sign:-t.side,qty:t.net,price:p,fee:+(t.net*.62).toFixed(2),contract,account};fills.push(f);t.out+=p*t.net;trades.push({account,contract,side:t.side>0?'LONG':'SHORT',qty:t.qty,entry:t.in/t.qty,exit:t.out/t.qty,fee:t.fee+f.fee,entryDate:new Date(t.from).toISOString(),exitDate:new Date(f.time).toISOString(),point})}}
 }
 fills.sort((a,b)=>a.time-b.time||+a.id.slice(1)-+b.id.slice(1));
 return {fills,trades};
}
// What ATAS counts as closed each day: first in, first out, lot by lot, whatever the trader calls a trade.
function closings(fills){
 const books=new Map(),out=new Map();
 for(const f of fills){
  const k=f.account+f.contract,day=k+tradeDay(f.time);if(!books.has(k))books.set(k,[]);const book=books.get(k);let left=f.qty;
  while(left&&book.length&&book[0].sign!==f.sign){
   const o=book[0],q=Math.min(o.left,left),c=out.get(day)||[0,0,0];out.set(day,[c[0]+q,c[1]+(f.price-o.price)*q*o.sign,c[2]+1]);left-=q;o.left-=q;if(!o.left)book.shift();
  }
  if(left)book.push({...f,left});
 }
 return (account,contract,day)=>out.get(account+contract+day)||[0,0,0];
}
// One line per trade, rounded the same way on both sides, so two lists can be compared as text.
const line=t=>[t.account,t.contract,t.side,t.qty,(+t.entry).toFixed(5),(+t.exit).toFixed(5),(+t.fee).toFixed(4),t.entryDate,t.exitDate].join(' ');
const ledger=list=>list.map(line).sort();
module.exports={market,closings,tradeDay,ledger,random,product};
