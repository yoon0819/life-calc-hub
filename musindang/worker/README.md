# 무신당 결과지 PDF 메일 자동 발송 — 준비된 것과 남은 것

> 상태: **초안. 배포하지 않았고 Cloudflare에서는 실행해 본 적도 없다.** (2026-12-02 작성)
> 코드는 다 됐고, 워크스페이스에서 V8·Chromium으로 흐름·인쇄 결과를 돌려 확인했다(아래 '검증한 것 / 못 한 것').
> 진짜 HMAC·진짜 인쇄·진짜 메일은 배포 뒤에만 확인된다. 아래 절차를 한 번 밟아야 실제로 돈다 — 손이 익은 기준 40~60분이다.

---

## 먼저 정할 세 가지

- **PG(결제)**: 토스페이먼츠 / 포트원 / 다른 곳. → `worker/index.js`의 `confirmWithPg()`에서 토스만 초안이 있고 포트원은 비어 있다. PG를 정하기 전에는 `/verify`가 결제를 확인할 수 없어 **메일 발송도 시작되지 않는다**(테스트 모드 예외, 아래).
- **Resend 가입 여부**: 메일을 실제로 내보내려면 필요하다. 무료(하루 100통·월 3,000통)로 시작하면 되고, 도메인 `musindang.com` 인증에 DNS 레코드 3~4줄을 Cloudflare에 넣는다.
- **통신판매업 명의**: 아버지 사업자 명의로 신고·정산하는 안이 이미 정해져 있다(11-29 결정). 다만 `musindang.com` 도메인을 신고서에 추가하는 변경신고(15일 내, 0원)가 아직 안 됐다. 이게 없으면 돈을 받는 순간이 신고 누락이 된다.

---

## 무엇이 준비돼 있나

| 파일 | 하는 일 |
|---|---|
| `musindang/worker/index.js` | 결제 확인(`/verify`), 결과지 PDF 인쇄 + 메일 발송(`/receipt`), 상태 확인(`/health`) |
| `musindang/worker/wrangler.jsonc` | Worker 배포 설정 (KV·Browser Run 바인딩, `musindang.com/api/*` 라우트) |
| `musindang/.assetsignore` | `worker/` 소스가 정적 사이트로 공개되지 않게 제외 |
| `musindang/js/app.js` | `CONFIG.RECEIPT_URL`, `sendReceipt()`, 결과지의 「결과지 PDF로 받기」 버튼과 메일 주소 칸 |
| `musindang/css/style.css` | 그 버튼·입력칸 모양 (`.receipt*`) |
| `musindang/js/unlock.js` | 서버가 서명해 준 토큰을 잃지 않게 `grantUnlock(meta.token)` 한 갈래 추가 |

### 흐름

```
[앱] 결제 시트 → PAYWALL_URL(PG 결제창)
   ↓ PG 결제 완료, return 주소로 복귀
[앱] POST /verify { chartKey, concerns, item, orderId, paymentKey }
[Worker] PG 승인 조회 → 금액을 서버 가격표와 대조 → 주문 기록(KV) → HMAC 토큰 발급
   ↓ { ok, chartKey, concerns, orderId, token }
[앱] confirmPayment() → grantUnlock() → 그 자리에서 결과지가 열린다
   ↓ 사용자가 결과지에서 「PDF로 받기」 → 메일 주소 입력
[앱] POST /receipt { email, token, html, link }
[Worker] 토큰 서명·주문 대조 → 결과지 HTML을 A4 PDF로 인쇄 → Resend로 첨부 발송
```

토큰 형식은 앱과 같다: `v1.<chartKey>.<고민들>.<발급시각36>.<주문번호>.<서명>`,
서명 = `HMAC-SHA256(chartKey|concerns|orderId, UNLOCK_SECRET)` hex 앞 32자.

