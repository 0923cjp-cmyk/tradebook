"""Offline mobile smoke test. Set CHROMIUM_PATH or install Playwright Chromium."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright


def test():
    state={"systems":["Example"],"tv":True,"accounts":{},"links":[]}
    def handle(route):
        path=route.request.url.split("/")[-1]
        if path=="broker":
            return route.fulfill(content_type="text/html",body=Path("hosted/portal.html").read_text())
        if path=="rithmic":
            state["accounts"]={"123":"Example 123"}
        if path=="link":
            state.update(accounts={},links=[dict(id="1",source="Rithmic",account="123",checked=1,status="running",count=2)])
        if path=="disconnect":
            state["links"]=[]
        route.fulfill(json=state)
    with sync_playwright() as p:
        b=p.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        page=b.new_page(viewport={"width":390,"height":844})
        page.set_default_timeout(4000)
        page.route("**/*",handle)
        page.goto("https://example.invalid/broker")
        page.select_option("#platform","tradovate")
        assert page.is_visible("#env") and not page.is_visible("#pass")
        page.select_option("#platform","rithmic")
        page.fill("#user","mock")
        page.fill("#pass","synthetic")
        page.check("#consent")
        page.click("#go")
        page.check("#flat")
        page.click("#link button")
        page.wait_for_selector(".row")
        assert "123" in page.inner_text("#links")
        assert page.evaluate("document.body.scrollWidth<=innerWidth")
        page.on("dialog",lambda d:d.accept())
        page.click(".row button")
        page.wait_for_selector("text=暂无连接")
        b.close()


if __name__=="__main__":
    test()
    print("Mobile portal passed")
