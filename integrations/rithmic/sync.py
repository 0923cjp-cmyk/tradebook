"""Read-only Rithmic fill ingestion prototype. No orders, no browser passwords."""
import asyncio
import hashlib
import json
import logging
import math
import os
from datetime import datetime, timedelta, timezone

def required(name):
    value = os.environ.get(name, "").strip()
    if not value:
        raise ValueError("Missing configuration: " + name)
    return value

def normalize(row, system, allowed):
    # Protobuf uses snake_case; accept a mapping or response object.
    get = row.get if isinstance(row, dict) else lambda k, d=None: getattr(row, k, d)
    account = str(get("account_id") or "")
    fill = str(get("fill_id") or "")
    basket = str(get("basket_id") or "")
    exchange = str(get("exchange") or "")
    symbol = str(get("symbol") or "")
    if account not in allowed or not all((fill, basket, exchange, symbol)):
        raise ValueError("Unrecognized account or incomplete fill identity")
    qty = int(get("fill_size") or 0)
    price = float(get("fill_price"))
    side = str(get("transaction_type") or "").upper()
    if side not in ("BUY", "SELL", "B", "S") or qty <= 0 or not math.isfinite(price):
        raise ValueError("Invalid fill side, quantity or price")
    side = "BUY" if side in ("B", "BUY") else "SELL"
    seconds = int(get("ssboe") or 0)
    micros = int(get("usecs") or 0)
    if seconds <= 0 or not 0 <= micros < 1000000:
        raise ValueError("Missing or invalid timestamp")
    date = str(get("fill_date") or "")
    if not date:
        raise ValueError("Missing broker fill date")
    key = [system, str(get("fcm_id") or ""), str(get("ib_id") or ""), account, exchange, basket, fill, date]
    identifier = hashlib.sha256(json.dumps(key, separators=(",", ":")).encode()).hexdigest()
    return dict(id=identifier, source="rithmic", system=system, account=account,
                symbol=symbol, exchange=exchange, side=side, qty=qty, price=price,
                fillId=fill, basketId=basket, brokerDate=date,
                timestamp=datetime.fromtimestamp(seconds, timezone.utc).replace(microsecond=micros),
                correctionSequence=str(get("cor_sequence_number") or ""),
                originalSequence=str(get("orig_sequence_number") or ""),
                reportType=str(get("report_type") or ""))

async def fetch():
    from async_rithmic import RithmicClient
    from async_rithmic.protocol_buffers import request_login_pb2
    system = required("RITHMIC_SYSTEM")
    allowed = set(filter(None, (x.strip() for x in required("RITHMIC_ACCOUNTS").split(","))))
    client = RithmicClient(user=required("RITHMIC_USER"), password=required("RITHMIC_PASSWORD"),
                           system_name=system, app_name=required("RITHMIC_APP_NAME"),
                           app_version="0.1.0", url=required("RITHMIC_URL"))
    end = datetime.now(timezone.utc)
    hours = int(os.getenv("SYNC_LOOKBACK_HOURS", "24"))
    if not 1 <= hours <= 168:
        raise ValueError("Lookback must be 1-168 hours per invocation")
    start = end - timedelta(hours=hours)
    # Do not open market-data plants or route orders.
    try:
        await client.connect(plants=[request_login_pb2.RequestLogin.ORDER_PLANT])
        accounts = await client.list_accounts()
        available = {str(a.account_id) for a in accounts}
        if not allowed or not allowed <= available:
            raise ValueError("Configured account is not authorized")
        rows = await client.get_fill_history(start_time=start, end_time=end)
        result = {}
        for row in rows:
            if str(getattr(row, "account_id", "")) not in allowed:
                continue
            item = normalize(row, system, allowed)
            if item["id"] in result and result[item["id"]] != item:
                raise ValueError("Conflicting duplicate execution; reconcile before importing")
            result[item["id"]] = item
        return list(result.values())
    finally:
        await client.disconnect()

def publish(rows):
    # Admin-only deployment configuration; never accept UID from a public request.
    import firebase_admin
    from firebase_admin import firestore
    uid = required("TRADEBOOK_UID")
    if "/" in uid or len(uid) > 128:
        raise ValueError("Invalid Firebase UID")
    project = required("FIREBASE_PROJECT_ID")
    firebase_admin.initialize_app(options={"projectId": project})
    db = firestore.client()
    dest = db.collection("users").document(uid).collection("rithmicFills")
    for offset in range(0, len(rows), 400):
        batch = db.batch()
        for row in rows[offset:offset+400]:
            batch.set(dest.document(row["id"]), row)
        batch.commit()
    db.collection("users").document(uid).collection("rithmicSync").document("status").set(
        {"lastSuccess": firestore.SERVER_TIMESTAMP, "lastWindowCount": len(rows)}, merge=True)

async def main():
    logging.disable(logging.CRITICAL)  # Do not expose SDK login messages.
    try:
        rows = await asyncio.wait_for(fetch(), timeout=180)
        if os.getenv("SYNC_WRITE_ENABLED") == "true":
            publish(rows)
        print("Fetched", len(rows), "unique fills; write enabled:", os.getenv("SYNC_WRITE_ENABLED") == "true")
    except Exception as exc:
        print("Sync failed:", type(exc).__name__)
        raise SystemExit(1) from None

if __name__ == "__main__":
    asyncio.run(main())
