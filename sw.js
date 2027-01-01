/* Opens the app from this device and refreshes it in the background.
   Only the site's own files are kept here. Trades never pass through this worker. */
const CACHE='tradebook-shell-1',ROOT=new URL('./',self.location).href;
const FILE=/\.(?:js|css|woff2|svg|png|webp)$/,SKIP=/^(?:api|connect|beta|ninjatrader|sync|android)\//;
const pathOf=href=>href.slice(ROOT.length).split(/[?#]/)[0];
const partsOf=html=>[...new Set([...html.matchAll(/(?:src|href)="((?!https?:|data:|#)[^"]+\.(?:js|css)(?:\?[^"]*)?)"/g)].map(m=>new URL(m[1],ROOT).href))];

async function keep(cache,url,res){
  await cache.put(url,res);
  const path=pathOf(url);
  for(const old of await cache.keys())if(old.url!==url&&pathOf(old.url)===path)await cache.delete(old);
}
// A new page is stored only once every file it needs is here, so versions never mix.
async function refresh(){
  const cache=await caches.open(CACHE),res=await fetch(ROOT,{cache:'no-cache'});
  if(!res.ok||!/text\/html/.test(res.headers.get('content-type')))throw Error('page '+res.status);
  const html=await res.clone().text(),old=await cache.match(ROOT),was=old&&await old.text();
  if(was===html)return false;
  const fresh=await Promise.all(partsOf(html).map(async url=>{
    if(await cache.match(url))return null;
    const file=await fetch(url,{cache:'no-cache'});
    if(!file.ok)throw Error(url);
    return [url,file];
  }));
  await cache.put(ROOT,res);
  for(const item of fresh)if(item)await keep(cache,...item);
  return !!was;
}
async function file(req){
  const cache=await caches.open(CACHE),hit=await cache.match(req.url);
  if(hit)return hit;
  const res=await fetch(req);
  if(res.ok&&res.type==='basic')await keep(cache,req.url,res.clone());
  return res;
}
async function tell(){
  for(const page of await self.clients.matchAll({type:'window'}))page.postMessage('tradebook-update');
}
let checked=0;
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(refresh())});
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const name of await caches.keys())if(name.startsWith('tradebook-shell-')&&name!==CACHE)await caches.delete(name);
  await self.clients.claim();
})()));
self.addEventListener('fetch',e=>{
  const req=e.request;
  if(req.method!=='GET'||!req.url.startsWith(ROOT)||req.headers.has('range'))return;
  const path=pathOf(req.url);
  if(req.mode==='navigate'){
    if(path&&path!=='index.html')return;
    e.respondWith(caches.match(ROOT).then(hit=>hit||fetch(req)));
    return;
  }
  if(FILE.test(path)&&!SKIP.test(path)&&path!=='sw.js')e.respondWith(file(req));
});
// The page asks once it is idle, so checking never competes with opening.
self.addEventListener('message',e=>{
  if(e.data!=='check'||Date.now()-checked<20000)return;
  checked=Date.now();
  e.waitUntil(refresh().then(changed=>changed&&tell()).catch(()=>{}));
});