> ⚠ `unlock.js`를 한 군데 손봤다. 원래 `grantUnlock()`은 토큰을 매번 새로 만들었는데,
> 그러면 서버가 준 **서명이 지워져** `/receipt`가 "돈 낸 풀이"임을 증명하지 못한다.
> 이제 `meta.token`(서명 있는 토큰)을 받으면 그것을 그대로 보관하고, 없으면 예전처럼 만든다.
> `confirmPayment(order)`도 `order.token`을 넘긴다. 이 부분이 없으면 메일 발송이 401로 막힌다.

---

## 엔드포인트

### `POST /verify`
받는 모양 두 가지.

1. **토큰 확인** (앱의 `js/unlock.js` `verifyRemote()`가 부르는 모양)
   ```json
   { "token": "v1.c1a2....career.mib2x9.MD20261202-A1B2C3.<서명>" }
   ```
   → `{ ok: true, chartKey, concerns, orderId, token }` (서명이 틀리면 401)

2. **새 결제 확인**
   ```json
   { "chartKey": "c1a2b3c4d5e6f708", "concerns": ["career"], "item": "one",
     "orderId": "MD20261202-A1B2C3", "paymentKey": "..." }
   ```
   → `{ ok: true, chartKey, concerns, orderId, item, amount, token }`
   금액은 **요청 값을 믿지 않고** Worker 안 `PRICES`(3,900 / 6,900 / 9,900)로만 정하고, PG가 승인한 `totalAmount`와 다르면 열지 않는다.

### `POST /receipt`
```json
{ "email": "buyer@example.com", "token": "v1...", "name": "성윤",
  "link": "https://musindang.com/#s=...&u=v1...",
  "html": "<!doctype html>…결과지…" }
```
→ `{ ok: true, orderId, sentTo: "b***@example.com", pdfBytes, remaining }`
- 토큰 서명 + KV 주문 기록을 **둘 다** 통과해야 인쇄한다(돈 낸 풀이만).
- 한 주문에 24시간 5통까지(다시 받기 허용, 도배 방지).
- 링크는 `musindang.com` 도메인만 허용(남의 주소가 실린 메일이 나가지 않게).
- 이메일 주소는 KV에 저장하지 않고, 응답·로그에도 가린 형태로만 남긴다.

### `GET /health`
`{ ok, pg, mail, kv, browser }` — 무엇이 아직 설정되지 않았는지 한 번에 보인다.

---

## 설정 절차 (사용자 승인 후 실행)

### 1) Resend 가입 + 도메인 인증 — 약 10분 + DNS 전파 대기
1. `resend.com` 가입 → **Domains → Add Domain** → `musindang.com`.
2. 대시보드가 주는 레코드를 Cloudflare DNS(`musindang.com` 영역)에 그대로 넣는다. 보통 3~4줄:
   - **DKIM**: `resend._domainkey` TXT — 값은 대시보드가 주는 긴 문자열 그대로.
   - **SPF/반송**: `send` 서브도메인의 MX(우선순위 10, `feedback-smtp.<region>.amazonses.com`)와 같은 이름의 TXT(`v=spf1 include:amazonses.com ~all`).
   - (권장) **DMARC**: `_dmarc` TXT `v=DMARC1; p=none;` — 처음엔 `p=none`으로 두고 나중에 조인다.
   - Cloudflare에서 넣을 때 **Proxy(주황 구름) 끄기 = DNS only**. MX·TXT는 프록시 대상이 아니지만, 같은 이름에 A 레코드를 만들지 않도록 주의.
3. Resend에서 **Verify** → 상태가 Verified가 되면 **API Keys → Create** (`Sending access`, 도메인 `musindang.com`만).
4. 도메인 인증 전에는 `onboarding@resend.dev` 같은 테스트 발신자로 **본인 메일로만** 보낼 수 있다. 먼저 그걸로 한 통 테스트하는 편이 빠르다.

### 2) KV 네임스페이스 — 약 2분
```bash
cd musindang/worker
npx wrangler login
npx wrangler kv namespace create UNLOCK_KV
# 출력된 id를 wrangler.jsonc 의 PUT_KV_NAMESPACE_ID_HERE 자리에 붙인다
```

