"""Serve the journal and a private broker portal behind one HTTPS origin."""
import asyncio
import base64
import logging
import math
import os
import re
import secrets
import time
from datetime import datetime, timezone, timedelta
from pathlib import Path
from urllib.parse import urlsplit, urlencode

import aiohttp
import firebase_admin
from aiohttp import web
from firebase_admin import auth
from hosted import engine
from sync import bridge


def need(ok):
    if not ok:
        raise web.HTTPBadRequest()


def response(body):
    return web.json_response(body,headers={"Cache-Control":"no-store"})


async def exchange(code,env):
    form = dict(grant_type="authorization_code",code=code,client_id=os.environ["TV_CLIENT_ID"],
                client_secret=os.environ["TV_CLIENT_SECRET"],redirect_uri=os.environ["TV_REDIRECT_URI"])
    async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=15)) as http:
        async with http.post(os.environ["TV_TOKEN_URL"],data=form,allow_redirects=False) as res:
            need(res.status==200)
            data = await res.json()
    token=data["access_token"]
    names = {str(a["id"]):a.get("name") or str(a["id"])
             for a in await asyncio.to_thread(bridge.tv_request,env,"account/list",token)}
    need(names)
    return {"env":env,"token":token,"renew":time.time()+max(15,min(1800,int(data.get("expires_in",3600))-180))}, names


async def clear(s):
    if s.get("client"):
        await s.pop("client").disconnect()
    s.clear()


def build(vault, origin, callback):
    sessions, limits = {}, {}
    workers = engine.Workers(vault)
    root = Path(__file__).resolve().parent
    index = (root.parent/"index.html").read_text(encoding="utf8")
    # Reuse the journal, omitting the local bridge UI in this deployment.
    index = index[:index.index('  function stopFeed(')] + '''
  function setupFeed() {
    $('btn-sync').textContent='连接交易账户';
    const broker = new URLSearchParams(location.search).get('platform');
    const fromBeta = ['Tradovate','Rithmic'].includes(broker);
    $('btn-sync').onclick=async()=>{
      try {
        const token=await firebase.auth().currentUser.getIdToken();
        const r=await fetch('/broker/session',{method:'POST',headers:{Authorization:'Bearer '+token}});
        if(!r.ok||!(await r.json()).ok)throw Error();
        location.assign(fromBeta ? '/broker?platform='+broker : '/broker');
      } catch {showToast('连接服务暂不可用，请重新登录','error')}
    };
    if(fromBeta) {
      history.replaceState(null,'','/');
      $('btn-sync').click();
    }
  }
''' + index[index.index('  // Strategies Persistence'):]
    index=index[:index.index('<dialog id="sync-box"')]+'</body></html>'

    @web.middleware
    async def protect(req,handler):
        if req.host!=urlsplit(origin).netloc or (req.method=="POST" and req.headers.get("Origin")!=origin):
            raise web.HTTPForbidden()
        try:
            result=await handler(req)
        except web.HTTPException:
            raise
        except Exception:
            return response({"error":"连接未完成，请检查平台授权和登录信息。"})
        result.headers.update({"Cache-Control":"no-store","Referrer-Policy":"no-referrer",
             "X-Frame-Options":"DENY","X-Content-Type-Options":"nosniff"})
        return result

    def session(req):
        sid=req.cookies.get("__Host-tb","")
        s=sessions.get(sid)
        if not s or s["until"]<=time.time():
            raise web.HTTPUnauthorized()
        return s

    async def login(req):
        header=req.headers.get("Authorization","")
        need(header.startswith("Bearer "))
        claims=await asyncio.to_thread(auth.verify_id_token,header[7:],check_revoked=True)
        uid=claims["uid"]
        need(claims.get("email_verified") and uid and "/" not in uid)
        existing=sessions.pop(req.cookies.get("__Host-tb",""),None)
        if existing:
            await clear(existing)
        sid=secrets.token_urlsafe(32)
        sessions[sid]={"uid":uid,"until":time.time()+900,"lock":asyncio.Lock()}
        r=response({"ok":True})
        r.set_cookie("__Host-tb",sid,secure=True,httponly=True,samesite="Lax",max_age=900,path="/")
        return r

    async def portal(req):
        session(req)
        return web.Response(text=(root/"portal.html").read_text(encoding="utf8"),content_type="text/html",
            headers={"Content-Security-Policy":"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"})

    async def authorize(req):
        s=session(req)
        async with s["lock"]:
            expected=s.pop("state",None)
            need(expected and secrets.compare_digest(expected,req.query.get("state","")))
            try:
                s["auth"],s["accounts"]=await exchange(req.query["code"],s["env"])
                s["source"]="Tradovate "+s["env"]
            except Exception:
                s["failed"]=True
        raise web.HTTPSeeOther("/broker", headers={"Referrer-Policy":"no-referrer","Cache-Control":"no-store"})

    async def api(req):
        s=session(req)
        async with s["lock"]:
            uid=s["uid"]
            op=req.match_info["op"]
            body=await req.json()
            if op=="list":
                rows=[]
                for owner,lid in vault.ids():
                    if owner==uid:
                        link=vault.get(uid,lid)
                        rows.append(dict(id=lid,source=link["source"],account=link["account"],
                            status=link["status"],checked=link["checked"],count=len(link["posted"])))
                return response(dict(links=rows,accounts=s.get("accounts",{}),failed=s.pop("failed",False),
                                     systems=os.getenv("RITHMIC_SYSTEMS","").split("|"),
                                     tv=bool(os.getenv("TV_CLIENT_ID") and os.getenv("TV_CLIENT_SECRET"))))
            if op=="disconnect":
                lid=body["id"]
                vault.get(uid,lid)
                await workers.stop(uid,lid)
                vault.remove(uid,lid)
                return response({"ok":True})
            if op in ("tradovate","rithmic"):
                attempts=[t for t in limits.get(uid,[]) if time.time()-t<300]
                need(len(attempts)<5 and body.get("consent") is True)
                limits[uid]=attempts+[time.time()]
                if s.get("client"):
                    await s.pop("client").disconnect()
                for key in ("accounts","auth","state","source"):
                    s.pop(key,None)
                if op=="tradovate":
                    need(body["env"] in ("demo","live"))
                    s.update(env=body["env"],state=secrets.token_urlsafe(32))
                    args=urlencode(dict(response_type="code",client_id=os.environ["TV_CLIENT_ID"],
                                  redirect_uri=os.environ["TV_REDIRECT_URI"],state=s["state"]))
                    return response({"redirect":"https://trader.tradovate.com/oauth?"+args})
                need(body["system"] and body["system"] in os.environ["RITHMIC_SYSTEMS"].split("|"))
                credentials={k:body[k] for k in ("user","password","system")}
                client=await engine.r_login(credentials)
                names={a.account_id:a.account_id for a in client.accounts if a.account_id}
                if not names:
                    await client.disconnect()
                    raise ValueError()
                s.update(auth=credentials,source="Rithmic",client=client,accounts=names)
                return response({"ok":True})
            if op=="link":
                account=body["account"]
                need(account in s["accounts"] and body["flat"] is True)
                fee=float(body["fee"])
                now=datetime.now(timezone.utc)
                start=datetime.fromisoformat(body["start"])
                need(math.isfinite(fee) and fee>=0 and now-timedelta(hours=24)<=start<=now)
                for owner,i in vault.ids():
                    if owner==uid:
                        previous=vault.get(uid,i)
                        need((previous["source"],previous["account"])!=(s["source"],account))
                lid=secrets.token_hex(16)
                link=dict(auth=s["auth"],source=s["source"],account=account,start=start.isoformat(),
                    fee=fee,checked=start.timestamp(),status="starting",posted=[],fills={},consentAt=now.timestamp())
                vault.put(uid,lid,link)
                workers.start(uid,lid,s.pop("client",None))
                del s["accounts"],s["auth"]
                return response({"ok":True})
            if op=="exit":
                sessions.pop(req.cookies["__Host-tb"],None)
                await clear(s)
                return response({"ok":True})
            raise web.HTTPNotFound()

    async def cleanup():
        while True:
            await asyncio.sleep(30)
            for sid,s in list(sessions.items()):
                if s["until"]<=time.time() and not s["lock"].locked():
                    sessions.pop(sid,None)
                    await clear(s)

    async def lifecycle(app):
        for uid,lid in vault.ids():
            if vault.get(uid,lid)["status"]!="paused":
                workers.start(uid,lid)
        timer=asyncio.create_task(cleanup())
        yield
        timer.cancel()
        await asyncio.gather(timer,return_exceptions=True)
        for uid,lid in list(workers.tasks):
            await workers.stop(uid,lid)
        for s in sessions.values():
            await clear(s)

    async def home(req):
        return web.Response(text=index,content_type="text/html")

    app=web.Application(middlewares=[protect],client_max_size=16384)
    app.cleanup_ctx.append(lifecycle)
    app.router.add_get("/",home)
    app.router.add_get("/broker",portal)
    app.router.add_get(callback,authorize)
    app.router.add_post("/broker/session",login)
    app.router.add_post("/broker/{op}",api)
    return app


