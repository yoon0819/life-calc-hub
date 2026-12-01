/* =========================================================
   무신당 — 결제 확인 · 열람권 토큰 · 결과지 PDF 메일 발송 Worker

   ⚠ 이 파일은 **초안**이다. 2026-12-02 작성, 아직 배포하지 않았고
     Cloudflare에서 한 번도 실행해 보지 않았다(로컬 node도 없어 문법
     검토만 했다). 절차는 같은 폴더 README.md에 있다.

   하는 일 세 가지
     POST /verify   결제를 PG에 확인하고, 열람권 토큰을 서명해 내려준다.
                    (앱의 js/unlock.js verifyRemote()가 부르는 자리)
     POST /receipt  결제 건의 결과지 HTML을 받아 PDF로 인쇄하고,
                    메일로 보낸다(Resend).
     GET  /health   살아 있는지 확인.

   토큰 형식은 앱과 같다 — js/unlock.js 머리말 참고.
     v1.<chartKey>.<고민1-고민2>.<발급시각36>.<주문번호|->.<서명>
     서명 = HMAC-SHA256(chartKey|concerns|orderId, env.UNLOCK_SECRET) hex 앞 32자

   비밀값은 전부 env(환경변수·secret)로만 받는다.
     UNLOCK_SECRET  토큰 서명키 (필수)
     RESEND_API_KEY Resend API 키 (필수, /receipt만)
     MAIL_FROM      보내는 사람 (예: 무신당 <no-reply@musindang.com>)
     ALLOWED_ORIGIN 허용 출처 (기본 https://musindang.com)
     PG_PROVIDER    'toss' | 'portone' | 없음
     PG_SECRET_KEY  PG 비밀키
     TEST_KEY       테스트 모드 열쇠(문자열). 비어 있으면 테스트 모드 꺼짐
   바인딩
     UNLOCK_KV      주문 기록 (KV 네임스페이스)
     BROWSER        Cloudflare Browser Run (구 Browser Rendering) — PDF 인쇄
   ========================================================= */

const TOKEN_VERSION = 'v1';
const CONCERNS = ['money', 'career', 'love', 'health'];
const PRICES = { one: 3900, two: 6900, all: 9900 };
const MAX_BODY_BYTES = 400 * 1024;      /* /receipt 본문 상한(결과지 HTML 포함) */
const MAX_HTML_BYTES = 380 * 1024;
const RECEIPT_LIMIT = 5;                 /* 한 주문에 하루 몇 번까지 다시 보낼 수 있나 */
const RECEIPT_WINDOW_SEC = 24 * 3600;
const CHART_KEY_RE = /^c[0-9a-f]{16}$/;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    /* musindang.com/api/* 라우트로 붙으면 경로가 /api/verify 처럼 온다 */
    const path = (url.pathname.replace(/^\/api(?=\/|$)/, '').replace(/\/+$/, '') || '/');

    if (request.method === 'OPTIONS') return preflight(request, env);

    try {
      if (path === '/health' && request.method === 'GET') {
        return cors(json({
          ok: true,
          service: 'musindang-api',
          version: '0.1.0-draft',
          pg: env.PG_PROVIDER || null,
          mail: !!(env.RESEND_API_KEY && env.MAIL_FROM),
          kv: !!env.UNLOCK_KV,
          browser: !!env.BROWSER,
          ts: Date.now()
        }), request, env);
      }
      if (path === '/verify' && request.method === 'POST') {
        return cors(await handleVerify(request, env), request, env);
      }
      if (path === '/receipt' && request.method === 'POST') {
        return cors(await handleReceipt(request, env), request, env);
      }
      return cors(json({ ok: false, error: 'not_found' }, 404), request, env);
    } catch (err) {
      console.error('[musindang] unhandled', err && err.stack ? err.stack : String(err));
      return cors(json({ ok: false, error: 'server_error' }, 500), request, env);
    }
  }
};

/* =========================================================
   응답 · 요청 도우미
   ========================================================= */
function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  });
}

function allowedOrigin(env) {
  return (env.ALLOWED_ORIGIN || 'https://musindang.com').replace(/\/+$/, '');
}

function cors(res, request, env) {
  const origin = request.headers.get('origin');
  if (origin && origin === allowedOrigin(env)) {
    res.headers.set('access-control-allow-origin', origin);
    res.headers.set('vary', 'origin');
    res.headers.set('access-control-allow-credentials', 'false');
  }
  return res;
}