### 3) 비밀값 등록 — 약 5분
```bash
cd musindang/worker
npx wrangler secret put UNLOCK_SECRET      # 32바이트 이상 무작위 문자열. 앱에는 넣지 않는다
npx wrangler secret put RESEND_API_KEY     # re_... (붙여넣기만, 파일에 저장 금지)
npx wrangler secret put PG_SECRET_KEY      # PG를 붙인 뒤
# 테스트 모드 열쇠 (PG 붙이기 전에 메일까지 미리 돌려 볼 때만. 운영 전에 지운다)
npx wrangler secret put TEST_KEY
```
`UNLOCK_SECRET`을 바꾸면 **이미 발급한 토큰이 전부 무효**가 된다(산 사람의 링크가 안 열린다). 한 번 정하면 되도록 오래 보관할 값으로 만든다.

### 4) 배포 — 약 3분
```bash
cd musindang/worker
npx wrangler deploy
curl https://musindang.com/api/health
```
```json
{"ok":true,"service":"musindang-api","pg":null,"mail":true,"kv":true,"browser":true,...}
```

### 5) 앱에 주소 넣기 (`js/app.js`의 `CONFIG`)
```js
PAYWALL_URL: 'https://…',                  // PG 결제창 (PG 계약 후)
UNLOCK_VERIFY_URL: 'https://musindang.com/api/verify',
RECEIPT_URL: 'https://musindang.com/api/receipt',
```
**세 값이 다 채워지고 PG까지 붙어야** 결제 → 자동 발송이 한 줄로 이어진다. `RECEIPT_URL`만 채우고 결제가 없으면, 버튼은 "유료 풀이부터"라는 안내만 띄운다(설계상 맞는 동작).

### 6) 결제 없이 메일까지 시험하기 (테스트 모드)
PG를 아직 안 붙였을 때, 발송 파이프라인만 확인하는 길이다.
```bash
# 1) 테스트 토큰 받기 (TEST_KEY 를 넣어 둔 경우에만 열린다)
curl -X POST https://musindang.com/api/verify \
  -H 'content-type: application/json' -H 'x-md-test-key: <TEST_KEY>' \
  -d '{"chartKey":"c1a2b3c4d5e6f708","concerns":["career"],"item":"one"}'
# → { ok:true, token:"v1....", test:true }
```
그 토큰으로 `/receipt`에 결과지 HTML을 실어 보내면 본인 메일로 PDF가 온다.
**운영 전에 `TEST_KEY`를 지운다**(`npx wrangler secret delete TEST_KEY`). 남겨 두면 열쇠를 아는 사람이 공짜 열람권을 만들 수 있다.

### 배포 구조 주의
사이트(`musindang/wrangler.jsonc`, 정적 자산)와 이 API Worker는 **별도 배포**다. 사이트 설정은 `assets.directory: "."`라 폴더 전체가 공개되므로, `worker/` 소스가 웹에 올라가지 않게 `musindang/.assetsignore`에 `worker/`를 넣어 두었다. 라우트는 `musindang.com/api/*` → 이 Worker, 나머지 `musindang.com/*` → 사이트. 같은 영역에서 라우트가 더 구체적인 쪽이 이긴다. 나중에 `api.musindang.com` 서브도메인으로 옮기고 싶으면 `routes`만 바꾸면 된다(코드는 `/api` 접두사를 벗겨 내도록 해 두었다).

---

## 무료 한도와 비용 (2026-12 확인)

