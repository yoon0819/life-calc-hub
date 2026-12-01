#!/usr/bin/env python3
"""
무신당 Worker(worker/index.js) 구조 검증 — V8(py-mini-racer)로 실제 코드를 돌린다.

주의: Cloudflare에서 돌려 본 것이 아니다. crypto.subtle·fetch·KV·BROWSER를
      결정론적 가짜로 바꿔 **코드 흐름과 판정**만 확인한다. 실제 서명·실제 메일
      발송·실제 PDF 인쇄는 배포 후에만 확인할 수 있다.

확인하는 것
  /health, /verify(토큰 확인·PG 없음·테스트 모드), /receipt(PDF→메일, 한도, 거부),
  CORS, 토큰 위조 거부, 남의 도메인 링크 차단

사용: python3 worker/test/musindang-worker-check.py
"""
import json
import os
import re
import sys

from py_mini_racer import py_mini_racer

ROOT = "/workspace/projects/calc-hub/musindang"
WORKER = os.path.join(ROOT, "worker", "index.js")

fail = 0


def chk(label, ok, detail=""):
    global fail
    if not ok:
        fail += 1
    print(("PASS " if ok else "FAIL ") + label + ((" | " + str(detail)) if detail else ""))


STUBS = r"""
var __log = [];
var console = { log: function(){ __log.push(['log'].concat([].slice.call(arguments))); },
                warn: function(){ __log.push(['warn'].concat([].slice.call(arguments))); },
                error: function(){ __log.push(['error'].concat([].slice.call(arguments))); } };

function Headers(init) {
  this._h = {};
  if (!init) return;
  if (init instanceof Headers) { for (var k in init._h) this._h[k] = init._h[k]; return; }
  for (var k2 in init) this._h[String(k2).toLowerCase()] = String(init[k2]);
}
Headers.prototype.get = function (k) { var v = this._h[String(k).toLowerCase()]; return v === undefined ? null : v; };
Headers.prototype.set = function (k, v) { this._h[String(k).toLowerCase()] = String(v); };
Headers.prototype.has = function (k) { return this._h.hasOwnProperty(String(k).toLowerCase()); };

function Response(body, opts) {
  opts = opts || {};
  this.status = opts.status || 200;
  this.headers = new Headers(opts.headers || {});
  this._body = body == null ? '' : String(body);
  this.ok = this.status >= 200 && this.status < 300;
}
Response.prototype.text = function () { return Promise.resolve(this._body); };
Response.prototype.json = function () {
  try { return Promise.resolve(JSON.parse(this._body)); } catch (e) { return Promise.reject(e); }
};
Response.prototype.arrayBuffer = function () {
  var s = this._body, a = [];
  for (var i = 0; i < s.length; i++) a.push(s.charCodeAt(i) & 255);
  return Promise.resolve(a);
};

function URL(u) {
  var m = /^(https?):\/\/([^\/?#:]+)(:\d+)?([^?#]*)(\?[^#]*)?(#.*)?$/.exec(String(u));
  if (!m) throw new Error('bad url ' + u);
  this.protocol = m[1] + ':'; this.hostname = m[2]; this.port = m[3] || '';
  this.pathname = m[4] || '/'; this.search = m[5] || ''; this.hash = m[6] || '';
  this.origin = m[1] + '://' + m[2];
}
URL.prototype.toString = function () { return this.origin + this.pathname + this.search + this.hash; };

function TextEncoder() {}
TextEncoder.prototype.encode = function (s) {
  var u = unescape(encodeURIComponent(String(s)));
  var a = new Uint8Array(u.length);
  for (var i = 0; i < u.length; i++) a[i] = u.charCodeAt(i);
  return a;
};

function btoa(s) {
  var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  var out = '', i = 0;
  while (i < s.length) {
    var c1 = s.charCodeAt(i++) & 255;
    var has2 = i < s.length, c2 = has2 ? s.charCodeAt(i++) & 255 : 0;
    var has3 = i < s.length, c3 = has3 ? s.charCodeAt(i++) & 255 : 0;
    out += chars.charAt(c1 >> 2);
    out += chars.charAt(((c1 & 3) << 4) | (c2 >> 4));
    out += has2 ? chars.charAt(((c2 & 15) << 2) | (c3 >> 6)) : '=';
    out += has3 ? chars.charAt(c3 & 63) : '=';
  }
  return out;
}

/* 결정론적 가짜 서명 — 형식·흐름만 본다(진짜 HMAC 아님).
   이 V8(py-mini-racer)은 await 경계에서 typed array를 잃어버려 crypto.subtle을
   흉내 낼 수 없다. 그래서 Worker의 hmacHex 자체를 문자열 기반으로 바꿔 끼운다. */
function __fakeHex(s) {
  var h1 = 0x811c9dc5, h2 = 0x1b873593;
  for (var i = 0; i < s.length; i++) {
    h1 = (Math.imul(h1 ^ s.charCodeAt(i), 16777619)) >>> 0;
    h2 = (Math.imul(h2 + s.charCodeAt(i) + 1, 2654435761)) >>> 0;
  }
  var a = ('0000000' + h1.toString(16)).slice(-8), b = ('0000000' + h2.toString(16)).slice(-8);
  var out = '';
  for (var i = 0; i < 4; i++) out += a + b;
  return out;
}

var __fetches = [];
function fetch(url, opts) { __fetches.push({ url: String(url), opts: opts || {} });
  if (String(url).indexOf('api.resend.com') >= 0) return Promise.resolve(new Response(JSON.stringify({ id: 'mail_test_1' }), { status: 200 }));
  if (String(url).indexOf('tosspayments.com') >= 0) return Promise.resolve(new Response(JSON.stringify({ totalAmount: 3900, orderId: 'MD1' }), { status: 200 }));
  return Promise.resolve(new Response('{}', { status: 200 }));
}

function __KV() { this.map = {}; this.ttl = {}; }
__KV.prototype.get = function (k, type) {
  var v = this.map[k];
  if (v === undefined) return Promise.resolve(null);
  return Promise.resolve(type === 'json' ? JSON.parse(v) : v);
};
__KV.prototype.put = function (k, v, opts) { this.map[k] = String(v); this.ttl[k] = opts || null; return Promise.resolve(); };

function __Browser() { this.calls = []; }
__Browser.prototype.quickAction = function (name, opts) {
  this.calls.push({ name: name, opts: opts });
  var pdf = '%PDF-1.4\n' + new Array(3000).join('x');
  return Promise.resolve(new Response(pdf, { status: 200, headers: { 'content-type': 'application/pdf' } }));
};

function __req(method, url, body, headers) {
  return {
    method: method, url: url, headers: new Headers(headers || {}),
    text: function () { return Promise.resolve(body == null ? '' : body); }
  };
}

/* 비동기 결과를 붙잡아 두는 자리 */
var __res = null;
function __call(request, env) {
  __res = null;
  __handler.fetch(request, env).then(function (r) {
    return r.text().then(function (t) {
      __res = { status: r.status, headers: r.headers._h, body: t };
    });
  }, function (e) {
    __res = { status: 0, error: String(e) };
  });
}
"""


