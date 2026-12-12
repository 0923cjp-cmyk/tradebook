"""Single-user, loopback-only broker login. Never serve this from GitHub Pages."""
import asyncio
import logging
import math
import secrets
import webbrowser
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

from aiohttp import web
from async_rithmic import RithmicClient, SysInfraType
import bridge

GATEWAY = "rprotocol.rithmic.com:443"
APP_NAME = "TradeBook"
VERSION = "1.0.0"


def new_client(system="", user="", password=""):
    return RithmicClient(user=user, password=password, system_name=system,
                         url=GATEWAY, app_name=APP_NAME, app_version=VERSION)


async def systems():
    # Request only the gateway's system list, without user credentials.
    plant = new_client().plants["order"]
    await plant._connect()
    try:
        return list((await plant.get_system_info()).system_name)
    finally:
        await plant._disconnect(trigger_event=False)


class Session:
    def __init__(self):
        self.secret = secrets.token_urlsafe(32)
        self.client = self.task = self.tv_token = None
        self.lock = asyncio.Lock()

    async def close(self, app=None):
        if self.task:
            self.task.cancel()
            await asyncio.gather(self.task, return_exceptions=True)
            self.task = None
        if self.client:
            await self.client.disconnect()
            self.client = None
        self.tv_token = None
        bridge.state = None
        bridge.KEY = secrets.token_urlsafe(24)

    async def page(self, req):
        if req.host != self.host:
            raise web.HTTPForbidden()
        return web.Response(text=Path(__file__).with_name("login.template").read_text(encoding="utf8"),
                            content_type="text/html", headers={
            "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
            "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"})

    async def api(self, req):
        if (req.host != self.host or req.headers.get("Origin") != "http://" + self.host
                or not secrets.compare_digest(req.headers.get("X-Session","").encode(), self.secret.encode())
                or req.content_type != "application/json"):
            raise web.HTTPForbidden()
        action = req.match_info["action"]
        if action == "systems":
            try:
                options = await self.handle(action,{})
            except Exception:
                options = {"error":"无法获取列表，可手动填写 System。"}
            return web.json_response(options)
        async with self.lock:
            try:
                result = await self.handle(action, await req.json())
            except Exception:
                if action == "login":
                    await self.close()
                result = {"error": {"systems":"无法读取系统列表，检查网络或手动填写 System。",
                                    "login":"连接失败。请核对 System、登录信息、并发会话及应用接入权限。",
                                    "start":"请核对账户、费率和过去 24 小时内的空仓起点。"}.get(action,"连接中断，请停止后重新登录。")}
            return web.json_response(result, headers={"Cache-Control":"no-store"})

    async def handle(self, action, body):
        if action == "systems":
            return {"systems": await asyncio.wait_for(systems(), 12)}
        if action == "login" and not self.client and not self.tv_token:
            if body.get("platform") == "tradovate":
                self.env = body["env"]
                try:
                    if body.get("method") == "api":
                        device = Path.home()/".tradebook-device-id"
                        if not device.exists():
                            device.write_text(str(uuid.uuid4()),encoding="ascii")
                        body["deviceId"] = str(uuid.UUID(device.read_text(encoding="ascii").strip()))
                    self.tv_token, names = await asyncio.to_thread(bridge.tv_login, body)
                except Exception:
                    return {"error":"Tradovate 连接失败。请检查 Demo / Live、API 权限和凭据有效期。"}
                self.accounts = sorted(names)
                return {"accounts":self.accounts, "names":names}
            self.system = body["system"].strip()
            user = body["user"].strip()
            if not user or not body["password"] or not self.system:
                raise ValueError()
            self.client = new_client(self.system, user, body.pop("password"))
            await asyncio.wait_for(self.client.connect(plants=[SysInfraType.ORDER_PLANT]), 40)
            self.accounts = sorted({a.account_id for a in self.client.accounts if a.account_id})
            if not self.accounts:
                raise ValueError()
            return {"accounts": self.accounts}
        if action == "start" and (self.client or self.tv_token) and not self.task:
            account, fee = body["account"], float(body["fee"])
            start = datetime.fromisoformat(body["start"])
            now = datetime.now(timezone.utc)
            if (account not in self.accounts or not math.isfinite(fee) or fee < 0 or
                    body["flat"] is not True or not start.tzinfo or not now-timedelta(hours=24) <= start <= now):
                raise ValueError()
            if self.tv_token:
                feed = bridge.stream(None,"Tradovate "+self.env,account,account,start,fee,self.env,self.tv_token)
            else:
                feed = bridge.stream(self.client,"Rithmic",self.system+"/"+account,account,start,fee)
            self.task = asyncio.create_task(feed)
            return {"started":True}
        if action == "status" and self.task:
            if self.task.done():
                return {"error":"成交读取停止。请核对接口权限、合约及本机端口，停止后再连接。"}
            if bridge.state and bridge.time.monotonic()-bridge.state[0] < 120:
                snapshot = bridge.json.loads(bridge.state[1])
                return {"key":bridge.KEY,"count":len(snapshot["rows"]),"pending":snapshot["pending"]}
            return {"waiting":True}
        if action == "stop":
            await self.close()
            return {"stopped":True}
        raise ValueError()


async def launch():
    s = Session()
    app = web.Application(client_max_size=8192)
    app.router.add_get("/",s.page)
    app.router.add_post("/{action}",s.api)
    app.on_cleanup.append(s.close)
    runner = web.AppRunner(app, access_log=None)
    await runner.setup()
    site = web.TCPSite(runner, "127.0.0.1", 0)
    await site.start()
    s.host = "127.0.0.1:" + str(runner.addresses[0][1])
    return runner, "http://" + s.host + "/#" + s.secret


async def main():
    logging.disable(logging.CRITICAL)
    runner, url = await launch()
    try:
        print("请保持窗口开启，按 Ctrl+C 退出。浏览器未打开时请在本机访问，勿分享链接：", url)
        await asyncio.to_thread(webbrowser.open, url)
        await asyncio.Event().wait()
    finally:
        await runner.cleanup()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
