#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""무신당 나이스페이 결제 Worker 검증 (로컬)

V8(py-mini-racer)로 worker/index.js 를 그대로 돌리고, crypto·fetch·Request/Response 만
가짜로 바꿔 끼워 판정 로직을 확인한다. 실제 나이스페이 승인은 배포 뒤에만 확인된다.

확인하는 것
  1. /api/health — 시크릿 유무에 따른 pay 플래그
  2. /api/order — 가격표(3,900/6,900/9,900)·고민 개수·서명된 mallReserved
  3. /api/return — 정상 승인 → 토큰 발급 → 사이트로 303
  4. 위변조 거부 — 금액 조작·주문번호 불일치·서명 오류·인증 실패·시크릿 없음
  5. 승인 응답이 이상할 때(금액 불일치) 자동취소 호출
  6. /api/verify — 발급 토큰 통과, 서명 위조 거부, 다른 사주 토큰 거부

사용: python3 worker/test/musindang-nicepay-check.py
"""
import base64
import hashlib
import hmac
import json
import os
import re
import sys

from py_mini_racer import py_mini_racer

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
WORKER = os.path.join(ROOT, "index.js")

CLIENT_ID = "R2_ccec16c46fdd40f8b03248847e4b87d4"
SECRET = "test-secret-key-for-local-check"

fails = []
checks = 0


def chk(label, cond, extra=""):
    global checks
    checks += 1
    if cond:
        print("  ok  " + label)
    else:
        print("  FAIL " + label + (("  →  " + str(extra)) if extra else ""))
        fails.append(label)


def vm_worker(secret=SECRET, np=None):
    ctx = py_mini_racer.MiniRacer()
    ctx.eval(open(os.path.join(HERE, "v8-prelude.js"), encoding="utf-8").read())
    if np:
        ctx.eval("Object.assign(__np, %s)" % json.dumps(np))
    src = open(WORKER, encoding="utf-8").read()
    src = src.replace("export default {", "globalThis.__worker = {", 1)
    ctx.eval(src)
    env = {"ALLOWED_ORIGIN": "https://musindang.com"}
    if secret:
        env["NICEPAY_SECRET_KEY"] = secret
    ctx.eval("globalThis.__env = " + json.dumps(env))
    return ctx


def call(ctx, path, method="POST", body=None, headers=None):
    headers = headers or {"content-type": "application/json", "origin": "https://musindang.com"}
    js = "globalThis.__worker.fetch(__makeReq(%s, %s), __env)" % (
        json.dumps("https://musindang.com" + path),
        json.dumps({"method": method, "headers": headers, "body": body}),
    )
    ctx.eval("globalThis.__out = null; (async () => { const r = await " + js +
             "; __out = JSON.stringify({status:r.status, headers:r.headers.m, body: await r.text()}); })();")
    out = ctx.eval("__out")
    if out is None:
        out = ctx.eval("__out")
    return out


def parse(res):
    d = json.loads(res)
    body = d.get("body") or ""
    try:
        j = json.loads(body) if body else None
    except Exception:
        j = None
    return d["status"], d.get("headers", {}), j, body


def calls(ctx):
    return json.loads(ctx.eval("JSON.stringify(__calls)"))


def signed_sig(auth_token, amount, secret=SECRET, client=CLIENT_ID):
    return hashlib.sha256((auth_token + client + str(amount) + secret).encode()).hexdigest()


def return_form(order, amount=None, auth_code="0000", tid="NICETID0001", sig=None, order_id=None, client=None):
    amount = order["amount"] if amount is None else amount
    auth_token = "AUTHTOKEN1234567890"
    form = {
        "authResultCode": auth_code,
        "authResultMsg": "인증성공" if auth_code == "0000" else "인증실패",
        "tid": tid,
        "clientId": CLIENT_ID if client is None else client,
        "orderId": order["orderId"] if order_id is None else order_id,
        "amount": str(amount),
        "mallReserved": order["mallReserved"],
        "authToken": auth_token,
        "signature": signed_sig(auth_token, amount) if sig is None else sig,
    }
    from urllib.parse import urlencode
    return urlencode(form), {"content-type": "application/x-www-form-urlencoded", "origin": "https://musindang.com"}


def main():
    print("무신당 나이스페이 Worker 검증\n")

    # ---------- 1) health ----------
    print("[1] /api/health")
    ctx = vm_worker(np=dict())
    st, _, j, _ = parse(call(ctx, "/api/health", "GET"))
    chk("200", st == 200, st)
    chk("pay=true (시크릿 있음)", j and j.get("pay") is True, j)
    chk("가격표 3900/6900/9900", j and j.get("prices") == {"one": 3900, "two": 6900, "all": 9900}, j)

    ctx_nosecret = vm_worker(secret=None, np=dict())
    st, _, j, _ = parse(call(ctx_nosecret, "/api/health", "GET"))
    chk("시크릿 없으면 pay=false", j and j.get("pay") is False, j)

    # ---------- 2) order ----------
    print("\n[2] /api/order")
    chart = "c1a2b3c4d5e6f7089"
    st, _, one, _ = parse(call(ctx, "/api/order", body=json.dumps({"chartKey": chart, "concerns": ["career"], "ret": "https://musindang.com/#s=xyz"})))
    chk("단품 3,900", st == 200 and one and one.get("amount") == 3900, one)
    chk("주문번호 형식", one and re.match(r"^MD[0-9A-Z]{6,20}$", one.get("orderId", "")), one and one.get("orderId"))
    chk("mallReserved 서명됨", one and one.get("signed") is True and one.get("mallReserved", "").startswith("o1."), one)
    chk("mallReserved 500바이트 이하", one and len(one.get("mallReserved", "")) <= 500, one and len(one.get("mallReserved", "")))

    st, _, two, _ = parse(call(ctx, "/api/order", body=json.dumps({"chartKey": chart, "concerns": ["career", "love"]})))
    chk("2개 6,900", two and two.get("amount") == 6900 and two.get("item") == "two", two)
    st, _, four, _ = parse(call(ctx, "/api/order", body=json.dumps({"chartKey": chart, "concerns": ["money", "career", "love", "health"]})))
    chk("4개 9,900", four and four.get("amount") == 9900 and four.get("item") == "all", four)

    st, _, bad, _ = parse(call(ctx, "/api/order", body=json.dumps({"chartKey": chart, "concerns": ["career", "love", "health"]})))
    chk("3개(없는 상품) 거부", st == 400 and bad and bad.get("error") == "bad_concerns_count", bad)
    st, _, bad, _ = parse(call(ctx, "/api/order", body=json.dumps({"chartKey": "zzz", "concerns": ["career"]})))
    chk("사주키 형식 거부", st == 400 and bad and bad.get("error") == "bad_chart_key", bad)
    st, _, bad, _ = parse(call(ctx, "/api/order", body=json.dumps({"chartKey": chart, "concerns": ["career"], "item": "all"})))
    chk("상품·고민 수 불일치 거부", st == 400 and bad and bad.get("error") == "item_count_mismatch", bad)
    # 서버 밖 출처
    st, _, bad, _ = parse(call(ctx, "/api/order", body=json.dumps({"chartKey": chart, "concerns": ["career"]}),
                               headers={"content-type": "application/json", "origin": "https://evil.example"}))
    chk("다른 출처 거부", st == 403 and bad and bad.get("error") == "bad_origin", bad)

    # ---------- 3) return: 정상 ----------
    print("\n[3] /api/return — 정상 승인")
    np = dict()
    ctx = vm_worker(np=np)
    st, _, one, _ = parse(call(ctx, "/api/order", body=json.dumps({"chartKey": chart, "concerns": ["career"], "ret": "https://musindang.com/#s=xyz"})))
    body, headers = return_form(one)
    st, hd, _, raw = parse(call(ctx, "/api/return", body=body, headers=headers))
    chk("303 리다이렉트", st == 303, st)
    loc = hd.get("location", "")
    chk("사이트로 돌아감", loc.startswith("https://musindang.com/#s=xyz&"), loc[:80])
    chk("pay=ok", "pay=ok" in loc, loc)
    chk("승인 API 1회 호출", len(calls(ctx)) == 1 and calls(ctx)[0]["url"].startswith("https://api.nicepay.co.kr/v1/payments/NICETID0001"), calls(ctx))
    chk("Basic 인증 헤더", calls(ctx)[0]["auth"] == "Basic " + base64.b64encode((CLIENT_ID + ":" + SECRET).encode()).decode(), calls(ctx)[0]["auth"][:30])
    chk("승인 요청 금액 3900", calls(ctx)[0]["body"].get("amount") == 3900, calls(ctx)[0]["body"])

    tok = re.search(r"[?&#]u=([^&]+)", loc)
    token = tok.group(1) if tok else ""
    chk("토큰 6칸", len(token.split(".")) == 6, token[:40])
    chk("토큰에 사주키", token.split(".")[1] == chart, token[:40])
    chk("토큰에 고민", token.split(".")[2] == "career", token[:40])

    # ---------- 4) /api/verify ----------
    print("\n[4] /api/verify")
    st, _, v, _ = parse(call(ctx, "/api/verify", body=json.dumps({"token": token})))
    chk("발급 토큰 통과", st == 200 and v and v.get("ok") is True, v)
    chk("고민·사주 돌려줌", v and v.get("chartKey") == chart and v.get("concerns") == ["career"], v)
    chk("상품·금액", v and v.get("item") == "one" and v.get("amount") == 3900, v)
    tampered = token[:-1] + ("0" if token[-1] != "0" else "1")
    st, _, v, _ = parse(call(ctx, "/api/verify", body=json.dumps({"token": tampered})))
    chk("서명 위조 거부", st == 401 and v and v.get("ok") is False, v)
    st, _, v, _ = parse(call(ctx, "/api/verify", body=json.dumps({"token": "v1.c1a2b3c4d5e6f7089.career-love." + token.split(".")[3] + "." + token.split(".")[4] + "." + token.split(".")[5]})))
    chk("고민 목록 바꿔치기 거부", st == 401 and v and v.get("ok") is False, v)

    # ---------- 5) 위변조·거절 ----------
    print("\n[5] 위변조·거절")
    # 금액 조작
    np = dict()
    ctx = vm_worker(np=np)
    st, _, one, _ = parse(call(ctx, "/api/order", body=json.dumps({"chartKey": chart, "concerns": ["career"]})))
    body, headers = return_form(one, amount=100)
    st, hd, _, _ = parse(call(ctx, "/api/return", body=body, headers=headers))
    chk("금액 조작 → 실패 안내", st == 303 and "code=amount_mismatch" in hd.get("location", ""), hd.get("location"))
    chk("금액 조작 시 승인 호출 없음", len(calls(ctx)) == 0, calls(ctx))

    # 서명 위조
    np = dict()
    ctx = vm_worker(np=np)
    st, _, one, _ = parse(call(ctx, "/api/order", body=json.dumps({"chartKey": chart, "concerns": ["career"]})))
    body, headers = return_form(one, sig="0" * 64)
    st, hd, _, _ = parse(call(ctx, "/api/return", body=body, headers=headers))
    chk("나이스페이 서명 위조 거부", "code=bad_signature" in hd.get("location", ""), hd.get("location"))
    chk("서명 위조 시 승인 호출 없음", len(calls(ctx)) == 0, calls(ctx))

    # 주문번호 바꿔치기
    np = dict()
    ctx = vm_worker(np=np)
    st, _, one, _ = parse(call(ctx, "/api/order", body=json.dumps({"chartKey": chart, "concerns": ["career"]})))
    body, headers = return_form(one, order_id="MDOTHERORDER1")
    st, hd, _, _ = parse(call(ctx, "/api/return", body=body, headers=headers))
    chk("주문번호 불일치 거부", "code=order_mismatch" in hd.get("location", ""), hd.get("location"))

    # mallReserved 서명 위조(다른 사주로 바꿔치기)
    np = dict()
    ctx = vm_worker(np=np)
    st, _, one, _ = parse(call(ctx, "/api/order", body=json.dumps({"chartKey": chart, "concerns": ["career"]})))
    parts = one["mallReserved"].split(".")
    payload = json.loads(base64.urlsafe_b64decode(parts[2] + "=" * (-len(parts[2]) % 4)))
    payload["c"] = "cffffffffffffffff"
    forged = base64.urlsafe_b64encode(json.dumps(payload, separators=(",", ":")).encode()).decode().rstrip("=")
    one2 = dict(one)
    one2["mallReserved"] = parts[0] + "." + parts[1] + "." + forged
    body, headers = return_form(one2)
    st, hd, _, _ = parse(call(ctx, "/api/return", body=body, headers=headers))
    chk("mallReserved 위조 거부", "code=bad_reserved_signature" in hd.get("location", ""), hd.get("location"))

    # 인증 실패
    np = dict()
    ctx = vm_worker(np=np)
    st, _, one, _ = parse(call(ctx, "/api/order", body=json.dumps({"chartKey": chart, "concerns": ["career"]})))
    body, headers = return_form(one, auth_code="9999")
    st, hd, _, _ = parse(call(ctx, "/api/return", body=body, headers=headers))
    chk("카드 인증 실패 안내", "pay=fail" in hd.get("location", "") and "code=auth_" in hd.get("location", ""), hd.get("location"))
    chk("인증 실패 시 승인 호출 없음", len(calls(ctx)) == 0, calls(ctx))

    # 승인 거절
    np = dict(resultCode="1001")
    ctx = vm_worker(np=np)
    st, _, one, _ = parse(call(ctx, "/api/order", body=json.dumps({"chartKey": chart, "concerns": ["career"]})))
    body, headers = return_form(one)
    st, hd, _, _ = parse(call(ctx, "/api/return", body=body, headers=headers))
    chk("승인 거절 → 열람권 없음", "code=approve_rejected" in hd.get("location", ""), hd.get("location"))

    # 승인은 됐는데 금액이 다름 → 자동취소
    np = dict(approveAmount=1000)
    ctx = vm_worker(np=np)
    st, _, one, _ = parse(call(ctx, "/api/order", body=json.dumps({"chartKey": chart, "concerns": ["career"]})))
    body, headers = return_form(one)
    st, hd, _, _ = parse(call(ctx, "/api/return", body=body, headers=headers))
    chk("승인 금액 불일치 → 열람권 없음", "code=amount_mismatch" in hd.get("location", ""), hd.get("location"))
    chk("금액 불일치 시 취소 호출", any(c["url"].endswith("/cancel") for c in calls(ctx)), [c["url"] for c in calls(ctx)])

    # 시크릿 없음
    np = dict()
    ctx = vm_worker(secret=None, np=np)
    st, _, one, _ = parse(call(ctx, "/api/order", body=json.dumps({"chartKey": chart, "concerns": ["career"]})))
    chk("시크릿 없이도 주문(결제창용)", st == 200 and one and one.get("amount") == 3900 and one.get("payReady") is False, one)
    body, headers = return_form(one)
    st, hd, _, _ = parse(call(ctx, "/api/return", body=body, headers=headers))
    chk("시크릿 없으면 승인하지 않음", "code=not_configured" in hd.get("location", ""), hd.get("location"))
    st, _, v, _ = parse(call(ctx, "/api/verify", body=json.dumps({"token": "v1." + chart + ".career.abc.def.0123"})))
    chk("시크릿 없으면 검증 불가(503)", st == 503, st)

    # 되돌아갈 주소가 남의 사이트면 무신당으로
    ctx = vm_worker(np=dict())
    st, _, one, _ = parse(call(ctx, "/api/order", body=json.dumps({"chartKey": chart, "concerns": ["career"], "ret": "https://evil.example/x"})))
    np2 = dict()
    body, headers = return_form(one, auth_code="9999")
    st, hd, _, _ = parse(call(ctx, "/api/return", body=body, headers=headers))
    chk("남의 주소로 되돌리지 않음", hd.get("location", "").startswith("https://musindang.com/"), hd.get("location"))

    print("\n결과: %d개 확인, 실패 %d개" % (checks, len(fails)))
    if fails:
        for f in fails:
            print("  - " + f)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
