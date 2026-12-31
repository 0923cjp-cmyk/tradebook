// Runs in the sign-in window. It tells the journal tab how the sign-in ended, then closes. No code or token passes here.
const result=new URLSearchParams(location.search).get('result');
history.replaceState(null,'',location.pathname);
new BroadcastChannel('tradebook-tradovate').postMessage({result});
if(result!=='approved')document.getElementById('t').textContent='登录没有完成，可以关闭此窗口后重试。';
setTimeout(()=>{window.close();if(result==='approved')document.getElementById('t').textContent='登录完成，可以关闭此窗口。'},500);
