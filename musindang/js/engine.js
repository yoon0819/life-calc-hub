/* =========================================================
   무신당 사주 엔진
   - lunar-javascript(만세력)로 절기 기준 사주팔자 계산
   - 오행 분포 · 신강/신약 · 2027 정미년 월운/길일 · 대운
   - 고민별 풀이 문장 조합
   ========================================================= */
(function () {
  'use strict';
  var D = window.MD_DATA;
  var ELEM_ORDER = D.ELEM_ORDER;
  var STEMS = D.STEMS, BRANCHES = D.BRANCHES, TEN_GODS = D.TEN_GODS;

  var STEM_HAN = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'];
  var BRANCH_HAN = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
  var STEM_ELEM = {};
  STEM_HAN.forEach(function (s) { STEM_ELEM[s] = STEMS[s].elem; });
  var STEM_YIN = {};
  STEM_HAN.forEach(function (s) { STEM_YIN[s] = STEMS[s].yin; });
  var BRANCH_ELEM = {};
  BRANCH_HAN.forEach(function (b) { BRANCH_ELEM[b] = BRANCHES[b].elem; });
  var INV_GEN = { '火': '木', '土': '火', '金': '土', '水': '金', '木': '水' }; // 나를 낳는 오행

  var HOUR_REP = [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22]; // 자~해 대표시각

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function pct(v) { return Math.round(v * 100); }

  /* ---------- 십성 ---------- */
  function tenGod(targetStem, dayStem) {
    var te = STEM_ELEM[targetStem], de = STEM_ELEM[dayStem];
    var same = STEM_YIN[targetStem] === STEM_YIN[dayStem];
    if (te === de) return same ? '비견' : '겁재';
    if (D.GENERATES[de] === te) return same ? '식신' : '상관';
    if (D.CONTROLS[de] === te) return same ? '편재' : '정재';
    if (D.CONTROLLED_BY[de] === te) return same ? '편관' : '정관';
    if (D.GENERATES[te] === de) return same ? '편인' : '정인';
    return '비견';
  }

  /* ---------- 음력 → 양력 변환 ---------- */
  function lunarMonthInfo(year, month) {
    try {
      var ly = LunarYear.fromYear(year);
      var m = ly.getMonth(month); // month < 0 이면 윤달
      if (!m) return null;
      return { days: m.getDayCount(), year: m.getYear(), month: m.getMonth() };
    } catch (e) { return null; }
  }

  function toSolarDate(input) {
    if (input.calendar === 'lunar') {
      var signed = input.isLeap ? -Math.abs(input.month) : input.month;
      var info = lunarMonthInfo(input.year, signed);
      if (!info || input.day > info.days) {
        throw new Error('음력 ' + input.year + '년 ' + (input.isLeap ? '윤' : '') + input.month + '월 ' + input.day + '일은 존재하지 않는 날짜입니다.');
      }
      var l = Lunar.fromYmd(input.year, signed, input.day);
      var s = l.getSolar();
      return { y: s.getYear(), m: s.getMonth(), d: s.getDay(), lunar: l };
    }
    var ss = Solar.fromYmd(input.year, input.month, input.day);
    return { y: ss.getYear(), m: ss.getMonth(), d: ss.getDay(), lunar: ss.getLunar() };
  }

  /* ---------- 원국 ---------- */
  function pillarOf(stemHan, branchHan, dayStem, hidden) {
    var branchMain = D.BRANCH_STEM[branchHan];
    var hs = (hidden || []).map(function (h) {
      return { han: h, ko: STEMS[h].ko, elem: STEM_ELEM[h], god: tenGod(h, dayStem) };
    });
    return {
      stem: {
        han: stemHan, ko: STEMS[stemHan].ko, elem: STEM_ELEM[stemHan],
        yin: STEM_YIN[stemHan], god: tenGod(stemHan, dayStem), image: STEMS[stemHan].image
      },
      branch: {
        han: branchHan, ko: BRANCHES[branchHan].ko, elem: BRANCH_ELEM[branchHan],
        animal: BRANCHES[branchHan].animal, time: BRANCHES[branchHan].time,
        god: tenGod(branchMain, dayStem)
      },
      hidden: hs,
      nayin: null
    };
  }

  function buildChart(input) {
    var sol = toSolarDate(input);
    var hour = input.hourIndex;
    var hh = (hour === null || hour === undefined) ? 12 : HOUR_REP[hour];
    var solarObj = Solar.fromYmdHms(sol.y, sol.m, sol.d, hh, 0, 0);
    var lunarObj = solarObj.getLunar();
    var ec = lunarObj.getEightChar();
    ec.setSect(1); // 조자시 기준(생일 그대로 일주 유지)

    var yearGZ = ec.getYear(), monthGZ = ec.getMonth(), dayGZ = ec.getDay(), timeGZ = ec.getTime();
    var yS = yearGZ.charAt(0), yB = yearGZ.charAt(1);
    var mS = monthGZ.charAt(0), mB = monthGZ.charAt(1);
    var dS = dayGZ.charAt(0), dB = dayGZ.charAt(1);
    var tS = timeGZ.charAt(0), tB = timeGZ.charAt(1);

    var dayStem = dS;

    var pillars = {
      year: pillarOf(yS, yB, dayStem, ec.getYearHideGan()),
      month: pillarOf(mS, mB, dayStem, ec.getMonthHideGan()),
      day: pillarOf(dS, dB, dayStem, ec.getDayHideGan()),
      hour: (hour === null || hour === undefined) ? null : pillarOf(tS, tB, dayStem, ec.getTimeHideGan())
    };
    var naYin = [ec.getYearNaYin(), ec.getMonthNaYin(), ec.getDayNaYin(), hour === null ? null : ec.getTimeNaYin()];
    pillars.year.nayin = naYin[0]; pillars.month.nayin = naYin[1];
    pillars.day.nayin = naYin[2]; if (pillars.hour) pillars.hour.nayin = naYin[3];

    /* 오행 점수 */
    var score = { '木': 0, '火': 0, '土': 0, '金': 0, '水': 0 };
    var list = [pillars.year, pillars.month, pillars.day];
    if (pillars.hour) list.push(pillars.hour);
    list.forEach(function (p, idx) {
      score[p.stem.elem] += 1.0;
      if (p.hidden.length) {
        score[p.hidden[0].elem] += 1.0;
        if (p.hidden[1]) score[p.hidden[1].elem] += 0.35;
        if (p.hidden[2]) score[p.hidden[2].elem] += 0.15;
      } else {
        score[p.branch.elem] += 1.0;
      }
      if (idx === 1) score[p.branch.elem] += 0.8; // 월지 득령 가중
    });
    var total = 0;
    ELEM_ORDER.forEach(function (e) { total += score[e]; });
    var ratio = {};
    ELEM_ORDER.forEach(function (e) { ratio[e] = score[e] / total; });

    /* 신강/신약 */
    var dayElem = STEM_ELEM[dayStem];
    var inElem = INV_GEN[dayElem];
    var support = score[dayElem] + score[inElem];
    var supportRatio = support / total;
    var isStrong = supportRatio >= 0.5;
    var deukryeong = (BRANCH_ELEM[dB] === dayElem || BRANCH_ELEM[dB] === inElem);

    /* 재성 */
    var wealthElem = D.CONTROLS[dayElem];
    var wealthRatio = ratio[wealthElem];
    var outputElem = D.GENERATES[dayElem];
    var outputRatio = ratio[outputElem];
    var powerElem = D.CONTROLLED_BY[dayElem];
    var powerRatio = ratio[powerElem];

    /* 2027 정미년 */
    var year2027 = yearAnalysis(dayStem, isStrong, wealthRatio, outputRatio, powerRatio, dB, hour === null ? null : tB);

    /* 월운 — 고민 4가지별로 따로 계산한다 */
    var ctx = {
      dayStem: dayStem, dayBranch: dB, dayElem: dayElem, isStrong: isStrong,
      gender: input.gender, ratio: ratio, year2027: year2027,
      lackElem: (function () {
        var min = ELEM_ORDER[0];
        ELEM_ORDER.forEach(function (e) { if (ratio[e] < ratio[min]) min = e; });
        return min;
      })(),
      topElem: (function () {
        var max = ELEM_ORDER[0];
        ELEM_ORDER.forEach(function (e) { if (ratio[e] > ratio[max]) max = e; });
        return max;
      })()
    };
    var baseMonths = baseMonths2027(dayStem);
    var concerns = {};
    D.CONCERN_ORDER.forEach(function (k) { concerns[k] = monthSet(baseMonths, k, ctx); });
    /* 직접 질문 전용 갈래 — 결과지 4고민과 따로 계산한다 */
    EXTRA_CONCERNS.forEach(function (k) { concerns[k] = monthSet(baseMonths, k, ctx); });
    var months = concerns.money.months;
    var best = concerns.money.best;
    var worst = concerns.money.worst;

    /* 대운 */
    var daewoon = buildDaewoon(ec, input.gender, sol.y);

    /* 총 재물 지수 */
    var index = 54 + (wealthRatio - 0.18) * 110 + outputRatio * 45 - Math.max(0, wealthRatio - 0.42) * 90;
    index += isStrong ? 5 : -2;
    if (year2027.tone === 'up') index += 7; else if (year2027.tone === 'down') index -= 4;
    index = clamp(Math.round(index), 56, 96);

    var vessel = vesselOf(wealthRatio, isStrong, outputRatio);

    var prevJq = lunarObj.getPrevJieQi(), nextJq = lunarObj.getNextJieQi();

    return {
      input: input,
      solar: { y: sol.y, m: sol.m, d: sol.d },
      solarText: sol.y + '년 ' + sol.m + '월 ' + sol.d + '일',
      lunarText: (function () {
        var l = solarObj.getLunar();
        return l.getYear() + '년 ' + (l.getMonth() < 0 ? '윤' : '') + Math.abs(l.getMonth()) + '월 ' + l.getDay() + '일';
      })(),
      pillars: pillars,
      dayStem: dayStem,
      dayElem: dayElem,
      dayBranch: dB,
      score: score, ratio: ratio, total: total,
      strength: { isStrong: isStrong, supportRatio: supportRatio, label: isStrong ? '신강' : '신약', deukryeong: deukryeong },
      wealth: { elem: wealthElem, ratio: wealthRatio, outputRatio: outputRatio, powerRatio: powerRatio },
      lackElem: (function () {
        var min = ELEM_ORDER[0];
        ELEM_ORDER.forEach(function (e) { if (ratio[e] < ratio[min]) min = e; });
        return min;
      })(),
      topElem: (function () {
        var max = ELEM_ORDER[0];
        ELEM_ORDER.forEach(function (e) { if (ratio[e] > ratio[max]) max = e; });
        return max;
      })(),
      year2027: year2027,
      months: months, best: best, worst: worst,
      concerns: concerns,
      baseMonths: baseMonths,
      daewoon: daewoon,
      index: index,
      vessel: vessel,
      jieqi: {
        prev: { name: prevJq.getName(), text: prevJq.getSolar().toYmdHms() },
        next: { name: nextJq.getName(), text: nextJq.getSolar().toYmdHms() }
      },
      hourIndex: hour,
      age2027: 2027 - sol.y
    };
  }

  /* ---------- 2027 총운 ---------- */
  function yearAnalysis(dayStem, isStrong, wealthRatio, outputRatio, powerRatio, dayBranch, hourBranch) {
    var stemGod = tenGod('丁', dayStem);   // 정미년 천간
    var branchGod = tenGod('己', dayStem); // 미토 본기 기토
    var data = D.YEAR_2027[dayStem];
    var tone = 'flat';
    var kind = [stemGod, branchGod];
    function has(g) { return kind.indexOf(g) >= 0; }
    if (has('정재') || has('편재') || has('식신') || has('상관')) tone = 'up';
    if (has('겁재') || has('편관')) tone = (has('정재') || has('편재')) ? 'up' : 'down';
    if (has('비견') && !has('식신') && !has('정재') && !has('편재')) tone = 'flat';

    var clashes = [];
    if (dayBranch && D.CHONG[dayBranch] === '未') clashes.push('일지(배우자·내 자리)와 미토가 충(冲)한다');
    if (hourBranch && D.CHONG[hourBranch] === '未') clashes.push('시지와 미토가 충(冲)한다');

    var keywords = [];
    keywords.push(TEN_GODS[stemGod].short);
    keywords.push(TEN_GODS[branchGod].short);

    return {
      stemGod: stemGod, branchGod: branchGod,
      title: data.title, summary: data.summary, money: data.money, watch: data.watch,
      tone: tone, clashes: clashes, keywords: keywords
    };
  }

  /* ---------- 2027 월운 (절기 기준) ---------- */
  function baseMonths2027(dayStem) {
    /* 2027 정미년은 입춘부터 2028 입춘 전까지. 절기마다 월건이 바뀐다. */
    var lc = Solar.fromYmd(2027, 2, 10).getLunar().getJieQiTable()['立春'];
    var lcNext = Solar.fromYmd(2028, 2, 10).getLunar().getJieQiTable()['立春'];
    var from = new Date(Date.UTC(lc.getYear(), lc.getMonth() - 1, lc.getDay()));
    var to = new Date(Date.UTC(lcNext.getYear(), lcNext.getMonth() - 1, lcNext.getDay()));
    var starts = [];
    var prev = null;
    for (var t = new Date(from); t <= to; t.setUTCDate(t.getUTCDate() + 1)) {
      var y = t.getUTCFullYear(), m = t.getUTCMonth() + 1, dd = t.getUTCDate();
      var gz = Solar.fromYmdHms(y, m, dd, 12, 0, 0).getLunar().getMonthInGanZhiExact();
      if (gz !== prev) { starts.push({ gz: gz, y: y, m: m, d: dd }); prev = gz; }
    }
    var list = starts.slice(0, 12).map(function (s, i) {
      var next = starts[i + 1] || { y: 2028, m: 2, d: 4 };
      return { gz: s.gz, start: { y: s.y, m: s.m, d: s.d }, end: next };
    });

    return list.map(function (item, i) {
      var sHan = item.gz.charAt(0), bHan = item.gz.charAt(1);
      var monthNo = item.start.m;
      var startTxt = (item.start.y !== 2027 ? item.start.y + '.' : '') + item.start.m + '/' + item.start.d;
      var endTxt = (item.end.y !== item.start.y ? item.end.y + '.' : '') + item.end.m + '/' + item.end.d;
      return {
        idx: i,
        gz: item.gz,
        ganzhiKo: STEMS[sHan].ko + BRANCHES[bHan].ko,
        monthNo: monthNo,
        monthLabel: monthNo + '월',
        year: item.start.y,
        range: startTxt + ' ~ ' + endTxt,
        start: item.start, end: item.end,
        stemGod: tenGod(sHan, dayStem),
        branchGod: tenGod(D.BRANCH_STEM[bHan], dayStem),
        stemElem: STEM_ELEM[sHan], branchElem: BRANCH_ELEM[bHan], branch: bHan
      };
    });
  }

  /* ---------- 고민별 월운 가중치 ----------
     재물=재성·식상, 이직=관성·인성, 연애=배우자성·합, 건강=오행 균형·충 */
  var W_MONEY = { '정재': 22, '편재': 19, '식신': 14, '상관': 10, '정관': 6, '편관': 2, '정인': -5, '편인': -7, '비견': -7, '겁재': -11 };
  var W_CAREER = { '정관': 20, '편관': 13, '정인': 11, '편인': 4, '식신': 5, '상관': 2, '정재': 2, '편재': -1, '비견': -5, '겁재': -10 };
  var W_LOVE_M = { '정재': 20, '편재': 15, '정관': 5, '편관': 2, '식신': 6, '상관': 2, '정인': 4, '편인': -2, '비견': -4, '겁재': -9 };
  var W_LOVE_F = { '정관': 20, '편관': 14, '정재': 5, '편재': 2, '식신': 6, '상관': 2, '정인': 4, '편인': -2, '비견': -4, '겁재': -9 };
  var W_HEALTH = { '정인': 8, '편인': 2, '식신': 9, '상관': -2, '정관': -3, '편관': -11, '정재': 5, '편재': -3, '비견': 1, '겁재': -7 };
  /* 직접 질문 전용: 시험은 인성·관성, 새 판은 식상·재성 */
  var W_EXAM = { '정인': 20, '편인': 14, '정관': 16, '편관': 6, '식신': 7, '상관': 2, '정재': 2, '편재': -2, '비견': -4, '겁재': -8 };
  var W_VENTURE = { '식신': 18, '상관': 16, '편재': 20, '정재': 8, '편관': 4, '정관': -3, '정인': -2, '편인': -4, '비견': 2, '겁재': -8 };
  /* 일반 고민: 어느 한 갈래로 치우치지 않는 균형 */
  var W_GENERAL = { '정인': 9, '편인': 1, '식신': 9, '상관': 1, '정재': 7, '편재': 2, '정관': 5, '편관': -7, '비견': 1, '겁재': -7 };

  var EXTRA_CONCERNS = ['exam', 'venture', 'general'];

  /* 추가 갈래는 기존 고민의 점수 계산 방식을 빌려 쓴다 */
  function baseKeyOf(key) {
    if (key === 'exam') return 'career';
    if (key === 'venture' || key === 'general') return 'money';
    return key;
  }

  function concernWeights(key, gender) {
    if (key === 'exam') return W_EXAM;
    if (key === 'venture') return W_VENTURE;
    if (key === 'general') return W_GENERAL;
    if (key === 'career') return W_CAREER;
    if (key === 'love') return gender === 'female' ? W_LOVE_F : W_LOVE_M;
    if (key === 'health') return W_HEALTH;
    return W_MONEY;
  }

  function spouseElemOf(ctx) {
    return ctx.gender === 'male' ? D.CONTROLS[ctx.dayElem] : D.CONTROLLED_BY[ctx.dayElem];
  }

  function scoreMonth(key, m, ctx, w) {
    var sc = 52 + w[m.stemGod] + w[m.branchGod] * 0.9;
    var chong = D.CHONG[ctx.dayBranch] === m.branch;
    var he = D.HE[ctx.dayBranch] === m.branch;
    key = baseKeyOf(key);
    if (key === 'money') {
      if (ctx.isStrong) sc += 4;
      if (chong) sc -= 10;
      if (he) sc += 4;
      if (m.stemGod === '정재' && m.branchGod === '정재') sc += 6;
    } else if (key === 'career') {
      sc += ctx.isStrong ? 3 : -2;
      if (chong) sc -= 6;
      if (he) sc += 3;
      var gwan = m.stemGod === '정관' || m.branchGod === '정관';
      var inStar = m.stemGod === '정인' || m.branchGod === '정인';
      if (gwan && inStar) sc += 6;
    } else if (key === 'love') {
      if (chong) sc -= 10;
      if (he) sc += 8;
      if (m.branch === ctx.dayBranch) sc += 2;
      if (m.branchElem === spouseElemOf(ctx)) sc += 2;
    } else {
      if (m.branchElem === ctx.lackElem) sc += 9;
      if (m.branchElem === ctx.topElem) sc -= 7;
      if (m.stemElem === ctx.lackElem) sc += 4;
      if (m.stemElem === ctx.topElem) sc -= 4;
      if (chong) sc -= 8;
      if (he) sc += 2;
    }
    return clamp(Math.round(sc), 12, 97);
  }

  /* 받침에 맞춰 조사 붙이기 */
  function josa(word, withBatchim, withoutBatchim) {
    var c = word.charCodeAt(word.length - 1);
    var has = (c - 0xAC00) % 28 !== 0;
    return word + (has ? withBatchim : withoutBatchim);
  }

  /* 으로 / 로 */
  function josaRo(word) {
    var c = word.charCodeAt(word.length - 1);
    var jong = (c - 0xAC00) % 28;
    return word + (jong === 0 || jong === 8 ? '로' : '으로');
  }

  function monthLine(key, m, w) {
    var names = D.GOD_NAME_BY_CONCERN[key], tips = D.GOD_TIP_BY_CONCERN[key];
    var primary = w[m.stemGod] >= w[m.branchGod] ? m.stemGod : m.branchGod;
    var secondary = primary === m.stemGod ? m.branchGod : m.stemGod;
    var n1 = names[primary], n2 = names[secondary];
    var head;
    if (primary === secondary) head = josa(n1, '이', '가') + ' 두 번 겹친 달. ';
    else if (n1 === n2) head = josa(n2, '이', '가') + ' 두 번 겹친 달. ';
    else head = josa(n2, '과', '와') + ' ' + josa(n1, '이', '가') + ' 겹친 달. ';
    return head + tips[primary];
  }

  /* 한 고민에 대한 12개월 세트(점수·문장·최고/주의 달·길일) */
  function monthSet(baseMonths, key, ctx) {
    var w = concernWeights(key, ctx.gender);
    var months = baseMonths.map(function (m) {
      var o = {};
      for (var k in m) if (Object.prototype.hasOwnProperty.call(m, k)) o[k] = m[k];
      o.score = scoreMonth(key, m, ctx, w);
      o.line = monthLine(key, m, w);
      return o;
    });
    var byScore = months.slice().sort(function (a, b) { return b.score - a.score; });
    var best = byScore.slice(0, 2).sort(function (a, b) { return a.monthNo - b.monthNo; });
    var worst = byScore[byScore.length - 1];
    best.forEach(function (bm) {
      bm.luckyDays = luckyDays(bm, ctx.dayStem, ctx.dayBranch, key, ctx);
    });
    return { key: key, months: months, best: best, worst: worst };
  }

  /* ---------- 길일 ---------- */
  function dayScore(key, sGod, bGod, ds, db, ctx) {
    var sc = 0;
    key = baseKeyOf(key);
    if (key === 'money') {
      if (sGod === '정재') sc += 3; if (sGod === '편재') sc += 2;
      if (bGod === '정재') sc += 2; if (bGod === '편재') sc += 2;
      if (sGod === '식신' || bGod === '식신') sc += 2;
      if (sGod === '상관' || bGod === '상관') sc += 1;
      if (sGod === '겁재' || bGod === '겁재') sc -= 3;
      if (sGod === '편관' || bGod === '편관') sc -= 1;
    } else if (key === 'career') {
      if (sGod === '정관') sc += 3; if (bGod === '정관') sc += 3;
      if (sGod === '정인') sc += 3; if (bGod === '정인') sc += 2;
      if (sGod === '편관' || bGod === '편관') sc += 1;
      if (sGod === '상관' || bGod === '상관') sc += 1;
      if (sGod === '겁재' || bGod === '겁재') sc -= 3;
    } else if (key === 'love') {
      var sp = ctx.gender === 'male' ? ['정재', '편재'] : ['정관', '편관'];
      if (sp.indexOf(sGod) >= 0) sc += 3;
      if (sp.indexOf(bGod) >= 0) sc += 2;
      if (sGod === '식신' || bGod === '식신') sc += 2;
      if (sGod === '정인' || bGod === '정인') sc += 1;
      if (sGod === '겁재' || bGod === '겁재') sc -= 3;
      if (sGod === '상관' || bGod === '상관') sc -= 1;
      if (D.HE[ctx.dayBranch] === db) sc += 2;
      if (D.CHONG[ctx.dayBranch] === db) sc -= 5;
    } else {
      if (sGod === '정인' || bGod === '정인') sc += 3;
      if (sGod === '식신' || bGod === '식신') sc += 2;
      if (sGod === '편관' || bGod === '편관') sc -= 3;
      if (sGod === '겁재' || bGod === '겁재') sc -= 2;
      if (sGod === '상관' || bGod === '상관') sc -= 1;
      if (BRANCH_ELEM[db] === ctx.lackElem) sc += 2;
    }
    if (key !== 'love') {
      if (D.CHONG[ctx.dayBranch] === db) sc -= 4;
      if (D.HE[ctx.dayBranch] === db) sc += 1;
    }
    return sc;
  }

  function luckyDays(month, dayStem, dayBranch, key, ctx) {
    var out = [];
    var s = new Date(Date.UTC(month.start.y, month.start.m - 1, month.start.d));
    var e = new Date(Date.UTC(month.end.y, month.end.m - 1, month.end.d));
    var cands = [];
    for (var t = new Date(s); t < e; t.setUTCDate(t.getUTCDate() + 1)) {
      var y = t.getUTCFullYear(), m = t.getUTCMonth() + 1, d = t.getUTCDate();
      var l = Solar.fromYmd(y, m, d).getLunar();
      var dgz = l.getDayInGanZhi();
      var ds = dgz.charAt(0), db = dgz.charAt(1);
      var sGod = tenGod(ds, dayStem), bGod = tenGod(D.BRANCH_STEM[db], dayStem);
      var sc = dayScore(key || 'money', sGod, bGod, ds, db, ctx || { dayBranch: dayBranch, gender: 'male', lackElem: null });
      if (sc >= 4) cands.push({ y: y, m: m, d: d, gz: dgz, gzKo: STEMS[ds].ko + BRANCHES[db].ko, weekday: t.getUTCDay(), sc: sc });
    }
    cands.sort(function (a, b) { return b.sc - a.sc; });
    var picked = [];
    cands.forEach(function (c) {
      var far = picked.every(function (p) { return Math.abs((c.m * 31 + c.d) - (p.m * 31 + p.d)) >= 5; });
      if (far && picked.length < 3) picked.push(c);
    });
    if (picked.length < 2) picked = cands.slice(0, 2);
    picked.sort(function (a, b) { return (a.m * 31 + a.d) - (b.m * 31 + b.d); });
    out = picked.map(function (c) {
      return {
        text: c.m + '월 ' + c.d + '일(' + '일월화수목금토'.charAt(c.weekday) + ')',
        gz: c.gzKo
      };
    });
    return out;
  }

  /* ---------- 대운 ---------- */
  function buildDaewoon(ec, gender, birthYear) {
    try {
      var yun = ec.getYun(gender === 'male' ? 1 : 0);
      var arr = yun.getDaYun();
      var out = [];
      for (var i = 1; i < arr.length && out.length < 8; i++) {
        var d = arr[i];
        var gz = d.getGanZhi();
        if (!gz) continue;
        var sy = d.getStartYear(), ey = d.getEndYear();
        out.push({
          gz: gz,
          gzKo: STEMS[gz.charAt(0)].ko + BRANCHES[gz.charAt(1)].ko,
          stemElem: STEM_ELEM[gz.charAt(0)],
          branchElem: BRANCH_ELEM[gz.charAt(1)],
          startYear: sy, endYear: ey,
          ageFrom: sy - birthYear, ageTo: ey - birthYear,
          startAge: d.getStartAge(),
          current: 2027 >= sy && 2027 <= ey
        });
      }
      return {
        startText: yun.getStartYear() + '년 ' + yun.getStartMonth() + '개월 후 출발',
        list: out
      };
    } catch (e) {
      return { startText: '', list: [] };
    }
  }

  /* ---------- 재물 그릇 ---------- */
  function vesselOf(wealthRatio, isStrong, outputRatio) {
    if (wealthRatio < 0.10) {
      return { name: '만들어서 채우는 그릇', line: '타고난 재물은 크지 않지만, 손으로 만든 것이 그대로 돈이 되는 사주' };
    }
    if (wealthRatio > 0.42) {
      return { name: '넘칠 듯한 그릇', line: '돈이 크게 드나드는 사주. 지키는 규칙 하나가 평생을 바꾼다' };
    }
    if (isStrong) {
      return { name: '판을 키우는 그릇', line: '재물을 감당할 힘이 있어 벌이는 만큼 담기는 사주' };
    }
    return { name: '차곡차곡 쌓는 그릇', line: '한 번에 크게보다 오래 쌓을 때 빛나는 사주' };
  }

  /* ---------- 고민별 2027 흐름·지수·프로필 ---------- */
  function concernTone(c, key) {
    var y = c.year2027, gods = [y.stemGod, y.branchGod];
    function has(g) { return gods.indexOf(g) >= 0; }
    if (key === 'money') return y.tone;
    if (key === 'career') {
      if (has('정관') || has('정인')) return 'up';
      if (has('편관')) return (has('정인') || has('정재')) ? 'up' : 'flat';
      if (has('겁재') && !has('정관')) return 'down';
      return 'flat';
    }
    if (key === 'love') {
      var sp = c.input.gender === 'male' ? ['정재', '편재'] : ['정관', '편관'];
      if (y.clashes.length) return 'down';
      if (sp.some(has)) return 'up';
      return 'flat';
    }
    if (y.clashes.length || has('편관')) return 'down';
    if (has('정인') || has('식신') || has('정재')) return 'up';
    return 'flat';
  }

  function concernIndex(c, key) {
    if (key === 'money') return c.index;
    var tone = concernTone(c, key), idx;
    if (key === 'career') {
      var inElem = INV_GEN[c.dayElem], inRatio = c.ratio[inElem];
      idx = 52 + (c.wealth.powerRatio - 0.16) * 120 + (inRatio - 0.16) * 70;
      idx += c.strength.isStrong ? 4 : -3;
      idx += c.year2027.clashes.length ? -3 : 2;
    } else if (key === 'love') {
      var se = c.input.gender === 'male' ? c.wealth.elem : D.CONTROLLED_BY[c.dayElem];
      idx = 52 + (c.ratio[se] - 0.10) * 150;
      if (D.HE[c.dayBranch] === '未') idx += 5;
      if (c.year2027.clashes.length) idx -= 9;
    } else {
      var dev = 0;
      ELEM_ORDER.forEach(function (e) { dev += Math.abs(c.ratio[e] - 0.2); });
      idx = 82 - (dev - 0.30) * 85;
      idx += c.strength.isStrong ? 2 : -2;
      idx -= c.year2027.clashes.length ? 6 : 0;
    }
    idx += tone === 'up' ? 7 : tone === 'down' ? -6 : 0;
    return clamp(Math.round(idx), 56, 96);
  }

  function fmt(tpl, map) {
    return String(tpl).replace(/\{(\w+)\}/g, function (_, k) { return map[k] != null ? map[k] : ''; });
  }

  function spouseLineOf(c) {
    var elem = c.input.gender === 'male' ? c.wealth.elem : D.CONTROLLED_BY[c.dayElem];
    var r = c.ratio[elem];
    var text = r > 0.24
      ? '배우자성(' + D.ELEMENTS[elem].ko + ')이 사주에 넉넉해. 인연이 마르는 사주는 아니야.'
      : r < 0.1
        ? '배우자성(' + D.ELEMENTS[elem].ko + ')이 얇아. 스스로 찾아 나서지 않으면 인연이 늦어.'
        : '배우자성(' + D.ELEMENTS[elem].ko + ')이 적당히 자리해. 때를 만나면 자연스럽게 이어져.';
    return { elem: elem, ratio: r, text: text };
  }

  /* 3장 2027 총운 — 고민에 맞는 문·본문·주의 */
  function concernYear(c, key) {
    var T = D.CONCERN_THEME[key], y = c.year2027, tone = concernTone(c, key);
    var se = c.input.gender === 'male' ? c.wealth.elem : D.CONTROLLED_BY[c.dayElem];
    var map = {
      stemGod: y.stemGod, branchGod: y.branchGod,
      spouseKo: D.ELEMENTS[se].ko,
      organ: D.ELEMENTS[c.lackElem].organ,
      lackKo: D.ELEMENTS[c.lackElem].ko + '(' + c.lackElem + ')'
    };
    if (key === 'money') return { label: T.pointLabel, body: y.money, watch: y.watch, tone: tone };
    var Y = D.CONCERN_YEAR_2027[key];
    var gods = [y.stemGod, y.branchGod];
    var watch = null;
    Object.keys(Y.watchGod).forEach(function (g) { if (!watch && gods.indexOf(g) >= 0) watch = Y.watchGod[g]; });
    if (!watch && y.clashes.length) {
      if (key === 'health') watch = '미토가 네 일지와 부딪혀 허리·소화기가 먼저 반응한다. 큰 병은 아니어도 신호를 무시하면 오래 간다.';
      if (key === 'love') watch = '미토가 네 일지(배우자 자리)와 부딪힌다. 급하게 정하기보다 서로의 속도를 확인해라.';
      if (key === 'career') watch = '이 해는 몸과 자리가 함께 흔들린다. 옮길 곳을 정했으면 계약서 조건을 두 번 읽어라.';
    }
    return {
      label: T.pointLabel,
      body: fmt(Y[tone] || Y.flat, map),
      watch: fmt(watch || Y.watch, map),
      tone: tone
    };
  }

  /* 결과지 전체가 참조하는 고민별 프로필 */
  function concernProfile(c, key) {
    var T = D.CONCERN_THEME[key];
    var tone = concernTone(c, key);
    var idx = concernIndex(c, key);
    var cd = c.concerns[key];
    var st = STEMS[c.dayStem];
    var baseSub = st.image + ' 같은 ' + st.ko + c.dayElem + ' 일간 · ' + c.strength.label + '의 사주';
    var opener, sub, chips;

    if (key === 'money') {
      opener = c.vessel.line + '. ' + T.heroLines[tone];
      sub = baseSub + ' · ' + c.vessel.name;
      chips = [c.vessel.name, c.year2027.title];
    } else if (key === 'career') {
      var orgType = c.wealth.powerRatio > 0.22;
      opener = (orgType
        ? '관성(官星)이 자리 잡은 사주라 조직의 틀 안에서 인정받는 힘이 있어. '
        : '관성(官星)이 얇아 내 재량이 보장되는 자리가 맞아. ') + T.heroLines[tone];
      sub = baseSub + ' · ' + (orgType ? '조직형' : '자율형') + ' · 관성 ' + pct(c.wealth.powerRatio) + '%';
      chips = [(orgType ? '조직형 사주' : '자율형 사주'), '관성 ' + pct(c.wealth.powerRatio) + '%'];
    } else if (key === 'love') {
      var sp = spouseLineOf(c);
      opener = sp.text + ' ' + T.heroLines[tone];
      sub = baseSub + ' · 배우자성 ' + D.ELEMENTS[sp.elem].ko + ' ' + pct(sp.ratio) + '%';
      chips = ['배우자성 ' + D.ELEMENTS[sp.elem].ko + '(' + pct(sp.ratio) + '%)', c.year2027.clashes.length ? '일지 충 있음' : '일지 충 없음'];
    } else {
      var lackM = D.ELEMENTS[c.lackElem], topM = D.ELEMENTS[c.topElem];
      opener = '가장 얇은 기운은 ' + lackM.name + '(' + c.lackElem + ')이야. ' + T.heroLines[tone];
      sub = baseSub + ' · 얇은 기운 ' + c.lackElem + ' ' + pct(c.ratio[c.lackElem]) + '% · 넘치는 기운 ' + c.topElem + ' ' + pct(c.ratio[c.topElem]) + '%';
      chips = [lackM.name + ' 기운 보충', topM.name + ' 기운 덜어내기'];
    }

    var year = concernYear(c, key);
    /* 무료 구간(三 총운)에는 판정까지만 적는다 — 어느 달·어느 날인지는
       유료 구간(五 열두 달)이 맡는다. 여기서 달 이름을 미리 말하면 산 사람이
       이미 본 것을 다시 보게 된다. */
    var subject = key === 'money' ? '돈의 문' : T.pointLabel;
    var verdict = tone === 'up'
      ? subject + '이 열리는 해다. 열린 문은 오래 열려 있지 않으니, 언제 걸어 들어갈지가 절반이다.'
      : tone === 'down'
        ? subject + '이 좁아지는 해다. 밀어붙이기보다 판을 줄이고 다음 문을 준비하는 쪽이 이긴다.'
        : subject + '이 반쯤 열린 해다. 크게 벌지도 잠기지도 않으니, 어느 때에 힘을 몰아야 하는지가 관건이다.';
    year.label = '올해의 판정';
    year.open = verdict + ' 어느 달에 크게 열리고 어느 날이 길한지는 열두 달 시점 풀이에서 짚는다.';
    return {
      key: key, tone: tone, index: idx,
      label: D.CONCERNS[key].label, short: D.CONCERNS[key].short,
      title: D.CONCERNS[key].title, kicker: D.CONCERNS[key].kicker,
      theme: T,
      heroTitle: key === 'money' ? c.year2027.title : (T.heroTitles[tone] || c.year2027.title),
      heroSub: sub, heroQuote: opener, chips: chips,
      indexLabel: T.indexLabel, indexShort: T.indexShort,
      indexNote: key === 'money'
        ? T.note[idx >= 80 ? 'high' : idx >= 68 ? 'mid' : 'low']
        : T.note[tone === 'up' ? 'high' : tone === 'down' ? 'low' : 'mid'],
      year: year,
      months: cd.months, best: cd.best, worst: cd.worst
    };
  }

  /* ---------- 직접 물은 말에 대한 답 ----------
     질문을 갈래(무엇을 물었나)와 어조(어떻게 물었나)로 나눠 읽고,
     갈래마다 다른 사주 근거·달·행동을 붙인다. */
  var TOPIC_CHART = {
    quit_venture: 'venture',
    job_move: 'career',
    money_invest: 'money',
    love_rel: 'love',
    exam_study: 'exam',
    health_care: 'health',
    general: 'general'
  };

  function detectAskTopic(q) {
    var best = null;
    Object.keys(D.ASK_TOPIC).forEach(function (k) {
      var words = D.ASK_TOPIC[k].keywords;
      var score = 0, first = -1;
      for (var i = 0; i < words.length; i++) {
        var at = q.indexOf(words[i]);
        if (at < 0) continue;
        score += words[i].length >= 3 ? 3 : 2;
        if (first < 0 || at < first) first = at;
      }
      if (!score) return;
      if (!best || score > best.score || (score === best.score && first < best.first)) {
        best = { topic: k, score: score, first: first };
      }
    });
    return best ? best.topic : 'general';
  }

  function detectAskForm(q) {
    var F = D.ASK_FORM;
    function has(list) {
      for (var i = 0; i < list.length; i++) if (q.indexOf(list[i]) >= 0) return true;
      return false;
    }
    if (has(F.choice.patterns)) return 'choice';
    if (has(F.timing.strong)) return 'timing';
    if (has(F.possibility.patterns)) return 'possibility';
    if (has(F.timing.patterns)) return 'timing';
    return 'advice';
  }

  function directAnswer(c, question, concern) {
    var q = String(question || '').trim().slice(0, 300);
    if (!q) return null;

    var topic = detectAskTopic(q);
    var form = detectAskForm(q);
    var chartKey = TOPIC_CHART[topic] || 'money';
    if (!c.concerns[chartKey]) chartKey = 'money';
    var subKey = null;
    if (topic === 'quit_venture' && !/퇴사|그만두|그만둘|그만둬|사직|회사|다녀|다니|직장|때려치/.test(q)) subKey = 'venture_solo';
    if (topic === 'love_rel') {
      if (/결혼|혼인|상견례|약혼|프리포즈/.test(q)) subKey = 'love_marriage';
      else if (/재회|전 ?애인|헤어진|이별|연락이 올|연락 올/.test(q)) subKey = 'love_reunion';
    }
    var openSet = (subKey && D.ASK_SUB[subKey] && D.ASK_SUB[subKey].open) ? D.ASK_SUB[subKey].open : D.ASK_OPEN[topic];
    var bk = baseKeyOf(chartKey);
    var tone = concernTone(c, bk);
    var actKey = (topic === 'job_move' && /승진|진급|평가/.test(q)) ? 'job_move_promote' : topic;
    var actSet = (subKey && D.ASK_SUB[subKey] && D.ASK_SUB[subKey].base) ? D.ASK_SUB[subKey] : D.ASK_ACTION[actKey];
    var cd = c.concerns[chartKey];
    var T = D.ASK_THEME[topic];
    var st = STEMS[c.dayStem];
    var lackM = D.ELEMENTS[c.lackElem];
    var strength = c.strength.isStrong ? 'strong' : 'weak';

    /* 일간별 문장 풀 — 있으면 일간 문장, 비면 기존 문장으로 되돌린다 */
    var byStem = (D.ASK_BY_STEM && D.ASK_BY_STEM[c.dayStem]) ? D.ASK_BY_STEM[c.dayStem] : null;
    var answerSet = (byStem && byStem.answer && byStem.answer[topic]) ? byStem.answer[topic] : D.ASK_ANSWER[topic];
    var selfSet = (byStem && byStem.self && byStem.self[topic]) ? byStem.self[topic] : D.ASK_SELF[topic];
    var lensSet = (byStem && byStem.lens && byStem.lens[topic]) ? byStem.lens[topic] : D.ASK_LENS[topic];
    var yearSet = (D.ASK_YEAR_ELEM && D.ASK_YEAR_ELEM[c.dayElem] && D.ASK_YEAR_ELEM[c.dayElem][topic])
      ? D.ASK_YEAR_ELEM[c.dayElem][topic] : D.ASK_YEAR[topic];
    var se = c.input.gender === 'male' ? c.wealth.elem : D.CONTROLLED_BY[c.dayElem];
    var orgType = c.wealth.powerRatio > 0.22;
    var inElem = INV_GEN[c.dayElem], inRatio = c.ratio[inElem];
    var wealthRatio = c.wealth.ratio;
    var spouse = spouseLineOf(c);
    var bestText = cd.best.map(function (m) { return m.monthLabel + '(' + m.ganzhiKo + ')'; }).join(' · ');
    var subPurpose = (subKey && D.ASK_SUB[subKey].purpose) ? D.ASK_SUB[subKey].purpose : T.purpose;
    var subWorstAdvice = (subKey && D.ASK_SUB[subKey].worstAdvice) ? D.ASK_SUB[subKey].worstAdvice : T.worstAdvice;

    var map = {
      best: cd.best[0].monthLabel,
      worst: cd.worst.monthLabel,
      vesselLine: c.vessel.line,
      wealthPct: pct(wealthRatio),
      wealthNote: wealthRatio >= 0.25
        ? '버는 힘이 붙어 있는 사주라, 만든 것을 꾸준히 내놓으면 돈이 따라와.'
        : '만들어서 채우는 쪽 — 콘텐츠·기술·손으로 만든 것 — 이 네 돈이 돼.',
      powerPct: pct(c.wealth.powerRatio),
      orgNote: orgType
        ? '자리 잡혀 있어 조직의 틀 안에서 인정받는 힘이 있어.'
        : '얇아서 규칙보다 내 재량이 보장되는 자리가 맞아.',
      moneyNote: wealthRatio > 0.42
        ? '지키는 규칙 하나가 평생을 바꿔.'
        : (wealthRatio < 0.10 ? '크게 벌기보다 만든 것을 파는 쪽에 힘을 써. 통로를 하나씩 늘려라.'
          : (c.strength.isStrong ? '들어오는 만큼 굴리는 쪽에 힘을 써.' : '크게 벌기보다 새는 구멍을 막는 쪽에 힘을 써.')),
      spouseLine: spouse.text,
      inPct: pct(inRatio),
      studyNote: inRatio >= 0.22
        ? '배운 것을 오래 붙잡는 힘이 있어.'
        : '배운 것이 오래 남지 않으니, 배운 날 바로 한 번 더 꺼내 보는 쪽이 맞아.',
      lackKo: lackM.ko + '(' + c.lackElem + ')',
      organ: lackM.organ,
      emotion: lackM.emotion,
      prescWhy: D.PRESCRIPTIONS[c.lackElem].why,
      topKo: D.ELEMENTS[c.topElem].ko + '(' + c.topElem + ')' + ' ' + pct(c.ratio[c.topElem]) + '%',
      stemGod: c.year2027.stemGod,
      branchGod: c.year2027.branchGod
    };

    var head = st.image + ' 같은 ' + st.ko + c.dayElem + ' 일간이야. ';
    var block1 = head + fmt(selfSet[strength] || D.ASK_SELF[topic][strength], map) +
      ' ' + fmt(lensSet, map);
    var clash = c.year2027.clashes.length
      ? ' 다만 未토가 네 일지와 부딪히니, 급하게 정하는 일은 하루 묵혀라.'
      : '';

    /* '그래서 어떻게 할까' 첫 줄은 일간이 갈라 쓴다.
       작은 갈래(채널·결혼·재회·승진) 문장이 있으면 그걸 먼저 쓰고,
       없으면 갈래 문장, 그것도 없으면 기존 base 문장을 그대로 둔다. */
    var actions = actSet.base.slice();
    var actStem = (D.ASK_ACT_STEM && D.ASK_ACT_STEM[c.dayStem]) ? D.ASK_ACT_STEM[c.dayStem] : null;
    var stemLine = actStem ? (actStem[subKey] || actStem[actKey] || actStem[topic] || null) : null;
    if (stemLine && actions.length) actions[0] = fmt(stemLine, map);
    actions.push(actSet[strength]);
    actions.push(fmt(D.ASK_TIP[form], map));

    /* 같은 문장이 두 달에 겹치면 달을 묶어 한 줄로 */
    var bestItems = [];
    cd.best.forEach(function (m) {
      var hit = null;
      for (var i = 0; i < bestItems.length; i++) if (bestItems[i].line === m.line) hit = bestItems[i];
      if (hit) hit.months.push(m.monthLabel + ' ' + m.ganzhiKo);
      else bestItems.push({ months: [m.monthLabel + ' ' + m.ganzhiKo], line: m.line });
    });

    var blocks = [
      { h: '사주가 말하는 것', p: block1 },
      {
        h: '2027 정미년이 말하는 것',
        p: '丁은 네게 ' + c.year2027.stemGod + ', 未는 ' + josaRo(c.year2027.branchGod) + ' 들어와. ' +
          fmt(yearSet[tone] || D.ASK_YEAR[topic][tone], map) + clash
      },
      {
        h: '때와 자리',
        p: T.pointLabel + '이 가장 크게 열리는 달은 ' + bestText + '이야. 그 달에 ' +
          josa(subPurpose, '을', '를') + ' 몰아서 걸어라. 반대로 ' + cd.worst.monthLabel + '(' + cd.worst.ganzhiKo + ')에는 ' +
          T.worstLabel + '이라 ' + subWorstAdvice,
        list: bestItems.map(function (b) { return b.months.join(' · ') + ' — ' + b.line; })
      },
      { h: '그래서 어떻게 할까', list: actions }
    ];

    var fact;
    var pctText = function (v) { return v === 0 ? '없음' : v + '%'; };
    if (topic === 'health_care') fact = lackM.ko + '(' + c.lackElem + ') 부족';
    else if (topic === 'money_invest' || topic === 'quit_venture') fact = '재성 ' + pctText(pct(wealthRatio));
    else if (topic === 'job_move') fact = '관성 ' + pctText(pct(c.wealth.powerRatio));
    else if (topic === 'exam_study') fact = '인성 ' + pctText(pct(inRatio));
    else if (topic === 'love_rel') fact = '배우자성 ' + D.ELEMENTS[spouse.elem].ko + ' ' + pctText(pct(spouse.ratio));
    else fact = '가장 얇은 기운 ' + lackM.ko + '(' + c.lackElem + ') ' + pctText(pct(c.ratio[c.lackElem]));

    /* 작은 갈래(결혼·재회·채널)는 갈래 고유 문장 뒤에 일간 성향 꼬리를 붙이고,
       그 밖에는 신강/신약에 따른 한 줄을 붙여, 같은 일간이라도 사람마다 판정 문장이 달라지게 한다 */
    var subAnswer = (subKey && D.ASK_SUB[subKey].answer) ? D.ASK_SUB[subKey].answer[tone] : null;
    var lead = fmt(openSet[form], map) + ' ' +
      fmt(subAnswer || answerSet[tone] || D.ASK_ANSWER[topic][tone], map);
    if (subAnswer) {
      if (byStem && byStem.tail) lead += ' ' + byStem.tail;
    } else if (byStem && byStem.tempo && byStem.tempo[strength]) {
      lead += ' ' + byStem.tempo[strength];
    }
    var note = topic === 'general'
      ? '어느 갈래로 딱 잘라 말하기 어려운 물음이라 큰 흐름으로 답했어. 인연·돈·일·건강 중 하나를 붙여 다시 물으면 더 정확해진다.'
      : D.ASK_TOPIC[topic].label + ' 갈래에서 ' + josa(D.ASK_FORM[form].label, '으로', '로') + ' 읽었어. 다른 갈래가 궁금하면 고민을 바꿔 다시 보거라.';

    return {
      topic: topic,
      topicLabel: D.ASK_TOPIC[topic].label,
      form: form,
      formLabel: D.ASK_FORM[form].label,
      intent: topic,
      intentLabel: D.ASK_TOPIC[topic].label,
      chartKey: chartKey,
      tone: tone,
      lead: lead,
      verdict: lead,
      blocks: blocks,
      basis: [
        '일간 ' + st.ko + c.dayElem,
        c.strength.label,
        fact,
        '2027 ' + c.year2027.stemGod + '·' + c.year2027.branchGod,
        cd.best[0].monthLabel + ' ' + T.bestLabel
      ],
      note: note
    };
  }

  /* ---------- 고민별 풀이 ---------- */
  function concernBlocks(chart, key) {
    var st = STEMS[chart.dayStem];
    var strength = chart.strength.isStrong ? 'strong' : 'weak';
    var S = D.STRENGTH[strength];
    var y = chart.year2027;
    var best = chart.best, worst = chart.worst;
    var bestText = best.map(function (b) { return b.monthLabel + '(' + b.ganzhiKo + ')'; }).join(', ');

    if (key === 'money') {
      return {
        title: '재물·사업운',
        kicker: '네 사주에서 돈은 어디로 흐르는가',
        lead: chart.vessel.line + '. ' + (chart.wealth.ratio > 0.28 ? '재성(財星)이 사주에 또렷하게 앉아 있어.' : '재성(財星)은 크지 않지만 식상이 살아 있어 만들어서 버는 힘이 있어.'),
        blocks: [
          { h: '타고난 돈 그릇', p: st.money + ' ' + S.money },
          {
            h: '2027 정미년, 돈의 문',
            p: y.money + ' ' + (y.tone === 'up' ? '올해는 들어오는 문이 열리는 쪽이야.' : '올해는 지키는 쪽에 힘을 실어야 해.')
          },
          {
            h: '무신당의 처방',
            list: [
              '돈이 가장 크게 들어오는 달은 ' + bestText + '. 이 두 달에 계약·정산·새 통로 만들기를 몰아서 해.',
              (chart.wealth.elem === '土' ? '토(土)의 재물은 부동산·축적형이야. 통장을 쪼개고 자동이체로 묶어 두면 새지 않아.' :
                chart.wealth.elem === '金' ? '금(金)의 재물은 결단에서 와. 미뤄 둔 정산과 수금을 이 해에 끝내.' :
                  chart.wealth.elem === '水' ? '수(水)의 재물은 흐르는 돈이야. 들어온 즉시 30%를 떼어 다른 곳에 두거라.' :
                    chart.wealth.elem === '木' ? '목(木)의 재물은 사람과 콘텐츠를 통해 자라. 소개와 후기가 곧 매출이야.' :
                      '화(火)의 재물은 드러낼 때 붙어. 만든 것을 세상에 보여 주는 횟수를 늘려.'),
              '조심할 달은 ' + worst.monthLabel + '(' + worst.ganzhiKo + '). 이 달엔 큰 결제·투자·보증을 미루고, 나가는 돈만 점검해.'
            ]
          }
        ]
      };
    }

    if (key === 'career') {
      var powerLine = chart.wealth.powerRatio > 0.22
        ? '관성(官星)이 사주에 자리 잡고 있어 조직의 틀 안에서 인정받는 힘이 있어.'
        : '관성(官星)이 얇아 조직의 규칙보다 내 재량이 보장되는 자리가 맞아.';
      var careerMonths = chart.concerns.career.best;
      return {
        title: '이직·진로',
        kicker: '네가 서 있어야 할 자리',
        lead: st.work + ' ' + powerLine,
        blocks: [
          { h: '타고난 일의 방식', p: st.work + ' ' + (chart.strength.isStrong ? '기운이 강한 편이라 남이 정해 준 자리에서는 답답함이 먼저 와.' : '기운을 아껴야 하는 편이라 혼자 다 짊어지는 자리는 오래 못 가.') },
          { h: '2027 정미년, 자리의 문', p: y.title + '. ' + y.summary },
          {
            h: '무신당의 처방',
            list: [
              '움직일 때는 ' + careerMonths.map(function (m) { return m.monthLabel; }).join('·') + '이야. 이 두 달에 지원·면접·협의를 걸어.',
              chart.strength.isStrong ? '강한 기운을 안으로만 쓰면 사람과 부딪혀. 결정을 내릴 때 윗사람에게 한 번 물어보는 절차를 넣어 둬.' : '혼자 결정하지 말고 네 편을 한 명 정해. 그 사람이 네 안전판이야.',
              y.branchGod === '정인' || y.branchGod === '편인' ? '올해는 배움에 투자하면 그대로 자리가 돼. 자격증·교육 하나를 끝까지.' : '올해는 배움보다 실행이 먼저야. 지금 가진 것으로 한 번 부딪혀 봐.'
            ]
          }
        ]
      };
    }

    if (key === 'love') {
      var sp = spouseLineOf(chart);
      var spouseLine = sp.text;
      var dayPillar = chart.pillars.day;
      var loveMonths = chart.concerns.love.best;
      return {
        title: '연애·결혼운',
        kicker: '네 사주에 적힌 인연의 모양',
        lead: st.love + ' ' + spouseLine,
        blocks: [
          {
            h: '배우자궁이 말하는 것',
            p: '네 일지(배우자 자리)는 ' + dayPillar.branch.han + '(' + dayPillar.branch.ko + ') ' + D.ELEMENTS[dayPillar.branch.elem].name + '이고, 그 자리의 십성은 ' + dayPillar.branch.god + '이야. ' +
              (dayPillar.branch.god === '정재' || dayPillar.branch.god === '편재' ? '배우자 자리에 재물이 앉았으니, 인연이 곧 살림과 돈으로 이어지는 사주야.' :
                dayPillar.branch.god === '정관' || dayPillar.branch.god === '편관' ? '배우자 자리에 관성이 앉았으니, 책임감 있는 사람이 들어오면 오래 가.' :
                  dayPillar.branch.god === '정인' || dayPillar.branch.god === '편인' ? '배우자 자리에 인성이 앉았으니, 나를 채워 주는 사람이 맞아.' :
                    dayPillar.branch.god === '식신' || dayPillar.branch.god === '상관' ? '배우자 자리에 식상이 앉았으니, 말이 통하고 재미있는 사람이 맞아.' :
                      '배우자 자리에 비겁이 앉았으니, 친구처럼 편한 사람이 맞아.')
          },
          { h: '2027 정미년, 인연의 문', p: (chart.input.gender === 'male' ? '남자 사주에서 인연은 재성(財星)을 따라와. ' : '여자 사주에서 인연은 관성(官星)을 따라와. ') + loveMonths.map(function (m) { return m.monthLabel + ' ' + m.ganzhiKo + '월'; }).join(', ') + '이 그 문이 열리는 때야. ' + (chart.year2027.clashes.length ? '다만 올해 미토가 네 일지와 부딪히니, 급하게 정하기보다 서로의 속도를 확인하는 게 좋아.' : '올해는 관계가 깊어지는 쪽으로 흐르니, 마음을 정했다면 먼저 말해.') },
          {
            h: '무신당의 처방',
            list: [
              '인연은 기다리는 게 아니라 자리를 만드는 거야. ' + loveMonths[0].monthLabel + '에 새 사람을 만날 자리를 하나 만들어.',
              '네 ' + (chart.lackElem === '水' ? '물 기운이 얇으니 감정을 말로 흘려보내' : chart.lackElem === '火' ? '불 기운이 얇으니 좋아하는 마음을 표현으로 보여' : chart.lackElem === '木' ? '나무 기운이 얇으니 먼저 다가가고 먼저 시작해' : chart.lackElem === '土' ? '흙 기운이 얇으니 약속과 반복으로 신뢰를 쌓아' : '쇠 기운이 얇으니 정리 안 된 관계를 먼저 정리해'),
              '결혼을 생각한다면 상대의 사주에서 너를 받쳐 주는 오행이 있는지 보거라. 같이 살면 기운이 섞인단다.'
            ]
          }
        ]
      };
    }

    /* health */
    var lack = chart.lackElem;
    var P = D.PRESCRIPTIONS[lack];
    return {
      title: '건강·대인운',
      kicker: '오래 가려면 무엇을 아껴야 하는가',
      lead: '네 사주에서 가장 얇은 기운은 ' + D.ELEMENTS[lack].name + '(' + lack + ')이야. ' + D.ELEMENTS[lack].organ + '이 그 자리에서 신호를 보낸단다.',
      blocks: [
        { h: '몸이 보내는 신호', p: st.health + ' ' + '부족한 ' + D.ELEMENTS[lack].name + ' 기운은 ' + D.ELEMENTS[lack].organ + '과 ' + D.ELEMENTS[lack].emotion + '으로 나타나. ' + P.why },
        {
          h: '2027 정미년, 몸과 사람',
          p: (chart.year2027.clashes.length
            ? '올해 미토가 네 일지와 부딪히니 허리·소화기 쪽이 먼저 반응할 수 있어. 큰 병은 아니어도 신호를 무시하면 오래 간다. '
            : '올해는 큰 충돌 없이 지나가는 편이야. 다만 ' + D.ELEMENTS[lack].organ + ' 쪽 피로가 쌓이기 쉬우니 정기적인 휴식이 약이야. ') +
            '사람 사이에서는 ' + (chart.year2027.stemGod === '상관' ? '말 한마디가 오해를 키울 수 있어. 사실과 감정을 나눠서 말해.' : chart.year2027.stemGod === '겁재' || chart.year2027.stemGod === '비견' ? '친한 사람과의 거리 조절이 필요해. 돈 이야기는 특히 조심해.' : '무리하게 맞춰 주기보다 내 페이스를 지켜.') 
        },
        {
          h: '무신당의 처방',
          list: P.three
        }
      ]
    };
  }

  /* ---------- 핵심 요약 ---------- */
  function summaryOf(chart) {
    var st = STEMS[chart.dayStem];
    return {
      oneLine: st.image + ' 같은 ' + STEMS[chart.dayStem].ko + chart.dayElem + ' 일간, ' + chart.strength.label + '의 사주',
      tags: [st.kw[0], chart.vessel.name, chart.year2027.title],
      hero: chart.year2027.title
    };
  }

  window.MD_ENGINE = {
    buildChart: buildChart,
    concernBlocks: concernBlocks,
    concernProfile: concernProfile,
    directAnswer: directAnswer,
    concernYear: concernYear,
    concernTone: concernTone,
    concernIndex: concernIndex,
    summaryOf: summaryOf,
    tenGod: tenGod,
    josaRo: josaRo,
    luckyDays: luckyDays,
    HOUR_REP: HOUR_REP,
    lunarMonthInfo: lunarMonthInfo
  };
})();
