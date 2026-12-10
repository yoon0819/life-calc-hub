# 무신당 결제·열람권 Worker (나이스페이 포스타트)

> 2026-12-10 개편: 사이트(정적 자산)와 **같은 Worker**로 배포한다.
> `musindang/wrangler.jsonc` = `main: worker/index.js` + `assets: "."` + `run_worker_first: ["/api/*"]`.
> GitHub `main` 에 푸시하면 Cloudflare Workers Builds 가 사이트와 이 API를 함께 배포한다.
> (예전 초안 `worker/wrangler.jsonc` 의 `musindang-api` 별도 배포, 토스 초안, 결과지 PDF 메일 발송은
>  이제 쓰지 않는다. PDF 메일 초안 코드는 `worker/receipt-draft.js` 에 참고용으로 남겨 두었다.)

## 흐름

```
[앱] 결과지 결제 시트 → 상품(고민 1·2·4개) 선택
   ↓ POST /api/order  { chartKey, item, concerns }
[Worker] 서버 가격표(3,900/6,900/9,900)로 금액 결정 → 주문번호 + 서명된 mallReserved
   ↓
[앱] AUTHNICE.requestPay({ clientId, method:'card', orderId, amount, goodsName, returnUrl:'/api/return', mallReserved })
   ↓ 카드사 인증 (나이스페이 결제창)
[Worker] POST /api/return  ← 나이스페이가 authResultCode·tid·orderId·amount·authToken·signature·mallReserved 를 POST
   ① mallReserved 서명·주문번호·금액 대조  ② 인증 응답 signature 검증
   ③ 승인 API POST /v1/payments/{tid} (Basic clientId:secretKey) ← 이 호출로만 결제가 성립
   ④ HMAC 열람권 토큰 발급 → 303 https://musindang.com/#pay=ok&u=<토큰>
   ↓
[앱] #u 토큰을 POST /api/verify 로 확인 → 통과한 기록만 '열림' → 유료 본문(三~八)을 그 자리에서 그린다
```

## 엔드포인트

| 경로 | 하는 일 |
|---|---|
| `POST /api/order` | 상품·고민 검증, 금액은 서버 가격표로만 결정, 주문번호와 서명된 `mallReserved` 발급 |
| `POST /api/return` | 나이스페이 인증 결과 수신 → 서명·금액 검증 → **승인 API 호출** → 열람권 토큰 → 사이트로 303 |
| `POST /api/verify` | 열람권 토큰의 HMAC 서명 검증 (앱이 유료 본문을 그리기 전에 부른다) |
| `GET /api/health` | `{ ok, pay: <시크릿 등록 여부>, clientId, prices }` |

거절 코드(사이트가 안내 문구로 바꿔 보여 준다): `amount_mismatch`(금액 조작) · `bad_signature`(인증 응답 위조) ·
`order_mismatch` · `bad_reserved*`(주문 상태 위조) · `auth_*`(카드 인증 실패) · `approve_rejected` ·
`not_configured`(시크릿 미등록) · `token_failed`(승인 뒤 열람권 실패 → 자동 취소 시도)

## 시크릿

| 이름 | 어디에 | 설명 |
|---|---|---|
| `NICEPAY_SECRET_KEY` | Cloudflare Worker 시크릿 | 나이스페이 개발정보의 시크릿 키. **코드·커밋·문서에 넣지 않는다** |
| `NICEPAY_CLIENT_ID` | (선택) 변수 | 비우면 코드의 `R2_ccec…` 사용 |
| `UNLOCK_SECRET` | (선택) Worker 시크릿 | 열람권 토큰 서명키. 없으면 나이스페이 시크릿 키를 쓴다. 따로 두면 **나이스페이 키를 재발급해도 이미 판 열람권이 살아 있다** |
| `ALLOWED_ORIGIN` | `wrangler.jsonc` vars | 기본 `https://musindang.com` |

등록: Cloudflare 대시보드 → Workers & Pages → **musindang** → Settings → Variables and Secrets →
Add → Secret → 이름 `NICEPAY_SECRET_KEY`, 값은 나이스페이 관리자에서 복사(채팅·문서에 남기지 않는다) → Deploy.

시크릿이 없으면: 결제창은 열리지만(클라이언트 키만 필요) `/api/return` 이 `not_configured` 로 돌아오고
승인 API를 부르지 않으므로 결제가 성립하지 않는다. `/api/verify` 도 503.

## 검증

- `python3 worker/test/musindang-nicepay-check.py` — V8(py-mini-racer)로 이 Worker를 그대로 돌려
  주문·가격표·서명·승인·자동취소·열람권·위변조 거부를 43개 항목으로 확인한다(외부 호출은 가짜).
- 실제 나이스페이 승인은 배포 뒤 실카드 1건으로만 확인된다. 결제창 화면은
  `work/nicepay-review/` 의 심사용 캡처에 남겨 두었다.

## 남은 것

- Cloudflare 시크릿 등록(사용자/대시보드).
- 결과지 PDF 메일 발송(`worker/receipt-draft.js`)은 아직 연결하지 않았다(Resend 키 필요).
