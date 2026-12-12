from playwright.sync_api import sync_playwright
from pathlib import Path
import sys
sys.path.insert(0,"sync")
import bridge as b
from test_bridge import fill
import time,json
rows,_=b.journal('Rithmic','a',[fill(1,'B',1,20000),fill(2,'S',1,20001)],.5)
data=dict(rows=rows+rows,source='Rithmic',pending=0)
server=b.HTTPServer(('127.0.0.1',18746),b.Handler)
b.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=__import__("os").getenv("CHROMIUM_PATH"))
    page=browser.new_page()
    page.context.grant_permissions(["local-network-access"],origin=b.ORIGIN)
    page.set_default_timeout(4000)
    page.on('pageerror',lambda e:print('ERR',e))
    page.add_init_script("""window.Chart=class {static defaults={font:{}}; destroy(){}};
    window.store={trades:[]};window.writes=0;
    const db={doc:()=>db,collection:()=>db,get:async()=>({exists:true,data:()=>store}),
      runTransaction:async fn=>fn({get:db.get,set:(r,v)=>{store=v;writes++}})};
    window.firebase={initializeApp(){},auth:()=>({currentUser:{uid:'a'},onAuthStateChanged(){}}),firestore:()=>db};""")
    def route(r):
        # Serve the checkout offline. Only loopback HTTP goes to the real bridge.
        if r.request.url.endswith('/tradebook/'):
            r.fulfill(content_type='text/html',body=Path('index.html').read_text())
        else:r.abort()
    page.route('https://**',route)
    page.goto(b.ORIGIN+'/tradebook/')
    page.evaluate("window._initApp({uid:'a'})")
    page.evaluate("document.getElementById('login-screen').style.display='none'")
    def sync():
        page.click("#settings-gear-btn")
        page.click("#btn-sync")
        b.state=time.monotonic(),json.dumps(data).encode()
        page.fill('#sync-key',b.KEY)
        page.click('#sync-start')
        page.wait_for_function("!document.querySelector('#sync-info').textContent.includes('连接中')")
        print(page.inner_text('#sync-info'))
        page.evaluate("document.querySelector('#sync-box').close()")
    sync()
    sync()
    assert page.evaluate('writes===1&&store.trades.length===1')
    page.evaluate('store.updatedAt++')
    data['rows'].append(dict(rows[0],id='sync-'+'f'*64))
    sync()
    assert page.evaluate('writes===1')
