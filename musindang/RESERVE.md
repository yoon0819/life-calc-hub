# 오픈 알림(사전예약) 접수 — 지금 어떻게 돌아가나

PG(나이스페이)가 붙기 전까지 `3,900원으로 결제하기`는 결제창 대신 **메일 한 칸**을 받는다.
받은 메일은 **구글 설문지 응답**으로 쌓인다. 서버·유료 서비스 없이 오늘 바로 도는 경로다.

## 어디에 쌓이나

- 설문지: **무신당 오픈 알림 신청** (계정 `taki000819@gmail.com`의 Google Forms)
- 응답 보기: <https://docs.google.com/forms/d/1_oCBijD6HzEH5DZPtLD0nfoKKNRkRZOmO8ocBNL7JYA/edit#responses>
- 문항: `오픈 알림 받을 이메일` (단답형, 필수)
- 설문지 주소(공개): <https://docs.google.com/forms/d/e/1FAIpQLSeSn9WVAqbhleM4t2N7IS9tZPysYfZ9ykZni1KsUKr0C5gZvg/viewform>

## 사이트가 보내는 방법

`js/app.js`의 `CONFIG`에 세 값이 있다.

```js
RESERVE_URL:   'https://docs.google.com/forms/d/e/1FAIpQLSe…/formResponse',
RESERVE_ENTRY: 'entry.2064754062',
RESERVE_FORM:  'https://docs.google.com/forms/d/e/1FAIpQLSe…/viewform'
```

`submitReserve()`가 `fetch(RESERVE_URL, { method:'POST', mode:'no-cors', body: URLSearchParams })`로
`entry.2064754062=<메일>` 한 줄을 보낸다. `no-cors`라 응답은 읽지 못하고(성공/실패 문구를 서버에서 받아올 수 없음),
보내진 요청은 설문지에 그대로 기록된다. 이름·생년월일·고민은 함께 보내지 않는다.

> 확인한 것: 2026-12-05 `curl`로 같은 형식(`entry.2064754062=…`)을 보내 **응답 1건 기록**을 확인했다.
> 봇·스팸은 막지 않는다(공개 폼). 필요하면 설문지 설정에서 '응답 1회 제한'을 켜거나
> 나중에 Worker 접수로 바꾼다.

## PG가 붙으면

1. `CONFIG.PAYWALL_URL`만 채우면 `payNow()`가 사전예약 대신 결제창을 연다(`checkout_start` 이벤트도 그때부터).
2. 사전예약 폼은 그대로 두고 "오픈 알림" 용도로 쓰거나, 시트 항목에서 지운다.
3. 서버 접수로 옮기려면 `worker/`의 KV·Worker 초안을 배포하고 `RESERVE_URL`을 그 엔드포인트로 바꾸면 된다
   (`worker/README.md` 참고).
