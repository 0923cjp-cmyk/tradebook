import asyncio, os, time, unittest, secrets
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from urllib.parse import urlsplit,parse_qs
from unittest.mock import AsyncMock, patch
from aiohttp.test_utils import TestServer, TestClient
from hosted import engine, server
from cryptography.exceptions import InvalidTag


class Hosted(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.db=engine.Vault(":memory:",secrets.token_bytes(32))
        self.origin="https://test.invalid"
        self.headers={"Host":"test.invalid","Origin":self.origin}
        self.http=TestClient(TestServer(server.build(self.db,self.origin,"/callback")))
        self.addAsyncCleanup(self.http.close)
        await self.http.start_server()
        self.env=patch.dict(os.environ,TV_CLIENT_ID="test",TV_CLIENT_SECRET="mock",TV_REDIRECT_URI=self.origin+"/callback",RITHMIC_SYSTEMS="Test")
        self.env.start()
        self.addCleanup(self.env.stop)

    async def login(self,uid):
        with patch.object(server.auth,"verify_id_token",return_value={"uid":uid,"email_verified":True}):
            r=await self.http.post("/broker/session",headers={**self.headers,"Authorization":"Bearer test"})
        return {**self.headers,"Cookie":"__Host-tb="+r.cookies["__Host-tb"].value}

    async def post(self,h,op,**kw):
        return await self.http.post("/broker/"+op,headers=h,json=kw)

    async def test_isolation(self):
        a=await self.login("alice")
        b=await self.login("bob")
        self.db.put("alice","1",{"auth":"sensitive","account":"1","source":"Rithmic","status":"paused","posted":[],"checked":0})
        self.assertNotIn(b"sensitive",self.db.db.execute("select data from links").fetchone()[0])
        self.assertEqual((await (await self.post(b,"list")).json())["links"],[])
        await self.post(b,"disconnect",id="1")
        self.assertEqual(self.db.get("alice","1")["auth"],"sensitive")
        self.assertEqual((await self.post({**a,"Origin":"https://wrong.invalid"},"list")).status,403)
        self.assertEqual((await self.post(self.headers,"list")).status,401)
        self.db.db.execute("update links set uid='bob'")
        with self.assertRaises(InvalidTag):
            self.db.get("bob","1")

    async def test_oauth(self):
        a=await self.login("alice")
        d=await (await self.post(a,"tradovate",env="demo",consent=True)).json()
        state=parse_qs(urlsplit(d["redirect"]).query)["state"][0]
        url="/callback?code=example&state="+state
        b=await self.login("bob")
        self.assertEqual((await self.http.get(url,headers=b,allow_redirects=False)).status,400)
        with patch.object(server,"exchange",AsyncMock(return_value=({"env":"demo","token":"secret","renew":time.time()+60},{"23":"Demo"}))):
            self.assertEqual((await self.http.get(url,headers=a,allow_redirects=False)).status,303)
            self.assertEqual((await self.http.get(url,headers=a,allow_redirects=False)).status,400)
        d=await (await self.post(a,"list")).json()
        self.assertEqual(d["accounts"],{"23":"Demo"})
        self.assertNotIn("secret",str(d))
        self.assertEqual((await self.post(a,"link",account="24",flat=True)).status,400)

    async def test_worker_after_browser_exit(self):
        a=await self.login("alice")
        now=datetime.now(timezone.utc)
        executions=[SimpleNamespace(account_id="A",basket_id="b",fill_id=str(i),symbol="MNQZ6",
                         transaction_type=side,fill_size=2,fill_price=20000+i,source_ssboe=int(now.timestamp())-5+i,
                         source_usecs=0) for i,side in enumerate(["Buy","Sell"])]
        broker=SimpleNamespace(accounts=[SimpleNamespace(account_id="A")],
                get_fill_history=AsyncMock(return_value=executions),disconnect=AsyncMock())
        with patch.object(engine,"r_login",AsyncMock(return_value=broker)),patch.object(engine,"write") as write:
            await self.post(a,"rithmic",system="Test",user="u",password="synthetic",consent=True)
            await self.post(a,"link",account="A",flat=True,fee=0.5,start=(now-timedelta(minutes=5)).isoformat())
            await self.post(a,"exit")
            for _ in range(50):
                if write.called:break
                await asyncio.sleep(.01)
            write.assert_called_once()
            uid,rows=write.call_args.args
            self.assertEqual((uid,rows[0]["fee"]),("alice",2))
            saved=engine.merge([],rows)
            saved[0]["notes"]="my notes"
            self.assertEqual(engine.merge(saved,rows),saved)
            a=await self.login("alice")
            lid=self.db.ids()[0][1]
            await self.post(a,"disconnect",id=lid)
            self.assertEqual(self.db.ids(),[])
            broker.disconnect.assert_awaited_once()

    async def test_page(self):
        text=await (await self.http.get("/",headers=self.headers)).text()
        self.assertIn("连接交易账户",text)
        self.assertNotIn("127.0.0.1:18746",text)
        self.assertNotIn("start.cmd",text)
        a=await self.login("alice")
        self.assertIn("Tradovate",await (await self.http.get("/broker",headers=a)).text())