- **Resend 무료**: 하루 100통, 월 3,000통, 도메인 3개. 하루 한도는 UTC 자정에 초기화되고, 초과하면 429(`daily_quota_exceeded`)로 **재시도 없이 실패**한다. → 결제 직후 발송이 실패할 수 있으니 앱에는 "안 왔으면 다시 받기"가 있어야 한다(지금 버튼이 그 역할).
- **Cloudflare Browser Run(구 Browser Rendering)**: **Workers 무료 플랜에서도** 하루 10분까지 쓸 수 있다. PDF 한 장 인쇄에 대략 2~5초라면 **하루 100~200건** 수준. 무료 10분을 넘기면 그날은 429. 넘길 만큼 팔리면 Workers Paid($5/월, 브라우저 10시간 포함, 이후 $0.09/시간)로 올리면 된다.
- **KV**: 무료 플랜 읽기 10만/일·쓰기 1,000/일. 주문 1건당 쓰기 2회(주문·발송횟수)라 하루 400건까지는 무료.
- 합계: **Resend 0원 + Cloudflare 0원**. 유료 전환은 하루 100통을 꾸준히 넘길 때.

---

## PDF 인쇄 방식과 대안

지금 코드는 Cloudflare의 **Browser Run Quick Action `/pdf`**(`env.BROWSER.quickAction('pdf', { html, addStyleTag, pdfOptions })`)로, 앱이 화면에 그린 결과지 HTML을 그대로 A4로 인쇄한다. 조판을 새로 만들지 않으므로 결과지 디자인을 고치면 PDF도 같이 따라온다. 인쇄용 보정(스크롤 애니메이션 풀기, 머리말 sticky 해제, 버튼 숨김)은 `index.js`의 `PRINT_CSS`에 모아 두었다.

> 왜 puppeteer가 아니라 Quick Action인가: 같은 `env.BROWSER` 바인딩이고, `npm i @cloudflare/puppeteer` 없이 의존성 0으로 배포되며, HTML 문자열을 그대로 받아 준다. 세밀한 제어가 필요해지면 아래 대안 1로 바꾸면 된다.

> 참고: 문서상 제품 이름이 2026-04에 **Browser Rendering → Browser Run**으로 바뀌었다. 바인딩 이름(`browser`)과 `env.BROWSER`는 그대로다.

**대안 1 — Puppeteer로 직접 찍기**: `@cloudflare/puppeteer`를 설치하고 `puppeteer.launch(env.BROWSER)` → `page.setContent(html)` → `page.pdf(...)`. 세밀한 제어(폰트 대기, 요소별 페이지 나눔)가 필요할 때. 지금은 의존성 없는 Quick Action 쪽이 가볍다.

```js
// renderPdf()를 이렇게 바꿔도 된다 (npm i @cloudflare/puppeteer 필요)
import puppeteer from '@cloudflare/puppeteer';
const browser = await puppeteer.launch(env.BROWSER);
const page = await browser.newPage();
await page.setContent(html, { waitUntil: 'networkidle0' });
await page.addStyleTag({ content: PRINT_CSS });
const pdf = await page.pdf({ format: 'A4', printBackground: true, margin: { top: '12mm', bottom: '16mm', left: '10mm', right: '10mm' } });
await browser.close();
```
**대안 2 — 브라우저에서 PDF 만들기**: `html2pdf.js`로 사용자 기기에서 PDF를 만들고 Worker는 메일만 보낸다. 서버 비용 0이지만 파일이 2~3MB로 커지고 글자가 그림이 된다(검색·복사 불가).
**대안 3 — 외부 인쇄 API**: PDFShift·DocRaptor·Browserless 같은 서비스. 무료 한도가 작고 유료($9~/월)라 지금 단계에서는 권하지 않는다.
**대안 4 — PDF 없이**: 결과 링크만 메일로 보내고 "인쇄" 버튼으로 브라우저 인쇄(PDF 저장)를 쓰게 한다. 가장 싸지만 '소장용 PDF'의 만족은 줄어든다.

---

## 이 코드에서 아직 아닌 것 (정직하게)

### 검증한 것 / 못 한 것

배포 전에 워크스페이스에서 돌려 본 것들이다(스크립트는 `worker/test/` 아래 — `worker/`는 `.assetsignore`로 공개에서 빠진다).

