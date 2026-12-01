#!/usr/bin/env python3
"""
결과지 PDF 인쇄 검증 — Worker가 받을 HTML을 그대로 뽑아, Worker의 PRINT_CSS를 얹고
로컬 Chromium으로 A4 PDF를 만들어 본다. (Cloudflare Browser Run 대신 같은 Chromium 계열)

확인: 인쇄본에서 내용이 보이는가(스크롤 애니메이션 때문에 사라지지 않는가),
      버튼·입력칸이 빠지는가, 페이지가 몇 장인가.

사용: python3 worker/test/musindang-pdf-check.py
"""
import json
import os
import re
import subprocess
import sys
import time
import urllib.request

ROOT = "/workspace/projects/calc-hub/musindang"
WORKER = os.path.join(ROOT, "worker", "index.js")
PORT = 8837
BASE = "http://127.0.0.1:%d" % PORT
OUT = "/workspace/downloads"

_LIBS = "/workspace/tmp/libs/root"
if os.path.isdir(_LIBS):
    os.environ["LD_LIBRARY_PATH"] = ":".join([
        os.path.join(_LIBS, "usr/lib/x86_64-linux-gnu"),
        os.path.join(_LIBS, "lib/x86_64-linux-gnu"),
        os.environ.get("LD_LIBRARY_PATH", ""),
    ])

src = open(WORKER, encoding="utf-8").read()
m = re.search(r"const PRINT_CSS = `(.*?)`;", src, re.S)
if not m:
    print("PRINT_CSS를 찾지 못했다")
    sys.exit(2)
PRINT_CSS = m.group(1)

srv = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "--bind", "127.0.0.1"],
                       cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
for _ in range(50):
    try:
        urllib.request.urlopen(BASE + "/index.html", timeout=0.5)
        break
    except Exception:
        time.sleep(0.1)

fail = 0


def chk(label, ok, detail=""):
    global fail
    if not ok:
        fail += 1
    print(("PASS " if ok else "FAIL ") + label + ((" | " + str(detail)) if detail else ""))


try:
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 390, "height": 844}, locale="ko-KR", timezone_id="Asia/Seoul")
        page = ctx.new_page()
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)))
        page.goto(BASE + "/index.html", wait_until="networkidle")

        # 유료 모드 + 산 고민 하나 → 결과지
        page.evaluate("""() => {
            MUSINDANG.config.ANALYZE_MS = 20;
            MUSINDANG.setPaywall(true);
            MUSINDANG.run({name:'성윤', gender:'male', calendar:'solar', isLeap:false,
                           year:2001, month:8, day:19, hourIndex:4, hourUnknown:false,
                           concern:'career', question:'이직이 잘 될까요?'});
        }""")
        page.wait_for_selector("#screenResult.is-active .closing", timeout=15000)
        page.wait_for_timeout(1200)
        page.evaluate("""() => {
            window.__sent = null;
            const Orig = window.XMLHttpRequest;
            window.XMLHttpRequest = function () {
                const x = new Orig();
                x.send = function (body) { window.__sent = body; };
                return x;
            };
            MUSINDANG.config.RECEIPT_URL = 'https://musindang.com/api/receipt';
            MUSINDANG.grantSet(['career'], { item: 'one', orderId: 'MD20261202-A1B2C3', verified: true, token: 'v1.c1a2b3c4d5e6f7089.career.mx4v.mo.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' });
            MUSINDANG.sendReceipt('buyer@example.com');
        }""")
        page.wait_for_timeout(300)
        sent = page.evaluate("window.__sent")
        chk("결과지 HTML을 잡았다", bool(sent) and "print-doc" in str(sent))
        payload = json.loads(sent)
        html = payload["html"]
        chk("html 길이", len(html) > 5000, len(html))
        chk("인쇄본에 버튼 숨김 대상이 포함됨(원본 html)", 'data-act="receipt"' in html)
        chk("원본 html에 .reveal 있음", 'class="section reveal"' in html or 'reveal' in html)

        # 인쇄용 문서로 다시 열고 PDF를 만든다
        print_page = ctx.new_page()
        print_page.set_content(html, wait_until="networkidle")
        print_page.add_style_tag(content=PRINT_CSS)
        print_page.emulate_media(media="print")
        print_page.wait_for_timeout(500)

        # 인쇄본에서 보여야/숨어야 하는 것
        shown = print_page.evaluate("""() => {
            const vis = (sel) => {
                const el = document.querySelector(sel);
                if (!el) return null;
                /* 실제로 그려지는지(조상이 display:none이면 client rect가 없다) */
                if (el.getClientRects().length === 0) return false;
                const s = getComputedStyle(el);
                return s.visibility !== 'hidden' && parseFloat(s.opacity) > 0.5;
            };
            return {
                hero: vis('.hero-title'),
                firstSection: vis('.section'),
                closing: vis('.closing'),
                receiptBtn: vis('.receipt .btn'),
                closingActions: vis('.closing-actions'),
                printDocBg: getComputedStyle(document.body).backgroundColor,
                barH: (() => { const b = document.querySelector('.bar'); return b ? b.getBoundingClientRect().height : null; })()
            };
        }""")
        chk("인쇄본: 제목 보임", shown["hero"] is True, shown["hero"])
        chk("인쇄본: 본문 섹션 보임(애니메이션 풀림)", shown["firstSection"] is True, shown["firstSection"])
        chk("인쇄본: 마무리 보임", shown["closing"] is True, shown["closing"])
        chk("인쇄본: 메일 버튼 숨김", shown["receiptBtn"] is False, shown["receiptBtn"])
        chk("인쇄본: 공유/다시보기 버튼 숨김", shown["closingActions"] is False, shown["closingActions"])
        chk("인쇄본: 막대 높이 확정", (shown["barH"] or 0) > 2, shown["barH"])

        pdf_path = os.path.join(OUT, "musindang_result_preview.pdf")
        print_page.pdf(path=pdf_path, format="a4", print_background=True,
                       margin={"top": "12mm", "bottom": "16mm", "left": "10mm", "right": "10mm"})
        size = os.path.getsize(pdf_path)
        chk("PDF 생성", size > 50000, "%d bytes" % size)
        print("PDF:", pdf_path)
        print("페이지 오류:", errs[:3])
        b.close()
finally:
    srv.terminate()

print()
print("실패 %d건" % fail)
sys.exit(1 if fail else 0)
