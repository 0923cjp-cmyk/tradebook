"""Local read-only futures feed. Keep account data and credentials out of git."""
import asyncio, hashlib, json, logging, math, re, secrets, time
from collections import defaultdict, deque
from datetime import datetime, timezone, timedelta
from getpass import getpass
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread
from urllib.request import Request, build_opener, HTTPRedirectHandler

ORIGIN = "https://0923cjp-cmyk.github.io"
HOST = "127.0.0.1:18746"
KEY = secrets.token_urlsafe(24)
state = None
roots = r"(ES|MES|NQ|MNQ|YM|MYM|RTY|M2K|GC|MGC|SI|CL|MCL|NG)[FGHJKMNQUVXZ][0-9]{1,4}"


def require(value, reason):
    if not value:
        raise ValueError(reason)


def execution(uid, contract, ts, action, qty, price):
    side = {"BUY": 1, "B": 1, "SELL": -1, "S": -1}.get(action.upper())
    require(uid and side and type(qty) is int and qty > 0, "成交字段不完整")
    require(re.fullmatch(roots, contract) and math.isfinite(price) and price > 0, "未支持的合约或价格")
    require(ts.tzinfo and ts.year >= 2000, "时间无效")
    return str(uid), contract, ts.astimezone(timezone.utc).isoformat(), side, qty, price


def rfill(f, account):
    require(f.account_id == account and f.fill_id and f.basket_id, "请核对成交归属")
    sec = f.source_ssboe or f.ssboe
    us = f.source_usecs if f.source_ssboe else f.usecs
    ts = datetime.fromtimestamp(sec, timezone.utc).replace(microsecond=us)
    return execution(f.basket_id + "/" + f.fill_id, f.symbol, ts,
                     f.transaction_type, f.fill_size, f.fill_price)


def journal(source, account, fills, fee):
    require(math.isfinite(fee) and fee >= 0, "请填写单边每手费用")
    lots = defaultdict(deque)
    rows = []
    for uid, contract, stamp, side, qty, price in sorted(fills, key=lambda x: (x[2], x[0])):
        book = lots[contract]
        while qty and book and book[0][0] != side:
            direction, remaining, entry, opened, first = book[0]
            size = min(qty, remaining)
            ident = json.dumps([source, account, contract, first, uid])
            rows.append(dict(id="sync-" + hashlib.sha256(ident.encode()).hexdigest(),
                             contract=contract, symbol=re.fullmatch(roots, contract)[1],
                             side="LONG" if direction == 1 else "SHORT",
                             entryDate=opened, exitDate=stamp, entry=entry, exit=price,
                             qty=size, fee=round(2 * fee * size, 8)))
            qty -= size
            book[0][1] -= size
            if not book[0][1]:
                book.popleft()
        if qty:
            book.append([side, qty, price, stamp, uid])
    return rows, sum(l[1] for b in lots.values() for l in b)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, code, body=b""):
        if self.headers.get("Origin") != ORIGIN or self.headers.get("Host") != HOST or self.path != "/journal":
            self.send_error(403)
            return
        self.send_response(code)
        self.send_header("Access-Control-Allow-Origin", ORIGIN)
        self.send_header("Access-Control-Allow-Headers", "Authorization")
        self.send_header("Access-Control-Allow-Methods", "GET")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.reply(204)

    def do_GET(self):
        if not secrets.compare_digest(self.headers.get("Authorization", "").encode(), ("Bearer " + KEY).encode()):
            return self.reply(401)
        snapshot = state
        if not snapshot or time.monotonic() - snapshot[0] > 120:
            return self.reply(503)
        self.reply(200, snapshot[1])


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def tv_request(env, path, token=None, payload=None):
    require(env in ("demo", "live"), "环境错误")
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    url = f"https://{env}.tradovateapi.com/v1/{path}"
    req = Request(url, data=json.dumps(payload).encode() if payload else None, headers=headers)
    with build_opener(NoRedirect).open(req, timeout=12) as response:
        return json.load(response)


def tv_login(body):
    env = body["env"]
    if body["method"] == "token":
        token = body["token"].strip()
    elif body["method"] == "api":
        credentials = {k:body[k] for k in ("name","password","appId","cid","sec","deviceId")}
        require(all(credentials.values()), "请填写完整凭据")
        credentials.update(cid=int(credentials["cid"]), appVersion="1.0")
        token = tv_request(env, "auth/accesstokenrequest", payload=credentials)["accessToken"]
    else:
        raise ValueError()
    require(token and not any(c.isspace() for c in token), "令牌无效")
    accounts = {str(a["id"]):str(a.get("name") or a["id"]) for a in tv_request(env,"account/list",token)}
    require(accounts, "账户为空")
    return token, accounts