function preflight(request, env) {
  const origin = request.headers.get('origin');
  const h = new Headers({
    'access-control-allow-methods': 'POST, GET, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '86400'
  });
  if (origin && origin === allowedOrigin(env)) {
    h.set('access-control-allow-origin', origin);
    h.set('vary', 'origin');
  }
  return new Response(null, { status: 204, headers: h });
}

/* 본문 크기를 먼저 재고 읽는다 — 결과지 HTML이 실려 오는 자리라 상한이 필요하다 */
async function readJson(request) {
  const len = Number(request.headers.get('content-length') || 0);
  if (len && len > MAX_BODY_BYTES) return null;
  let text;
  try { text = await request.text(); } catch (e) { return null; }
  if (!text || text.length > MAX_BODY_BYTES) return null;
  try {
    const v = JSON.parse(text);
    return (v && typeof v === 'object') ? v : null;
  } catch (e) { return null; }
}

/* =========================================================
   토큰 — 앱(js/unlock.js)과 같은 형식
   ========================================================= */
const enc = new TextEncoder();

function toBase64(bytes) {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey(
    'raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

function cleanOrderId(v) {
  return String(v || '').replace(/[^A-Za-z0-9_-]/g, '');
}

/* 고민 목록을 정해진 차례로 추린다 — 서명이 목록 순서에 걸리므로 순서를 고정해야 한다 */
function cleanConcerns(list) {
  const want = Array.isArray(list) ? list.map(String) : String(list || '').split('-');
  return CONCERNS.filter((k) => want.indexOf(k) >= 0);
}

function partsOf(chartKey, concerns, orderId) {
  return chartKey + '|' + concerns.join('-') + '|' + (cleanOrderId(orderId) || '');
}

async function issueToken(env, chartKey, concerns, orderId, at) {
  if (!env.UNLOCK_SECRET) throw new Error('UNLOCK_SECRET missing');
  const oid = cleanOrderId(orderId);
  const mac = await hmacHex(env.UNLOCK_SECRET, partsOf(chartKey, concerns, oid));
  const t = Math.floor(at || Date.now());
  return [TOKEN_VERSION, chartKey, concerns.join('-'), t.toString(36).slice(0, 10), oid || '-', mac.slice(0, 32)].join('.');
}

/* 토큰 하나를 풀어 본다 — 서명만 본다(주문 기록 확인은 verifyToken이 더 한다) */
async function parseAndSign(env, token) {
  if (!token || typeof token !== 'string' || token.length > 512) return { ok: false, error: 'bad_token' };
  const p = token.split('.');
  if (p.length !== 6 || p[0] !== TOKEN_VERSION) return { ok: false, error: 'bad_token' };
  if (!CHART_KEY_RE.test(p[1])) return { ok: false, error: 'bad_chart_key' };
  const concerns = cleanConcerns(p[2]);
  if (!concerns.length) return { ok: false, error: 'bad_concerns' };
  const orderId = p[4] === '-' ? '' : cleanOrderId(p[4]);
  const issuedAt = parseInt(p[3], 36);
  const mac = await hmacHex(env.UNLOCK_SECRET, partsOf(p[1], concerns, orderId));
  if (!safeEqual(p[5], mac.slice(0, 32))) return { ok: false, error: 'bad_signature' };
  return { ok: true, chartKey: p[1], concerns, orderId, issuedAt: isFinite(issuedAt) ? issuedAt : 0 };
}

/* 서명 + 주문 기록까지 확인 — 돈이 걸린 판정은 여기서만 한다 */
async function verifyToken(env, token) {
  const t = await parseAndSign(env, token);
  if (!t.ok) return t;
  if (!env.UNLOCK_KV) return { ok: false, error: 'kv_missing' };
  const rec = await env.UNLOCK_KV.get('order:' + t.orderId, 'json');
  if (!rec) return { ok: false, error: 'order_not_found' };
  if (rec.chartKey !== t.chartKey) return { ok: false, error: 'order_mismatch' };
  const recCs = cleanConcerns(rec.concerns);
  const covered = recCs.length > 0 && recCs.every((k) => t.concerns.indexOf(k) >= 0);
  if (!covered) return { ok: false, error: 'order_mismatch' };
  return { ok: true, chartKey: t.chartKey, concerns: t.concerns, orderId: t.orderId, issuedAt: t.issuedAt, order: rec };
}

/* =========================================================
   POST /verify
     ① { token }               → 서명·주문 확인 결과만 돌려준다 (앱 verifyRemote 용)
     ② { chartKey, concerns,   → PG에 결제를 확인하고 토큰을 새로 발급한다
          item, orderId, paymentKey }
   ========================================================= */
async function handleVerify(request, env) {
  if (!env.UNLOCK_SECRET) return json({ ok: false, error: 'not_configured' }, 500);
  const body = await readJson(request);
  if (!body) return json({ ok: false, error: 'bad_json' }, 400);

  /* ① 이미 발급된 토큰의 확인 */
  if (typeof body.token === 'string' && body.token) {
    const v = await parseAndSign(env, body.token);
    if (!v.ok) return json({ ok: false, error: v.error }, 401);
    /* 주문 기록이 아직 없을 수 있다(테스트 모드) — 있으면 대조, 없으면 서명만 확정 */
    let rec = null;
    if (env.UNLOCK_KV && v.orderId) rec = await env.UNLOCK_KV.get('order:' + v.orderId, 'json');
    if (rec) {
      if (rec.chartKey !== v.chartKey) return json({ ok: false, error: 'order_mismatch' }, 401);
    }
    return json({ ok: true, chartKey: v.chartKey, concerns: v.concerns, orderId: v.orderId, token: body.token });
  }

  /* ② 새 결제 확인 */
  const chartKey = String(body.chartKey || '');
  if (!CHART_KEY_RE.test(chartKey)) return json({ ok: false, error: 'bad_chart_key' }, 400);
  const concerns = cleanConcerns(body.concerns);
  if (!concerns.length) return json({ ok: false, error: 'bad_concerns' }, 400);

  /* 값은 절대 요청에서 받지 않는다 — 서버 가격표로만 정한다 */
  const item = PRICES[body.item] ? String(body.item) : (concerns.length >= 4 ? 'all' : concerns.length === 2 ? 'two' : 'one');
  const amount = PRICES[item];
  if (item === 'one' && concerns.length !== 1) return json({ ok: false, error: 'item_count_mismatch' }, 400);
  if (item === 'two' && concerns.length !== 2) return json({ ok: false, error: 'item_count_mismatch' }, 400);
  if (item === 'all' && concerns.length !== 4) return json({ ok: false, error: 'item_count_mismatch' }, 400);

  /* 테스트 모드 — PG를 붙이기 전에 메일 발송까지 미리 돌려 보는 길.
     env.TEST_KEY와 요청 헤더 x-md-test-key가 같을 때만 열린다. 운영에서는 TEST_KEY를 비운다. */
  const testKey = request.headers.get('x-md-test-key') || '';
  const isTest = !!(env.TEST_KEY && testKey && safeEqual(env.TEST_KEY, testKey));

  let orderId, pgInfo = { provider: 'none' };
  if (isTest) {
    orderId = 'MDTEST' + Date.now().toString(36).toUpperCase() +
      Math.random().toString(36).slice(2, 6).toUpperCase();
    pgInfo = { provider: 'test' };
    console.warn('[musindang] TEST token issued', chartKey, item);
  } else {
    const pg = await confirmWithPg(env, body, amount);
    if (!pg.ok) return json({ ok: false, error: pg.error, detail: pg.detail || null }, pg.status || 402);
    orderId = pg.orderId;
    pgInfo = { provider: pg.provider };
  }

  /* 주문 기록 — /receipt는 이 기록이 있어야만 인쇄한다(서명만으로는 안 된다) */
  if (!env.UNLOCK_KV) return json({ ok: false, error: 'kv_missing' }, 500);
  await env.UNLOCK_KV.put('order:' + orderId, JSON.stringify({
    chartKey, concerns, item, amount,
    at: Date.now(), provider: pgInfo.provider
  }));

  const token = await issueToken(env, chartKey, concerns, orderId, Date.now());
  return json({ ok: true, chartKey, concerns, orderId, token, item, amount, test: isTest });
}

/* ---------- PG 확인 ----------
   PG가 정해지면 이 함수만 채우면 된다. 지금은 토스만 초안이 들어 있고,
   포트원·다른 PG는 확인 API 모양이 달라 비워 두었다(README '남은 일'). */
async function confirmWithPg(env, body, expectedAmount) {
  if (!env.PG_PROVIDER) return { ok: false, error: 'pg_not_configured', status: 501 };
  if (!env.PG_SECRET_KEY) return { ok: false, error: 'pg_not_configured', status: 501 };

  if (env.PG_PROVIDER === 'toss') {
    const paymentKey = String(body.paymentKey || '');
    const orderId = cleanOrderId(body.orderId);
    /* 금액은 앱이 보낸 값이 아니라 서버 가격표(expectedAmount)로만 확인한다 */
    const amount = Number(expectedAmount || 0);
    if (!paymentKey || !orderId || !amount) return { ok: false, error: 'pg_params_missing', status: 400 };

    const res = await fetch('https://api.tosspayments.com/v1/payments/confirm', {
      method: 'POST',
      headers: {
        authorization: 'Basic ' + btoa(env.PG_SECRET_KEY + ':'),
        'content-type': 'application/json'
      },
      body: JSON.stringify({ paymentKey, orderId, amount })
    });
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok) {
      return { ok: false, error: 'pg_rejected', status: 402, detail: (data && data.code) || res.status };
    }
    /* 서버 가격표와 실제 승인 금액이 다르면 열지 않는다 */
    if (Number(data && data.totalAmount) !== amount) {
      return { ok: false, error: 'amount_mismatch', status: 402 };
    }
    return { ok: true, provider: 'toss', orderId, paymentKey };
  }

  if (env.PG_PROVIDER === 'portone') {
    /* TODO: 포트원 v2 결제 조회(GET https://api.portone.io/payments/{paymentId})로
       상태가 PAID인지, 금액이 서버 가격표와 같은지 확인한 뒤 아래 모양으로 돌려준다. */
    return { ok: false, error: 'pg_not_implemented', status: 501 };
  }

  return { ok: false, error: 'pg_not_configured', status: 501 };
}

/* =========================================================
   POST /receipt
     { email, token, html, link, name? } → PDF로 인쇄해 메일 발송
   ========================================================= */
async function handleReceipt(request, env) {
  if (!env.UNLOCK_SECRET) return json({ ok: false, error: 'not_configured' }, 500);
  if (!env.RESEND_API_KEY || !env.MAIL_FROM) return json({ ok: false, error: 'mail_not_configured' }, 500);
  if (!env.BROWSER) return json({ ok: false, error: 'browser_not_configured' }, 500);

  const body = await readJson(request);
  if (!body) return json({ ok: false, error: 'bad_json' }, 400);

  const email = String(body.email || '').trim();
  if (!isEmail(email)) return json({ ok: false, error: 'bad_email' }, 400);

  /* 돈 낸 풀이만 인쇄한다 — 서명 + 주문 기록을 함께 본다 */
  const v = await verifyToken(env, String(body.token || ''));
  if (!v.ok) return json({ ok: false, error: v.error }, 401);

  const html = String(body.html || '');
  const bytes = enc.encode(html).length;
  if (bytes < 200) return json({ ok: false, error: 'no_html' }, 400);
  if (bytes > MAX_HTML_BYTES) return json({ ok: false, error: 'html_too_large' }, 413);

  const limited = await bumpReceipt(env, v.orderId);
  if (!limited.ok) return json({ ok: false, error: 'too_many_receipts', limit: RECEIPT_LIMIT }, 429);

  let pdf;
  try {
    pdf = await renderPdf(env, html, body.title);
  } catch (err) {
    console.error('[musindang] pdf failed', err && err.message);
    return json({ ok: false, error: 'pdf_failed' }, 502);
  }

  const name = String(body.name || '').slice(0, 24);
  const link = safeLink(body.link, env);
  const subject = '무신당 · 2027 정미년 풀이 결과지';
  const mail = mailHtml({ name, link, orders: v.concerns });

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + env.RESEND_API_KEY,
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      from: env.MAIL_FROM,
      to: [email],
      subject,
      html: mail,
      text: mailText({ name, link }),
      attachments: [{
        filename: '무신당-2027-정미년-풀이.pdf',
        content: toBase64(pdf)
      }]
    })
  });
  const out = await res.json().catch(() => null);
  if (!res.ok) {
    console.error('[musindang] resend failed', res.status, out && out.name);
    return json({ ok: false, error: 'mail_failed', status: res.status }, 502);
  }

  /* 메일 주소는 응답에도 로그에도 남기지 않는다 */
  return json({
    ok: true,
    orderId: v.orderId,
    sentTo: maskEmail(email),
    pdfBytes: pdf.byteLength,
    remaining: limited.remaining
  });
}

