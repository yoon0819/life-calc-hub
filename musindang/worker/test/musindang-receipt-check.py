#!/usr/bin/env python3
"""
무신당 결과지 PDF 메일 발송 준비 — 회귀 검증 (py-mini-racer / V8)

node가 없는 환경이라 브라우저 없이 V8로 musindang의 JS를 그대로 돌린다.
DOM은 최소 스텁으로 대신한다(화면 조작이 아니라 렌더 결과 문자열을 보는 검증).

확인하는 것
  1. js/app.js·unlock.js·engine.js·data.js 가 예외 없이 로드되고
     무료 모드 결과지가 그대로 그려지는가 (기존 동작 회귀 없음)
  2. 결과지에 '결과지 PDF로 받기' 버튼과 메일 입력칸 자리가 있는가
  3. Worker가 발급하는 형식의 토큰을 앱 파서가 그대로 받아들이는가
     (v1.<chartKey>.<고민들>.<시각36>.<주문번호>.<서명32>)
  4. RECEIPT_URL이 비어 있을 때 아무것도 보내지 않고 안내만 하는가
  5. RECEIPT_URL이 있을 때 결과지 HTML을 실어 POST하고,
     이메일 주소를 localStorage·주소 어디에도 남기지 않는가
  6. 유료 모드 잠금 판정(열람권) 로직이 그대로인가

사용: python3 worker/test/musindang-receipt-check.py
"""
import json
import os
import re
import sys

from py_mini_racer import py_mini_racer

ROOT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                    "projects", "calc-hub", "musindang")
if not os.path.isdir(ROOT):
    ROOT = "/workspace/projects/calc-hub/musindang"

fail = 0


def chk(label, ok, detail=""):
    global fail
    if not ok:
        fail += 1
    print(("PASS " if ok else "FAIL ") + label + ((" | " + str(detail)) if detail else ""))


STUBS = r"""
/* ---------- 최소 DOM 스텁 ---------- */
var window = this;
var __toasts = [];

function El(tag) {
  this.tagName = String(tag || 'div').toUpperCase();
  this.children = [];
  this.attributes = {};
  this.style = {};
  this.dataset = {};
  this.listeners = {};
  this._html = '';
  this.textContent = '';
  this.value = '';
  this.hidden = false;
  this.disabled = false;
  this.checked = false;
  this.offsetTop = 0;
  this.parentElement = null;
  var cls = {};
  this.classList = {
    add: function (c) { cls[c] = true; },
    remove: function (c) { delete cls[c]; },
    toggle: function (c, on) { if (on === undefined) { cls[c] ? delete cls[c] : cls[c] = true; } else { on ? cls[c] = true : delete cls[c]; } },
    contains: function (c) { return !!cls[c]; }
  };
}
El.prototype.setAttribute = function (k, v) { this.attributes[k] = String(v); };
El.prototype.getAttribute = function (k) { return this.attributes.hasOwnProperty(k) ? this.attributes[k] : null; };
El.prototype.addEventListener = function (t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); };
El.prototype.removeEventListener = function (t, f) {
  var a = this.listeners[t] || []; var i = a.indexOf(f); if (i >= 0) a.splice(i, 1);
};
El.prototype.appendChild = function (c) { c.parentElement = this; this.children.push(c); return c; };
El.prototype.querySelector = function () { return null; };
El.prototype.querySelectorAll = function () { return []; };
El.prototype.focus = function () { window.__focused = this; };
El.prototype.blur = function () {};
El.prototype.closest = function () { return null; };
El.prototype.scrollTo = function () {};
El.prototype.dispatchEvent = function () { return true; };
Object.defineProperty(El.prototype, 'innerHTML', {
  get: function () { return this._html; },
  set: function (v) { this._html = String(v); }
});

var __els = {};
function el(id) { if (!__els[id]) __els[id] = new El(id); return __els[id]; }

var __sheet = { href: 'https://musindang.com/css/style.css' };

var document = {
  readyState: 'complete',
  documentElement: new El('html'),
  body: new El('body'),
  createElement: function (t) { return new El(t); },
  addEventListener: function () {},
  querySelector: function (sel) {
    if (sel.indexOf('link[rel="stylesheet"]') === 0) return __sheet;
    if (sel.charAt(0) === '#') return el(sel.slice(1).split(' ')[0].split('.')[0]);
    return el('sel:' + sel);
  },
  querySelectorAll: function () { return []; }
};
document.body.querySelector = function () { return null; };
document.body.querySelectorAll = function () { return []; };

var location = {
  origin: 'https://musindang.com', pathname: '/', search: '', hash: '',
  href: 'https://musindang.com/', hostname: 'musindang.com',
  protocol: 'https:'
};
var history = { replaceState: function () {} };
var navigator = { share: null, clipboard: null, userAgent: 'v8' };
var __ls = {};
var localStorage = {
  getItem: function (k) { return __ls.hasOwnProperty(k) ? __ls[k] : null; },
  setItem: function (k, v) { __ls[k] = String(v); },
  removeItem: function (k) { delete __ls[k]; }
};
var performance = { now: function () { return Date.now(); } };
var requestAnimationFrame = function (fn) { return fn(Date.now() + 100000); };
var cancelAnimationFrame = function () {};
var __timers = [];
var setTimeout = function (fn) { __timers.push(fn); return __timers.length; };
var clearTimeout = function () {};
var setInterval = function () { return 0; };
var clearInterval = function () {};
function __flushTimers() { var n = 0; while (__timers.length && n < 500) { var f = __timers.shift(); n++; f(); } return n; }
var Event = function (t) { this.type = t; };

/* XHR 스텁 — 보낸 본문을 붙잡아 둔다 */
var __xhrs = [];
function XMLHttpRequest() {
  this.status = 0; this.responseText = ''; this.onload = null; this.onerror = null;
  this.headers = {};
  this.open = function (m, u) { this.method = m; this.url = u; };
  this.setRequestHeader = function (k, v) { this.headers[k.toLowerCase()] = v; };
  this.send = function (body) { this.body = body; __xhrs.push(this); };
}
function __respond(i, status, obj) {
  var x = __xhrs[i];
  x.status = status; x.responseText = JSON.stringify(obj);
  if (x.onload) x.onload();
}
var __idx = 0;
function __respondNext(status, obj) { __respond(__idx++, status, obj); }
"""


