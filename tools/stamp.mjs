// Writes each file's content hash into the links that load it: app.js → app.js?v=1a2b3c4d.
// Run after changing any script, style, font or logo:  node tools/stamp.mjs
// With --check it changes nothing and fails if a stamp is out of date.
import {readFileSync,writeFileSync,existsSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url)),check=process.argv.includes('--check');
const text=new Map(),read=f=>text.get(f)??(text.set(f,readFileSync(root+f,'utf8')),text.get(f));
const hash=f=>createHash('sha256').update(text.has(f)?text.get(f):readFileSync(root+f)).digest('hex').slice(0,8);
const stale=[];
function stamp(file){
  const before=read(file),after=before.replace(/(["'(])((?:vendor\/|marks\/)?[\w.-]+\.(?:js|css|woff2|webp))(?:\?v=\w+)?(["')])/g,(all,a,path,b)=>
    path!==file&&path!=='sw.js'&&existsSync(root+path)?`${a}${path}?v=${hash(path)}${b}`:all);
  if(after===before)return;
  stale.push(file);text.set(file,after);
  if(!check)writeFileSync(root+file,after);
}
// Logos share one stamp, kept inside marks.js.
const logos=createHash('sha256').update(readdirSync(root+'marks').sort().map(f=>readFileSync(root+'marks/'+f)).join('')).digest('hex').slice(0,8);
const marks=read('marks.js').replace(/\.svg(?:\?v=\w+)?"/,`.svg?v=${logos}"`);
if(marks!==read('marks.js')){stale.push('marks.js');text.set('marks.js',marks);if(!check)writeFileSync(root+'marks.js',marks)}
stamp('skin.css');
stamp('firms.css');
stamp('index.html');
if(check&&stale.length){console.error('Out of date: '+stale.join(', ')+'. Run node tools/stamp.mjs');process.exit(1)}
console.log(check?'stamps are current':'stamped '+(stale.join(', ')||'nothing new'));