| 무엇을 | 어떻게 | 결과 |
|---|---|---|
| 결과지가 그대로 그려지는가(기존 동작 회귀) | `worker/test/musindang-receipt-check.py` — py-mini-racer(V8)로 앱 JS를 직접 실행, DOM은 스텁 | 48개 확인 전부 통과. 무료 모드 결과지·유료 잠금·고민 전환·토큰 보관 모두 정상 |
| Worker 판정 로직 | `worker/test/musindang-worker-check.py` — Worker 코드를 V8로 돌리고 crypto·fetch·KV·BROWSER만 가짜로 대체 | 64개 확인 통과: /health, /verify(테스트·토스·금액 불일치·상품 불일치), /receipt(발송·한도 5통·거부 4종), CORS, 위조 토큰 거부 |
| PDF 인쇄 결과 | `worker/test/musindang-pdf-check.py` — 앱이 만든 결과지 HTML에 `PRINT_CSS`를 얹어 로컬 Chromium으로 A4 PDF 생성 | 11개 확인 통과. 8쪽, 1.6MB. 스크롤 애니메이션 풀림·버튼 숨김·막대 높이 확정. 미리보기 `downloads/musindang_result_preview.pdf` |
| 화면(버튼·입력칸) | Playwright 390×844 | `downloads/musindang_receipt_button.png`, `musindang_receipt_form.png` |

**못 한 것**
- **Cloudflare에서 실제 실행**: 한 번도 배포하지 않았다. 진짜 HMAC(crypto.subtle)·진짜 Browser Run 인쇄·진짜 Resend 발송은 배포 후에만 확인된다. 위 검증은 흐름과 판정만 본 것이다(서명은 가짜 함수로 바꿔 끼웠다).
- **실제 도메인 인증·DNS**: 하지 않았다(사용자 계정 작업).
- **실제 PG 승인**: 토스 초안은 API 모양만 맞춘 것이고, 테스트 키로 한 번도 호출하지 않았다.

### 그 밖에 아직 아닌 것

- **PG는 토스 초안만**: 포트원은 `confirmWithPg()`에 자리만 비워 두었다. PG를 고르면 그 부분과 앱의 `orderId` 생성(결제 전에 주문번호를 만들어 PG에 넘기는 일)이 남는다.
- **결과지 HTML을 클라이언트가 보낸다**: 서버가 결과지를 다시 만들지 않고 화면 HTML을 인쇄한다. (a) 토큰·주문을 먼저 검증하고, (b) 본문 400KB 상한을 두고, (c) 인쇄 결과는 메일로만 나가고 외부에 노출되지 않는다. 다만 "남이 만든 HTML을 우리 도메인 리소스로 인쇄한다"는 성질은 남으므로, 트래픽이 붙으면 서버가 결과지를 직접 그리는 쪽으로 옮기는 게 안전하다.
- **환불·재발송 정책 없음**: 지금은 `/receipt`가 24시간 5통까지만 제한한다. 청약철회 제한 고지와 함께 환불 규정 문구를 사이트에 넣어야 한다.
- **주문 조회 화면 없음**: PG 결제 건과 KV 주문을 대조하는 관리 화면은 없다. `npx wrangler kv key get order:<주문번호> --binding UNLOCK_KV --remote`로 본다.

## 남은 계약·행정 (돈 받기 전에)

1. 아버지 사업자 명의로 **통신판매업 신고**에 `musindang.com` 도메인 추가(정부24, 변경신고 15일 내, 0원).
2. **PG 계약**: 토스 직계약은 가입비 22만·연 관리비 11만·카드 수수료 3.4%라 초기엔 크다. 포트원·스마트스토어 경유로 0원에 가까운 길을 먼저 보는 편이 낫다.
3. 사이트에 **사업자 정보·이용약관·개인정보처리방침·청약철회 제한 고지** 넣기(디지털 콘텐츠는 청약철회 제한 사유를 결제 전에 고지해야 효력이 있다).
4. 메일 주소를 받으므로 개인정보처리방침에 **수집 항목·이용 목적(결과 발송)·보관 기간**을 한 줄이라도 적는다(지금 코드는 주소를 저장하지 않는다).
