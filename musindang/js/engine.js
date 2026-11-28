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

    /* 월운 */
    var months = months2027(dayStem, dB, isStrong);
    var best = months.slice().sort(function (a, b) { return b.score - a.score; }).slice(0, 2)
      .sort(function (a, b) { return a.monthNo - b.monthNo; });
    var worst = months.slice().sort(function (a, b) { return a.score - b.score; })[0];

    /* 길일 */
    best.forEach(function (bm) {
      bm.luckyDays = luckyDays(bm, dayStem, dB);
    });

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
  function months2027(dayStem, dayBranch, isStrong) {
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
      var sGod = tenGod(item.gz.charAt(0), dayStem);
      var bGod = tenGod(D.BRANCH_STEM[item.gz.charAt(1)], dayStem);
      var w = { '정재': 22, '편재': 19, '식신': 14, '상관': 10, '정관': 6, '편관': 2, '정인': -5, '편인': -7, '비견': -7, '겁재': -11 };
      var sc = 52 + w[sGod] + w[bGod] * 0.9;
      if (isStrong) sc += 4;
      if (D.CHONG[dayBranch] === item.gz.charAt(1)) sc -= 10;
      if (D.HE[dayBranch] === item.gz.charAt(1)) sc += 4;
      if (sGod === '정재' && bGod === '정재') sc += 6;
      var order = { '정재': 9, '편재': 8, '식신': 7, '상관': 6, '정관': 5, '편관': 4, '정인': 3, '편인': 2, '비견': 1, '겁재': 0 };
      var primary = order[sGod] >= order[bGod] ? sGod : bGod;
      var secondary = primary === sGod ? bGod : sGod;
      var line = (primary === secondary
        ? D.GOD_NAME[primary] + '이 두 번 겹친 달. '
        : D.GOD_NAME[secondary] + '과 ' + D.GOD_NAME[primary] + '이 겹친 달. ') + D.GOD_TIP[primary];
      var monthNo = item.start.m;
      var startTxt = (item.start.y !== 2027 ? item.start.y + '.' : '') + item.start.m + '/' + item.start.d;
      var endTxt = (item.end.y !== item.start.y ? item.end.y + '.' : '') + item.end.m + '/' + item.end.d;
      return {
        idx: i,
        gz: item.gz,
        ganzhiKo: STEMS[item.gz.charAt(0)].ko + BRANCHES[item.gz.charAt(1)].ko,
        monthNo: monthNo,
        monthLabel: monthNo + '월',
        year: item.start.y,
        range: startTxt + ' ~ ' + endTxt,
        start: item.start, end: item.end,
        stemGod: sGod, branchGod: bGod,
        score: clamp(Math.round(sc), 12, 97),
        line: line
      };
    });
  }

  /* ---------- 길일 ---------- */
  function luckyDays(month, dayStem, dayBranch) {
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
      var sc = 0;
      if (sGod === '정재') sc += 3; if (sGod === '편재') sc += 2;
      if (bGod === '정재') sc += 2; if (bGod === '편재') sc += 2;
      if (sGod === '식신' || bGod === '식신') sc += 2;
      if (sGod === '상관' || bGod === '상관') sc += 1;
      if (sGod === '겁재' || bGod === '겁재') sc -= 3;
      if (sGod === '편관' || bGod === '편관') sc -= 1;
      if (D.CHONG[dayBranch] === db) sc -= 4;
      if (D.HE[dayBranch] === db) sc += 1;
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
      var careerMonths = chart.months.slice().sort(function (a, b) {
        return scoreCareer(b) - scoreCareer(a);
      }).slice(0, 2).sort(function (a, b) { return a.monthNo - b.monthNo; });
      function scoreCareer(m) {
        var s = 0;
        if (m.stemGod === '정관' || m.branchGod === '정관') s += 3;
        if (m.stemGod === '정인' || m.branchGod === '정인') s += 2;
        if (m.stemGod === '상관' || m.branchGod === '상관') s += 1;
        if (m.stemGod === '편관' || m.branchGod === '편관') s += 1;
        return s;
      }
      return {
        title: '이직·진로운',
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
      var spouseElem = chart.input.gender === 'male' ? chart.wealth.elem : D.CONTROLLED_BY[chart.dayElem];
      var spouseRatio = chart.ratio[spouseElem];
      var spouseLine = spouseRatio > 0.24
        ? '배우자성(' + D.ELEMENTS[spouseElem].ko + ')이 사주에 넉넉해. 인연이 마르는 사주는 아니야.'
        : spouseRatio < 0.1
          ? '배우자성(' + D.ELEMENTS[spouseElem].ko + ')이 얇아. 스스로 찾아 나서지 않으면 인연이 늦어.'
          : '배우자성(' + D.ELEMENTS[spouseElem].ko + ')이 적당히 자리해. 때를 만나면 자연스럽게 이어져.';
      var dayPillar = chart.pillars.day;
      var loveMonths = chart.months.slice().sort(function (a, b) { return scoreLove(b) - scoreLove(a); }).slice(0, 2);
      function scoreLove(m) {
        var s = 0;
        if (m.stemGod === '정재' || m.branchGod === '정재') s += 3;
        if (m.stemGod === '정관' || m.branchGod === '정관') s += 3;
        if (m.stemGod === '편재' || m.branchGod === '편재') s += 2;
        if (m.stemGod === '식신' || m.branchGod === '식신') s += 1;
        if (D.HE[chart.dayBranch] === m.gz.charAt(1)) s += 2;
        return s;
      }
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
    summaryOf: summaryOf,
    tenGod: tenGod,
    luckyDays: luckyDays,
    HOUR_REP: HOUR_REP,
    lunarMonthInfo: lunarMonthInfo
  };
})();
