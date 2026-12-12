"""Mock broker, real loopback web server and browser. No external traffic."""
import asyncio
import os
import time
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from playwright.async_api import async_playwright
from async_rithmic.protocol_buffers.response_show_fill_history_pb2 import ResponseShowFillHistory
import connect
import bridge


class Broker:
    def __init__(self, system, username, password):
        self.ok = (system,username,password) == ("Example","test","synthetic")
        self.accounts = [SimpleNamespace(account_id=i) for i in ("A","B")]

    async def connect(self, plants):
        assert plants == [connect.SysInfraType.ORDER_PLANT]
        if not self.ok:
            raise ValueError()

    async def get_fill_history(self, start_time, end_time, account_id):
        assert account_id == "B"
        return [ResponseShowFillHistory(account_id="B",fill_id=str(i),basket_id="order",
                symbol="MNQZ6",fill_price=20000+i,fill_size=1,transaction_type=side,
                ssboe=int(time.time())-3+i) for i,side in enumerate(("Buy","Sell"))]

    async def disconnect(self):
        pass


async def test():
    runner,url = await connect.launch()
    try:
        async with async_playwright() as p:
            browser=await p.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
            page=await browser.new_page(viewport={"width":390,"height":844})
            page.set_default_timeout(5000)
            await page.goto(url)
            assert (await page.request.post(page.url+"status",data={})).status==403
            await page.wait_for_selector("#systems option", state="attached")
            assert await page.evaluate("document.body.scrollWidth<=innerWidth")
            await page.fill("#system","Example")
            await page.fill("#user","test")
            await page.fill("#password","invalid")
            await page.click("#connect")
            await page.wait_for_selector("text=连接失败",state="visible")
            assert not await page.input_value("#password")
            await page.fill("#password","synthetic")
            await page.click("#connect")
            await page.select_option("#account","B")
            await page.fill("#start",await page.evaluate("localTime(new Date(Date.now()-600000))"))
            await page.check("#flat")
            await page.click("#read")
            await page.wait_for_selector("#key")
            assert await page.input_value("#key")==bridge.KEY
            assert "已配对 1 条" in await page.inner_text("#count")
            old=bridge.KEY
            await page.click("#stop")
            await page.wait_for_selector("#login")
            assert not bridge.state and bridge.KEY!=old
            await browser.close()
    finally:
        await runner.cleanup()


if __name__=="__main__":
    with patch.object(connect,"new_client",Broker),patch.object(connect,"systems", AsyncMock(return_value=["Example"])):
        asyncio.run(test())
        print("Login, account selection, read, key invalidation OK")
