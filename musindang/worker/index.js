/* =========================================================
   무신당 — 나이스페이 포스타트 결제 · 열람권 API (Cloudflare Worker)

   사이트(musindang.com)와 같은 Worker로 배포된다.
     wrangler.jsonc: main = worker/index.js, assets = ".", run_worker_first = ["/api/*"]
   즉 /api/* 만 이 스크립트가 받고, 나머지는 정적 자산이 그대로 나간다.

   나이스페이 키는 **Server 승인 모델**(R2_…)이다. 결제창에서 카드 인증이 끝나도
   서버가 승인 API를 부르기 전에는 결제(승인)가 발생하지 않는다.
     1) 결제창  AUTHNICE.requestPay({ clientId, method:'card', orderId, amount, goodsName,
                                    returnUrl, mallReserved })
     2) 인증 결과가 returnUrl(/api/return)로 POST 된다
        (authResultCode · tid · orderId · amount · authToken · signature · mallReserved)
     3) 이 Worker가 금액·주문·서명을 대조하고 승인 API를 부른다
        POST https://api.nicepay.co.kr/v1/payments/{tid}  (Authorization: Basic base64(clientId:secretKey))
     4) 승인되면 HMAC 서명 열람권 토큰을 발급해 사이트로 되돌려 보낸다
        → 앱은 #u=<토큰> 을 /api/verify 로 다시 확인한 뒤에만 유료 본문(三~八)을 그린다

   엔드포인트
     POST /api/order   상품·고민 검증 → 주문번호·금액·서명된 mallReserved 발급
     POST /api/return  나이스페이 인증 결과 수신 → 서명·금액 검증 → 승인 → 열람권 토큰 → 사이트로 303
     POST /api/verify  열람권 토큰의 서명 검증 (앱이 유료 본문을 그리기 전에 부른다)
     GET  /api/health  상태 확인

   비밀값은 env(시크릿)로만 받는다.
     NICEPAY_SECRET_KEY  나이스페이 시크릿 키 (필수 — 대시보드 시크릿으로 등록)
     NICEPAY_CLIENT_ID   없으면 아래 CLIENT_ID 사용
     ALLOWED_ORIGIN      기본 https://musindang.com
   ========================================================= */

const CLIENT_ID = 'R2_ccec16c46fdd40f8b03248847e4b87d4';
const PRICES = { one: 3900, two: 6900, all: 9900 };
const GOODS = {
  one: '무신당 고민 하나 정밀 풀이',
  two: '무신당 고민 두 개 정밀 풀이',
  all: '무신당 고민 네 개 정밀 풀이'
};
const ITEM_OF_COUNT = { 1: 'one', 2: 'two', 4: 'all' };
const CONCERNS = ['money', 'career', 'love', 'health'];
const TOKEN_VERSION = 'v1';
const CHART_RE = /^c[0-9a-f]{16}$/;
const ORDER_RE = /^MD[0-9A-Z]{6,20}$/;
const MAX_TOKEN_AGE_MS = 400 * 24 * 3600 * 1000;   /* 발급 400일이 지난 토큰은 새로 확인받는다 */
const APPROVE_TIMEOUT_MS = 12000;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    /* 같은 Worker에 /api/* 로 붙든, 따로 붙든 경로를 맞춘다 */
    const path = (url.pathname.replace(/^\/api(?=\/|$)/, '').replace(/\/+$/, '') || '/');

    if (request.method === 'OPTIONS') return preflight(request, env);

    try {
      if (path === '/health') return json(health(env));

      if (path === '/order') {
        if (request.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405);
        return await handleOrder(request, env);
      }
      if (path === '/return') {
        if (request.method !== 'POST') return resultPage('결제 결과를 받지 못했어요.', '결제창에서 돌아온 요청이 아니에요. 무신당에서 다시 결제해 주세요.');
        return await handleReturn(request, env);
      }
      if (path === '/verify') {
        if (request.method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405);
        return await handleVerify(request, env);
      }
      return json({ ok: false, error: 'not_found' }, 404);
    } catch (err) {
      console.error('[musindang] unhandled', err && err.stack ? err.stack : String(err));
      return json({ ok: false, error: 'server_error' }, 500);
    }
  }
};

/* =========================================================
   도우미
   ========================================================= */
