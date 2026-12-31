/* =========================================================
   무신당 사주 앱 — 화면 흐름 / 결과지 렌더링
   ========================================================= */
(function () {
  'use strict';

  var D = window.MD_DATA, E = window.MD_ENGINE, U = window.MD_UNLOCK;
  /* 앞선 스크립트(data·engine·unlock) 하나가 로드되지 않아도 아래 화면 흐름은 살아 있게 둔다.
     여기서 예외가 나면 스크립트 전체가 멈춰 버튼이 통째로 죽는다. */
  try { if (U && D && D.CONCERN_ORDER) U.setConcerns(D.CONCERN_ORDER); } catch (e) { /* 무시 */ }

  /* ============ 설정 ============ */
  var CONFIG = {
    /* 유료 전환 스위치: false = 전 구간 무료 공개 / true = 산 고민만 열린다 */
    PAYWALL_ENABLED: true,

    /* ---- 판매 단위: 고민 하나 = 3,900원 ----
       한 번 산 고민의 풀이는 결제일로부터 1년간 확인(재열람 무료).
       다른 고민을 고르면 그 고민은 새로 결제해야 열린다. */
    PAYWALL_UNIT: '고민 하나',
    PAYWALL_PRODUCT: '무신당 고민 풀이',
    PAYWALL_PRICE: '3,900원',
    PAYWALL_NOTE: '정밀 풀이는 정식 오픈 때 열린단다.',

    /* ---- 나이스페이 포스타트 (Server 승인 모델) ----
       결제창은 pay.nicepay.co.kr/v1/js/ 의 AUTHNICE.requestPay 로 연다.
       카드 인증 결과는 /api/return 으로 돌아오고, 그 Worker 가 승인 API를 부른 뒤에야 결제가 된다.
       시크릿 키는 코드에 없다 — Cloudflare Worker 시크릿(NICEPAY_SECRET_KEY)으로만 둔다. */
    NICEPAY_CLIENT_ID: 'R2_ccec16c46fdd40f8b03248847e4b87d4',
    ORDER_URL: '/api/order',            /* 주문번호·금액·서명된 mallReserved 발급 */
    UNLOCK_VERIFY_URL: '/api/verify',   /* 발급된 열람권 토큰의 서명 검증 */
    PAY_RETURN: '/api/return',          /* 나이스페이 결제창이 되돌아오는 자리 */
    UNLOCK_PARAM: 'u',

    /* 결과지 PDF를 메일로 받는 자리 — Cloudflare Worker의 /receipt 주소.
       비어 있으면 버튼은 "준비 중" 안내만 띄우고 아무것도 보내지 않는다.
       값을 채우면 sendReceipt()가 그 주소로 결과지 HTML과 이메일 주소를 보낸다.
       (이메일 주소는 저장하지 않는다 — localStorage·주소 파라미터 어디에도 남기지 않는다) */
    RECEIPT_URL: '',

    /* ---- PG 전 임시 접수 — 오픈 알림(사전예약) 메일 ----
       결제창(PAYWALL_URL)이 비어 있는 동안 '결제하기'를 누르면
       메일 한 칸을 받아 이 주소로 보낸다. 응답은 구글 설문지로 쌓이고,
       운영자는 설문지 '응답' 탭에서 그대로 읽는다.
       RESERVE_URL이 비어 있으면 폼은 열리되 접수는 되지 않는다. */
    RESERVE_URL: 'https://docs.google.com/forms/d/e/1FAIpQLSeSn9WVAqbhleM4t2N7IS9tZPysYfZ9ykZni1KsUKr0C5gZvg/formResponse',
    RESERVE_ENTRY: 'entry.2064754062',
    RESERVE_FORM: 'https://docs.google.com/forms/d/e/1FAIpQLSeSn9WVAqbhleM4t2N7IS9tZPysYfZ9ykZni1KsUKr0C5gZvg/viewform',

    /* 상품 — 단품이 기본 결제 단위이고, 세트는 고민을 2개 이상 묶는 형태다.
       정가 앵커(취소선)와 할인율은 팔린 적 없는 값이라 표시하지 않는다. */
    PAYWALL_ITEMS: [
      {
        id: 'one', tag: '단품', count: 1, name: '고민 하나 정밀 풀이',
        includes: '내가 고른 고민 하나 — 2027 총운·고민별 풀이·열두 달 흐름·최고의 달·길일·개운 처방·대운·직답 전체',
        price: 3900
      },
      {
        id: 'two', tag: '고민 2개', count: 2, name: '고민 두 개 정밀 풀이',
        includes: '고민 두 개를 함께 — 지금 고른 고민과 시트에서 하나 더',
        price: 6900
      },
      {
        id: 'all', tag: '네 고민 전부', count: 4, name: '고민 네 개 정밀 풀이',
        includes: '재물·사업 · 이직·진로 · 연애·결혼 · 건강·대인 네 가지를 한 번에',
        price: 9900
      }
    ],

    ANALYZE_MS: 3600,
    STORE_KEY: 'musindang.input.v1',
    /* 5단계에서 받은 결과지 수신 연락처 — 사주 입력값과 따로 보관한다(결과지 주소·공유 링크에 섞이지 않게). */
    LEAD_KEY: 'musindang.lead.v1',
    /* 연락처를 받아 둘 서버 자리. 비어 있는 동안은 기기에만 저장하고 아무 데도 보내지 않는다.
       (worker/의 /lead 는 아직 배포되지 않았고, 구글 폼은 오픈 알림 전용이라 섞지 않는다.)
       값을 채우면 sendLead()가 결과지 진입을 막지 않는 선에서 조용히 보낸다. */
    LEAD_URL: '',
    BRAND: '무신당'
  };

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  /* ============ GA4 이벤트 ============
     index.html의 gtag.js가 로드되지 않았거나(광고 차단 등) 아직 준비되지 않았으면
     조용히 넘어간다. 추적 실패가 앱 동작을 막지 않도록 전부 try/catch 안에서만 부른다.
     ?me=1 로 켠 내부(본인) 접속 플래그가 있으면 어떤 이름의 전송도 내보내지 않는다. */
  function track(name, params) {
    try {
      if (window.__musindangInternal) return;
      if (typeof window.gtag === 'function') window.gtag('event', name, params || {});
    } catch (e) { /* 추적 실패는 무시 */ }
  }

  /* ============ 초기화 방어 ============
     iOS 인앱 브라우저(인스타·카카오·페북)의 WKWebView 에서는
     localStorage·URLSearchParams·history·서드파티 스크립트가 예외를 던지거나
     의존 스크립트가 늦게/못 불러와지는 일이 있다.
     초기화 한 단계가 실패해도 나머지 단계와 버튼 이벤트가 살아 있도록,
     모든 초기화 호출은 이 함수를 거친다. */
  function safe(label, fn) {
    try { return fn(); } catch (e) {
      try { console.warn('[musindang] 초기화 실패: ' + label, e); } catch (_) {}
      return null;
    }
  }

  /* ============ 테마 진입 (?topic=love|money|career|health) ============
     인스타 릴스·프로필 링크에서 고민별로 들어오게 한다.
     기본 "/" 는 지금처럼 2027 정미년 신년운세(금전줄)을 그대로 둔다. */
  var TOPICS = {
    money: {
      label: '재물·사업',
      badge: '재물·사업 테마',
      eyebrow: '2027 정미년 · 재물·사업',
      title: '금전줄 터지는 달은<br>따로 있단다.',
      sub: '네 사주에 이미 다 비친다.',
      desc: '절기까지 맞춰 세운 네 사주팔자 여덟 글자.<br>거기서 2027년 돈이 들어오는 달과 새는 달을 읽어 준다.',
      cta: '무료로 내 재물운 보기'
    },
    love: {
      label: '연애·결혼',
      badge: '연애·짝사랑 테마',
      eyebrow: '2027 정미년 · 연애·인연',
      title: '인연의 문이 열리는 달은<br>따로 있단다.',
      sub: '짝사랑도 인연도 다 비친다.',
      desc: '절기까지 맞춰 세운 네 사주팔자 여덟 글자.<br>거기서 2027년 인연의 때와 마음이 통하는 달을 읽어 준다.',
      cta: '무료로 내 인연운 보기'
    },
    career: {
      label: '이직·진로',
      badge: '이직·진로 테마',
      eyebrow: '2027 정미년 · 이직·진로',
      title: '자리가 바뀌는 달은<br>따로 있단다.',
      sub: '지킬 자리와 떠날 자리.',
      desc: '절기까지 맞춰 세운 네 사주팔자 여덟 글자.<br>거기서 2027년 옮겨야 할 때와 버텨야 할 때를 읽어 준다.',
      cta: '무료로 내 진로운 보기'
    },
    health: {
      label: '건강·대인',
      badge: '건강·대인 테마',
      eyebrow: '2027 정미년 · 건강·대인',
      title: '몸이 신호를 보내는 달은<br>따로 있단다.',
      sub: '아낄 것과 사람 사이.',
      desc: '절기까지 맞춰 세운 네 사주팔자 여덟 글자.<br>거기서 2027년 몸을 아껴야 할 때와 사람 사이의 결을 읽어 준다.',
      cta: '무료로 내 건강운 보기'
    }
  };

  /* 테마를 화면에 입힌다 — 히어로 카피·뱃지·CTA, 테마 카드 선택 표식까지 */
  function applyTopic(topic) {
    var t = TOPICS[topic];
    if (!t) return '';
    state.intent = topic;
    state.input.concern = topic;
    var b = $('#heroBadge'); if (b) { b.textContent = t.badge; b.hidden = false; }
    var eb = $('#heroEyebrowText'); if (eb) eb.textContent = t.eyebrow;
    var tm = $('#heroTitleMain'); if (tm) tm.innerHTML = t.title;
    var ts = $('#heroTitleSub'); if (ts) ts.textContent = t.sub;
    var d = $('#heroDesc'); if (d) d.innerHTML = t.desc;
    var c = $('#heroCtaTxt'); if (c) c.textContent = t.cta;
    $$('.screen--landing [data-intent]').forEach(function (btn) { btn.setAttribute('data-intent', topic); });
    document.title = '무신당 · 2027 정미년 ' + t.label + ' 운세';
    return topic;
  }

  function topicFromUrl() {
    var t = '';
    try { t = (new URLSearchParams(location.search)).get('topic') || ''; } catch (e) { t = ''; }
    t = String(t).toLowerCase();
    return TOPICS[t] ? t : '';
  }

  var ICONS = {
    coin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3"><circle cx="12" cy="12" r="8.2"/><circle cx="12" cy="12" r="3.4"/><path d="M12 3.8v3M12 17.2v3M3.8 12h3M17.2 12h3" stroke-linecap="round"/></svg>',
    compass: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3"><circle cx="12" cy="12" r="8.4"/><path d="M15.2 8.8l-2 4.4-4.4 2 2-4.4 4.4-2z" stroke-linejoin="round"/></svg>',
    heart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M12 19.5s-7-4.3-7-9a4 4 0 017-2.6A4 4 0 0119 10.5c0 4.7-7 9-7 9z" stroke-linejoin="round"/></svg>',
    leaf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M19 5c-7 0-12 3.6-12 9a5 5 0 005 5c5.4 0 7-6.5 7-14z" stroke-linejoin="round"/><path d="M7 19c1.5-4 4.2-7 8-9" stroke-linecap="round"/></svg>'
  };

  var state = {
    screen: 'landing',
    step: 1,
    intent: 'newyear',
    input: {
      name: '', gender: null, calendar: 'solar', isLeap: false,
      year: '', month: '', day: '', hourIndex: null, hourUnknown: false, concern: null, question: '',
      email: '', phone: '', consent: false
    },
    chart: null,
    chartKey: '',
    selectedMonth: 0,
    stepEnteredAt: 0
  };

  /* ============ 화면 전환 ============ */
  function showScreen(name) {
    ['landing', 'form', 'loading', 'result'].forEach(function (k) {
      var el = $('#screen' + k.charAt(0).toUpperCase() + k.slice(1));
      if (el) el.classList.toggle('is-active', k === name);
    });
    state.screen = name;
    var scr = $('#screen' + name.charAt(0).toUpperCase() + name.slice(1));
    if (scr) scr.scrollTop = 0;
    /* 입력 화면에 들어올 때마다 어느 단계에 서 있는지 남긴다 */
    if (name === 'form') emitStepView();
    /* 랜딩이 보일 때마다 저장된 사주를 다시 확인해 '이어 보기'를 살린다 */
    if (name === 'landing') refreshLastButton();
  }

  /* ---------- 단계 계측 ----------
     step_view: 그 단계 화면이 열린 시점
     step_complete: 다음으로 넘어간 시점(단계별 소요 시간 포함) */
  function emitStepView() {
    state.stepEnteredAt = (window.performance && performance.now) ? performance.now() : Date.now();
    var n = state.step;
    if (n < 1 || n > 5) return;
    track('step_view', { step: n });
  }

  function stepElapsed() {
    var now = (window.performance && performance.now) ? performance.now() : Date.now();
    var from = state.stepEnteredAt || now;
    return Math.max(0, Math.round(now - from));
  }

  /* '지난 사주 다시 보기' — 페이지 로드 때 한 번만 붙이면 같은 세션에서 죽은 버튼이 되므로,
     랜딩이 보일 때마다 localStorage를 다시 읽어 라벨·동작을 새로 붙인다. */
  function refreshLastButton() {
    var b = $('#btnLast');
    if (!b) return;
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem(CONFIG.STORE_KEY) || 'null'); } catch (e) { saved = null; }
    if (!saved || !saved.input) {
      b.hidden = true;
      b.onclick = null;
      b.textContent = '지난번에 본 사주 이어 보기';
      return;
    }
    b.hidden = false;
    b.textContent = (saved.input.name ? saved.input.name + ' 님의 ' : '') + '지난 사주 다시 보기';
    b.onclick = function () {
      Object.assign(state.input, saved.input);
      prefillForm();
      runAnalysis();
    };
  }

  /* ============ 랜딩 ============ */
  /* 첫 화면 CTA — 요소별 리스너 대신 문서 단위 위임으로 받는다.
     초기화 도중 어느 단계가 예외로 멈춰도 버튼은 살아 있게 하고,
     iOS 인앱 웹뷰에서 늦게 그려지는 요소에도 그대로 걸린다. */
  var lastCtaAt = 0;
  function handleCtaIntent(intent) {
    /* click 과 pointerup 이 겹쳐 두 번 열리지 않게 */
    var now = Date.now();
    if (now - lastCtaAt < 400) return;
    lastCtaAt = now;
    startFromLanding(intent);
  }

  function initActions() {
    document.addEventListener('click', function (ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest('.screen--landing [data-intent]') : null;
      if (!btn) return;
      handleCtaIntent(btn.getAttribute('data-intent'));
    });
  }

  /* iOS 인앱 웹뷰에서는 탭이 click 으로 승격되지 않고 끝나는 일이 있다.
     그 경우를 위해 "제대로 짧게 누른" 터치의 pointerup 을 보조 경로로 받는다.
     (스크롤 하다 손을 땐 경우는 움직임·시간으로 걸러 낸다) */
  function initTapFallback() {
    if (!window.PointerEvent) return;
    var start = null;
    document.addEventListener('pointerdown', function (ev) {
      start = null;
      if (ev.pointerType && ev.pointerType === 'mouse') return;
      var btn = ev.target && ev.target.closest ? ev.target.closest('.screen--landing [data-intent]') : null;
      if (!btn) return;
      start = { btn: btn, x: ev.clientX, y: ev.clientY, t: Date.now() };
    }, true);
    document.addEventListener('pointercancel', function () { start = null; }, true);
    document.addEventListener('pointerup', function (ev) {
      var s = start; start = null;
      if (!s) return;
      var moved = Math.abs(ev.clientX - s.x) + Math.abs(ev.clientY - s.y);
      if (moved > 12 || Date.now() - s.t > 800) return;
      handleCtaIntent(s.btn.getAttribute('data-intent'));
    }, true);
  }

  /* 랜딩의 CTA 는 어떤 경우에도 1단계 폼을 연다 — 앞 단계가 실패해도 화면 전환은 보장한다. */
  function startFromLanding(intent) {
    state.intent = intent;
    safe('cta-concern', function () {
      /* 테마로 들어온 상태라면 그 고민이 4단계에 미리 골려 있어야 한다 */
      if (TOPICS[intent]) state.input.concern = intent;
      syncConcernUI();
    });
    /* GA4 — 랜딩의 첫 버튼(깔때기 맨 위) */
    track('cta_click', { place: 'landing', intent: intent });
    safe('cta-step', function () { goStep(1); });
    showScreen('form');
  }

  function initLanding() {
    /* 첫 화면은 히어로 한 장 — 스크롤 아래에는 접기형 사업자 정보 푸터만 있다.
       (?topic= 테마 진입은 주소로만 하고, 4단계 고민은 applyTopic 이 미리 골라 둔다) */
    refreshLastButton();
  }

  /* 4단계 고민 카드의 선택 표식만 다시 맞춘다 */
  function syncConcernUI() {
    $$('#concernGrid .concern').forEach(function (x) {
      var on = x.getAttribute('data-concern') === state.input.concern;
      x.classList.toggle('is-on', on);
      x.setAttribute('aria-checked', on ? 'true' : 'false');
    });
  }

  /* ============ 폼 초기화 ============ */
  function initForm() {
    $('#inpName').addEventListener('input', function () {
      state.input.name = this.value.trim();
      updateNext();
    });

    $$('#genderRow .choice').forEach(function (b) {
      b.addEventListener('click', function () {
        state.input.gender = b.getAttribute('data-gender');
        $$('#genderRow .choice').forEach(function (x) {
          var on = x === b;
          x.classList.toggle('is-on', on);
          x.setAttribute('aria-checked', on ? 'true' : 'false');
        });
        updateNext();
      });
    });

    $$('#calRow .seg').forEach(function (b) {
      b.addEventListener('click', function () {
        if (state.input.calendar === b.getAttribute('data-cal')) return;
        state.input.calendar = b.getAttribute('data-cal');
        $$('#calRow .seg').forEach(function (x) {
          var on = x === b;
          x.classList.toggle('is-active', on);
          x.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        state.input.isLeap = false;
        $('#inpLeap').checked = false;
        $('#leapWrap').hidden = state.input.calendar !== 'lunar';
        syncCalendarUI();
        buildDays();
        updateNext();
      });
    });

    $('#inpLeap').addEventListener('change', function () {
      state.input.isLeap = this.checked;
      buildDays();
    });

    /* 연/월/일 — 키보드 직접 입력 */
    var yInp = $('#inpYear'), mInp = $('#inpMonth'), dInp = $('#inpDay');

    function digits(inp, maxLen) {
      var v = inp.value.replace(/[^0-9]/g, '');
      if (v.length > maxLen) v = v.slice(0, maxLen);
      if (inp.value !== v) inp.value = v;
      return v;
    }

    yInp.addEventListener('input', function () {
      var v = digits(this, 4);
      state.input.year = v ? +v : '';
      if (v.length === 4) mInp.focus();
      syncCalendarUI(); validateDate(); updateNext();
    });
    mInp.addEventListener('input', function () {
      var v = digits(this, 2);
      state.input.month = v ? +v : '';
      if (v.length === 2 || (v.length === 1 && +v >= 2)) dInp.focus();
      syncCalendarUI(); validateDate(); updateNext();
    });
    dInp.addEventListener('input', function () {
      var v = digits(this, 2);
      state.input.day = v ? +v : '';
      validateDate(); updateNext();
    });

    /* 시진 */
    var grid = $('#hourGrid');
    D.BRANCH_ORDER.forEach(function (b, i) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hour';
      btn.setAttribute('data-hour', i);
      btn.innerHTML = '<span class="hour-han">' + b + '</span>' +
        '<span class="hour-name">' + D.BRANCHES[b].ko + '시 · ' + D.BRANCHES[b].animal + '</span>' +
        '<span class="hour-time">' + D.BRANCHES[b].time.replace(/ /g, '') + '</span>';
      btn.addEventListener('click', function () {
        state.input.hourIndex = i;
        state.input.hourUnknown = false;
        $$('#hourGrid .hour').forEach(function (x) { x.classList.toggle('is-on', x === btn); });
        $('#btnNoHour').classList.remove('is-on');
        $('#btnNoHour').setAttribute('aria-pressed', 'false');
        updateNext();
      });
      grid.appendChild(btn);
    });

    $('#btnNoHour').addEventListener('click', function () {
      state.input.hourUnknown = true;
      state.input.hourIndex = null;
      $$('#hourGrid .hour').forEach(function (x) { x.classList.remove('is-on'); });
      this.classList.add('is-on');
      this.setAttribute('aria-pressed', 'true');
      updateNext();
    });

    /* 고민 */
    var cg = $('#concernGrid');
    D.CONCERN_ORDER.forEach(function (k) {
      var c = D.CONCERNS[k];
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'concern' + (state.input.concern === k ? ' is-on' : '');
      btn.setAttribute('data-concern', k);
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', state.input.concern === k ? 'true' : 'false');
      btn.innerHTML = '<span class="concern-ico">' + (ICONS[c.icon] || '') + '</span>' +
        '<span class="concern-main"><span class="concern-name">' + c.label + '</span>' +
        '<span class="concern-desc">' + c.desc + '</span></span>' +
        '<span class="concern-mark"></span>';
      btn.addEventListener('click', function () {
        state.input.concern = k;
        $$('#concernGrid .concern').forEach(function (x) {
          var on = x === btn;
          x.classList.toggle('is-on', on);
          x.setAttribute('aria-checked', on ? 'true' : 'false');
        });
        updateNext();
      });
      cg.appendChild(btn);
    });

    /* 직접 묻고 싶은 질문 (선택) */
    var qInp = $('#inpQuestion'), qCount = $('#qCount');
    if (qInp) {
      qInp.addEventListener('input', function () {
        if (this.value.length > 300) this.value = this.value.slice(0, 300);
        state.input.question = this.value.trim();
        if (qCount) qCount.textContent = this.value.length;
      });
      $$('#askExamples .ask-ex').forEach(function (b) {
        b.addEventListener('click', function () {
          qInp.value = b.getAttribute('data-ex');
          qInp.dispatchEvent(new Event('input'));
          qInp.focus();
        });
      });
    }

    /* 5단계 — 결과지 받아볼 연락처 */
    var emailInp = $('#inpEmail'), phoneInp = $('#inpPhone'), agreeInp = $('#inpAgree');
    if (emailInp) {
      emailInp.addEventListener('input', function () {
        state.input.email = this.value.trim();
        updateNext();
      });
      emailInp.addEventListener('blur', function () {
        state.input.email = this.value.trim();
        if (this.value && !isValidEmail(this.value)) setContactHint('메일 주소 모양을 다시 한 번 보아라.');
        else setContactHint('');
        updateNext();
      });
    }
    if (phoneInp) {
      phoneInp.addEventListener('input', function () {
        var digits = this.value.replace(/[^0-9]/g, '').slice(0, 11);
        var pretty = formatPhone(digits);
        if (this.value !== pretty) this.value = pretty;
        state.input.phone = digits;
        updateNext();
      });
      phoneInp.addEventListener('blur', function () {
        if (this.value && !isValidMobileKR(this.value)) setContactHint('휴대폰 번호는 010으로 시작하는 번호를 적어라.');
        else setContactHint('');
        updateNext();
      });
    }
    if (agreeInp) {
      agreeInp.addEventListener('change', function () {
        state.input.consent = this.checked;
        var wrap = $('#agreeWrap');
        if (wrap) wrap.classList.toggle('is-on', this.checked);
        updateNext();
      });
    }

    /* 이동 */
    $('#btnBack').addEventListener('click', function () {
      if (state.step > 1) goStep(state.step - 1);
      else showScreen('landing');
    });
    $('#btnCloseForm').addEventListener('click', function () { showScreen('landing'); });
    $('#btnNext').addEventListener('click', function () {
      if (!stepValid(state.step)) {
        if (state.step === 5) setContactHint('연락처와 동의를 확인해 주거라.');
        return;
      }
      track('step_complete', { step: state.step, elapsed_ms: stepElapsed() });
      if (state.step < 5) { goStep(state.step + 1); return; }
      submitLeadAndAnalyze();
    });
  }

  /* ============ 5단계 연락처 ============
     받은 연락처는 기기에만 저장하고, 서버 주소(CONFIG.LEAD_URL)가 비어 있으면
     아무 데도 보내지 않는다. 어떤 경우에도 결과지 진입을 막지 않는다. */
  function isValidEmail(v) {
    return /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(String(v || '').trim());
  }

  function isValidMobileKR(v) {
    var d = String(v || '').replace(/[^0-9]/g, '');
    return /^01[016789][0-9]{7,8}$/.test(d);
  }

  function formatPhone(d) {
    d = String(d || '').replace(/[^0-9]/g, '');
    if (d.length < 4) return d;
    if (d.length < 8) return d.slice(0, 3) + '-' + d.slice(3);
    if (d.length === 10) return d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6);
    return d.slice(0, 3) + '-' + d.slice(3, 7) + '-' + d.slice(7, 11);
  }

  var CONTACT_HINT_DEFAULT = '';
  function setContactHint(msg) {
    var h = $('#contactHint');
    if (!h) return;
    if (!CONTACT_HINT_DEFAULT) CONTACT_HINT_DEFAULT = h.textContent;
    h.textContent = msg || CONTACT_HINT_DEFAULT;
    h.classList.toggle('hint--warn', !!msg);
  }

  function saveLead() {
    var lead = {
      email: state.input.email || '',
      phone: state.input.phone || '',
      concern: state.input.concern || '',
      agreedAt: new Date().toISOString()
    };
    try { localStorage.setItem(CONFIG.LEAD_KEY, JSON.stringify(lead)); } catch (e) { /* 저장 실패 무시 */ }
  }

  /* 서버 주소가 채워졌을 때만, 실패해도 조용히 넘어가는 비동기 전송 */
  function sendLead() {
    if (!CONFIG.LEAD_URL) return;
    var body = JSON.stringify({
      email: state.input.email || '',
      phone: state.input.phone || '',
      concern: state.input.concern || 'money',
      source: state.intent || 'newyear'
    });
    try {
      fetch(CONFIG.LEAD_URL, {
        method: 'POST', mode: 'no-cors', keepalive: true,
        headers: { 'Content-Type': 'application/json' }, body: body
      }).catch(function () { /* 전송 실패는 결과지를 막지 않는다 */ });
    } catch (e) { /* 전송 실패는 결과지를 막지 않는다 */ }
  }

  function submitLeadAndAnalyze() {
    var i = state.input;
    saveLead();
    sendLead();
    track('lead_submit', {
      concern: i.concern || 'money',
      source: state.intent || 'newyear',
      has_email: i.email ? 1 : 0,
      has_phone: i.phone ? 1 : 0,
      consent: i.consent ? 1 : 0
    });
    runAnalysis();
  }

  function syncCalendarUI() {
    var isLunar = state.input.calendar === 'lunar';
    $('#leapWrap').hidden = !isLunar;
    var hint = $('#dateHint'), warn = $('#dateWarn');
    warn.hidden = true;

    if (isLunar && state.input.year && state.input.month) {
      var leap = E.lunarMonthInfo(state.input.year, -state.input.month);
      var cb = $('#inpLeap');
      if (!leap) {
        cb.checked = false;
        cb.disabled = true;
        state.input.isLeap = false;
        hint.textContent = state.input.year + '년 음력 ' + state.input.month + '월에는 윤달이 없어.';
      } else {
        cb.disabled = false;
        hint.textContent = state.input.year + '년은 윤' + state.input.month + '월(' + leap.days + '일)이 있는 해야.';
      }
    } else if (isLunar) {
      hint.textContent = '음력 생일이면 양력으로 자동 변환해 절기에 맞춰 세운다.';
    } else {
      hint.textContent = '생일을 모르면 부모님께 여쭤보거라. 하루 차이로 월이 바뀌기도 한다.';
    }
  }

  function daysInMonth() {
    var y = state.input.year, m = state.input.month;
    if (!y || !m) return 31;
    if (state.input.calendar === 'lunar') {
      var info = E.lunarMonthInfo(y, state.input.isLeap ? -m : m);
      return info ? info.days : 30;
    }
    return new Date(y, m, 0).getDate();
  }

  var MIN_YEAR = 1930;
  var MAX_YEAR = new Date().getFullYear();

  function validateDate() {
    var i = state.input, w = $('#dateWarn');
    if (!w) return;
    w.hidden = true;
    if (i.year && (i.year < MIN_YEAR || i.year > MAX_YEAR)) {
      w.hidden = false;
      w.textContent = MIN_YEAR + '년부터 ' + MAX_YEAR + '년 사이로 적어라.';
      return;
    }
    if (i.month && (i.month < 1 || i.month > 12)) {
      w.hidden = false;
      w.textContent = '달은 1월부터 12월까지란다.';
      return;
    }
    if (i.year && i.month && i.day) {
      var max = daysInMonth();
      if (i.day > max) {
        w.hidden = false;
        w.textContent = '이 달은 ' + max + '일까지야. 날짜를 다시 적어라.';
      }
    }
  }

  function buildDays() { validateDate(); updateNext(); }

  function stepValid(n) {
    var i = state.input;
    if (n === 1) return !!(i.name && i.name.length && i.gender);
    if (n === 2) {
      if (!i.year || !i.month || !i.day) return false;
      if (i.year < MIN_YEAR || i.year > MAX_YEAR) return false;
      if (i.month < 1 || i.month > 12) return false;
      return i.day >= 1 && i.day <= daysInMonth();
    }
    if (n === 3) return i.hourUnknown || i.hourIndex !== null;
    if (n === 4) return !!i.concern;
    if (n === 5) return isValidEmail(i.email) && isValidMobileKR(i.phone) && !!i.consent;
    return true;
  }

  function updateNext() {
    var ok = stepValid(state.step);
    var btn = $('#btnNext');
    btn.disabled = !ok;
    $('#btnNextTxt').textContent = state.step < 5 ? '다음' : '내 사주 풀기';
  }

  function goStep(n) {
    state.step = Math.max(1, Math.min(5, n));
    $$('.step').forEach(function (el) {
      var s = +el.getAttribute('data-step');
      el.classList.toggle('is-active', s === state.step);
      el.classList.toggle('is-left', s < state.step);
      if (s === state.step) el.scrollTop = 0;
    });
    var now = $('#stepNow'); if (now) now.textContent = '0' + state.step;
    var fill = $('#stepFill'); if (fill) fill.style.width = (state.step / 5 * 100) + '%';
    var back = $('#btnBack'); if (back) back.style.visibility = 'visible';
    safe('next', updateNext);
    if (state.screen === 'form') safe('step-view', emitStepView);
  }

  /* ============ 분석 ============ */
  var LOAD_STEPS = [
    { at: 0, title: '만세력을 펴는 중', sub: '생년월일을 절기에 맞춰 맞추고 있단다' },
    { at: 22, title: '사주팔자 여덟 글자를 세우는 중', sub: '연월일시를 간지로 옮기고 있어' },
    { at: 48, title: '오행의 무게를 재는 중', sub: '어느 기운이 넘치고 어느 기운이 모자란지' },
    { at: 72, title: '2027 정미년을 겹치는 중', sub: '열두 달의 문이 열리는 때를 찾고 있어' },
    { at: 90, title: '무신당 선생님이 풀이를 짓는 중', sub: '먹을 갈아 붓을 드는 중이란다' }
  ];

  function runAnalysis() {
    var payload = {
      name: state.input.name || '그대',
      gender: state.input.gender || 'male',
      calendar: state.input.calendar,
      isLeap: state.input.isLeap,
      year: +state.input.year,
      month: +state.input.month,
      day: +state.input.day,
      hourIndex: state.input.hourUnknown ? null : state.input.hourIndex,
      concern: state.input.concern || 'money',
      question: String(state.input.question || '').slice(0, 300)
    };

    var chart;
    try {
      chart = E.buildChart(payload);
    } catch (err) {
      showScreen('form');
      toast(err.message || '사주를 세우지 못했어. 날짜를 다시 확인해 주거라.');
      return;
    }
    state.chart = chart;

    try {
      /* 연락처는 사주 입력값과 섞지 않는다 — 기기에는 LEAD_KEY로 따로 남는다 */
      var toStore = Object.assign({}, state.input);
      delete toStore.email; delete toStore.phone; delete toStore.consent;
      localStorage.setItem(CONFIG.STORE_KEY, JSON.stringify({
        input: Object.assign(toStore, { hourIndex: payload.hourIndex, hourUnknown: state.input.hourUnknown })
      }));
    } catch (e) { /* 저장 실패 무시 */ }

    /* 이 명식의 사주 식별자 — 열람권은 (사주, 고민) 단위로 붙는다 */
    state.chartKey = U.chartKeyOf(chart);

    /* 결과지를 링크로 다시 열 수 있게 주소에 남긴다(산 고민은 열람 토큰도 함께) */
    syncUrl();

    /* GA4 — 사주 풀기 시작(명식이 정상적으로 세워진 시점) */
    track('saju_start', { concern: payload.concern });

    showScreen('loading');
    animateLoading(function () {
      renderResult(chart);
      showScreen('result');
      /* GA4 — 사주 풀기 완료(결과지가 그려진 시점) */
      track('saju_complete', {
        concern: payload.concern,
        calendar: payload.calendar,
        hour_known: payload.hourIndex === null ? 0 : 1,
        has_question: payload.question ? 1 : 0,
        paywall: CONFIG.PAYWALL_ENABLED ? 1 : 0
      });
      if (state.intent === 'money') {
        setTimeout(function () {
          /* 잠긴 동안에는 三·四·五가 접히거나 가려져 있으니, 지금 보이는 잠금 카드(三)로 내린다 */
          var m = $('#secMoney');
          var el = (m && m.offsetHeight) ? m : ($('#secYear') || $('#secConcern'));
          var scr = $('#screenResult');
          if (el && scr) scr.scrollTo({ top: el.offsetTop - 12, behavior: 'smooth' });
        }, 520);
      }
    });
  }

  function animateLoading(done) {
    var start = performance.now();
    var total = CONFIG.ANALYZE_MS;
    var idx = 0;
    $('#loadingTitle').textContent = LOAD_STEPS[0].title;
    $('#loadingSub').textContent = LOAD_STEPS[0].sub;
    $('#loadingFill').style.width = '0%';
    $('#loadingCount').textContent = '0%';

    function frame(now) {
      var p = Math.min(1, (now - start) / total);
      var eased = 1 - Math.pow(1 - p, 2.2);
      var val = Math.round(eased * 100);
      $('#loadingFill').style.width = val + '%';
      $('#loadingCount').textContent = val + '%';
      while (idx + 1 < LOAD_STEPS.length && val >= LOAD_STEPS[idx + 1].at) {
        idx++;
        $('#loadingTitle').textContent = LOAD_STEPS[idx].title;
        $('#loadingSub').textContent = LOAD_STEPS[idx].sub;
      }
      if (p < 1) requestAnimationFrame(frame);
      else setTimeout(done, 160);
    }
    requestAnimationFrame(frame);
  }

  /* ============ 렌더 헬퍼 ============ */
  function elStyle(e) {
    var m = D.ELEMENTS[e];
    return '--el:' + m.color + ';--el-soft:' + m.soft + ';--el-dim:' + hexA(m.color, .32);
  }
  function hexA(hex, a) {
    var h = hex.replace('#', '');
    var r = parseInt(h.substr(0, 2), 16), g = parseInt(h.substr(2, 2), 16), b = parseInt(h.substr(4, 2), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
  }
  function godClass(g) {
    var t = D.TEN_GODS[g] ? D.TEN_GODS[g].tone : 'mid';
    return t === 'good' ? 'god-badge--good' : t === 'warn' ? 'god-badge--warn' : 'god-badge--mid';
  }

  function pillarHTML(p, info, isDay, empty) {
    if (empty) {
      return '<div class="pillar pillar--empty">' +
        '<div class="pillar-head">' + info.label + '<b>' + info.han + '</b></div>' +
        '<div class="pillar-char">?</div>' +
        '<div class="pillar-god">시간 모름</div>' +
        '<div class="pillar-div"></div>' +
        '<div class="pillar-char">—</div>' +
        '<div class="pillar-god" style="font-size:9px">시주 비움</div>' +
        '<div class="pillar-nayin">—</div>' +
        '</div>';
    }
    var hidden = p.hidden.map(function (h) { return '<span>' + h.han + '</span>'; }).join('');
    return '<div class="pillar' + (isDay ? ' pillar--day' : '') + '">' +
      (isDay ? '<span class="pillar-tag">나</span>' : '') +
      '<div class="pillar-head">' + info.label + '<b>' + info.han + '</b></div>' +
      '<div class="pillar-char">' + p.stem.han + '<small>' + p.stem.ko + '</small></div>' +
      '<span class="pillar-el" style="' + elStyle(p.stem.elem) + '">' + p.stem.elem + ' ' + D.ELEMENTS[p.stem.elem].name + '</span>' +
      '<div class="pillar-god">' + p.stem.god + '</div>' +
      '<div class="pillar-div"></div>' +
      '<div class="pillar-char">' + p.branch.han + '<small>' + p.branch.ko + '</small></div>' +
      '<span class="pillar-el" style="' + elStyle(p.branch.elem) + '">' + p.branch.elem + ' ' + D.ELEMENTS[p.branch.elem].name + '</span>' +
      '<div class="pillar-god">' + p.branch.god + '</div>' +
      '<div class="pillar-nayin">' + (p.nayin || '') + '</div>' +
      '<div class="hidden-row" title="지장간">' + hidden + '</div>' +
      '</div>';
  }

  function monthBarHTML(m, best, worst, aria) {
    var h = 14 + (m.score - 10) / 87 * 86;
    var cls = 'bar-col';
    if (best.indexOf(m.idx) >= 0) cls += ' is-best';
    if (m.idx === worst.idx) cls += ' is-worst';
    return '<div class="' + cls + '" data-month="' + m.idx + '" role="button" tabindex="0" aria-label="' + m.monthLabel + ' ' + m.ganzhiKo + '월 ' + (aria || '재물') + ' ' + m.score + '점">' +
      '<span class="bar-val">' + m.score + '</span>' +
      '<i class="bar" data-h="' + h.toFixed(1) + '"></i>' +
      '</div>';
  }

  /* ============ 결과지 ============ */
  /* 대운 기운 표식 — 색만 칠하지 않고 오행 이름까지 붙인다 */
  function elTag(elem, pos) {
    var m = D.ELEMENTS[elem];
    return '<span class="el-tag">' +
      '<i style="background:' + m.color + '"></i>' +
      '<b>' + elem + ' ' + m.ko + '</b>' +
      '<small>' + pos + '</small>' +
      '</span>';
  }

  function renderResult(c) {
    var name = esc(c.input.name);
    var st = D.STEMS[c.dayStem];
    var y = c.year2027;
    var concern = c.input.concern || 'money';
    var cb = E.concernBlocks(c, concern);
    var prof = E.concernProfile(c, concern);
    var qa = E.directAnswer(c, c.input.question, concern);
    var lack = D.ELEMENTS[c.lackElem];
    var P = D.PRESCRIPTIONS[c.lackElem];
    var bestIdx = prof.best.map(function (b) { return b.idx; });

    /* 이 사주에서 지금 고민이 열려 있는지 — 잠금 카드의 모양이 여기서 갈린다 */
    state.chartKey = U.chartKeyOf(c);
    var paid = !!CONFIG.PAYWALL_ENABLED;
    /* 무료 구간은 一 원국·二 오행까지다. 三 총운부터 잠기므로 표지(hero)도
       잠긴 동안에는 2027 판정을 미리 말하지 않는다. */
    var yearOpen = !paid || U.isVerified(state.chartKey, concern);

    var others = D.CONCERN_ORDER.filter(function (k) { return k !== concern; }).map(function (k) {
      var ob = E.concernBlocks(c, k);
      var locked = paid && !U.isVerified(state.chartKey, k);
      return '<div class="acc-item">' +
        '<button class="acc-btn" type="button"><span>' + ob.title + '</span><span class="acc-plus">+</span></button>' +
        '<div class="acc-body">' + (locked ? lockInlineHTML(k) :
          ('<b>' + ob.kicker + '</b><br>' + ob.lead + '<br><br>' + (ob.blocks[1] ? ob.blocks[1].p : ''))) + '</div>' +
        '</div>';
    }).join('');

    var htmlHead =
      '<header class="res-top">' +
      '<div class="brand"><span class="brand-seal"><img src="assets/emblem.webp" alt=""></span>' +
      '<span class="brand-txt"><b>무신당</b><i>2027 정미년 풀이</i></span></div>' +
      '<button class="res-link" data-act="home">처음으로</button>' +
      '</header>' +

      /* 고른 고민 표식 */
      '<div class="res-concern">' +
      '<span class="res-concern-k">고른 고민</span>' +
      '<b>' + esc(prof.label) + '</b>' +
      '<em>' + esc(prof.theme.sectionKicker) + ' · ' + esc(prof.indexLabel) + '</em>' +
      '</div>' +

      /* hero — 잠긴 동안에는 2027의 판정(제목·점수·한 줄)을 미리 밝히지 않는다.
         표지에는 무료 구간(一 원국·二 오행)에서 이미 읽히는 사실만 남긴다. */
      '<section class="hero">' +
      '<p class="hero-eyebrow">' + name + ' 님의 2027 정미년 · <b class="eyebrow-key">' + esc(yearOpen ? prof.title : prof.label) + '</b></p>' +
      '<h1 class="hero-title">' + (yearOpen ? esc(prof.heroTitle) : '여덟 글자와<br>오행의 무게') + '</h1>' +
      '<p class="hero-sub">' + esc(prof.heroSub) + '</p>' +
      '<div class="chips">' +
      '<span class="chip chip--key">고른 고민 · ' + esc(prof.label) + '</span>' +
      (yearOpen ? '<span class="chip">' + esc(prof.indexLabel) + ' <b>' + prof.index + '</b>점</span>' : '') +
      (yearOpen ? prof.chips : prof.chips.filter(function (t) { return t !== c.year2027.title; })).map(function (t) { return '<span class="chip">' + esc(t) + '</span>'; }).join('') +
      '</div>' +
      (yearOpen ? '<div class="hero-quote">' + name + ' 님, ' + esc(prof.heroQuote) + '</div>' : '') +
      '</section>' +

      /* 무료/유료 경계를 결과지 맨 위에서 먼저 밝힌다 (무료 = 一 원국 · 二 오행) */
      '<div class="split-note">' +
      '<span><b>무료</b> 사주팔자·오행의 무게</span>' +
      '<span class="split-note-paid"><b>' + CONFIG.PAYWALL_PRICE + '</b> 2027 총운부터 고민 풀이·직답까지</span>' +
      '</div>' +

      /* 一 사주 원국 */
      '<section class="section reveal">' +
      '<div class="sec-head"><span class="sec-num">一</span><span class="sec-kicker">사주 원국</span></div>' +
      '<h2 class="sec-title">여덟 글자</h2>' +
      '<p class="sec-desc">' + c.solarText + ' · ' + (c.input.calendar === 'lunar' ? '음력 ' + c.lunarText + ' · ' : '') +
      '절기로 세운 사주팔자. 일간 <b>' + c.pillars.day.stem.han + '(' + st.ko + ')</b>이 네 본바탕이야.</p>' +
      '<div class="pillars">' +
      D.PILLAR_INFO.map(function (info) {
        var p = c.pillars[info.key];
        return pillarHTML(p, info, info.key === 'day', !p);
      }).join('') +
      '</div>' +
      '<p class="pillar-note">' + (c.pillars.hour ? '지장간은 각 지지에 깔린 기운이고, 맨 아래 글자는 납음(納音)이야.' :
        '태어난 시간을 몰라 시주를 비웠어. 세 기둥으로도 충분히 읽을 수 있단다.') + '</p>' +
      '<div class="card" style="margin-top:14px">' +
      '<div class="card-t">일간 ' + c.pillars.day.stem.han + ' · ' + st.ko + c.dayElem + '</div>' +
      '<p>' + st.nature + '</p>' +
      '</div>' +
      '</section>' +

      /* 二 오행 */
      '<section class="section reveal">' +
      '<div class="sec-head"><span class="sec-num">二</span><span class="sec-kicker">오행의 무게</span></div>' +
      '<h2 class="sec-title">어디가 넘치고 어디가 비었나</h2>' +
      '<p class="sec-desc">' + (c.strength.isStrong ? '나를 돕는 기운이 넉넉한 편이야.' : '나를 돕는 기운이 아껴 써야 하는 편이야.') +
      ' 넘치는 기운은 쓰는 곳을 정해 줘야 하고, 빈 기운은 채워 줘야 한단다.</p>' +
      '<div class="elem-stack">' + D.ELEM_ORDER.map(function (e) {
        return '<i style="width:' + Math.max(2, c.ratio[e] * 100).toFixed(1) + '%;background:' + D.ELEMENTS[e].color + '"></i>';
      }).join('') + '</div>' +
      '<div class="elem-list">' + D.ELEM_ORDER.map(function (e) {
        var m = D.ELEMENTS[e];
        return '<div class="elem-row">' +
          '<span class="elem-name"><i class="elem-dot" style="background:' + m.color + '"></i>' + e + ' <small>' + m.name + '</small></span>' +
          '<span class="elem-track"><i data-w="' + (c.ratio[e] * 100).toFixed(1) + '" style="background:' + m.color + '"></i></span>' +
          '<span class="elem-pct">' + Math.round(c.ratio[e] * 100) + '%</span>' +
          '</div>';
      }).join('') + '</div>' +
      '<p class="elem-comment">가장 두터운 기운은 <b>' + c.topElem + ' ' + D.ELEMENTS[c.topElem].name + '(' + Math.round(c.ratio[c.topElem] * 100) + '%)</b> — ' + D.ELEMENTS[c.topElem].word +
      '. 가장 얇은 기운은 <b>' + c.lackElem + ' ' + lack.name + '(' + Math.round(c.ratio[c.lackElem] * 100) + '%)</b> — ' + lack.word + '. ' +
      (c.strength.deukryeong ? '월지가 일간을 받쳐 주는 사주라 버티는 힘이 있어.' : '월지가 일간을 받쳐 주지 않아, 스스로 페이스를 조절하는 게 중요해.') +
      (c.pillars.hour ? '' : ' 태어난 시간을 몰라 여섯 글자로만 무게를 쟀어.') + '</p>' +
      '<div class="card" style="margin-top:14px">' +
      '<div class="card-t">' + D.STRENGTH[c.strength.isStrong ? 'strong' : 'weak'].label + ' · ' + c.strength.label + '</div>' +
      '<p>' + D.STRENGTH[c.strength.isStrong ? 'strong' : 'weak'].text + '</p>' +
      '</div>' +
      '</section>';

    /* 유료 본문(三~八)은 서버 검증을 통과했을 때만 만든다.
       미결제 상태에서는 잠금 카드만 서고, 점수·판정은 소스에도 실리지 않는다. */
    var htmlPaid;
    if (yearOpen) {
      htmlPaid =
      /* 三 2027 총운 — 여기서부터 유료다. 잠금 카드는 이 자리에 한 장만 선다. */
      '<section class="section gate reveal" id="secYear" data-gate="premium" data-gate-id="section3">' +
      '<div class="gate-inner">' +
      '<div class="sec-head"><span class="sec-num">三</span><span class="sec-kicker">2027 정미년 · ' + esc(prof.label) + '</span></div>' +
      '<h2 class="sec-title">' + esc(prof.heroTitle) + '</h2>' +
      '<p class="sec-desc">丁未年 · ' + name + ' 님의 일간에 丁은 <b>' + y.stemGod + '</b>, 未는 <b>' + E.josaRo(y.branchGod) + '</b> 들어온다.</p>' +
      '<div class="card year-card">' +
      '<div class="year-top">' +
      '<div class="gauge">' +
      '<svg viewBox="0 0 76 76"><defs><linearGradient id="goldGrad" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0%" stop-color="#f2dfb4"/><stop offset="100%" stop-color="#9c7a35"/></linearGradient></defs>' +
      '<circle class="track" cx="38" cy="38" r="32"/>' +
      '<circle class="val" cx="38" cy="38" r="32" stroke-dasharray="201" stroke-dashoffset="201" data-off="' + (201 - 201 * prof.index / 100).toFixed(1) + '"/>' +
      '</svg>' +
      '<div class="gauge-txt"><b>' + prof.index + '</b><span>' + esc(prof.indexShort) + '</span></div>' +
      '</div>' +
      '<div class="year-main">' +
      '<div class="year-label">2027 · 丁未</div>' +
      '<div class="year-title">' + esc(prof.heroTitle) + '</div>' +
      '<div class="year-gods">' +
      '<span class="god-badge ' + godClass(y.stemGod) + '">天干 ' + y.stemGod + '</span>' +
      '<span class="god-badge ' + godClass(y.branchGod) + '">地支 ' + y.branchGod + '</span>' +
      '</div></div></div>' +
      '<div class="year-body">' + prof.year.body + '</div>' +
      '<div class="year-split">' +
      '<div class="year-item"><h4>' + esc(prof.year.label) + '</h4><p>' + prof.year.open + '</p></div>' +
      '<div class="year-item year-item--warn"><h4>조심할 것</h4><p>' + prof.year.watch + '</p></div>' +
      '</div></div>' +
      '</div>' +
      '</section>' +

      /* 四 고민별 풀이 — 三과 함께 잠긴다(잠긴 동안 섹션째 접힌다) */
      '<section class="section gate gate--sub reveal" id="secConcern" data-gate="premium" data-gate-id="section4">' +
      '<div class="gate-inner">' +
      '<div class="sec-head"><span class="sec-num">四</span><span class="sec-kicker">' + esc(cb.kicker) + '</span></div>' +
      '<h2 class="sec-title">' + cb.title + '</h2>' +
      '<p class="sec-desc">' + esc(cb.lead) + '</p>' +
      '<div class="blocks">' + cb.blocks.map(function (b) {
        var body = b.list
          ? '<ul>' + b.list.map(function (t) { return '<li>' + t + '</li>'; }).join('') + '</ul>'
          : '<p>' + b.p + '</p>';
        return '<div class="block"><h4>' + b.h + '</h4>' + body + '</div>';
      }).join('') + '</div>' +
      '<p class="acc-hint">' + (paid ? '다른 고민은 하나씩 따로 연단다. 산 고민은 결제일로부터 1년간 다시 볼 수 있고.' : '다른 고민으로 본 2027년도 접어 두었어. 눌러서 펼쳐 보거라.') + '</p>' +
      '<div class="accordion">' + others + '</div>' +
      '</div>' +
      '</section>' +

      /* 五 고민별 월운 */
      '<section class="section gate gate--sub reveal" id="secMoney" data-gate="premium" data-gate-id="monthly">' +
      '<div class="gate-open">이 고민은 이미 열려 있다 · 다른 고민은 새로 결제한단다</div>' +
      '<div class="gate-inner">' +
      '<div class="sec-head"><span class="sec-num">五</span><span class="sec-kicker">' + esc(prof.theme.sectionKicker) + '</span></div>' +
      '<h2 class="sec-title">' + esc(prof.theme.sectionTitle) + '</h2>' +
      '<p class="sec-desc">' + esc(prof.theme.sectionDesc) + '</p>' +
      '<div class="money-head">' +
      '<div><div class="money-index">' + prof.index + '<small>/100</small></div>' +
      '<div class="money-index-cap">' + esc(prof.indexLabel) + '</div></div>' +
      '<p class="money-note">' + esc(prof.indexNote) + '</p>' +
      '</div>' +
      '<div class="chart" id="moneyChart">' + prof.months.map(function (m) { return monthBarHTML(m, bestIdx, prof.worst, prof.theme.chartAria); }).join('') + '</div>' +
      '<div class="bar-x">' + prof.months.map(function (m) {
        var cls = bestIdx.indexOf(m.idx) >= 0 ? 'is-best' : (m.idx === prof.worst.idx ? 'is-worst' : '');
        return '<span class="' + cls + '">' + m.monthNo + '</span>';
      }).join('') + '</div>' +
      '<p class="chart-hint">' + esc(prof.theme.chartHint) + '</p>' +
      '<div class="month-detail" id="monthDetail" hidden></div>' +
      '<div class="best-grid">' + prof.best.map(function (m) {
        return '<div class="best-card">' +
          '<div class="best-top"><b>' + m.monthLabel + ' ' + m.ganzhiKo + '</b><em>' + esc(prof.theme.bestLabel) + '</em></div>' +
          '<div class="best-range">' + m.range + ' · ' + m.score + '점</div>' +
          '<p class="best-line">' + m.line + '</p>' +
          '<div class="lucky-title">' + esc(prof.theme.luckyTitle) + '</div>' +
          '<div class="lucky-list">' + (m.luckyDays || []).map(function (d) {
            return '<span class="lucky">' + d.text + ' <i>' + d.gz + '일</i></span>';
          }).join('') + '</div>' +
          '</div>';
      }).join('') + '</div>' +
      '<div class="worst-card">' +
      '<b>' + prof.worst.monthLabel + ' ' + prof.worst.ganzhiKo + ' — ' + esc(prof.theme.worstLabel) + '</b>' +
      '<p>' + prof.worst.line + ' ' + esc(prof.theme.worstAdvice) + (prof.worst.score < 40 ? ' 이 해에서 가장 기운이 빠지는 달이니 달력에 먼저 표시해 두어라.' : '') + '</p>' +
      '</div>' +
      '</div>' +
      '</section>' +

      /* 六 개운 */
      '<section class="section gate gate--sub reveal" data-gate="premium" data-gate-id="prescription">' +
      '<div class="gate-inner">' +
      '<div class="sec-head"><span class="sec-num">六</span><span class="sec-kicker">무신당 개운 처방</span></div>' +
      '<h2 class="sec-title">빈 기운을 채우는 법</h2>' +
      '<div class="presc-head">' +
      '<span class="presc-el" style="' + elStyle(c.lackElem) + '">' + c.lackElem + '</span>' +
      '<div><b>' + P.headline + '</b><span>' + lack.ko + ' 기운 · ' + lack.word + '</span></div>' +
      '</div>' +
      '<p class="presc-why">' + P.why + '</p>' +
      '<div class="presc-grid">' +
      '<div class="presc-tile"><h5>색</h5><p>' + lack.colorName + '</p><div class="swatches">' +
      '<i style="background:' + lack.color + '"></i><i style="background:' + hexA(lack.color, .6) + '"></i><i style="background:' + lack.ink + '"></i></div></div>' +
      '<div class="presc-tile"><h5>방위</h5><p>' + lack.dir + '</p></div>' +
      '<div class="presc-tile"><h5>숫자</h5><p>' + lack.nums + '</p></div>' +
      '<div class="presc-tile"><h5>소품</h5><p>' + lack.item + '</p></div>' +
      '<div class="presc-tile"><h5>음식</h5><p>' + lack.food + '</p></div>' +
      '<div class="presc-tile"><h5>장소</h5><p>' + lack.place + '</p></div>' +
      '</div>' +
      '<div class="presc-three"><h4>무신당이 권하는 세 가지</h4><ol>' +
      P.three.map(function (t) { return '<li>' + t + '</li>'; }).join('') +
      '</ol></div>' +
      '<div class="card" style="margin-top:14px;padding:14px 16px">' +
      '<div class="card-t">생활 처방</div><p>' + lack.habit + ' — 이 하나만 3개월 해 보거라. 사주는 크게 바꾸지 못해도 기운은 채울 수 있단다.</p>' +
      '</div>' +
      '</div>' +
      '</section>' +

      /* 七 대운 */
      '<section class="section gate gate--sub reveal" data-gate="premium" data-gate-id="daewoon">' +
      '<div class="gate-inner">' +
      '<div class="sec-head"><span class="sec-num">七</span><span class="sec-kicker">대운</span></div>' +
      '<h2 class="sec-title">10년의 계절</h2>' +
      '<p class="sec-desc">' + D.DAEWOON_NOTE + '</p>' +
      '<p class="dw-legend">한 줄이 10년이야. 왼쪽 간은 그 10년을 여는 기운, 오른쪽 지는 밑바탕 기운이고 — 색 옆 한 글자가 오행이란다(木 나무 · 火 불 · 土 흙 · 金 쇠 · 水 물).</p>' +
      '<div class="dw-list">' + c.daewoon.list.map(function (d) {
        return '<div class="dw-row' + (d.current ? ' is-now' : '') + '">' +
          '<div class="dw-years"><b>' + d.startYear + ' ~ ' + d.endYear + '</b>' + d.ageFrom + '~' + d.ageTo + '세</div>' +
          '<div class="dw-gz">' + d.gz + '<small>' + d.gzKo + '</small></div>' +
          '<div class="dw-els">' +
          elTag(d.stemElem, '간') +
          elTag(d.branchElem, '지') +
          '</div>' +
          '</div>';
      }).join('') + '</div>' +
      '<div class="card" style="margin-top:12px"><div class="card-t">지금 서 있는 계절</div>' +
      '<p>' + currentDaewoonText(c) + '</p></div>' +
      '</div>' +
      '</section>' +

      /* 八 직접 물은 말 */
      (qa ?
        '<section class="section gate gate--sub reveal" id="secAsk" data-gate="premium" data-gate-id="direct">' +
        '<div class="gate-inner">' +
        '<div class="sec-head"><span class="sec-num">八</span><span class="sec-kicker">직접 물은 말 · ' + esc(qa.topicLabel) + '</span></div>' +
        '<h2 class="sec-title">직접 물은 말에 대한 답</h2>' +
        '<div class="qa">' +
        '<blockquote class="qa-q">' + esc(c.input.question) + '</blockquote>' +
        '<p class="qa-verdict">' + qa.lead + '</p>' +
        qa.blocks.map(function (b) {
          var body = (b.p ? '<p>' + b.p + '</p>' : '') +
            (b.list ? '<ul>' + b.list.map(function (t) { return '<li>' + t + '</li>'; }).join('') + '</ul>' : '');
          return '<div class="qa-block"><h4>' + b.h + '</h4>' + body + '</div>';
        }).join('') +
        '<div class="qa-basis">' +
        '<span class="chip chip--key">' + esc(qa.topicLabel) + '</span>' +
        '<span class="chip">' + esc(qa.formLabel) + '</span>' +
        qa.basis.map(function (t) { return '<span class="chip">' + esc(t) + '</span>'; }).join('') +
        '</div>' +
        '<p class="qa-note">' + esc(qa.note) + '</p>' +
        '</div>' +
        '</div>' +
        '</section>' : '');
    } else {
      htmlPaid = lockedYearHTML(prof, concern);
    }

    var html = htmlHead + htmlPaid +
      /* 검증 */
      '<section class="verify" data-verify>' +
      '<button class="verify-btn" type="button"><span>만세력 계산 근거 보기</span><span class="acc-plus">+</span></button>' +
      '<div class="verify-body"><dl>' +
      '<dt>양력 생일</dt><dd>' + c.solarText + (c.input.hourIndex !== null && !c.input.hourUnknown ? ' ' + D.BRANCHES[c.pillars.hour.branch.han].time + ' (' + c.pillars.hour.branch.han + '시)' : ' · 태어난 시간 모름') + '</dd>' +
      '<dt>음력 환산</dt><dd>' + c.lunarText + '</dd>' +
      '<dt>절입</dt><dd>이전 절기 ' + esc(c.jieqi.prev.name) + ' ' + c.jieqi.prev.text + ' · 다음 절기 ' + esc(c.jieqi.next.name) + ' ' + c.jieqi.next.text + '</dd>' +
      '<dt>사주팔자</dt><dd>' + ['year', 'month', 'day', 'hour'].map(function (k) {
        var p = c.pillars[k];
        return p ? p.stem.han + p.branch.han : '??';
      }).join(' ') + '</dd>' +
      '<dt>대운 시작</dt><dd>出生 후 ' + c.daewoon.startText + ' (성별 ' + (c.input.gender === 'male' ? '남' : '여') + ' 기준)</dd>' +
      '</dl>' +
      '<p>연주·월주는 절기(節氣)를 기준으로, 일주는 자정 기준으로 세웠어. 시주는 선택한 시진의 두 시간 중간 시각으로 계산했단다. 만세력 라이브러리 lunar-javascript v1.7.8로 계산했고, 오행 비율은 천간 1.0 · 지지 본기 1.0 · 지장간 중기 0.35 · 여기 0.15, 월지 가중 0.8로 무게를 두었어.</p>' +
      '</div></section>' +

      /* 마무리 */
      '<section class="closing">' +
      '<div class="closing-seal"><img src="assets/emblem.webp" alt=""></div>' +
      /* 잠긴 동안은 2027의 결을 미리 말하는 맺음말을 빼 둔다(三 총운이 유료라) */
      (yearOpen ? '<p class="closing-quote">' + closingQuote(c) + '</p>' : '') +
      '<p class="closing-sign">巫信堂 · 무신당</p>' +
      '<div class="receipt" data-receipt>' +
      '<button class="btn btn--ghost btn--sm" type="button" data-act="receipt">결과지 PDF로 받기</button>' +
      '<div class="receipt-form" hidden>' +
      '<label class="receipt-label" for="inpReceiptEmail">받으실 메일 주소</label>' +
      '<div class="receipt-row">' +
      '<input type="email" id="inpReceiptEmail" inputmode="email" autocomplete="off" ' +
      'maxlength="120" placeholder="name@example.com" aria-describedby="receiptNote">' +
      '<button class="btn btn--gold btn--sm" type="button" data-act="receipt-send">보내기</button>' +
      '</div>' +
      '<p class="receipt-note" id="receiptNote">메일 주소는 이 발송에만 쓰고 저장하지 않는다. 광고 메일은 보내지 않는다.</p>' +
      '</div>' +
      '</div>' +
      '<div class="closing-actions">' +
      '<button class="btn btn--ghost btn--sm" data-act="share">친구에게 보여주기</button>' +
      '<button class="btn btn--gold btn--sm" data-act="restart">다른 사주 보기</button>' +
      '</div>' +
      '</section>' +
      /* 사업자 정보 · 약관 — 전자상거래법·PG 심사 요건 (랜딩과 같은 모양, 기본은 접힌 상태) */
      '<footer class="site-foot site-foot--fold">' +
      '<div class="site-foot-head">' +
      '<div class="site-foot-brand"><b>무신당</b><span>巫信堂 · 만세력 사주</span></div>' +
      '<button class="site-foot-toggle" type="button" data-foot-toggle aria-expanded="false" aria-controls="footBizResult">' +
      '<span>무신당 사업자 정보</span>' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M6 9l6 6 6-6" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
      '</button>' +
      '</div>' +
      '<nav class="site-foot-links" aria-label="약관 및 정책">' +
      '<a href="/pricing">이용요금</a><i aria-hidden="true"></i>' +
      '<a href="/terms">이용약관</a><i aria-hidden="true"></i>' +
      '<a href="/privacy" class="is-key">개인정보처리방침</a><i aria-hidden="true"></i>' +
      '<a href="/refund">환불규정</a>' +
      '</nav>' +
      '<div class="site-foot-biz" id="footBizResult" hidden>' +
      '<dl>' +
      '<div><dt>상호</dt><dd>주식회사 에이엔티컴퍼니</dd></div>' +
      '<div><dt>대표</dt><dd>변봉교</dd></div>' +
      '<div><dt>사업자등록번호</dt><dd>684-86-02474</dd></div>' +
      '<div><dt>통신판매업신고</dt><dd>제 2026-부산금정-0549 호</dd></div>' +
      '<div><dt>사업장 소재지</dt><dd>부산광역시 금정구 구서중앙로 42, 1층 (구서동)</dd></div>' +
      '<div><dt>고객센터</dt><dd><a href="tel:+821093639794">010-9363-9794</a></dd></div>' +
      '<div><dt>이메일</dt><dd><a href="mailto:taki0819@naver.com">taki0819@naver.com</a></dd></div>' +
      '</dl>' +
      '<p class="site-foot-note">전화 상담 없이 이메일·메시지로 안내해요.</p>' +
      '<p class="site-foot-copy">이 풀이는 사주명리와 만세력을 바탕으로 한 재미·참고용 콘텐츠이며, 의료·법률·투자 판단의 근거가 아닙니다. ⓒ 무신당</p>' +
      '</div>' +
      '</footer>';

    $('#resultBody').innerHTML = html;

    /* 인터랙션 연결 */
    bindResult(c, prof);
    applyPaywall();
    animateCharts();
    observeReveal();
    observePaywall();
  }

  /* ============ 잠금 카드 ============
     판매 단위는 고민 하나다. 이제 三 총운부터 八까지가 통째로 유료라, 잠금 카드는
     결과지에 딱 한 장만 선다 — 二 오행 바로 아래에서 무엇이 열리는지 한눈에 보여 준다.
     (四·五·六·七·八에는 잠금 줄·카드를 두지 않는다. 같은 결제를 여러 번 권하는 꼴이 된다) */
  function lockHTML(prof, concern) {
    var key = concern || (prof && prof.key) || nowConcern();
    var label = (prof && prof.label) || (D.CONCERNS[key] ? D.CONCERNS[key].label : '고민');
    var priceOpen = E.josaRo(CONFIG.PAYWALL_PRICE) + ' 열기';
    var asked = !!(state.chart && state.chart.input && String(state.chart.input.question || '').trim());
    return '<div class="gate-lock">' +
      '<span class="lock-badge">◆ ' + CONFIG.PAYWALL_UNIT + ' 풀이</span>' +
      '<h4>' + esc(label) + ' 풀이 · ' + CONFIG.PAYWALL_PRICE + '</h4>' +
      '<ul class="tease">' +
      '<li><b>三</b> 2027 총운 — 점수와 판정, 조심할 것</li>' +
      '<li><b>四</b> 고민별 핵심 풀이 — 지금 막힌 곳을 어디서 어떻게 뚫는지</li>' +
      '<li><b>五</b> 열두 달 시점 — 크게 열리는 달과 조심할 달, 그 달의 길일</li>' +
      '<li><b>六</b> 개운 처방 — 빈 기운을 채우는 색·방위·음식 세 가지</li>' +
      '<li><b>七</b> 대운 — 10년 계절과 지금 서 있는 자리</li>' +
      (asked ? '<li><b>八</b> 직접 물은 말 — 네가 적은 질문에 대한 직답</li>' : '') +
      '</ul>' +
      '<p class="lock-note">' + esc(label) + ' 하나를 열면 三부터 ' + (asked ? '八' : '七') + '까지 이어서 펼쳐진다.</p>' +
      '<button class="btn btn--gold" data-act="unlock" data-concern="' + esc(key) + '"><span>' + priceOpen + '</span><span class="arrow">→</span></button>' +
      '<p class="lock-period">서비스 제공기간: 결제 완료 즉시 제공 · 결제일로부터 1년간 확인 가능 (동일 기기·브라우저 기준, 브라우저 데이터 삭제 시 열람 제한)</p>' +
      '<p class="lock-keep">산 풀이는 결제일로부터 1년간 다시 볼 수 있다 · 다른 고민은 새로 결제한다</p>' +
      ownedHTML(key) +
      '</div>';
  }

  /* 잠긴 결과지 — 三~八 본문을 아예 만들지 않고 잠금 카드 한 장만 세운다.
     (미결제 상태에서 소스 보기로 점수·판정이 읽히던 구멍을 막는 자리) */
  function lockedYearHTML(prof, concern) {
    return '<section class="section gate is-locked" id="secYear" data-gate="premium" data-gate-id="section3">' +
      lockHTML(prof, concern) +
      '</section>';
  }

  /* 이미 산 고민 목록 — 누르면 그 고민 결과지로 바로 넘어간다 */
  function ownedHTML(exceptKey) {
    var list = U.concernsOf(state.chartKey).filter(function (k) { return k !== exceptKey; });
    if (!list.length) return '';
    return '<div class="lock-owned">' +
      '<span>이미 산 고민</span>' +
      list.map(function (k) {
        return '<button type="button" data-act="open-concern" data-concern="' + esc(k) + '">' +
          esc(D.CONCERNS[k] ? D.CONCERNS[k].label : k) + '</button>';
      }).join('') +
      '</div>';
  }

  /* 결과지 '다른 고민' 접힘 안쪽에 서는 한 줄짜리 잠금 */
  function lockInlineHTML(concern) {
    var label = D.CONCERNS[concern] ? D.CONCERNS[concern].label : '고민';
    return '<div class="lock-inline">' +
      '<span>' + esc(label) + ' 풀이는 아직 잠겨 있다 · ' + CONFIG.PAYWALL_PRICE + '</span>' +
      '<button type="button" class="lock-link" data-act="unlock" data-concern="' + esc(concern) + '">' +
      E.josaRo(CONFIG.PAYWALL_PRICE) + ' 열기 →</button>' +
      '</div>';
  }

  function monthDetailHTML(m, isBest) {
    return '<div class="md-top"><b>' + m.monthLabel + '</b><span>' + m.ganzhiKo + '월 · ' + m.range + ' · ' + m.score + '점</span></div>' +
      '<div class="md-gods"><span class="god-badge ' + godClass(m.stemGod) + '">' + m.stemGod + '</span><span class="god-badge ' + godClass(m.branchGod) + '">' + m.branchGod + '</span></div>' +
      '<p class="md-line">' + m.line + '</p>' +
      (isBest && m.luckyDays && m.luckyDays.length
        ? '<div class="md-lucky">' + m.luckyDays.map(function (d) { return '<span>' + d.text + ' ' + d.gz + '일</span>'; }).join('') + '</div>'
        : '');
  }

  function currentDaewoonText(c) {
    var cur = c.daewoon.list.filter(function (d) { return d.current; })[0];
    if (!cur) return '지금은 대운이 바뀌는 길목이야. 큰 결정은 서두르지 말고 흐름을 보거라.';
    var god = E.tenGod(cur.gz.charAt(0), c.dayStem);
    var map = {
      '비견': '내 힘으로 서는 10년', '겁재': '경쟁과 분배가 많은 10년',
      '식신': '만들어서 쌓는 10년', '상관': '말과 재주로 이름을 얻는 10년',
      '편재': '판이 커지는 10년', '정재': '차곡차곡 쌓이는 10년',
      '편관': '압박을 이겨 내는 10년', '정관': '자리를 얻고 책임지는 10년',
      '편인': '남다른 길을 찾는 10년', '정인': '배우고 도움받는 10년'
    };
    return cur.startYear + '년부터 ' + cur.endYear + '년까지 ' + cur.gz + '(' + cur.gzKo + ') 대운이야. ' + god + '의 기운이라 ' + (map[god] || '흐름을 만드는 10년') + '. 지금 2027년은 이 계절의 ' + (2027 - cur.startYear + 1) + '년째야.';
  }

  function closingQuote(c) {
    var y = c.year2027;
    if (y.tone === 'up') return '"문이 열리는 해란다. 다만 문 앞에서 서성이다 해가 가는 사람이 많아. 올해는 한 발 먼저 디뎌 보거라."';
    if (y.tone === 'down') return '"힘든 해라고 사주가 말하는 건 멈추라는 뜻이 아니야. 판을 줄이고, 몸을 아끼고, 씨앗만 남겨 두라는 뜻이란다."';
    return '"크게 오르지도 크게 꺼지지도 않는 해. 이런 해에 무엇을 쌓아 두느냐가 3년 뒤를 바꾼단다."';
  }

  /* ============ 결과지 인터랙션 ============ */
  /* 재렌더 때 이전 리스너가 겹쳐 두 번 먹지 않게, 붙인 핸들러를 들고 있다가 뗀다 */
  var resultClickHandler = null;

  function bindResult(c, prof) {
    var body = $('#resultBody');
    if (resultClickHandler) body.removeEventListener('click', resultClickHandler);

    resultClickHandler = function (ev) {
      var acc = ev.target.closest('.acc-btn');
      if (acc) { acc.parentElement.classList.toggle('is-open'); return; }

      var vbtn = ev.target.closest('.verify-btn');
      if (vbtn) { vbtn.parentElement.classList.toggle('is-open'); return; }

      var bar = ev.target.closest('.bar-col');
      if (bar) {
        var idx = +bar.getAttribute('data-month');
        state.selectedMonth = idx;
        $$('#moneyChart .bar-col').forEach(function (b) { b.classList.toggle('is-on', b === bar); });
        var isBest = prof.best.some(function (b) { return b.idx === idx; });
        var md = $('#monthDetail');
        md.hidden = false;
        md.innerHTML = monthDetailHTML(prof.months[idx], isBest);
        return;
      }

      var act = ev.target.closest('[data-act]');
      if (!act) return;
      var a = act.getAttribute('data-act');
      if (a === 'restart') {
        prefillForm();
        goStep(4);
        showScreen('form');
      } else if (a === 'home') {
        showScreen('landing');
      } else if (a === 'share') {
        shareResult(c);
      } else if (a === 'unlock') {
        var kUnlock = act.getAttribute('data-concern') || nowConcern();
        if (!CONFIG.PAYWALL_ENABLED) { toast(CONFIG.PAYWALL_NOTE); return; }
        /* GA4 — '3,900원으로 열기' 클릭(락 카드·결과지 버튼 모두 여기를 지난다) */
        track('unlock_click', {
          concern: kUnlock,
          value: 3900,
          currency: 'KRW',
          unit: CONFIG.PAYWALL_UNIT
        });
        openPaySheet(kUnlock);
      } else if (a === 'open-concern') {
        switchConcern(act.getAttribute('data-concern'));
      } else if (a === 'receipt') {
        var rform = body.querySelector('.receipt-form');
        if (!rform) return;
        rform.hidden = false;
        setReceiptNote('메일 주소는 이 발송에만 쓰고 저장하지 않는다. 광고 메일은 보내지 않는다.');
        var remail = $('#inpReceiptEmail');
        if (remail) remail.focus();
      } else if (a === 'receipt-send') {
        var reinp = $('#inpReceiptEmail');
        sendReceipt(reinp ? reinp.value : '');
      }
    };
    body.addEventListener('click', resultClickHandler);

    /* 기본 선택 달 표시 */
    var firstBest = prof.best[0].idx;
    var el = $('#moneyChart .bar-col[data-month="' + firstBest + '"]');
    if (el) el.classList.add('is-on');
  }

  /* 결과지에서 돌아올 때 입력값을 그대로 채워 둔다 */
  function prefillForm() {
    var i = state.input;
    var n = $('#inpName'); if (n) n.value = i.name || '';
    $$('#genderRow .choice').forEach(function (b) {
      var on = b.getAttribute('data-gender') === i.gender;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    $$('#calRow .seg').forEach(function (b) {
      var on = b.getAttribute('data-cal') === i.calendar;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    var leap = $('#inpLeap'); if (leap) leap.checked = !!i.isLeap;
    var lw = $('#leapWrap'); if (lw) lw.hidden = i.calendar !== 'lunar';
    var y = $('#inpYear'), m = $('#inpMonth'), d = $('#inpDay');
    if (y) y.value = i.year || '';
    if (m) m.value = i.month || '';
    if (d) d.value = i.day || '';
    $$('#hourGrid .hour').forEach(function (x) {
      var on = i.hourIndex !== null && i.hourIndex !== undefined && +x.getAttribute('data-hour') === i.hourIndex;
      x.classList.toggle('is-on', on);
    });
    var nh = $('#btnNoHour');
    if (nh) {
      nh.classList.toggle('is-on', !!i.hourUnknown);
      nh.setAttribute('aria-pressed', i.hourUnknown ? 'true' : 'false');
    }
    $$('#concernGrid .concern').forEach(function (x) {
      var on = x.getAttribute('data-concern') === i.concern;
      x.classList.toggle('is-on', on);
      x.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    var q = $('#inpQuestion'); if (q) q.value = i.question || '';
    var qc = $('#qCount'); if (qc) qc.textContent = (i.question || '').length;
    var em = $('#inpEmail'); if (em) em.value = i.email || '';
    var ph = $('#inpPhone'); if (ph) ph.value = formatPhone(i.phone || '');
    var ag = $('#inpAgree');
    if (ag) {
      ag.checked = !!i.consent;
      var aw = $('#agreeWrap'); if (aw) aw.classList.toggle('is-on', !!i.consent);
    }
    syncCalendarUI();
    validateDate();
  }

  function encodeInput(o) {
    return [String(o.name || '').replace(/\|/g, ''), o.gender || '', o.calendar || 'solar', o.isLeap ? 1 : 0,
      o.year || '', o.month || '', o.day || '',
      (o.hourIndex === null || o.hourIndex === undefined) ? '' : o.hourIndex,
      o.concern || '', o.question || ''].map(encodeURIComponent).join('|');
  }

  function decodeInput(s) {
    var parts = String(s).split('|');
    if (parts.length < 8) {
      try { parts = decodeURIComponent(String(s)).split('|'); } catch (e) { /* 그대로 둔다 */ }
    }
    if (parts.length < 8) return null;
    var dec = function (x) { try { return decodeURIComponent(x); } catch (e) { return x; } };
    var p = parts.map(dec);
    var year = +p[4], month = +p[5], day = +p[6];
    if (!year || !month || !day) return null;
    return {
      name: p[0] || '그대', gender: p[1] === 'female' ? 'female' : 'male',
      calendar: p[2] === 'lunar' ? 'lunar' : 'solar', isLeap: p[3] === '1',
      year: year, month: month, day: day,
      hourIndex: (p[7] === '' || p[7] === undefined) ? null : +p[7], hourUnknown: p[7] === '',
      concern: p[8] || 'money',
      question: String(p[9] || '').slice(0, 300)
    };
  }

  /* 공유는 사이트 첫 주소만 넘긴다.
     결과 주소(#s=이름|생년월일|고민)와 열람 토큰(&u=)은 남의 눈에 들어가면 안 되고,
     같은 링크로 유료 풀이까지 열리기 때문이다. */
  function shareResult(c) {
    var url = 'https://musindang.com/';
    var text = '무신당 · 2027 정미년 신년운세 — 내 사주팔자로 읽는 2027년의 돈·자리·인연';
    var channel = navigator.share ? 'web_share' : (navigator.clipboard ? 'clipboard' : 'none');
    track('share_click', { channel: channel });
    if (navigator.share) {
      navigator.share({ title: '무신당 · 2027 신년운세', text: text, url: url }).catch(function () { });
    } else if (navigator.clipboard) {
      navigator.clipboard.writeText(text + '\n' + url).then(function () { toast('복사했어. 붙여 넣으면 된단다.'); })
        .catch(function () { toast('공유는 지원되지 않는 브라우저야.'); });
    } else {
      toast('공유는 지원되지 않는 브라우저야.');
    }
  }

  /* ============ 결과지 메일 발송 ============
     결제한 풀이만 보낸다 — 열람 토큰이 없으면 보낼 것이 없다.
     결과지 HTML은 화면에 그려진 그대로 넘기고, 서버(Cloudflare Worker)가 A4로 인쇄해 메일로 보낸다.
     이메일 주소는 이 함수 안에서만 쓰고 localStorage·주소에도 남기지 않는다. */
  var receiptBusy = false;

  /* 인쇄에는 스크롤이 없으니 막대 높이·게이지처럼 JS로 그린 값을 지금 값으로 확정해 둔다 */
  function receiptHTML() {
    var box = $('#resultBody');
    if (!box) return '';
    $$('#resultBody .bar').forEach(function (b) {
      var h = b.getAttribute('data-h');
      if (h && !b.style.height) b.style.height = h + '%';
    });
    $$('#resultBody .elem-track i').forEach(function (b) {
      var w = b.getAttribute('data-w');
      if (w && !b.style.width) b.style.width = w + '%';
    });
    var g = $('#resultBody .gauge .val');
    if (g) { var off = g.getAttribute('data-off'); if (off) g.style.strokeDashoffset = off; }

    var sheet = document.querySelector('link[rel="stylesheet"]');
    var href = sheet ? sheet.href : (location.origin + '/css/style.css');
    return '<!doctype html><html lang="ko"><head><meta charset="utf-8">' +
      '<base href="' + location.origin + '/">' +
      '<link rel="stylesheet" href="' + esc(href) + '">' +
      '</head><body class="md-print"><div class="print-doc">' + box.innerHTML + '</div></body></html>';
  }

  function setReceiptNote(msg) {
    var note = $('#receiptNote');
    if (note) note.textContent = msg;
  }

  function sendReceipt(email) {
    var addr = String(email || '').trim();
    if (!CONFIG.RECEIPT_URL) { toast('메일 발송은 아직 준비 중이란다.'); return false; }
    if (!state.chart) { toast('먼저 사주를 세워야 한단다.'); return false; }
    if (!/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(addr)) { toast('메일 주소를 다시 확인해 주거라.'); return false; }
    var token = U.tokenFor(state.chartKey);
    if (!token) { toast('메일로 받기는 결제한 풀이부터란다.'); return false; }
    if (receiptBusy) return false;
    receiptBusy = true;
    setReceiptNote('보내는 중이란다…');

    var payload = {
      email: addr,
      token: token,
      chartKey: state.chartKey,
      concern: nowConcern(),
      name: (state.chart.input && state.chart.input.name) || '',
      link: location.origin + location.pathname + location.hash,
      html: receiptHTML()
    };

    try {
      var xhr = new XMLHttpRequest();
      xhr.open('POST', CONFIG.RECEIPT_URL, true);
      xhr.setRequestHeader('Content-Type', 'application/json');
      xhr.onload = function () {
        receiptBusy = false;
        var data = null;
        try { data = JSON.parse(xhr.responseText || 'null'); } catch (e) { data = null; }
        if (xhr.status >= 200 && xhr.status < 300 && data && data.ok) {
          var inp = $('#inpReceiptEmail');
          if (inp) inp.value = '';
          var f = $('#resultBody .receipt-form');
          if (f) f.hidden = true;
          toast('메일로 보냈다. 몇 분 안에 도착할 것이야.');
        } else if (data && data.error === 'too_many_receipts') {
          setReceiptNote('오늘은 여러 번 보냈다. 내일 다시 받아 보거라.');
          toast('오늘은 여러 번 보냈다. 내일 다시 받아 보거라.');
        } else {
          setReceiptNote('보내지 못했다. 잠시 뒤 다시 시도해 보거라.');
          toast('메일을 보내지 못했어. 잠시 뒤 다시 해 보거라.');
        }
      };
      xhr.onerror = function () {
        receiptBusy = false;
        setReceiptNote('연결이 끊겼다. 다시 시도해 보거라.');
        toast('연결이 끊겨 보내지 못했어.');
      };
      xhr.send(JSON.stringify(payload));
      return true;
    } catch (e) {
      receiptBusy = false;
      toast('메일을 보내지 못했어.');
      return false;
    }
  }

  /* 잠금 판정 — 유료 모드에서 지금 사주의 지금 고민이 안 열려 있을 때만 잠근다.
     산 고민은 재열람이 무료라, 그 고민 결과지는 다시 열어도 그대로 열려 있다. */
  function applyPaywall() {
    var on = !!CONFIG.PAYWALL_ENABLED;
    var open = isOpenNow();
    $$('[data-gate="premium"]').forEach(function (el) {
      el.classList.toggle('is-locked', on && !open);
    });
    document.documentElement.setAttribute('data-paywall', on ? 'on' : 'off');
  }

  function nowConcern() {
    return (state.chart && state.chart.input && state.chart.input.concern) || state.input.concern || 'money';
  }

  /* 유료 본문을 그려도 되는가 — 서버(/api/verify)가 서명을 확인한 기록만 인정한다.
     브라우저 저장소를 손으로 고친 기록(verified:false)은 열리지 않는다. */
  function isOpenNow() {
    if (!CONFIG.PAYWALL_ENABLED || !state.chart) return false;
    return U.isVerified(state.chartKey || U.chartKeyOf(state.chart), nowConcern());
  }

  /* 고민을 바꿔 결과지를 다시 그린다 — 산 고민이면 바로 열리고, 아니면 그 고민 잠금 카드가 선다 */
  function switchConcern(k) {
    if (!state.chart || !D.CONCERNS[k]) return false;
    if (k === nowConcern()) { toast('지금 보고 있는 고민이란다.'); return false; }
    var open = U.isVerified(state.chartKey, k);
    state.input.concern = k;
    state.chart.input.concern = k;
    renderResult(state.chart);
    syncUrl();
    var scr = $('#screenResult');
    if (scr) scr.scrollTop = 0;
    if (CONFIG.PAYWALL_ENABLED) {
      toast(open ? '이 고민은 이미 열려 있다. 바로 펼친다.' : '이 고민은 아직 잠겨 있다. 새로 결제해야 한단다.');
    }
    return open;
  }

  /* ---------- 결과지 주소 ---------- */
  /* #s=<입력>&u=<열람 토큰> — 토큰은 이 사주에서 산 고민들을 담는다(unlock.js 머리말 참고) */
  function resultHash() {
    var inp = state.chart ? state.chart.input : state.input;
    var hash = '#s=' + encodeInput({
      name: inp.name === '그대' ? '' : inp.name,
      gender: inp.gender, calendar: inp.calendar, isLeap: inp.isLeap,
      year: inp.year, month: inp.month, day: inp.day,
      hourIndex: inp.hourIndex, concern: inp.concern, question: inp.question
    });
    var tok = CONFIG.PAYWALL_ENABLED ? U.tokenFor(state.chartKey) : '';
    if (tok) hash += '&' + CONFIG.UNLOCK_PARAM + '=' + encodeURIComponent(tok);
    return hash;
  }

  function syncUrl() {
    try {
      var hash = resultHash();
      if (location.hash !== hash) history.replaceState(null, '', location.pathname + location.search + hash);
    } catch (e) { /* 주소 갱신 실패 무시 */ }
  }

  function parseHashParams(hash) {
    var out = {};
    String(hash || '').replace(/^#/, '').split('&').forEach(function (kv) {
      if (!kv) return;
      var i = kv.indexOf('=');
      if (i < 0) { out[kv] = ''; return; }
      out[kv.slice(0, i)] = kv.slice(i + 1);
    });
    return out;
  }

  /* ============ 유료 모드 · 고민 단위 결제 시트 ============ */
  var payPick = { item: 'one', second: null }, payConcern = 'money';

  function won(n) { return Number(n).toLocaleString('ko-KR'); }

  function itemById(id) {
    return CONFIG.PAYWALL_ITEMS.filter(function (p) { return p.id === id; })[0] || CONFIG.PAYWALL_ITEMS[0];
  }

  /* 아직 안 산 고민 — 세트에서 함께 열 수 있는 나머지 */
  function unpaidConcerns(exceptKey) {
    return D.CONCERN_ORDER.filter(function (k) {
      return k !== exceptKey && !U.isVerified(state.chartKey, k);
    });
  }

  function availableItems() {
    var left = D.CONCERN_ORDER.filter(function (k) { return !U.isVerified(state.chartKey, k); }).length;
    return CONFIG.PAYWALL_ITEMS.filter(function (p) { return p.count <= Math.max(1, left); });
  }

  function buildSheet() {
    if ($('#paySheet')) return;
    var wrap = document.createElement('div');
    wrap.id = 'paySheet';
    wrap.className = 'sheet-wrap';
    wrap.hidden = true;
    wrap.innerHTML =
      '<div class="sheet-back" data-sheet-close></div>' +
      '<div class="sheet" role="dialog" aria-modal="true" aria-label="' + CONFIG.PAYWALL_PRODUCT + ' 결제">' +
      '<div class="sheet-grip"></div>' +
      '<div class="sheet-head">' +
      '<button class="sheet-close" type="button" data-sheet-close aria-label="닫기">✕</button>' +
      '</div>' +
      '<h3 class="sheet-title" id="payTitle">어느 고민을 열까</h3>' +
      '<p class="sheet-desc" id="payDesc">고민 하나면 ' + CONFIG.PAYWALL_PRICE + '이란다.</p>' +
      '<p class="sheet-period" id="payPeriod">서비스 제공기간: 결제 완료 즉시 제공 · 결제일로부터 1년간 확인 가능 (동일 기기·브라우저 기준, 브라우저 데이터 삭제 시 열람 제한)</p>' +
      '<div class="pkg-list" id="payPkgList"></div>' +
      '<div class="pay-second" id="paySecond" hidden></div>' +
      /* PG 연결 전 임시 접수 — 결제 버튼을 누르면 이 칸이 열린다 */
      '<div class="reserve" id="payReserve" hidden>' +
      '<p class="reserve-lead" id="reserveLead">결제창은 아직 준비 중이란다. 정식 오픈 때 ' + CONFIG.PAYWALL_PRICE + '에 열어 주니, 메일 한 줄만 남겨라. (광고는 보내지 않는다)</p>' +
      '<div class="reserve-row">' +
      '<input type="email" id="inpReserveEmail" inputmode="email" autocomplete="off" maxlength="120" ' +
      'placeholder="name@example.com" aria-label="오픈 알림 받을 이메일">' +
      '<button class="btn btn--gold btn--sm" type="button" id="btnReserve">알림 신청</button>' +
      '</div>' +
      '<p class="reserve-note" id="reserveNote">신청한 메일은 오픈 알림에만 쓴다.</p>' +
      '</div>' +
      '<div class="sheet-foot">' +
      '<button class="btn btn--gold" type="button" id="payBtn"><span id="payBtnTxt">' + E.josaRo(CONFIG.PAYWALL_PRICE) + ' 결제하기</span><span class="arrow">→</span></button>' +
      '<p class="sheet-agree">결제 시 <a href="/terms" target="_blank" rel="noopener">이용약관</a>·<a href="/refund" target="_blank" rel="noopener">환불규정</a>에 동의한 것으로 간주됩니다.</p>' +
      '<p class="sheet-fine">열람을 시작하면 청약철회가 제한되고, 열람 전이거나 시스템 오류로 제공되지 않으면 전액 환불합니다.</p>' +
      '</div>' +
      '</div>';
    document.body.appendChild(wrap);

    wrap.addEventListener('click', function (ev) {
      if (ev.target.closest('[data-sheet-close]')) { closePaySheet(); return; }
      var pkg = ev.target.closest('[data-pkg]');
      if (pkg) { pickItem(pkg.getAttribute('data-pkg')); return; }
      var sec = ev.target.closest('[data-second]');
      if (sec) {
        payPick.second = sec.getAttribute('data-second');
        renderSecond();
        updatePayBtn();
        prefetchCurrentPick();
        return;
      }
      if (ev.target.closest('#payBtn')) payNow();
      if (ev.target.closest('#btnReserve')) submitReserve();
    });
    document.addEventListener('keydown', function (ev) {
      var w = $('#paySheet');
      if (ev.key === 'Escape' && w && !w.hidden) closePaySheet();
    });
    var rinput = $('#inpReserveEmail');
    if (rinput) {
      rinput.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') { ev.preventDefault(); submitReserve(); }
      });
    }
  }

  /* 시트를 지금 고민에 맞춰 채운다 — 제목에 그 고민 이름을 세운다 */
  function fillSheet(concern) {
    payConcern = D.CONCERNS[concern] ? concern : nowConcern();
    var label = D.CONCERNS[payConcern].label;
    if ($('#payTitle')) $('#payTitle').textContent = label + ' 풀이를 열까';
    if ($('#payDesc')) {
      $('#payDesc').textContent = '고민 하나면 ' + CONFIG.PAYWALL_PRICE +
        '이란다. 산 풀이는 결제일로부터 1년간 열어 두고, 다른 고민은 새로 결제한다.';
    }
    var items = availableItems();
    if (!items.some(function (p) { return p.id === payPick.item; })) payPick.item = items[0].id;
    if ($('#payPkgList')) {
      $('#payPkgList').innerHTML = items.map(function (p) {
        return '<button type="button" class="pkg" data-pkg="' + p.id + '" aria-pressed="false">' +
          '<span class="pkg-top"><span class="pkg-tag">' + p.tag + '</span></span>' +
          '<span class="pkg-name">' + p.name + '</span>' +
          '<span class="pkg-inc">' + p.includes + '</span>' +
          '<span class="pkg-price"><b>' + won(p.price) + '원</b><small class="pkg-immediate">결제 즉시 제공 · 1년간 확인 가능</small></span>' +
          '</button>';
      }).join('');
    }
    var rest = unpaidConcerns(payConcern);
    payPick.second = (payPick.second && rest.indexOf(payPick.second) >= 0) ? payPick.second : (rest[0] || null);
    pickItem(payPick.item);
  }

  function pickItem(id) {
    payPick.item = id;
    $$('#paySheet .pkg').forEach(function (b) {
      var on = b.getAttribute('data-pkg') === id;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    renderSecond();
    updatePayBtn();
    prefetchCurrentPick();
  }

  /* 세트에서 '하나 더' 고를 고민 칩 */
  function renderSecond() {
    var box = $('#paySecond');
    if (!box) return;
    var item = itemById(payPick.item);
    if (item.count < 2 || item.id === 'all') { box.hidden = true; box.innerHTML = ''; return; }
    var opts = unpaidConcerns(payConcern);
    box.hidden = false;
    box.innerHTML = '<span class="pay-second-k">하나 더 고른다면</span>' + opts.map(function (k) {
      return '<button type="button" class="pay-chip' + (k === payPick.second ? ' is-on' : '') + '" data-second="' + esc(k) + '">' +
        esc(D.CONCERNS[k].label) + '</button>';
    }).join('');
  }

  function updatePayBtn() {
    var item = itemById(payPick.item);
    if ($('#payBtnTxt')) $('#payBtnTxt').textContent = won(item.price) + '원으로 결제하기';
  }

  /* ---------- 주문 미리 받기 ----------
     AUTHNICE.requestPay 는 사용자가 누른 그 순간 불러야 모바일 브라우저가 창을 막지 않는다.
     그래서 상품을 고를 때마다 주문번호·금액을 미리 받아 두고, 결제 버튼에서는 캐시된 주문으로 바로 연다. */
  var payOrderCache = { key: '', order: null, timer: null };

  function payKeyOf(list, itemId) {
    var chartKey = state.chartKey || (state.chart ? U.chartKeyOf(state.chart) : '');
    return chartKey + '|' + itemId + '|' + (list || []).join('-');
  }

  function prefetchOrder(list, itemId) {
    var chartKey = state.chartKey || (state.chart ? U.chartKeyOf(state.chart) : '');
    if (!chartKey || !list || !list.length) return;
    var key = payKeyOf(list, itemId);
    if (payOrderCache.key === key && payOrderCache.order) return;
    clearTimeout(payOrderCache.timer);
    payOrderCache.timer = setTimeout(function () {
      requestOrder(chartKey, list, itemById(itemId)).then(function (order) {
        payOrderCache.key = key;
        payOrderCache.order = order;
      }).catch(function () { /* 미리 받기 실패는 결제 버튼에서 다시 시도한다 */ });
    }, 200);
  }

  /* 지금 고른 상품·고민 그대로 주문을 미리 받아 둔다 */
  function prefetchCurrentPick() {
    var item = itemById(payPick.item);
    var list = [payConcern];
    if (item.id === 'all') list = D.CONCERN_ORDER.filter(function (k) { return !U.isVerified(state.chartKey, k); });
    else if (item.count >= 2) { if (!payPick.second) return; list.push(payPick.second); }
    prefetchOrder(list, item.id);
  }

  function openPaySheet(concern) {
    buildSheet();
    fillSheet(concern);
    /* 다시 열 적에는 결제 버튼이 다시 나오고 예약 칸은 닫힌다 */
    var pbtn = $('#payBtn'); if (pbtn) pbtn.hidden = false;
    var rbox = $('#payReserve'); if (rbox) rbox.hidden = true;
    var rbtn = $('#btnReserve'); if (rbtn) { rbtn.disabled = false; rbtn.textContent = '알림 신청'; }
    var rnote = $('#reserveNote'); if (rnote) rnote.textContent = '신청한 메일은 오픈 알림에만 쓴다.';
    var wrap = $('#paySheet');
    wrap.hidden = false;
    document.body.classList.add('sheet-open');
  }

  function closePaySheet() {
    var w = $('#paySheet');
    if (w) w.hidden = true;
    document.body.classList.remove('sheet-open');
  }

  function payNow() {
    var item = itemById(payPick.item);
    var list = [payConcern];
    if (item.id === 'all') list = D.CONCERN_ORDER.filter(function (k) { return !U.isVerified(state.chartKey, k); });
    else if (item.count >= 2) {
      if (!payPick.second) { toast('함께 열 고민을 하나 골라라.'); return; }
      list.push(payPick.second);
    }
    /* GA4 — 결제 시트에서 결제하기 누름 */
    track('checkout_start', {
      item: item.id,
      concerns: list.join('-'),
      value: item.price,
      currency: 'KRW'
    });
    /* 미리 받아 둔 주문이 있으면 그걸로 바로 연다 — 누른 순간 호출해야 모바일이 창을 막지 않는다 */
    var key = payKeyOf(list, item.id);
    var preset = (payOrderCache.key === key) ? payOrderCache.order : null;
    if (preset) { payOrderCache.key = ''; payOrderCache.order = null; }
    if (startNicePay(list, item.id, preset)) closePaySheet();
  }

  /* ---------- 오픈 알림(사전예약) ----------
     PG 계약 전까지 결제 버튼이 데려가는 곳. 메일 한 칸만 받고,
     콘솔 없이 쌓이도록 구글 설문지 응답으로 보낸다(CONFIG.RESERVE_URL).
     이름·생년월일·고민은 함께 보내지 않는다. */
  function showReserve() {
    var box = $('#payReserve');
    if (!box) return;
    box.hidden = false;
    var btn = $('#payBtn');
    if (btn) btn.hidden = true;
    var lead = $('#reserveLead');
    if (lead) {
      lead.textContent = '결제창은 아직 준비 중이란다. 정식 오픈 때 ' + CONFIG.PAYWALL_PRICE +
        '에 열어 주니, 메일 한 줄만 남겨라. (광고는 보내지 않는다)';
    }
    var inp = $('#inpReserveEmail');
    if (inp) { try { inp.focus(); } catch (e) { /* 포커스 실패 무시 */ } }
  }

  var reserveBusy = false;

  function submitReserve() {
    var inp = $('#inpReserveEmail');
    var note = $('#reserveNote');
    var btn = $('#btnReserve');
    var addr = String(inp ? inp.value : '').trim();
    function say(msg) { if (note) note.textContent = msg; }
    if (!/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(addr)) {
      say('메일 주소를 다시 확인해 주거라.');
      if (inp) inp.focus();
      return false;
    }
    if (reserveBusy) return false;
    if (!CONFIG.RESERVE_URL) {
      say('알림 신청 접수가 아직 연결되지 않았다. 조금 뒤 다시 해 보거라.');
      return false;
    }
    reserveBusy = true;
    if (btn) btn.disabled = true;
    say('신청하는 중이란다…');

    var body = new URLSearchParams();
    body.append(CONFIG.RESERVE_ENTRY, addr);
    body.append('fvv', '1');

    track('reserve_submit', {
      concern: payConcern,
      item: payPick.item,
      value: itemById(payPick.item).price,
      currency: 'KRW'
    });

    try {
      fetch(CONFIG.RESERVE_URL, { method: 'POST', mode: 'no-cors', body: body })
        .then(function () {
          reserveBusy = false;
          say('신청했다. 정식 오픈 때 이 메일로 한 번 알려 주겠다. (광고는 보내지 않는다)');
          if (inp) inp.value = '';
          if (btn) btn.textContent = '신청됨';
          try { localStorage.setItem('musindang.reserve.v1', '1'); } catch (e) { /* 무시 */ }
          setTimeout(function () {
            closePaySheet();
            toast('오픈 알림을 신청했다. 고맙다.');
          }, 1400);
        })
        .catch(function () {
          reserveBusy = false;
          if (btn) btn.disabled = false;
          say('연결이 끊겨 신청을 보내지 못했다. 잠시 뒤 다시 해 보거라.');
        });
    } catch (e) {
      reserveBusy = false;
      if (btn) btn.disabled = false;
      say('신청을 보내지 못했다. 잠시 뒤 다시 해 보거라.');
    }
    return true;
  }

  /* ---------- 결제 시작 — 나이스페이 결제창 (Server 승인 모델) ----------
     ① /api/order 로 주문번호·금액·서명된 mallReserved 를 받는다(금액은 서버 가격표가 정한다)
     ② AUTHNICE.requestPay 로 결제창을 연다 → 카드 인증 결과는 /api/return 으로 POST 된다
     ③ Worker 가 승인 API까지 끝내면 #u=<서명 토큰> 을 달고 이 사이트로 되돌아온다
     ④ 앱은 /api/verify 로 토큰을 확인한 뒤에만 유료 본문(三~八)을 그린다 */
  var payBusy = false;

  function startNicePay(concerns, itemId, preset) {
    var chartKey = state.chartKey || (state.chart ? U.chartKeyOf(state.chart) : '');
    if (!chartKey) { toast('먼저 사주를 세워야 한단다.'); return false; }
    var list = (concerns || []).filter(function (k) { return !!D.CONCERNS[k]; });
    if (!list.length) { toast('열 고민을 먼저 골라라.'); return false; }
    if (!window.AUTHNICE || typeof window.AUTHNICE.requestPay !== 'function') {
      toast('결제 모듈을 불러오지 못했다. 잠시 뒤 다시 해 보거라.');
      track('checkout_blocked', { reason: 'sdk_missing', item: itemId || '' });
      return false;
    }
    var p = itemById(itemId || (list.length === 1 ? 'one' : list.length >= 4 ? 'all' : 'two'));

    if (preset) {
      openNicePay(preset);
      return true;
    }
    if (payBusy) return false;
    payBusy = true;
    requestOrder(chartKey, list, p).then(function (order) {
      payBusy = false;
      openNicePay(order);
    }).catch(function (err) {
      payBusy = false;
      toast('결제를 시작하지 못했다. 잠시 뒤 다시 해 보거라.');
      track('checkout_blocked', { reason: String((err && err.message) || 'order_failed'), item: p.id });
    });
    return true;
  }

  function requestOrder(chartKey, list, p) {
    /* 주소(사주 입력)는 서버로 보내지 않는다 — 결제창에서 돌아오면 기기에 저장된 마지막 사주로 다시 세운다 */
    var body = JSON.stringify({
      chartKey: chartKey,
      item: p.id,
      concerns: list
    });
    return fetch(CONFIG.ORDER_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body
    }).then(function (r) {
      return r.json().catch(function () { return null; });
    }).then(function (j) {
      if (!j || !j.ok) throw new Error((j && j.error) || 'order_failed');
      return j;
    });
  }

  function openNicePay(order) {
    var buyer = '';
    try {
      var nm = state.chart && state.chart.input && state.chart.input.name;
      if (nm && nm !== '그대') buyer = String(nm).slice(0, 30);
    } catch (e) { /* 이름은 없어도 된다 */ }
    try {
      window.AUTHNICE.requestPay({
        clientId: order.clientId || CONFIG.NICEPAY_CLIENT_ID,
        method: 'card',
        orderId: order.orderId,
        amount: Number(order.amount),
        goodsName: order.goodsName,
        returnUrl: location.origin + CONFIG.PAY_RETURN,
        mallReserved: order.mallReserved,
        buyerName: buyer,
        fnError: function (r) {
          var msg = (r && (r.msg || r.errorMsg)) ? String(r.msg || r.errorMsg) : '결제창을 열지 못했다.';
          toast(msg);
        }
      });
    } catch (e) {
      toast('결제창을 열지 못했다. 잠시 뒤 다시 해 보거라.');
    }
  }

  /* 결제가 끝난 탭이 남긴 신호를 이 탭이 받아 바로 결과지를 다시 그린다 */
  function broadcastPaid(orderId) {
    try { localStorage.setItem('musindang.paid.ping', String(Date.now()) + '|' + (orderId || '')); } catch (e) { /* 무시 */ }
  }

  function listenPaid() {
    try {
      window.addEventListener('storage', function (ev) {
        if (!ev || ev.key !== 'musindang.paid.ping') return;
        if (state.chart) { safe('paid-rerender', function () { renderResult(state.chart); }); }
      });
    } catch (e) { /* storage 이벤트를 못 쓰는 브라우저는 그냥 넘어간다 */ }
  }

  function payFailMessage(code) {
    var c = String(code || '');
    if (c === 'amount_mismatch') return '결제 금액이 맞지 않아 열지 않았다. 결제한 금액은 청구되지 않는다.';
    if (c === 'not_configured') return '결제 승인 설정을 마무리하는 중이란다. 결제금액은 청구되지 않았다.';
    if (c === 'approve_rejected' || c === 'approve_timeout') return '카드 승인이 되지 않았다. 다른 카드로 다시 해 보거라.';
    if (c === 'token_failed') return '결제 확인 중 문제가 생겼다. 결제금액은 자동으로 취소했으니 고객센터로 알려 주거라.';
    if (c.indexOf('auth_') === 0) return '카드 인증이 끝나지 않았다. 다시 결제해 보거라.';
    return '결제를 마치지 못했다. 결제금액은 청구되지 않았으니 다시 해 보거라.';
  }

  /* 결제 복귀 처리 — 서버(/api/verify)가 서명을 확인한 응답만 반영한다.
     주소 파라미터만으로는 아무것도 열리지 않는다(토큰 서명이 있어야 한다). */
  function confirmPayment(res, token) {
    if (!res || !res.ok || !res.chartKey || !res.concerns) return [];
    var granted = U.markVerified(res.chartKey, res.concerns, {
      orderId: res.orderId || '', item: res.item || 'one', token: token || ''
    });
    if (state.chart) { applyPaywall(); syncUrl(); }
    return granted;
  }

  function animateCharts() {
    requestAnimationFrame(function () {
      $$('.bar').forEach(function (b, i) {
        var h = b.getAttribute('data-h');
        b.style.height = '4px';
        setTimeout(function () { b.style.height = h + '%'; }, 120 + i * 28);
      });
      $$('.elem-track i').forEach(function (b, i) {
        var w = b.getAttribute('data-w');
        b.style.width = '0%';
        setTimeout(function () { b.style.width = w + '%'; }, 160 + i * 60);
      });
      var g = $('.gauge .val');
      if (g) {
        var off = g.getAttribute('data-off');
        setTimeout(function () { g.style.strokeDashoffset = off; }, 200);
      }
    });
  }

  function observeReveal() {
    var els = $$('#resultBody .reveal');
    if (!('IntersectionObserver' in window)) {
      els.forEach(function (e) { e.classList.add('in'); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
      });
    }, { root: $('#screenResult'), threshold: .08, rootMargin: '0px 0px -40px 0px' });
    els.forEach(function (e) { io.observe(e); });
  }

  /* 잠금 카드가 실제로 화면에 보였는지 — 노출 대비 열기 클릭률을 재기 위해서다.
     잠긴 카드가 25% 이상 보이면 한 번만 남긴다. */
  function observePaywall() {
    if (!('IntersectionObserver' in window)) return;
    var els = $$('#resultBody [data-gate="premium"]');
    if (!els.length) return;
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        var el = en.target;
        io.unobserve(el);
        if (!el.classList.contains('is-locked')) return;
        track('paywall_view', {
          section: el.getAttribute('data-gate-id') || 'unknown',
          concern: nowConcern(),
          value: 3900,
          currency: 'KRW'
        });
      });
    }, { root: $('#screenResult'), threshold: .25 });
    els.forEach(function (e) { io.observe(e); });
  }

  /* ============ 토스트 ============ */
  var toastTimer = null;
  function toast(msg) {
    var t = $('#toast');
    t.textContent = msg;
    t.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('is-on'); }, 2600);
  }

  /* ============ 접히는 사업자 정보 푸터 ============
     랜딩·결과지 모두 같은 마크업을 쓰고, 결과지는 다시 그려지므로
     문서 하나에 위임을 걸어 두면 두 화면 다에서 열린다. */
  function initFoot() {
    document.addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('[data-foot-toggle]') : null;
      if (!btn) return;
      var foot = btn.closest('.site-foot');
      var box = foot && foot.querySelector('.site-foot-biz');
      if (!box) return;
      var open = box.hidden;
      box.hidden = !open;
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      track('biz_info_toggle', { open: open });
      /* 랜딩은 스크롤 페이지라, 펼친 패널이 화면 아래로 잘리면 그만큼 내려 준다 */
      var scr = foot.closest ? foot.closest('.screen--landing') : null;
      if (open && scr) {
        setTimeout(function () {
          var need = box.getBoundingClientRect().bottom - scr.getBoundingClientRect().bottom + 14;
          if (need > 0) scr.scrollBy({ top: need, behavior: 'smooth' });
        }, 60);
      }
    });
  }

  /* ============ 시작 ============ */
  function boot() {
    /* 버튼부터 살린 뒤 나머지를 채운다 — 뒤에서 예외가 나도 첫 버튼은 눌린다 */
    safe('actions', initActions);
    safe('tap-fallback', initTapFallback);

    /* ?topic=love 같은 테마 진입 — 폼을 그리기 전에 고민을 골라 둔다 */
    safe('topic', function () {
      var topic = topicFromUrl();
      if (topic) applyTopic(topic);
    });

    safe('landing', initLanding);
    safe('foot', initFoot);
    safe('form', initForm);
    safe('step', function () { goStep(1); });
    safe('screen', function () { showScreen('landing'); });
    safe('paid-listen', listenPaid);

    /* #s=<입력>&u=<열람 토큰>&pay=ok|fail
       산 고민은 링크를 다시 열어도 그대로 열린다. 다만 열리는 조건은 서버가 서명을 확인해 주는 것뿐이다. */
    safe('hash', function () {
      var hp = parseHashParams(location.hash);
      var rawTok = hp[CONFIG.UNLOCK_PARAM];
      if (rawTok) {
        try { rawTok = decodeURIComponent(rawTok); } catch (e) { /* 그대로 둔다 */ }
      }

      if (hp.pay === 'ok') {
        track('purchase', { item: hp.item || '', value: Number(hp.amt) || 0, currency: 'KRW' });
      } else if (hp.pay === 'fail') {
        track('purchase_fail', { code: String(hp.code || '') });
        setTimeout(function () { toast(payFailMessage(hp.code)); }, 500);
      }

      if (rawTok) {
        var parsed = U.applyToken(rawTok);
        if (parsed && CONFIG.UNLOCK_VERIFY_URL) {
          /* 서버가 서명을 확인해야만 연다 — 응답이 오기 전에는 잠금 상태 그대로다 */
          U.verifyRemote(CONFIG.UNLOCK_VERIFY_URL, rawTok, function (err, res) {
            if (!err && res && res.ok && res.chartKey === parsed.chartKey) {
              U.markVerified(res.chartKey, res.concerns || parsed.concerns, {
                orderId: res.orderId || parsed.orderId, item: res.item || 'link', token: rawTok
              });
              /* 결제를 마친 다른 탭(결제창이 돌아온 탭)에도 알린다 */
              if (hp.pay === 'ok') broadcastPaid(res.orderId || parsed.orderId);
              safe('rerender', function () {
                if (state.chart && U.chartKeyOf(state.chart) === res.chartKey) renderResult(state.chart);
              });
            } else {
              U.clearSession();
              if (hp.pay === 'ok') {
                setTimeout(function () { toast('결제 확인에 실패했다. 고객센터로 알려 주거라.'); }, 600);
              }
            }
            if (state.chart) { safe('paywall', applyPaywall); safe('url', syncUrl); }
          });
        }
      }

      /* #s=... 로 열렸으면 풀이를 바로 다시 그린다 */
      if (hp.s) {
        var inp = decodeInput(hp.s);
        if (inp) {
          Object.assign(state.input, inp);
          setTimeout(function () { safe('replay', runAnalysis); }, 120);
        }
      } else if ((hp.pay || rawTok) && !state.chart) {
        /* 결제창에서 돌아온 경우 — 주소에 사주 입력이 없다. 기기에 저장된 마지막 사주로 다시 세운다. */
        var saved = null;
        try { saved = JSON.parse(localStorage.getItem(CONFIG.STORE_KEY) || 'null'); } catch (e) { saved = null; }
        if (saved && saved.input && saved.input.year) {
          Object.assign(state.input, saved.input);
          setTimeout(function () { safe('replay-paid', runAnalysis); }, 160);
        }
      }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