function isEmail(s) {
  return typeof s === 'string' && s.length <= 120 && /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(s);
}

function maskEmail(s) {
  const at = s.indexOf('@');
  if (at < 1) return '***';
  const head = s.slice(0, 1) + '*'.repeat(Math.min(4, Math.max(1, at - 1)));
  return head + s.slice(at);
}

/* 메일 안의 링크는 우리 도메인만 허용한다 — 남의 주소가 실린 메일이 나가지 않게 */
function safeLink(raw, env) {
  const host = (allowedOrigin(env).replace(/^https?:\/\//, '') || 'musindang.com');
  try {
    const u = new URL(String(raw || ''));
    if (u.protocol !== 'https:') return '';
    if (u.hostname !== host && !u.hostname.endsWith('.' + host)) return '';
    return u.toString();
  } catch (e) { return ''; }
}

/* 한 주문에 하루 발송 횟수 제한 — PDF 인쇄 비용과 스팸을 함께 막는다 */
async function bumpReceipt(env, orderId) {
  if (!env.UNLOCK_KV) return { ok: true, remaining: null };
  const key = 'receipt:' + (orderId || 'none');
  const prev = Number(await env.UNLOCK_KV.get(key) || 0);
  if (prev >= RECEIPT_LIMIT) return { ok: false };
  await env.UNLOCK_KV.put(key, String(prev + 1), { expirationTtl: RECEIPT_WINDOW_SEC });
  return { ok: true, remaining: RECEIPT_LIMIT - prev - 1 };
}

/* ---------- 결과지 HTML → PDF ----------
   Cloudflare Browser Run의 Quick Action(/pdf)으로 인쇄한다.
   결과지 HTML은 앱이 화면에 그린 것을 그대로 넘겨받는다(조판을 새로 만들지 않는다).
   ※ 구 이름이 Browser Rendering이라 문서에는 그리 적혀 있단다. */
async function renderPdf(env, html, title) {
  const res = await env.BROWSER.quickAction('pdf', {
    html,
    addStyleTag: [{ content: PRINT_CSS }],
    /* 우리 도메인 밖으로는 나가지 않게 막는다 — 남이 넣은 HTML이 외부로 요청을 보내는 걸 막는 자리.
       (CSS·폰트·엠블럼은 모두 musindang.com 아래에 있다.) 한 번도 실행해 보지 못한 옵션이라,
       PDF가 스타일 없이 나오면 이 두 줄을 지우고 다시 시도해 보면 된다. */
    allowRequestPattern: ['^https://musindang\\.com/'],
    pdfOptions: {
      format: 'a4',
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: '<div></div>',
      footerTemplate:
        '<div style="width:100%;padding:0 12mm;font-size:8px;color:#8a7a55;' +
        'font-family:serif;display:flex;justify-content:space-between;">' +
        '<span>巫信堂 · 무신당</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>',
      margin: { top: '12mm', bottom: '16mm', left: '10mm', right: '10mm' }
    }
  });
  if (!res || !res.ok) {
    throw new Error('pdf action failed: ' + (res ? res.status : 'no response'));
  }
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.byteLength < 1000) throw new Error('pdf too small');
  return buf;
}

/* 인쇄용 보정 — 화면용 CSS 위에 덮어쓴다.
   · .reveal 은 화면에서 스크롤에 닿아야 나타난다(인쇄에는 스크롤이 없다)
   · 머리말은 sticky라 인쇄에서 겹친다
   · 누를 것들(버튼·접힘 안내)은 종이에 필요 없다 */
const PRINT_CSS = `
  html, body { background: #08080a !important; }
  body.md-print { margin: 0; padding: 0; }
  .print-doc { width: 100%; max-width: 190mm; margin: 0 auto; background: #08080a; color: #f6f0e4; }
  .print-doc .reveal { opacity: 1 !important; transform: none !important; }
  .print-doc .res-top { position: static !important; background: none !important; backdrop-filter: none !important; }
  .print-doc .res-top .res-link,
  .print-doc .closing-actions,
  .print-doc .receipt,
  .print-doc .gate-lock button,
  .print-doc .lock-link,
  .print-doc .verify-btn .acc-plus,
  .print-doc .acc-plus { display: none !important; }
  /* 영수증에 다른 품목 권유는 빠진다 — 산 풀이만 담는다 */
  .print-doc .accordion,
  .print-doc .acc-hint,
  .print-doc .lock-inline,
  .print-doc .lock-owned { display: none !important; }
  .print-doc .section, .print-doc .hero, .print-doc .closing { break-inside: avoid; }
  .print-doc .card, .print-doc .best-card, .print-doc .worst-card,
  .print-doc .dw-row, .print-doc .pillar, .print-doc .block { break-inside: avoid; }
  .print-doc .section { padding: 22px 8mm 0 !important; }
  .print-doc .hero { padding: 12px 8mm 0 !important; }
  .print-doc .closing { padding: 26px 8mm 0 !important; }
  .print-doc .acc-body { display: block !important; }
  .print-doc .month-detail { display: none !important; }
  .print-doc .verify-body { display: block !important; }
  .print-doc .bar { min-height: 4px; }
  .print-doc .disclaimer { font-size: 9.5px; padding: 12px 8mm 6mm; }
  .print-doc, .print-doc * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
`;

/* =========================================================
   메일 본문 — 하오체, 광고 문구 없음
   ========================================================= */
function mailHtml({ name, link, orders }) {
  const who = name ? escapeHtml2(name) + ' 님' : '그대';
  const orderLine = (orders || []).map((k) => {
    const label = { money: '재물·사업', career: '이직·진로', love: '연애·결혼', health: '건강·대인' }[k] || k;
    return '<li style="margin:2px 0;">' + label + '</li>';
  }).join('');
  return '<div style="background:#f6f0e4;padding:28px 0;">' +
    '<div style="max-width:560px;margin:0 auto;background:#fffdf7;border:1px solid #e6dcc4;' +
    'border-radius:14px;padding:30px 28px;font-family:\'Apple SD Gothic Neo\',\'Malgun Gothic\',serif;' +
    'color:#2b2620;line-height:1.85;font-size:15px;">' +
    '<div style="font-size:12px;letter-spacing:.28em;color:#9c7a35;">巫信堂</div>' +
    '<div style="font-size:20px;margin:6px 0 20px;letter-spacing:.04em;">무신당</div>' +
    '<p style="margin:0 0 14px;">' + who + ', 안녕하시오.</p>' +
    '<p style="margin:0 0 14px;">청하신 2027 정미년 풀이를 종이에 담아 보냈소. ' +
    '첨부한 PDF를 열어 두시면 언제든 다시 꺼내 보실 수 있소.</p>' +
    (orderLine ? '<p style="margin:0 0 6px;color:#6a5f4c;font-size:13px;">담긴 고민</p>' +
      '<ul style="margin:0 0 16px;padding-left:18px;font-size:14px;color:#4a4339;">' + orderLine + '</ul>' : '') +
    (link ? '<p style="margin:0 0 6px;">풀이는 아래 주소에서도 그대로 보실 수 있소.</p>' +
      '<p style="margin:0 0 18px;word-break:break-all;font-size:13px;">' +
      '<a href="' + escapeHtml2(link) + '" style="color:#8a6820;">' + escapeHtml2(link) + '</a></p>' : '') +
    '<p style="margin:0 0 14px;font-size:13px;color:#6a5f4c;">' +
    '이 메일은 결제하신 풀이를 보내는 안내일 뿐이오. 광고나 다른 소식은 보내지 않소. ' +
    '메일 주소는 이 발송에만 썼고, 무신당 서버에 따로 남기지 않았소.</p>' +
    '<p style="margin:22px 0 0;font-size:13px;color:#9c7a35;letter-spacing:.18em;">巫信堂 · 무신당</p>' +
    '</div></div>';
}

function mailText({ name, link }) {
  const who = name ? name + ' 님' : '그대';
  return who + ', 안녕하시오.\n\n' +
    '청하신 2027 정미년 풀이를 PDF로 담아 보냈소. 첨부한 파일을 열어 두시면 언제든 다시 꺼내 보실 수 있소.\n\n' +
    (link ? '풀이 주소: ' + link + '\n\n' : '') +
    '이 메일은 결제하신 풀이를 보내는 안내일 뿐이오. 광고나 다른 소식은 보내지 않소.\n' +
    '메일 주소는 이 발송에만 썼고, 무신당 서버에 따로 남기지 않았소.\n\n' +
    '巫信堂 · 무신당\n';
}

function escapeHtml2(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}