def tradovate(env, token, account):
    def read(path):
        return tv_request(env, path, token)
    require(any(str(a["id"]) == account for a in read("account/list")), "账户不匹配")
    fills = read("fill/list")
    orders = {o["id"]: str(o["accountId"]) for o in read("order/list")}
    names = {}
    out = []
    for f in fills:
        if orders[f["orderId"]] != account:
            continue
        require(f.get("active", True), "请检查成交状态")
        cid = int(f["contractId"])
        if cid not in names:
            names[cid] = read("contract/item?id=" + str(cid))["name"]
        out.append(execution(f["id"], names[cid], datetime.fromisoformat(f["timestamp"]),
                             f["action"], f["qty"], f["price"]))
    return out


async def run():
    logging.disable(logging.CRITICAL)
    kind = input("1 Lucid Rithmic / 2 Tradovate [1] ").strip() or "1"
    require(kind in ("1", "2"), "选项错误")
    account = input("账户 ID（区分大小写） ").strip()
    require(account, "账户不能为空")
    fee = float(input("每手单边费用 USD（统一费率，输入 0 只算毛利） "))
    start = datetime.fromisoformat(input("空仓起点（含时区，例如 2026-12-12T09:00:00+08:00） ").strip())
    now = datetime.now(timezone.utc)
    require(start.tzinfo and now - timedelta(hours=24) <= start <= now, "请选择过去24小时内的空仓时间")
    require(input("已确认起点空仓且之后成交完整、未手录？输入 YES ") == "YES", "取消")
    client = None
    if kind == "1":
        system = input("Lucid 指定的 System ").strip()
        gateway = input("Rithmic 官方网关 host:port ").strip().lower()
        require(re.fullmatch(r"[a-z0-9.-]+\.rithmic\.com:[0-9]{1,5}", gateway), "网关域名不符")
        source = "Rithmic"
        from async_rithmic import RithmicClient, SysInfraType
        client = RithmicClient(user=input("Rithmic 用户名 "), password=getpass("Rithmic 密码 "),
                               system_name=system, url=gateway,
                               app_name=input("获准的应用名称 "), app_version=input("获准的应用版本 "))
        await client.connect(plants=[SysInfraType.ORDER_PLANT])
        require(any(a.account_id == account for a in client.accounts), "账户不匹配")
        namespace = system + "/" + account
    else:
        env = input("demo / live ").strip()
        require(env in ("demo", "live"), "环境错误")
        source = "Tradovate " + env
        namespace = account
        token = getpass("只读 Access Token ")
    await stream(client, source, namespace, account, start, fee,
                 env if not client else None, token if not client else None)


async def stream(client, source, namespace, account, start, fee, env=None, token=None):
    global state
    server = HTTPServer(("127.0.0.1", 18746), Handler)
    Thread(target=server.serve_forever, daemon=True).start()
    known, previous = {}, []
    renew_at = time.monotonic() + 3600
    try:
        while True:
            end = datetime.now(timezone.utc)
            if client:
                raw = await client.get_fill_history(start_time=max(start, end - timedelta(hours=24)),
                                                    end_time=end, account_id=account)
                batch = [rfill(f, account) for f in raw if f.fill_id or f.fill_size or f.symbol or f.basket_id]
            else:
                if time.monotonic() >= renew_at:
                    auth = await asyncio.to_thread(tv_request, env, "auth/renewaccesstoken", token)
                    token = auth["accessToken"]
                    require(token, "令牌未续期")
                    renew_at = time.monotonic() + 3600
                batch = await asyncio.to_thread(tradovate, env, token, account)
            for fill in batch:
                if datetime.fromisoformat(fill[2]) < start:
                    continue
                require(known.setdefault(fill[0], fill) == fill, "成交有修订，暂停")
            rows, pending = journal(source, namespace, known.values(), fee)
            require(rows[:len(previous)] == previous, "补发成交改变了配对，请核对")
            if not state:
                print("TradeBook 设置 → 自动同步，配对码", KEY)
            previous = rows
            payload = dict(source=source, rows=rows, pending=pending)
            state = time.monotonic(), json.dumps(payload).encode()
            print(end.isoformat(), "成交", len(known), "配对", len(rows), "未平手数", pending)
            await asyncio.sleep(60)
    finally:
        state = None
        server.shutdown()
        server.server_close()
        if client:
            await client.disconnect()


if __name__ == "__main__":
    try:
        asyncio.run(run())
    except KeyboardInterrupt:
        pass
    except Exception as exc:
        print("同步已停止，请核对权限、网络和数据。", type(exc).__name__,
              str(exc) if type(exc) is ValueError and str(exc).startswith(("请", "成交", "账户", "未支持", "补发", "网关")) else "")
        raise SystemExit(1)
