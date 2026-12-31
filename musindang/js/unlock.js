/* =========================================================
   무신당 열람권 — 고민 단위 판매의 저장·토큰·판정
   ---------------------------------------------------------
   판매 단위는 '고민 하나 = 3,900원'이란다.
     · 한 번 산 고민의 풀이는 결제일로부터 1년간 다시 볼 수 있다(재열람 무료).
     · 다른 고민을 고르면 그 고민은 새로 결제해야 열린다.
   열람권은 (사주, 고민) 한 쌍이 한 칸이다. 사주는 이 사람의 명식
   (사주팔자 + 성별)을 해시한 chartKey로 알아본다. 이름이나 질문이
   달라도 명식이 같으면 같은 사주로 본다.

   저장 키  musindang.unlocked.v1
   저장 모양 {
     "c1a2b3c4d5e6f708:career": {
       ts: 1764000000000,      // 열린 시각(ms)
       orderId: "MD-...",      // 결제 건 번호(없으면 빈 문자열)
       item: "one",            // 산 상품(one·two·all)
       token: "v1.c1a2..:.",   // 그때 발급한 열람 토큰
       verified: false         // 서버 검증을 거쳤는지(지금은 항상 false)
     }, ...
   }

   결과 URL 토큰  #s=<입력>&u=<토큰>
   토큰 형식      v1.<chartKey>.<고민1-고민2>.<발급시각 base36>.<주문번호|->.<서명|>
     예) v1.c1a2b3c4d5e6f708.career-love.mib2x9.MD20261202-0001.
     - chartKey : 'c' + 16자리 hex
     - 고민      : D.CONCERN_ORDER의 키를 '-'로 이은 것
     - 발급시각  : epoch ms를 36진수로
     - 서명      : 지금은 비어 있다(아래 '위조' 설명 참고)

   ⚠ 지금은 서버 비밀키가 없어서 토큰을 위조할 수 있다.
     이 토큰은 "이 브라우저에서 산 것을 잊지 않게" 링크에 실어 두는
     표식일 뿐이고, 손으로 고쳐 쓰면 열린다. 실제로 돈을 받으려면
     Cloudflare Worker가 비밀키로 HMAC-SHA256 서명해 내려주고,
     앱은 CONFIG.UNLOCK_VERIFY_URL로 그 서명을 확인해야 한단다.
     그 자리를 verifyRemote()와 resolve()의 verified 플래그로 비워 두었다.
   ========================================================= */