def load(js_files):
    ctx = py_mini_racer.MiniRacer()
    ctx.eval(STUBS)
    for f in js_files:
        path = os.path.join(ROOT, f)
        with open(path, encoding="utf-8") as fh:
            src = fh.read()
        try:
            ctx.eval(src)
        except Exception as e:  # noqa: BLE001
            print("LOAD FAIL", f, e)
            raise
    return ctx


def main():
    print("ROOT:", ROOT)
    ctx = load(["js/lunar.js", "js/data.js", "js/engine.js", "js/unlock.js", "js/app.js"])

    chk("다섯 스크립트가 예외 없이 로드됨", True)
    ctx.eval("__flushTimers();")

    # ---------- 1) 무료 모드 결과지 ----------
    ctx.eval("""
      MUSINDANG.config.ANALYZE_MS = 1;
      MUSINDANG.run({ name: '성윤', gender: 'male', calendar: 'solar', isLeap: false,
                      year: 2001, month: 8, day: 19, hourIndex: 4, hourUnknown: false,
                      concern: 'career', question: '이직이 잘 될까요?' });
      __flushTimers();
    """)
    html = ctx.eval("document.querySelector('#resultBody').innerHTML")
    chk("free-mode: 결과지가 그려짐(hero)", "hero-title" in html)
    chk("free-mode: 월운 그래프 있음", "moneyChart" in html or "bar-col" in html)
    chk("free-mode: 직답 섹션 있음", "직접 물은 문" in html or "secAsk" in html)
    chk("free-mode: 새 버튼 자리 있음", 'data-act="receipt"' in html and "결과지 PDF로 받기" in html)
    chk("free-mode: 메일 입력칸은 접힌 채(hidden)", 'class="receipt-form" hidden' in html)
    chk("free-mode: 개인정보 문구 있음", "저장하지 않는다" in html)
    chk("free-mode: 잠금 카드가 없음(무료)", "is-locked" not in ctx.eval("document.documentElement.attributes['data-paywall'] || ''"))

    paywall_attr = ctx.eval("document.documentElement.getAttribute('data-paywall')")
    chk("free-mode: data-paywall=off", paywall_attr == "off", paywall_attr)

    # ---------- 2) 열람권·토큰 (기존 로직 회귀) ----------
    ctx.eval("""
      MUSINDANG.setPaywall(true);
      __flushTimers();
      MUSINDANG.grantSet(['career'], { item: 'one', orderId: 'MD20261202-A1B2C3', verified: true });
    """)
    chk("paywall: 산 고민이 열림", ctx.eval("MUSINDANG.isUnlocked('career')") is True)
    chk("paywall: 안 산 고민은 잠김", ctx.eval("MUSINDANG.isUnlocked('love')") is False)
    client_tok = ctx.eval("MUSINDANG.token()")
    parts = client_tok.split(".")
    chk("paywall: 토큰 6마디", len(parts) == 6, client_tok)
    chk("paywall: 토큰 chartKey 형식", bool(re.match(r"^c[0-9a-f]{16}$", parts[1])), parts[1])
    chk("paywall: 토큰 고민", parts[2] == "career", parts[2])
    chk("paywall: 토큰 주문번호", parts[4] == "MD20261202A1B2C3" or parts[4] == "MD20261202-A1B2C3", parts[4])

    html_paid = ctx.eval("document.querySelector('#resultBody').innerHTML")
    chk("paywall: 결과지에 잠금 카드", "gate-lock" in html_paid or "lock-inline" in html_paid)
    chk("paywall: 결과지에 버튼 유지", 'data-act="receipt"' in html_paid)

    # ---------- 3) Worker가 발급할 모양의 서명 토큰을 앱이 받아들이는가 ----------
    ck = parts[1]
    token_worker_style = "v1.%s.career-love.%s.MD20261202A1B2C3.%s" % (
        "c" + "ab12cd34ef567890", _b36(1764650000000)[:10],
        "a1b2c3d4e5f60718293a4b5c6d7e8f90")
    parsed = ctx.eval("JSON.stringify((function(t){var p = MD_UNLOCK.parseToken(t); return p ? {ck:p.chartKey, cs:p.concerns, at:p.issuedAt, oid:p.orderId, sig:p.sig} : null;})('%s'))" % token_worker_style)
    p = json.loads(parsed) if parsed and parsed != "null" else None
    chk("worker 토큰 모양을 앱 파서가 읽음", p is not None, token_worker_style)
    if p:
        chk("  · concerns 파싱", p["cs"] == ["career", "love"], p["cs"])
        chk("  · orderId 파싱", p["oid"] == "MD20261202A1B2C3", p["oid"])
        chk("  · 서명 32자 유지", len(p["sig"]) == 32, len(p["sig"]))
    # 서명 길이 32자를 넘기면? (앱은 512자까지만 보고 서명 내용은 검사하지 않는다)
    chk("앱 토큰 최대 길이 여유", ctx.eval("MD_UNLOCK.parseToken('v1.' + 'c'+'0'.repeat(16) + '.money.' + 'x'.repeat(12) + '.MD1.' + 'f'.repeat(32)) !== null") is True)

    # ---------- 4) 서버가 준 서명 토큰을 잃지 않는가 (메일 발송의 전제) ----------
    signed = token_worker_style.replace("c" + "ab12cd34ef567890", ck)
    ctx.eval("""
      MUSINDANG.grantSet(['career'], { item: 'one', orderId: 'MD20261202A1B2C3',
                                      verified: true, token: '%s' });
    """ % signed)
    kept = ctx.eval("MUSINDANG.token()")
    chk("서명 토큰이 저장되어 유지됨", kept == signed, kept)
    chk("  · 서명이 있는 토큰(비어 있지 않음)", kept.split(".")[5] != "", kept.split(".")[5])
    # 서명 없는(앱이 만든) 토큰은 서버가 거절하도록 그대로 남는다 — 덮어쓰지 않는다
    ctx.eval("""
      MUSINDANG.grantUnlock(MUSINDANG.chartKey(), 'love', { item: 'one', orderId: 'MD20261202A1B2C3' });
    """)
    after = ctx.eval("MUSINDANG.token()")
    chk("  · 새 고민을 더해도 서명 토큰 유지(안 덮어씀)", after.split(".")[5] != "", after)
    chk("  · 고민 목록은 늘어남", "love" in after.split(".")[2], after.split(".")[2])

    # ---------- 5) RECEIPT_URL 없음 → 아무것도 보내지 않음 ----------
    res = ctx.eval("MUSINDANG.sendReceipt('buyer@example.com')")
    chk("RECEIPT_URL 없음: 전송 안 함", res is False)
    chk("RECEIPT_URL 없음: XHR 0건", ctx.eval("__xhrs.length") == 0, ctx.eval("__xhrs.length"))
    chk("RECEIPT_URL 없음: 안내 문구", "준비 중" in ctx.eval("document.querySelector('#toast').textContent"))

    # ---------- 5) RECEIPT_URL 있음 → 결과지 HTML을 실어 POST ----------
    ctx.eval("MUSINDANG.config.RECEIPT_URL = 'https://musindang.com/api/receipt';")
    # 잘못된 주소는 보내지 않는다
    bad = ctx.eval("MUSINDANG.sendReceipt('not-an-email')")
    chk("잘못된 메일: 전송 안 함", bad is False and ctx.eval("__xhrs.length") == 0)

    ok = ctx.eval("MUSINDANG.sendReceipt('buyer@example.com')")
    chk("정상: 전송 시작", ok is True)
    n = ctx.eval("__xhrs.length")
    chk("정상: XHR 1건", n == 1, n)
    body = json.loads(ctx.eval("__xhrs[0].body"))
    url = ctx.eval("__xhrs[0].url")
    chk("정상: 주소가 RECEIPT_URL", url == "https://musindang.com/api/receipt", url)
    chk("정상: email 실림", body.get("email") == "buyer@example.com")
    chk("정상: token 실림", body.get("token", "").startswith("v1."), body.get("token", "")[:20])
    chk("정상: 결과지 html 실림", "hero-title" in body.get("html", "") and "print-doc" in body.get("html", ""))
    chk("정상: 인쇄용 head(base+stylesheet)", "<base href=\"https://musindang.com/\">" in body.get("html", "") and "css/style.css" in body.get("html", ""))
    chk("정상: link는 우리 도메인", str(body.get("link", "")).startswith("https://musindang.com/"), body.get("link"))
    chk("정상: body에 메일 주소 1회만(email 필드)", json.dumps(body).count("buyer@example.com") == 1)

    ls = ctx.eval("localStorage.getItem('musindang.unlocked.v1') || ''")
    chk("이메일이 localStorage에 없음", "buyer@example.com" not in ls)
    chk("이메일이 주소(hash)에 없음", "buyer@example.com" not in ctx.eval("location.hash"))
    chk("이메일이 저장 입력값에 없음", "buyer@example.com" not in (ctx.eval("localStorage.getItem('musindang.input.v1') || ''")))

    # 성공 응답 → 입력칸 비우고 접는다
    ctx.eval("__respondNext(200, {ok:true, sentTo:'b***@example.com'})")
    chk("성공: 입력칸 비움", ctx.eval("document.querySelector('#inpReceiptEmail').value") == "")
    chk("성공: 안내 문구", "메일로 보냈다" in ctx.eval("document.querySelector('#toast').textContent"))
    chk("성공: busy 해제", ctx.eval("MUSINDANG.sendReceipt('buyer@example.com')") is True)  # 다시 보낼 수 있어야 한다

    # 실패 응답 → 안내만, 예외 없음
    ctx.eval("__respondNext(429, {ok:false, error:'too_many_receipts'})")
    chk("실패(429): 안내", "여러 번" in ctx.eval("document.querySelector('#toast').textContent"))

    # ---------- 6) 결과지 다시 그려도 깨지지 않는가 ----------
    ctx.eval("MUSINDANG.switchConcern('love'); __flushTimers();")
    html2 = ctx.eval("document.querySelector('#resultBody').innerHTML")
    chk("고민 전환 후에도 렌더 정상", "hero-title" in html2 and 'data-act="receipt"' in html2)
    ctx.eval("MUSINDANG.setPaywall(false); __flushTimers();")
    chk("무료로 되돌려도 정상", "hero-title" in ctx.eval("document.querySelector('#resultBody').innerHTML"))

    print()
    print("실패 %d건" % fail)
    return 1 if fail else 0


def _b36(n):
    digits = "0123456789abcdefghijklmnopqrstuvwxyz"
    if n == 0:
        return "0"
    out = ""
    while n:
        n, r = divmod(n, 36)
        out = digits[r] + out
    return out


if __name__ == "__main__":
    sys.exit(main())