if __name__=="__main__":
    logging.disable(logging.CRITICAL)
    os.umask(0o077)
    origin=os.environ["PUBLIC_ORIGIN"].rstrip("/")
    redirect=urlsplit(os.environ["TV_REDIRECT_URI"])
    need(origin.startswith("https://") and origin=="https://"+redirect.netloc and
         redirect.scheme=="https" and redirect.path.startswith("/") and not redirect.query and not redirect.fragment)
    need(os.environ["TV_TOKEN_URL"] in {f"https://{e}.tradovateapi.com/{v}auth/oauthtoken"
                                       for e in ("live","demo") for v in ("","v1/")})
    need(re.fullmatch(r"[a-z0-9.-]+\.rithmic\.com:[0-9]{1,5}",os.environ["RITHMIC_GATEWAY"]))
    homepage=(Path(__file__).resolve().parent.parent/"index.html").read_text(encoding="utf8")
    need('projectId: "'+os.environ["FIREBASE_PROJECT_ID"]+'"' in homepage)
    need(len(base64.b64decode(os.environ["VAULT_KEY"],validate=True))==32)
    firebase_admin.initialize_app(options={"projectId":os.environ["FIREBASE_PROJECT_ID"]})
    vault=engine.Vault(os.environ["DB_PATH"],base64.b64decode(os.environ["VAULT_KEY"],validate=True))
    web.run_app(build(vault,origin,redirect.path),host="0.0.0.0",port=8080,access_log=None)