(function (global) {
  'use strict';

  var STORE_KEY = 'musindang.unlocked.v1';
  var TOKEN_VERSION = 'v1';
  var MAX_TOKEN_LEN = 512;

  var concerns = ['money', 'career', 'love', 'health'];

  function setConcerns(list) {
    if (list && list.length) concerns = list.slice();
  }
  function concernList() { return concerns.slice(); }
  function isConcern(k) { return concerns.indexOf(k) >= 0; }

  /* ---------- 사주 식별자 ---------- */
  /* FNV-1a 두 갈래를 겹친 64비트 해시 — 같은 명식이면 언제나 같은 값이 나온다. */
  function hash64(str) {
    var h1 = 0x811c9dc5, h2 = 0x01000193, i, ch;
    for (i = 0; i < str.length; i++) {
      ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
      h2 = Math.imul(h2 ^ ch, 0x85ebca6b) >>> 0;
      h2 = (h2 ^ (h2 >>> 13)) >>> 0;
      h1 = (h1 ^ (h1 >>> 16)) >>> 0;
    }
    return ('0000000' + h1.toString(16)).slice(-8) + ('0000000' + h2.toString(16)).slice(-8);
  }

  /* 명식(사주팔자 + 성별)으로 사주를 알아본다. 시주를 모르면 '--' 한 칸이 빈다. */
  function chartKeyOf(chart) {
    if (!chart || !chart.pillars) return '';
    var p = chart.pillars;
    var gz = ['year', 'month', 'day', 'hour'].map(function (k) {
      return p[k] ? (p[k].stem.han + p[k].branch.han) : '--';
    }).join('');
    var gender = (chart.input && chart.input.gender === 'female') ? 'f' : 'm';
    return 'c' + hash64(gz + '|' + gender);
  }

  function keyOf(chartKey, concern) { return chartKey + ':' + concern; }

  /* ---------- 저장소 ---------- */
  function store() {
    try { return global.localStorage || null; } catch (e) { return null; }
  }

  function readAll() {
    var s = store();
    if (!s) return {};
    try {
      var raw = JSON.parse(s.getItem(STORE_KEY) || '{}');
      return (raw && typeof raw === 'object') ? raw : {};
    } catch (e) { return {}; }
  }

  function writeAll(all) {
    var s = store();
    if (!s) return false;
    try { s.setItem(STORE_KEY, JSON.stringify(all)); return true; } catch (e) { return false; }
  }

  /* ---------- 판정 ---------- */
  /* 이 브라우저에서 산 것 + 이번에 링크로 받은 토큰을 함께 본다. */
  var session = { chartKey: '', concerns: [], token: '', verified: false, orderId: '' };

  function localRecord(chartKey, concern) {
    var all = readAll();
    return all[keyOf(chartKey, concern)] || null;
  }

  function resolve(chartKey, concern) {
    if (!chartKey || !isConcern(concern)) return null;
    var rec = localRecord(chartKey, concern);
    if (rec) return rec;
    if (session.chartKey === chartKey && session.concerns.indexOf(concern) >= 0) {
      return { ts: 0, orderId: session.orderId, item: 'link', token: session.token, verified: session.verified, fromLink: true };
    }
    return null;
  }

  function isUnlocked(chartKey, concern) { return !!resolve(chartKey, concern); }

  /* 서버(/api/verify)가 서명을 확인해 준 기록만 '열림'으로 본다.
     저장소를 손으로 고쳐 verified:false 기록을 만들어도 유료 본문은 그려지지 않는다. */
  function isVerified(chartKey, concern) {
    var rec = resolve(chartKey, concern);
    return !!(rec && rec.verified === true);
  }

  /* 서버 확인을 마친 열람권 — 이번 방문 세션과 저장소에 함께 남긴다 */
  function markVerified(chartKey, list, meta) {
    meta = meta || {};
    var cs = (list || []).filter(isConcern);
    if (!chartKey || !cs.length) return [];
    session = {
      chartKey: chartKey,
      concerns: cs.slice(),
      token: meta.token || '',
      verified: true,
      orderId: meta.orderId || ''
    };
    return grantSet(chartKey, cs, {
      ts: meta.ts, orderId: meta.orderId, item: meta.item || 'one',
      verified: true, token: meta.token || ''
    });
  }

  function recordConcerns(chartKey, all) {
    var pre = chartKey + ':';
    return Object.keys(all || readAll()).filter(function (k) {
      return k.indexOf(pre) === 0 && isConcern(k.slice(pre.length));
    }).map(function (k) { return k.slice(pre.length); })
      .sort(function (a, b) { return concerns.indexOf(a) - concerns.indexOf(b); });
  }

  /* 이 사주에서 지금 열려 있는 고민 전체(저장 + 링크 토큰) */
  function concernsOf(chartKey) {
    var out = recordConcerns(chartKey);
    if (session.chartKey === chartKey) {
      session.concerns.forEach(function (k) { if (out.indexOf(k) < 0) out.push(k); });
    }
    return out;
  }

  /* ---------- 토큰 ---------- */
  function b36(n) { return Number(n || 0).toString(36); }

  function buildToken(chartKey, list, meta) {
    meta = meta || {};
    var cs = (list || []).filter(isConcern);
    if (!chartKey || !cs.length) return '';
    var at = meta.issuedAt || Date.now();
    var order = meta.orderId || '-';
    return [TOKEN_VERSION, chartKey, cs.join('-'), b36(at).slice(0, 10),
      String(order).replace(/[^A-Za-z0-9_-]/g, ''), meta.sig || ''].join('.');
  }

  function parseToken(tok) {
    if (!tok || typeof tok !== 'string' || tok.length > MAX_TOKEN_LEN) return null;
    var parts = tok.split('.');
    if (parts.length !== 6) return null;
    if (parts[0] !== TOKEN_VERSION) return null;
    if (!/^c[0-9a-f]{16}$/.test(parts[1])) return null;
    var cs = parts[2].split('-').filter(function (k) { return isConcern(k); });
    if (!cs.length) return null;
    var at = parseInt(parts[3], 36);
    return {
      version: parts[0], chartKey: parts[1], concerns: cs,
      issuedAt: isFinite(at) ? at : 0,
      orderId: parts[4] === '-' ? '' : parts[4],
      sig: parts[5] || '',
      raw: tok
    };
  }

  /* 링크로 받은 토큰을 이번 방문에만 얹는다(저장은 결제 확정 경로에서만). */
  function applyToken(tok) {
    var p = parseToken(tok);
    if (!p) return null;
    session = {
      chartKey: p.chartKey, concerns: p.concerns.slice(), token: p.raw,
      verified: false, orderId: p.orderId
    };
    return p;
  }

  function clearSession() {
    session = { chartKey: '', concerns: [], token: '', verified: false, orderId: '' };
  }

  function sessionFor(chartKey) {
    return (session.chartKey === chartKey) ? session : null;
  }

  /* 결과 링크에 실을 토큰 — 저장된 열람권이 있으면 그것으로, 없으면 받은 링크 토큰 그대로. */
  function tokenFor(chartKey) {
    if (!chartKey) return '';
    var all = readAll();
    var cs = recordConcerns(chartKey, all);
    if (cs.length) {
      var first = all[keyOf(chartKey, cs[0])] || {};
      var stored = first.token ? parseToken(first.token) : null;
      if (stored && stored.chartKey === chartKey && cs.every(function (k) { return stored.concerns.indexOf(k) >= 0; })) {
        return stored.raw;
      }
      var ts = cs.map(function (k) { return (all[keyOf(chartKey, k)] || {}).ts || 0; })
        .filter(function (n) { return n > 0; }).sort(function (a, b) { return a - b; })[0];
      return buildToken(chartKey, cs, { issuedAt: ts || Date.now(), orderId: first.orderId });
    }
    var s = sessionFor(chartKey);
    return s ? s.token : '';
  }

  /* ---------- 결제 확정 → 열람권 발급 ---------- */
  /* 저장이 일어나는 단 하나의 문. PG(또는 워커)가 결제를 확인한 뒤에만 부른다. */
  function grantUnlock(chartKey, concern, meta) {
    meta = meta || {};
    if (!chartKey || !isConcern(concern)) return null;
    var all = readAll();
    var k = keyOf(chartKey, concern);
    var prev = all[k] || {};
    all[k] = {
      ts: meta.ts || Date.now(),
      orderId: meta.orderId != null ? String(meta.orderId) : (prev.orderId || ''),
      item: meta.item || prev.item || 'one',
      token: '',
      verified: !!meta.verified
    };
    /* 이 사주에서 산 고민 전체를 담은 토큰을 다시 만들어 각 기록에 나눠 둔다.
       서버(Worker)가 서명해 준 토큰(meta.token)을 받았으면 그것을 그대로 보관한다 —
       서명을 잃으면 결과지 메일 발송(/receipt)에서 "돈 낸 풀이"임을 증명할 수 없다. */
    var cs = recordConcerns(chartKey, all);
    var ts = cs.map(function (c) { return all[keyOf(chartKey, c)].ts; }).sort(function (a, b) { return a - b; })[0];
    var given = meta.token ? parseToken(meta.token) : null;
    if (!given || !given.sig) {
      /* 이 사주에 이미 서명 토큰이 있으면 그걸 우선 본다(서명을 잃지 않게) */
      cs.forEach(function (c) {
        var r = all[keyOf(chartKey, c)];
        if (!given || !given.sig) {
          var t = r && r.token ? parseToken(r.token) : null;
          if (t && t.sig) given = t;
        }
      });
    }
    var tok = (given && given.sig && given.chartKey === chartKey &&
      cs.every(function (c) { return given.concerns.indexOf(c) >= 0; }))
      ? given.raw
      : buildToken(chartKey, cs, { issuedAt: ts, orderId: all[k].orderId });
    cs.forEach(function (c) { all[keyOf(chartKey, c)].token = tok; });
    writeAll(all);
    return all[k];
  }

  /* 여러 고민을 한 번에(세트 결제) */
  function grantSet(chartKey, list, meta) {
    var out = [];
    (list || []).forEach(function (k) {
      var r = grantUnlock(chartKey, k, meta);
      if (r) out.push(r);
    });
    return out;
  }

  /* ---------- 서버 검증 자리 ---------- */
  /* CONFIG.UNLOCK_VERIFY_URL(Cloudflare Worker)이 정해지면:
       POST {token} → { ok:true, chartKey, concerns, orderId }
     응답이 오면 그 결과를 확정으로 삼는다. 지금은 주소가 비어 있어 아무것도 하지 않는다. */
  function verifyRemote(url, tok, cb) {
    if (!url || !tok) { cb && cb(null, null); return; }
    try {
      var xhr = new global.XMLHttpRequest();
      xhr.open('POST', url, true);
      xhr.setRequestHeader('Content-Type', 'application/json');
      xhr.onload = function () {
        var data = null;
        try { data = JSON.parse(xhr.responseText || 'null'); } catch (e) { data = null; }
        cb && cb(null, (xhr.status >= 200 && xhr.status < 300) ? data : null);
      };
      xhr.onerror = function () { cb && cb(new Error('verify failed'), null); };
      xhr.send(JSON.stringify({ token: tok }));
    } catch (e) { cb && cb(e, null); }
  }

  global.MD_UNLOCK = {
    STORE_KEY: STORE_KEY,
    TOKEN_VERSION: TOKEN_VERSION,
    setConcerns: setConcerns,
    concernList: concernList,
    isConcern: isConcern,
    hash64: hash64,
    chartKeyOf: chartKeyOf,
    keyOf: keyOf,
    readAll: readAll,
    resolve: resolve,
    isUnlocked: isUnlocked,
    isVerified: isVerified,
    markVerified: markVerified,
    concernsOf: concernsOf,
    buildToken: buildToken,
    parseToken: parseToken,
    applyToken: applyToken,
    clearSession: clearSession,
    sessionFor: sessionFor,
    tokenFor: tokenFor,
    grantUnlock: grantUnlock,
    grantSet: grantSet,
    verifyRemote: verifyRemote
  };
})(typeof window !== 'undefined' ? window : this);
