#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""무신당 결과지 잠금/해제 렌더 검증 (로컬 · V8)

앱 JS를 그대로 돌려(브라우저 없이 DOM만 스텁) 다음을 확인한다.
  1. 미결제 상태 — 유료 본문(三~八)이 결과지 HTML에 아예 실리지 않는가
     (예전에는 CSS로만 가려 소스 보기로 점수·판정이 읽혔다)
  2. 저장소를 손으로 고쳐 verified:false 기록을 만들어도 잠겨 있는가
  3. 서버 확인을 마친 기록(verified:true, /api/verify 응답)만 열리는가
  4. 무료 모드(PAYWALL_ENABLED=false)에서 三~八이 정상적으로 그려지는가 — 렌더 회귀 확인

사용: python3 worker/test/musindang-render-check.py
"""
import importlib.util
import json
import os
import sys

from py_mini_racer import py_mini_racer

HERE = os.path.dirname(os.path.abspath(__file__))
LEGACY = os.path.join(HERE, "musindang-receipt-check.py")

_spec = importlib.util.spec_from_file_location("md_legacy_stub", LEGACY)
_legacy = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_legacy)
STUBS = _legacy.STUBS
ROOT = _legacy.ROOT

fails = []
checks = 0


def chk(label, cond, extra=""):
    global checks
    checks += 1
    print(("  ok  " if cond else "  FAIL ") + label + (("  →  " + str(extra)) if extra and not cond else ""))
    if not cond:
        fails.append(label)


INPUT = {
    "name": "김민서", "gender": "female", "calendar": "solar", "isLeap": False,
    "year": 1995, "month": 4, "day": 17, "hourIndex": 5, "hourUnknown": False,
    "concern": "career", "question": "지금 하려는 일이나 이직이 잘 풀릴까요?",
}


def load():
    """앱 다섯 스크립트를 싣고, 테스트용으로 IIFE 안쪽 손잡이만 꺼내 둔다(배포 코드는 그대로)."""
    ctx = py_mini_racer.MiniRacer()
    ctx.eval(STUBS)
    for f in ["js/lunar.js", "js/data.js", "js/engine.js", "js/unlock.js"]:
        ctx.eval(open(os.path.join(ROOT, f), encoding="utf-8").read())
    src = open(os.path.join(ROOT, "js/app.js"), encoding="utf-8").read()
    hook = ("\n  window.__test = { run: runAnalysis, state: state, render: renderResult,"
            " isOpenNow: isOpenNow, U: U, CONFIG: CONFIG };\n")
    i = src.rindex("})();")
    src = src[:i] + hook + src[i:]
    ctx.eval(src)
    ctx.eval("__flushTimers();")
    return ctx


def analyze(ctx):
    ctx.eval("""
      Object.assign(__test.state.input, %s);
      __test.CONFIG.ANALYZE_MS = 1;
      __test.run();
      __flushTimers();
    """ % json.dumps(INPUT))
    return ctx.eval("document.querySelector('#resultBody').innerHTML")


def main():
    print("무신당 결과지 잠금/해제 렌더 검증\n")
    ctx = load()

    print("[1] 미결제 상태")
    html = analyze(ctx)
    chk("결과지가 그려짐", "hero-title" in html)
    chk("무료 구간(一·二)은 그대로", "사주 원국" in html and "오행의 무게" in html)
    chk("잠금 카드가 섬", 'class="gate-lock"' in html)
    chk("유료 본문 gate-inner 없음", "gate-inner" not in html)
    chk("三 점수 게이지 없음", 'class="gauge"' not in html)
    chk("五 월운 차트 없음", "moneyChart" not in html)
    chk("六 개운 처방 본문 없음", "빈 기운을 채우는 법" not in html)
    chk("七 대운 본문 없음", "10년의 계절" not in html)
    chk("八 직답 본문 없음", "직접 물은 문" not in html and "직접 물은 말에 대한 답" not in html)
    chk("열람권 없음 판정", ctx.eval("__test.isOpenNow()") is False)
    ck = ctx.eval("__test.state.chartKey")
    print("      chartKey:", ck)

    print("\n[2] 저장소 위조 (verified:false)")
    ctx.eval("""
      var rec = {}; rec[%s + ':career'] = { ts: Date.now(), orderId: 'MDFAKE01', item: 'one', token: '', verified: false };
      localStorage.setItem('musindang.unlocked.v1', JSON.stringify(rec));
      __test.render(__test.state.chart);
    """ % json.dumps(ck))
    html = ctx.eval("document.querySelector('#resultBody').innerHTML")
    chk("위조 기록으로는 열리지 않음", ctx.eval("__test.isOpenNow()") is False)
    chk("본문이 여전히 없음", "gate-inner" not in html and "moneyChart" not in html)
    chk("잠금 카드는 그대로", 'class="gate-lock"' in html)

    print("\n[3] 서버 확인을 마친 기록 (verified:true)")
    ctx.eval("""
      __test.U.markVerified(%s, ['career'], { orderId: 'MDREAL01', item: 'one',
        token: 'v1.' + %s + '.career.mib2x9.MDREAL01.0123456789abcdef0123456789abcdef' });
      __test.render(__test.state.chart);
    """ % (json.dumps(ck), json.dumps(ck)))
    html = ctx.eval("document.querySelector('#resultBody').innerHTML")
    chk("이제 열린다", ctx.eval("__test.isOpenNow()") is True)
    chk("三 본문·게이지 그려짐", "gate-inner" in html and 'class="gauge"' in html)
    chk("五 월운 차트 그려짐", "moneyChart" in html)
    chk("六 개운 처방 그려짐", "빈 기운을 채우는 법" in html)
    chk("七 대운 그려짐", "10년의 계절" in html)
    chk("八 직답 그려짐", "직접 물은 말에 대한 답" in html)
    chk("잠금 카드 사라짐", 'class="gate-lock"' not in html)
    chk("중첩 잠금(is-locked) 없음", "is-locked" not in html)

    print("\n[4] 무료 모드 (PAYWALL_ENABLED=false) 렌더 회귀")
    ctx2 = load()
    ctx2.eval("__test.CONFIG.PAYWALL_ENABLED = false;")
    html = analyze(ctx2)
    chk("무료 모드에서 三~八 전부 그려짐",
        "moneyChart" in html and "10년의 계절" in html and "직접 물은 말에 대한 답" in html)
    chk("무료 모드에 잠금 카드 없음", 'class="gate-lock"' not in html)

    print("\n결과: %d개 확인, 실패 %d개" % (checks, len(fails)))
    if fails:
        for f in fails:
            print("  - " + f)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