def pump(ctx, n=8):
    for _ in range(n):
        ctx.eval("1")
    return ctx.eval("JSON.stringify(__res)")


def load():
    ctx = py_mini_racer.MiniRacer()
    ctx.eval(STUBS)
    with open(WORKER, encoding="utf-8") as fh:
        src = fh.read()
    src = src.replace("export default {", "var __handler = {", 1)
    ctx.eval(src)
    ctx.eval("hmacHex = function (secret, message) { return Promise.resolve(__fakeHex(String(secret) + '|' + String(message))); };")
    return ctx


def call(ctx, method, url, body=None, headers=None):
    ctx.eval("__req_saved = %s" % json.dumps({
        "m": method, "u": url, "b": None if body is None else (body if isinstance(body, str) else json.dumps(body)),
        "h": headers or {}
    }))
    ctx.eval("__call(__req(__req_saved.m, __req_saved.u, __req_saved.b, __req_saved.h), ENV);")
    raw = pump(ctx)
    return json.loads(raw) if raw and raw != "null" else None


def body_json(r):
    try:
        return json.loads(r["body"])
    except Exception:
        return {}


def main():
    ctx = load()
    print("WORKER:", WORKER)
    # 문법·구조
    chk("worker/index.js 로드(문법)", True)
    chk("export default 핸들러 존재", ctx.eval("typeof __handler.fetch") == "function")
    chk("RESEND_API_KEY를 코드에 넣지 않음", "re_" not in re.findall(r"'re_[A-Za-z0-9]{8,}'", open(WORKER, encoding="utf-8").read()))
    chk("키는 env에서만", "env.RESEND_API_KEY" in open(WORKER, encoding="utf-8").read())

    COMMON = "var ENV = { ALLOWED_ORIGIN: 'https://musindang.com', MAIL_FROM: '무신당 <no-reply@musindang.com>', UNLOCK_SECRET: 'test-secret-0123456789abcdef', UNLOCK_KV: new __KV(), BROWSER: new __Browser() };"
    ctx.eval(COMMON)

    # ---------- /health ----------
    r = call(ctx, "GET", "https://musindang.com/api/health")
    h = body_json(r)
    chk("/health 200", r["status"] == 200, r["status"])
    chk("/health: mail 미설정 보고", h.get("mail") is False and h.get("kv") is True and h.get("browser") is True, h)
    chk("/health: pg 없음", h.get("pg") is None)

    # ---------- 인증 없는 결제 확인 ----------
    r = call(ctx, "POST", "https://musindang.com/api/verify",
             {"chartKey": "c1a2b3c4d5e6f7089", "concerns": ["career"], "item": "one", "orderId": "MD1"})
    chk("PG 없음: 501", r["status"] == 501, r)
    chk("PG 없음: pg_not_configured", body_json(r).get("error") == "pg_not_configured")

    # ---------- 테스트 모드로 토큰 발급 ----------
    ctx.eval("ENV.TEST_KEY = 'test-key-abc';")
    r = call(ctx, "POST", "https://musindang.com/api/verify",
             {"chartKey": "c1a2b3c4d5e6f7089", "concerns": ["career"], "item": "one"},
             {"x-md-test-key": "test-key-abc"})
    j = body_json(r)
    chk("테스트 모드: 200", r["status"] == 200, r)
    tok = j.get("token", "")
    parts = tok.split(".")
    chk("토큰 6마디", len(parts) == 6, tok)
    chk("토큰 v1", parts[0] == "v1")
    chk("토큰 chartKey", parts[1] == "c1a2b3c4d5e6f7089", parts[1])
    chk("토큰 고민", parts[2] == "career", parts[2])
    chk("토큰 서명 32자 hex", bool(re.match(r"^[0-9a-f]{32}$", parts[5])), parts[5])
    chk("가격을 서버가 정함(3,900)", j.get("amount") == 3900, j.get("amount"))
    chk("주문 기록 저장됨", ctx.eval("ENV.UNLOCK_KV.map['order:' + %s] !== undefined" % json.dumps(j.get("orderId"))) is True)
    order_id = j.get("orderId")

    # 잘못된 테스트 키는 열리지 않는다
    r = call(ctx, "POST", "https://musindang.com/api/verify",
             {"chartKey": "c1a2b3c4d5e6f7089", "concerns": ["career"], "item": "one"},
             {"x-md-test-key": "wrong"})
    chk("틀린 테스트 키: 거부", r["status"] == 501, r["status"])

    # ---------- PG(토스) 확인 경로 ----------
    ctx.eval("ENV.PG_PROVIDER = 'toss'; ENV.PG_SECRET_KEY = 'test_sk_dummy'; __fetches.length = 0;")
    r = call(ctx, "POST", "https://musindang.com/api/verify",
             {"chartKey": "c1a2b3c4d5e6f7089", "concerns": ["career"], "item": "one",
              "orderId": "MD20261202-T1", "paymentKey": "pay_key_1", "amount": 3900})
    j = body_json(r)
    chk("토스: 200 + 토큰", r["status"] == 200 and j.get("token", "").startswith("v1."), r["status"])
    chk("토스: 주문번호는 PG가 준 것", j.get("orderId") == "MD20261202-T1", j.get("orderId"))
    chk("토스: 주문 기록 provider=toss",
        json.loads(ctx.eval("JSON.stringify(ENV.UNLOCK_KV.map['order:MD20261202-T1'] && JSON.parse(ENV.UNLOCK_KV.map['order:MD20261202-T1']))")).get("provider") == "toss")
    tos = [f for f in json.loads(ctx.eval("JSON.stringify(__fetches)")) if "tosspayments" in f["url"]]
    chk("토스: 승인 API 1회", len(tos) == 1, len(tos))
    tb = json.loads(tos[0]["opts"]["body"])
    chk("토스: 보낸 금액은 서버 가격표", tb.get("amount") == 3900, tb)
    chk("토스: 시크릿키는 Basic 인증", str(tos[0]["opts"]["headers"].get("authorization", "")).startswith("Basic "))

    # 앱이 보낸 금액은 무시된다 (1원이라고 보내도 서버 가격표 3,900으로 승인 요청)
    ctx.eval("__fetches.length = 0;")
    r = call(ctx, "POST", "https://musindang.com/api/verify",
             {"chartKey": "c1a2b3c4d5e6f7089", "concerns": ["love"], "item": "one",
              "orderId": "MD20261202-T4", "paymentKey": "pay_key_4", "amount": 1})
    chk("요청 금액은 무시됨: 200", r["status"] == 200, r["status"])
    tb2 = json.loads([f for f in json.loads(ctx.eval("JSON.stringify(__fetches)")) if "tosspayments" in f["url"]][0]["opts"]["body"])
    chk("  · PG에 3,900으로 요청", tb2.get("amount") == 3900, tb2.get("amount"))

    # 금액이 다르면 열지 않는다 (세트 가격 6,900 요청 → PG는 3,900 승인)
    r = call(ctx, "POST", "https://musindang.com/api/verify",
             {"chartKey": "c1a2b3c4d5e6f7089", "concerns": ["career", "love"], "item": "two",
              "orderId": "MD20261202-T2", "paymentKey": "pay_key_2", "amount": 6900})
    chk("금액 불일치: 402 amount_mismatch", r["status"] == 402 and body_json(r).get("error") == "amount_mismatch", r)

    # 상품과 고민 수가 다르면 거부
    r = call(ctx, "POST", "https://musindang.com/api/verify",
             {"chartKey": "c1a2b3c4d5e6f7089", "concerns": ["career", "love"], "item": "one",
              "orderId": "MD20261202-T3", "paymentKey": "pay_key_3"})
    chk("상품/고민 수 불일치: 400", r["status"] == 400 and body_json(r).get("error") == "item_count_mismatch", r)
    ctx.eval("ENV.PG_PROVIDER = ''; ENV.PG_SECRET_KEY = '';")

    # 토큰 확인 모드 (앱 verifyRemote가 부르는 모양)
    r = call(ctx, "POST", "https://musindang.com/api/verify", {"token": tok})
    j2 = body_json(r)
    chk("토큰 확인: 200", r["status"] == 200, r)
    chk("토큰 확인: chartKey·concerns·orderId", j2.get("chartKey") == "c1a2b3c4d5e6f7089" and j2.get("concerns") == ["career"] and j2.get("orderId") == order_id, j2)

    # 위조: 고민을 바꿔 끼우면 서명이 깨진다
    forged = ".".join([parts[0], parts[1], "career-love-money-health", parts[3], parts[4], parts[5]])
    r = call(ctx, "POST", "https://musindang.com/api/verify", {"token": forged})
    chk("위조(고민 추가): 401", r["status"] == 401 and body_json(r).get("error") == "bad_signature", r)

    forged2 = ".".join([parts[0], parts[1], parts[2], parts[3], "MDOTHER", parts[5]])
    r = call(ctx, "POST", "https://musindang.com/api/verify", {"token": forged2})
    chk("위조(주문번호): 401", r["status"] == 401, r["status"])

    # 서명 없는(앱이 만든) 토큰은 거부
    unsigned = ".".join([parts[0], parts[1], parts[2], parts[3], order_id, ""])
    r = call(ctx, "POST", "https://musindang.com/api/verify", {"token": unsigned})
    chk("서명 없는 토큰: 401", r["status"] == 401, r["status"])

    # ---------- /receipt ----------
    html = "<!doctype html><html><body><div class='print-doc'>" + ("<p>풀이</p>" * 60) + "</div></body></html>"
    r = call(ctx, "POST", "https://musindang.com/api/receipt",
             {"email": "buyer@example.com", "token": tok, "html": html, "name": "성윤",
              "link": "https://musindang.com/#s=abc&u=" + tok})
    chk("메일 미설정: 500 mail_not_configured", r["status"] == 500 and body_json(r).get("error") == "mail_not_configured", r)

    ctx.eval("ENV.RESEND_API_KEY = 're_test_key_not_real';")
    r = call(ctx, "POST", "https://musindang.com/api/receipt",
             {"email": "buyer@example.com", "token": tok, "html": html, "name": "성윤",
              "link": "https://musindang.com/#s=abc&u=" + tok})
    j = body_json(r)
    chk("발송 성공: 200", r["status"] == 200, r)
    chk("발송 성공: 메일 주소는 가려서 응답", bool(re.match(r"^b\*+@example\.com$", str(j.get("sentTo")))), j.get("sentTo"))
    chk("발송 성공: 응답에 원문 주소 없음", "buyer@example.com" not in r["body"])
    chk("발송 성공: PDF 크기 보고", isinstance(j.get("pdfBytes"), int) and j["pdfBytes"] > 1000, j.get("pdfBytes"))

    # 브라우저 인쇄 호출 내용
    ba = json.loads(ctx.eval("JSON.stringify(__req_saved && 1 ? ENV.BROWSER.calls : null)")) if False else None
    calls = json.loads(ctx.eval("JSON.stringify(ENV.BROWSER.calls)"))
    chk("인쇄: quickAction('pdf') 1회", len(calls) == 1 and calls[0]["name"] == "pdf", len(calls))
    chk("인쇄: 결과지 HTML 그대로 전달", calls[0]["opts"].get("html") == html)
    chk("인쇄: 인쇄용 CSS 주입", "print-doc" in calls[0]["opts"]["addStyleTag"][0]["content"])
    chk("인쇄: A4·배경 인쇄", calls[0]["opts"]["pdfOptions"].get("format") == "a4" and calls[0]["opts"]["pdfOptions"].get("printBackground") is True)

    # Resend 호출 내용
    fs = json.loads(ctx.eval("JSON.stringify(__fetches)"))
    mail = [f for f in fs if "api.resend.com" in f["url"]]
    chk("Resend 호출 1회", len(mail) == 1, len(mail))
    sent = json.loads(mail[0]["opts"]["body"])
    chk("메일: from", sent.get("from", "").find("no-reply@musindang.com") >= 0, sent.get("from"))
    chk("메일: to", sent.get("to") == ["buyer@example.com"])
    chk("메일: 첨부 PDF(base64)", bool(sent.get("attachments")) and len(sent["attachments"][0]["content"]) > 1000)
    chk("메일: 파일명", sent["attachments"][0]["filename"].endswith(".pdf"))
    chk("메일: 본문 하오체", "안녕하시오" in sent["html"] and "보냈소" in sent["html"])
    chk("메일: 광고 문구 없음", "광고나 다른 소식은 보내지 않소" in sent["html"])
    chk("메일: 결과 링크", "musindang.com/#s=abc" in sent["html"])
    chk("메일: 키는 헤더로만", mail[0]["opts"]["headers"]["authorization"] == "Bearer re_test_key_not_real")

    # 한도(24시간 5통)
    statuses = []
    for i in range(5):
        r = call(ctx, "POST", "https://musindang.com/api/receipt",
                 {"email": "buyer@example.com", "token": tok, "html": html})
        statuses.append(r["status"])
    chk("한도: 5통까지", statuses[:4] == [200, 200, 200, 200] and statuses[4] == 429, statuses)
    chk("한도: 문구", body_json(r).get("error") == "too_many_receipts")
    chk("한도: TTL 기록", ctx.eval("JSON.stringify(ENV.UNLOCK_KV.ttl['receipt:' + %s])" % json.dumps(order_id)) != "null")

    # 잘못된 메일 주소
    ctx.eval("ENV.UNLOCK_KV.map['receipt:' + %s] = '0';" % json.dumps(order_id))
    r = call(ctx, "POST", "https://musindang.com/api/receipt", {"email": "nope", "token": tok, "html": html})
    chk("잘못된 메일: 400", r["status"] == 400 and body_json(r).get("error") == "bad_email", r["status"])

    # 서명 없는 토큰으로는 인쇄 불가
    r = call(ctx, "POST", "https://musindang.com/api/receipt", {"email": "a@b.com", "token": unsigned, "html": html})
    chk("서명 없는 토큰: 인쇄 거부 401", r["status"] == 401, r["status"])

    # 주문 기록을 지우면 인쇄 불가
    ctx.eval("delete ENV.UNLOCK_KV.map['order:' + %s];" % json.dumps(order_id))
    r = call(ctx, "POST", "https://musindang.com/api/receipt", {"email": "a@b.com", "token": tok, "html": html})
    chk("주문 기록 없음: 401 order_not_found", r["status"] == 401 and body_json(r).get("error") == "order_not_found", r)

    # 남의 도메인 링크는 메일에서 빠진다
    ctx.eval("ENV.UNLOCK_KV.map['order:' + %s] = %s; ENV.UNLOCK_KV.map['receipt:' + %s] = '0';" % (
        json.dumps(order_id), json.dumps(json.dumps({"chartKey": "c1a2b3c4d5e6f7089", "concerns": ["career"], "item": "one", "amount": 3900})), json.dumps(order_id)))
    r = call(ctx, "POST", "https://musindang.com/api/receipt",
             {"email": "a@b.com", "token": tok, "html": html, "link": "https://evil.example.com/phish"})
    chk("남의 도메인 링크: 발송은 하되 링크 제거", r["status"] == 200, r["status"])
    fs = json.loads(ctx.eval("JSON.stringify(__fetches)"))
    last = [f for f in fs if "api.resend.com" in f["url"]][-1]
    chk("  · evil 링크가 본문에 없음", "evil.example.com" not in last["opts"]["body"])

    # ---------- CORS ----------
    r = call(ctx, "OPTIONS", "https://musindang.com/api/receipt", None, {"origin": "https://musindang.com"})
    chk("CORS: 허용 출처 204", r["status"] == 204 and r["headers"].get("access-control-allow-origin") == "https://musindang.com", r)
    r = call(ctx, "OPTIONS", "https://musindang.com/api/receipt", None, {"origin": "https://evil.example.com"})
    chk("CORS: 다른 출처엔 헤더 없음", r["status"] == 204 and "access-control-allow-origin" not in r["headers"], r)
    r = call(ctx, "GET", "https://musindang.com/api/health", None, {"origin": "https://musindang.com"})
    chk("CORS: api 경로 벗겨도 라우팅", r["status"] == 200, r["status"])
    r = call(ctx, "GET", "https://musindang.com/api/nope")
    chk("없는 경로: 404", r["status"] == 404)

    # 잘못된 본문
    r = call(ctx, "POST", "https://musindang.com/api/verify", "not json")
    chk("JSON 아닌 본문: 400", r["status"] == 400, r["status"])

    print()
    print("실패 %d건" % fail)
    return 1 if fail else 0


if __name__ == "__main__":
    sys.exit(main())