function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff'
    }
  });
}

function siteOrigin(env) {
  return String(env.ALLOWED_ORIGIN || 'https://musindang.com').replace(/\/+$/, '');
}

function originOk(request, env) {
  /* 브라우저 fetch(POST)는 Origin 을 붙인다. 붙어 있으면 우리 사이트여야 한다. */
  const o = request.headers.get('origin');
  if (!o) return true;
  return o === siteOrigin(env) || o === siteOrigin(env).replace('https://', 'https://www.');
}

function preflight(request, env) {
  const h = new Headers({
    'access-control-allow-methods': 'POST, GET, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '86400'
  });
  const o = request.headers.get('origin');
  if (o && (o === siteOrigin(env) || o === siteOrigin(env).replace('https://', 'https://www.'))) {
    h.set('access-control-allow-origin', o);
    h.set('vary', 'origin');
  }
  return new Response(null, { status: 204, headers: h });
}

const enc = new TextEncoder();
const dec = new TextDecoder();

function b64urlFromBytes(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function bytesFromB64url(s) {
  const b = String(s).replace(/-/g, '+').replace(/_/g, '/');
  const pad = b.length % 4 ? '='.repeat(4 - (b.length % 4)) : '';
  const bin = atob(b + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function sha256Hex(message) {
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(message));
  return [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey(
    'raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return [...new Uint8Array(sig)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

function cleanConcerns(list) {
  const want = Array.isArray(list) ? list.map(String) : String(list || '').split('-');
  return CONCERNS.filter((k) => want.indexOf(k) >= 0);
}

function cleanOrderId(v) {
  return String(v || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
}

/* 우리가 서명하는 값(열람권 토큰·주문 상태)에 쓰는 키.
   UNLOCK_SECRET 을 따로 두면 나이스페이 시크릿 키를 재발급해도 이미 판 열람권이 살아 있다. */
function unlockKey(env) {
  return env.UNLOCK_SECRET || env.NICEPAY_SECRET_KEY || '';
}

function health(env) {
  return {
    ok: true,
    service: 'musindang-api',
    pay: !!env.NICEPAY_SECRET_KEY,
    clientId: env.NICEPAY_CLIENT_ID || CLIENT_ID,
    prices: PRICES,
    ts: Date.now()
  };
}

/* 사이트 안으로만 되돌려 보낸다 — 열람권 토큰이 남의 주소로 새지 않게 */
function safeReturnUrl(raw, env) {
  const fallback = siteOrigin(env) + '/';
  try {
    const u = new URL(String(raw || ''));
    if (u.protocol !== 'https:') return fallback;
    const host = u.hostname;
    if (host !== 'musindang.com' && host !== 'www.musindang.com') return fallback;
    /* 개행·제어문자로 헤더를 깨뜨리지 못하게 */
    return u.toString().replace(/[\r\n]/g, '');
  } catch (e) {
    return fallback;
  }
}

function withParams(ret, params) {
  const q = new URLSearchParams(params).toString();
  if (!q) return ret;
  const i = ret.indexOf('#');
  if (i >= 0) return ret + (ret.endsWith('#') || ret.endsWith('&') ? '' : '&') + q;
  return ret + '#' + q;
}

/* =========================================================
   주문 — 상품·고민을 서버 가격표로만 정하고, 되돌아올 때 검증할
   주문 상태를 서명해 mallReserved 에 실어 보낸다(저장소 없이).
   ========================================================= */
async function handleOrder(request, env) {
  if (!originOk(request, env)) return json({ ok: false, error: 'bad_origin' }, 403);

  const body = await readJson(request);
  if (!body) return json({ ok: false, error: 'bad_json' }, 400);

  const chartKey = String(body.chartKey || '');
  if (!CHART_RE.test(chartKey)) return json({ ok: false, error: 'bad_chart_key' }, 400);

  const concerns = cleanConcerns(body.concerns);
  if (!concerns.length) return json({ ok: false, error: 'bad_concerns' }, 400);

  /* 금액은 요청에서 받지 않는다 — 고민 개수로 상품을 정하고 서버 가격표를 쓴다 */
  const item = ITEM_OF_COUNT[concerns.length];
  if (!item) return json({ ok: false, error: 'bad_concerns_count' }, 400);
  if (body.item && PRICES[body.item] && body.item !== item) {
    return json({ ok: false, error: 'item_count_mismatch' }, 400);
  }

  const amount = PRICES[item];
  const orderId = newOrderId();
  const ret = safeReturnUrl(body.ret, env);

  const order = { c: chartKey, i: item, k: concerns.join('-'), o: orderId, t: Date.now(), r: ret };
  const packed = b64urlFromBytes(enc.encode(JSON.stringify(order)));
  const secret = unlockKey(env);
  const sig = secret ? (await hmacHex(secret, 'mdorder|' + packed)).slice(0, 20) : '';
  const mallReserved = 'o1' + (sig ? '.' + sig : '.x') + '.' + packed;

  return json({
    ok: true,
    orderId,
    item,
    amount,
    goodsName: GOODS[item],
    clientId: env.NICEPAY_CLIENT_ID || CLIENT_ID,
    mallReserved,
    signed: !!sig,
    /* 서명 전(시크릿 미등록)에도 결제창은 열리지만, 돌아온 뒤 승인은 되지 않는다 */
    payReady: !!sig
  });
}

function newOrderId() {
  const t = Date.now().toString(36).toUpperCase().slice(-8);
  let r = '';
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const buf = new Uint8Array(6);
  crypto.getRandomValues(buf);
  for (let i = 0; i < buf.length; i++) r += a[buf[i] % a.length];
  return 'MD' + t + r;
}

async function readJson(request) {
  const len = Number(request.headers.get('content-length') || 0);
  if (len && len > 8 * 1024) return null;
  let text;
  try { text = await request.text(); } catch (e) { return null; }
  if (!text || text.length > 8 * 1024) return null;
  try {
    const v = JSON.parse(text);
    return (v && typeof v === 'object') ? v : null;
  } catch (e) { return null; }
}

async function decodeOrder(mallReserved, env) {
  const secret = unlockKey(env);
  const raw = String(mallReserved || '');
  const m = /^o1\.([A-Za-z0-9_-]{0,40})\.([A-Za-z0-9_-]{0,700})$/.exec(raw);
  if (!m) return { ok: false, error: 'bad_reserved' };
  const sig = m[1];
  const packed = m[2];
  if (secret) {
    const want = (await hmacHex(secret, 'mdorder|' + packed)).slice(0, 20);
    if (!safeEqual(sig, want)) return { ok: false, error: 'bad_reserved_signature' };
  }
  let order = null;
  try { order = JSON.parse(dec.decode(bytesFromB64url(packed))); } catch (e) { return { ok: false, error: 'bad_reserved' }; }
  if (!order || !CHART_RE.test(String(order.c || '')) || !PRICES[order.i]) return { ok: false, error: 'bad_reserved' };
  const concerns = cleanConcerns(String(order.k || ''));
  const wantCount = Number(Object.keys(ITEM_OF_COUNT).find((n) => ITEM_OF_COUNT[n] === order.i)) || 0;
  if (!concerns.length || concerns.length !== wantCount) {
    return { ok: false, error: 'bad_reserved_concerns' };
  }
  return { ok: true, order: { chartKey: String(order.c), item: order.i, concerns, orderId: cleanOrderId(order.o), at: Number(order.t) || 0, ret: safeReturnUrl(order.r, env) } };
}

/* =========================================================
   결제 복귀 — 나이스페이 인증 결과를 받아 승인까지 끝낸다
   ========================================================= */
async function handleReturn(request, env) {
  const secret = env.NICEPAY_SECRET_KEY || '';
  let form;
  try { form = new URLSearchParams(await request.text()); } catch (e) { form = new URLSearchParams(); }

  const p = (k) => String(form.get(k) || '');
  const mallReserved = p('mallReserved');
  const decoded = await decodeOrder(mallReserved, env);
  const ret = decoded.ok ? decoded.order.ret : siteOrigin(env) + '/';

  const fail = (code) => redirect(withParams(ret, { pay: 'fail', code: code }));

  if (!decoded.ok) return fail(decoded.error);

  const order = decoded.order;
  const authResultCode = p('authResultCode');
  const tid = p('tid');
  const orderId = cleanOrderId(p('orderId'));
  const amount = Number(p('amount'));
  const authToken = p('authToken');
  const signature = p('signature');
  const clientId = p('clientId') || CLIENT_ID;
  const isBill = p('isBill');

  if (authResultCode !== '0000') return fail('auth_' + (authResultCode || 'none'));
  if (isBill === 'Y') return fail('billing_not_supported');
  if (!tid) return fail('no_tid');
  if (orderId !== order.orderId) return fail('order_mismatch');
  if (clientId !== CLIENT_ID) return fail('client_mismatch');
  if (!(amount > 0) || amount !== PRICES[order.item]) return fail('amount_mismatch');

  if (!secret) return fail('not_configured');

  /* 인증 응답 위변조 검증 — hex(sha256(authToken + clientId + amount + SecretKey)) */
  const wantSig = await sha256Hex(authToken + clientId + String(amount) + secret);
  if (!safeEqual(String(signature).toLowerCase(), wantSig)) return fail('bad_signature');

  const approved = await approvePayment(env, tid, amount);
  if (!approved.ok) return fail(approved.error);

  let token;
  try {
    token = await issueToken(env, order.chartKey, order.concerns, order.orderId);
  } catch (e) {
    /* 승인은 됐는데 열람권을 못 주는 경우 — 돈만 나가지 않게 즉시 취소한다 */
    console.error('[musindang] token failed after approval', e && e.message);
    await cancelPayment(env, tid, order.orderId, amount, '열람권 발급 실패 자동취소');
    return fail('token_failed');
  }

  return redirect(withParams(ret, {
    pay: 'ok',
    u: token,
    o: order.orderId,
    item: order.item,
    amt: String(amount)
  }));
}

/* 승인 — 이 호출이 있어야만 실제 결제가 된다 */
async function approvePayment(env, tid, amount) {
  const secret = env.NICEPAY_SECRET_KEY || '';
  let res;
  try {
    res = await fetchWithTimeout('https://api.nicepay.co.kr/v1/payments/' + encodeURIComponent(tid), {
      method: 'POST',
      headers: {
        'content-type': 'application/json;charset=utf-8',
        authorization: 'Basic ' + btoa(CLIENT_ID + ':' + secret)
      },
      body: JSON.stringify({ amount })
    }, APPROVE_TIMEOUT_MS);
  } catch (e) {
    /* 응답을 못 받았으면 망취소로 되돌린다(나이스페이 매뉴얼: 승인 타임아웃 시 망취소) */
    await cancelPayment(env, tid, '', amount, '승인 응답 시간초과 망취소');
    return { ok: false, error: 'approve_timeout' };
  }

  let data = null;
  try { data = await res.json(); } catch (e) { data = null; }

  if (!res.ok || !data || data.resultCode !== '0000') {
    console.error('[musindang] approve rejected', res.status, data && data.resultCode, data && data.resultMsg);
    return { ok: false, error: 'approve_rejected' };
  }
  if (data.status !== 'paid') return { ok: false, error: 'not_paid' };
  if (Number(data.amount) !== Number(amount)) {
    /* 승인 금액이 우리 가격표와 다르면 취소한다 */
    await cancelPayment(env, tid, data.orderId || '', Number(data.amount), '승인 금액 불일치 자동취소');
    return { ok: false, error: 'amount_mismatch' };
  }
  return { ok: true, tid, orderId: data.orderId || '' };
}

async function cancelPayment(env, tid, orderId, amount, reason) {
  const secret = env.NICEPAY_SECRET_KEY || '';
  if (!secret || !tid) return false;
  try {
    const res = await fetchWithTimeout('https://api.nicepay.co.kr/v1/payments/' + encodeURIComponent(tid) + '/cancel', {
      method: 'POST',
      headers: {
        'content-type': 'application/json;charset=utf-8',
        authorization: 'Basic ' + btoa(CLIENT_ID + ':' + secret)
      },
      body: JSON.stringify({ reason: reason, orderId: orderId || undefined, amount: amount || undefined })
    }, APPROVE_TIMEOUT_MS);
    const data = await res.json().catch(() => null);
    const ok = !!(res.ok && data && data.resultCode === '0000');
    if (!ok) console.error('[musindang] cancel failed', res.status, data && data.resultCode);
    return ok;
  } catch (e) {
    console.error('[musindang] cancel error', e && e.message);
    return false;
  }
}

async function fetchWithTimeout(url, init, ms) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, Object.assign({}, init, { signal: ctl.signal }));
  } finally {
    clearTimeout(timer);
  }
}

/* =========================================================
   열람권 토큰 — 앱(js/unlock.js)과 같은 형식
     v1.<chartKey>.<고민들>.<발급시각36>.<주문번호>.<서명32>
     서명 = HMAC-SHA256(chartKey|고민들|주문번호, SecretKey) hex 앞 32자
   ========================================================= */
async function issueToken(env, chartKey, concerns, orderId) {
  const secret = unlockKey(env);
  if (!secret) throw new Error('secret missing');
  const oid = cleanOrderId(orderId);
  const mac = await hmacHex(secret, chartKey + '|' + concerns.join('-') + '|' + oid);
  const at = Math.floor(Date.now() / 1000) * 1000;
  return [TOKEN_VERSION, chartKey, concerns.join('-'), at.toString(36).slice(0, 10), oid || '-', mac.slice(0, 32)].join('.');
}

async function handleVerify(request, env) {
  if (!originOk(request, env)) return json({ ok: false, error: 'bad_origin' }, 403);
  const body = await readJson(request);
  if (!body) return json({ ok: false, error: 'bad_json' }, 400);

  const secret = unlockKey(env);
  if (!secret) return json({ ok: false, error: 'not_configured' }, 503);

  const token = String(body.token || '');
  if (!token || token.length > 512) return json({ ok: false, error: 'bad_token' }, 400);

  const parts = token.split('.');
  if (parts.length !== 6 || parts[0] !== TOKEN_VERSION) return json({ ok: false, error: 'bad_token' }, 400);
  const chartKey = parts[1];
  if (!CHART_RE.test(chartKey)) return json({ ok: false, error: 'bad_chart_key' }, 400);
  const concerns = cleanConcerns(parts[2]);
  if (!concerns.length) return json({ ok: false, error: 'bad_concerns' }, 400);
  const orderId = parts[4] === '-' ? '' : cleanOrderId(parts[4]);
  const issuedAt = parseInt(parts[3], 36);
  const mac = await hmacHex(secret, chartKey + '|' + concerns.join('-') + '|' + orderId);
  if (!safeEqual(parts[5], mac.slice(0, 32))) return json({ ok: false, error: 'bad_signature' }, 401);

  const item = ITEM_OF_COUNT[concerns.length] || null;
  const ageOk = isFinite(issuedAt) && issuedAt > 0 && (Date.now() - issuedAt) < MAX_TOKEN_AGE_MS;
  return json({
    ok: true,
    chartKey,
    concerns,
    orderId,
    item,
    amount: item ? PRICES[item] : null,
    issuedAt: isFinite(issuedAt) ? issuedAt : 0,
    stale: !ageOk
  });
}


function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (chr) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[chr]));
}

/* =========================================================
   응답 페이지 — 되돌릴 곳이 없을 때만 쓰는 안내
   ========================================================= */
function redirect(url) {
  return new Response(null, {
    status: 303,
    headers: { location: url, 'cache-control': 'no-store' }
  });
}

function resultPage(title, body) {
  const html = '<!doctype html><html lang="ko"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>' + esc(title) + '</title>' +
    '<style>body{margin:0;background:#08080a;color:#f6f0e4;font-family:-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo",serif;' +
    'display:flex;min-height:100vh;align-items:center;justify-content:center;padding:24px;line-height:1.75}' +
    '.b{max-width:420px;text-align:center}h1{font-size:20px;margin:0 0 12px}p{font-size:14px;color:#cfc6b4;margin:0 0 20px}' +
    'a{display:inline-block;color:#08080a;background:linear-gradient(120deg,#f2dfb4,#c9a55d);text-decoration:none;' +
    'padding:12px 22px;border-radius:10px;font-weight:600}</style></head><body><div class="b">' +
    '<h1>' + esc(title) + '</h1><p>' + esc(body) + '</p>' +
    '<a href="' + esc(siteOrigin({})) + '/">무신당으로 돌아가기</a></div></body></html>';
  return new Response(html, {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }
  });
}
