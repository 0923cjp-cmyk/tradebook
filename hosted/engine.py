"""Single process account workers. No order submission endpoints."""
import asyncio
import json
import os
import secrets
import sqlite3
import time
from datetime import datetime, timezone, timedelta

from async_rithmic import RithmicClient, SysInfraType
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from firebase_admin import firestore
from sync import bridge


class Vault:
    def __init__(self, path, key):
        self.crypto = AESGCM(key)
        self.db = sqlite3.connect(path)
        self.db.execute("PRAGMA secure_delete=ON")
        self.db.execute("CREATE TABLE IF NOT EXISTS links(uid TEXT, id TEXT, data BLOB, PRIMARY KEY(uid,id))")

    def put(self, uid, lid, value):
        nonce = secrets.token_bytes(12)
        sealed = nonce + self.crypto.encrypt(nonce, json.dumps(value).encode(), json.dumps([uid,lid]).encode())
        with self.db:
            self.db.execute("INSERT OR REPLACE INTO links VALUES(?,?,?)",(uid,lid,sealed))

    def get(self, uid, lid):
        row = self.db.execute("SELECT data FROM links WHERE uid=? AND id=?",(uid,lid)).fetchone()
        if not row:
            raise KeyError()
        data = row[0]
        return json.loads(self.crypto.decrypt(data[:12],data[12:],json.dumps([uid,lid]).encode()))

    def ids(self):
        return list(self.db.execute("SELECT uid,id FROM links"))

    def remove(self, uid, lid):
        with self.db:
            self.db.execute("DELETE FROM links WHERE uid=? AND id=?",(uid,lid))


def merge(old, rows):
    seen = {r["id"] for r in old}
    added = []
    now = datetime.now(timezone.utc).isoformat()
    for row in rows:
        if row["id"] in seen:
            continue
        seen.add(row["id"])
        added.append(dict(row, asset="futures", stop=None, tp=None, strategy="", mood=3,
                          notes=row["source"]+" · "+row["contract"], images=[], updatedAt=now))
    return old + added


def write(uid, rows):
    db = firestore.client()
    doc = db.collection("users").document(uid).collection("data").document("trades")

    @firestore.transactional
    def append(tx):
        record = doc.get(transaction=tx).to_dict() or {}
        old = record.get("trades",[])
        new = merge(old,rows)
        if len(new)>len(old):
            tx.set(doc,{"trades":new,"updatedAt":max(int(time.time()*1000),record.get("updatedAt",0)+1)},merge=True)
    append(db.transaction())


async def r_login(c):
    client = RithmicClient(user=c["user"],password=c["password"],system_name=c["system"],
        url=os.environ["RITHMIC_GATEWAY"],app_name=os.environ["RITHMIC_APP_NAME"],
        app_version=os.environ["RITHMIC_APP_VERSION"])
    try:
        await asyncio.wait_for(client.connect(plants=[SysInfraType.ORDER_PLANT]),45)
        return client
    except BaseException:
        await client.disconnect()
        raise


def reconcile(link,batch):
    start = datetime.fromisoformat(link["start"])
    known = link["fills"]
    for raw in batch:
        f = list(raw)
        if datetime.fromisoformat(f[2]) < start:
            continue
        if known.setdefault(f[0],f)!=f:
            raise ValueError("revised execution")
    scope = link["account"]
    if link["source"]=="Rithmic":
        scope = link["auth"]["system"]+"/"+scope
    rows,pending = bridge.journal(link["source"],scope,known.values(),link["fee"])
    previous = link["posted"]
    if rows[:len(previous)]!=previous:
        raise ValueError("pairing changed")
    link["pending"] = pending
    link["posted"] = rows
    return [dict(row,source=link["source"]) for row in rows[len(previous):]]


class Workers:
    def __init__(self,vault):
        self.v = vault
        self.tasks = {}

    def start(self,uid,lid,client=None):
        self.tasks[uid,lid] = asyncio.create_task(self.run(uid,lid,client))

    async def stop(self,uid,lid):
        task = self.tasks.pop((uid,lid),None)
        if task:
            task.cancel()
            await asyncio.gather(task,return_exceptions=True)

    async def run(self,uid,lid,client):
        link = self.v.get(uid,lid)
        c, account = link["auth"], link["account"]
        try:
            if link["source"]=="Rithmic" and not client:
                client = await r_login(c)
            while True:
                now = datetime.now(timezone.utc)
                if now.timestamp()-link["checked"]>86400:
                    raise ValueError("gap")
                if client:
                    start = max(datetime.fromisoformat(link["start"]),now-timedelta(hours=24))
                    data = await asyncio.wait_for(client.get_fill_history(
                        start_time=start,end_time=now,account_id=account),90)
                    batch = [bridge.rfill(f,account) for f in data if f.fill_id or f.fill_size or f.symbol or f.basket_id]
                else:
                    if c["renew"]<=time.time():
                        renewed = await asyncio.to_thread(bridge.tv_request,c["env"],"auth/renewaccesstoken",c["token"])
                        c.update(token=renewed["accessToken"],renew=time.time()+1800)
                        self.v.put(uid,lid,link)
                    batch = await asyncio.to_thread(bridge.tradovate,c["env"],c["token"],account)
                fresh = reconcile(link,batch)
                if fresh:
                    await asyncio.to_thread(write,uid,fresh)
                link.update(checked=now.timestamp(),status="running")
                self.v.put(uid,lid,link)
                await asyncio.sleep(60)
        except Exception:
            persisted = self.v.get(uid,lid)
            persisted["status"]="paused"
            self.v.put(uid,lid,persisted)
        finally:
            if client:
                await client.disconnect()
