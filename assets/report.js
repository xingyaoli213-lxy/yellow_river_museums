/* ============================================================
   report.js — 分析简报生成器（可变类型 · 即时 · 离线可打印）
   只读取 App.buildFacts / App.ACTIONS / App.narrateFacts / App.interpret
   与 data 现算，不写死数字、不调用大模型。同一组选择永远出同一份。
   V26.4：新增「案例馆」范围（scope.kind='case'，值 = 馆名以 | 分隔、1—4 家，
   来自 04 页多馆对比勾选或链接带入）与「案例馆报告（对照诊断）」预设：
   案例馆画像（指标对照表）/ 到访走势 / 诊断与建议 三章。
   ============================================================ */
(function () {
  'use strict';
  var A = window.App;

  var QUAD_COLOR = { supply: '#B04A3A', matched: '#6B4F3A', low: '#8A785E', activate: '#B87333' };
  var REC_COLOR = { on: '#6B4F3A', late: '#4E6F6A', back: '#B04A3A', low: '#B87333' };
  var REC_NAME = { on: '持续在线', late: '低位回升', back: '高位回落', low: '双期未复' };

  /* ---------- 预设与章节 ---------- */
  var PRESETS = [
    { id: 'brief', name: '决策简报（一页纸）', blocks: ['verdicts', 'mismatch'], compact: true },
    { id: 'diag', name: '错配诊断（标准版）', blocks: ['verdicts', 'mismatch', 'actions', 'method'] },
    { id: 'case', name: '案例馆报告（对照诊断）', blocks: ['casebio', 'casechart', 'caseact', 'method'] },
    { id: 'rec', name: '恢复专题', blocks: ['recovery', 'trend', 'method'] },
    { id: 'prov', name: '省域专题', blocks: ['prov', 'method'], compact: true },
    { id: 'method', name: '口径说明', blocks: ['method'] }
  ];
  var BLOCKS = [
    { id: 'verdicts', name: '摘要', def: false, tag: '' },
    { id: 'mismatch', name: '供需错配识别结果', def: false, tag: '' },
    { id: 'actions', name: '分类干预建议', def: false, tag: '' },
    { id: 'recovery', name: '疫后恢复形态分析', def: false, tag: '' },
    { id: 'trend', name: '2019—2025 年到访趋势', def: false, tag: '' },
    { id: 'casebio', name: '案例馆画像（指标对照）', def: false, tag: '需范围=案例馆' },
    { id: 'casechart', name: '案例馆到访走势（2019—2025）', def: false, tag: '需范围=案例馆' },
    { id: 'caseact', name: '案例馆诊断与建议', def: false, tag: '需范围=案例馆' },
    { id: 'prov', name: '省域供需背景', def: false, tag: '' },
    { id: 'counter', name: '进一步讨论的问题', def: false, tag: '默认关' },
    { id: 'method', name: '数据口径与结论边界', def: false, tag: '' },
    { id: 'appendix', name: '附录：样本馆明细', def: false, tag: '默认关' }
  ];

  var cfg = { preset: 'brief', blocks: [], scope: { kind: 'all', value: null }, q: '' };

  /* ---------- 工具 ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function $id(x) { return document.getElementById(x); }
  function lg(v) { return Math.log(Math.max(v, 1e-6)) / Math.LN10; }
  function sum(arr, k) { return arr.reduce(function (s, x) { return s + (k ? (x[k] || 0) : (x || 0)); }, 0); }
  function pct(v) { return v === null || v === undefined || isNaN(v) ? '—' : (v * 100).toFixed(1) + '%'; }
  function now() {
    var d = new Date();
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  /* ---------- 范围与聚合 ---------- */
  function enrich(p) {
    var m = A.byMuseum[p.museum] || {};
    return Object.assign({}, p, {
      r23: (m.recovery_2023_vs_2019 != null && !isNaN(m.recovery_2023_vs_2019)) ? m.recovery_2023_vs_2019 : null,
      visits2024: (m.visits_2024 != null && !isNaN(m.visits_2024)) ? m.visits_2024 : null
    });
  }
  function fullRows(F) {
    return ['supply', 'matched', 'low', 'activate'].reduce(function (a, k) {
      return a.concat((F.quadrants[k].list || []).map(enrich));
    }, []);
  }
  function caseNames() {
    if (cfg.scope.kind !== 'case' || !cfg.scope.value) return [];
    return String(cfg.scope.value).split('|').map(function (x) { return x.trim(); }).filter(Boolean);
  }
  function caseRows(ctx) {
    if (cfg.scope.kind !== 'case') return [];
    var order = caseNames();
    if (!order.length) return [];
    return ctx.agg.rows.filter(function (r) { return order.indexOf(r.museum) >= 0; })
      .sort(function (a, b) { return order.indexOf(a.museum) - order.indexOf(b.museum); });
  }
  function caseEmpty(what) {
    return blk(what, what === 'casebio' ? '案例馆画像' : (what === 'casechart' ? '案例馆到访走势' : '案例馆诊断与建议'), false,
      '<div class="r-empty">本块只在「分析范围 = 案例馆」时生成：在左侧范围里选案例馆，或在 04 错配诊断勾选 2—4 家后经「导出 ▾ → 分析简报」进入。</div>');
  }
  function scopeLabel(c) {
    var s = c.scope, q = (c.q || '').trim();
    var base;
    if (s.kind === 'all') base = '全流域 42 家样本馆';
    else if (s.kind === 'prov') base = A.short(s.value) + '样本馆';
    else if (s.kind === 'quad') base = A.QUADS[s.value].name + '象限';
    else if (s.kind === 'grade') base = s.value + '馆';
    else if (s.kind === 'case') base = '案例馆 ' + String(s.value || '').split('|').filter(Boolean).length + ' 家：' + String(s.value || '').split('|').filter(Boolean).join('、');
    else base = (s.value === '是' ? '免费开放' : '收费') + '馆';
    return base + (q ? ' · 关键词「' + q + '」' : '');
  }
  function applyScope(rows, c) {
    var s = c.scope, r = rows;
    if (s.kind === 'prov') r = r.filter(function (x) { return x.provinceFull === s.value; });
    else if (s.kind === 'quad') r = r.filter(function (x) { return x.quadrantKey === s.value; });
    else if (s.kind === 'grade') r = r.filter(function (x) { return x.grade === s.value; });
    else if (s.kind === 'free') r = r.filter(function (x) { return s.value === '是' ? x.free === '是' : x.free !== '是'; });
    else if (s.kind === 'case') {
      var set = {};
      String(s.value || '').split('|').forEach(function (n) { set[n.trim()] = 1; });
      r = r.filter(function (x) { return !!set[x.museum]; });
    }
    var q = (c.q || '').trim().toLowerCase();
    if (q) r = r.filter(function (x) { return (x.museum + x.city + x.provinceFull).toLowerCase().indexOf(q) >= 0; });
    return r;
  }
  function aggregate(rows) {
    var n = rows.length;
    var v25 = sum(rows.map(function (r) { return r.visits || 0; }));
    var v19 = sum(rows.map(function (r) { return r.visits2019 || 0; }));
    var rec = rows.map(function (r) { return r.recovery; }).filter(function (v) { return v != null && !isNaN(v); });
    var grade = {}; A.GRADES.forEach(function (g) { grade[g] = 0; });
    rows.forEach(function (r) { if (r.grade && grade[r.grade] !== undefined) grade[r.grade]++; });
    var freeYes = rows.filter(function (r) { return r.free === '是'; }).length;
    var byQuad = { supply: 0, matched: 0, low: 0, activate: 0 };
    var shape = { on: 0, late: 0, back: 0, low: 0 };
    rows.forEach(function (r) {
      byQuad[r.quadrantKey]++;
      if (r.r23 != null && r.recovery != null) {
        var a = r.r23 >= 1, b = r.recovery >= 1;
        if (a && b) shape.on++; else if (!a && b) shape.late++; else if (a && !b) shape.back++; else shape.low++;
      }
    });
    return {
      n: n, v25: v25, v19: v19, change: v25 - v19, changePct: v19 ? v25 / v19 - 1 : null,
      avg: n ? v25 / n : null,
      recAbove: rec.filter(function (v) { return v >= 1; }).length,
      recBelow: rec.filter(function (v) { return v < 1; }).length,
      recMedian: rec.length ? A.median(rec) : null,
      grade: grade, freeYes: freeYes, freeNo: n - freeYes, byQuad: byQuad, shape: shape,
      rows: rows
    };
  }
  function scopeFacts(agg, F, c) {
    var byKey = { supply: [], matched: [], low: [], activate: [] };
    agg.rows.forEach(function (r) { byKey[r.quadrantKey].push(r); });
    return {
      scope: { label: scopeLabel(c), n: agg.n, full: (c.scope.kind === 'all' && !c.q) },
      medians: F.medians,
      quadrants: {
        supply: { count: agg.byQuad.supply, list: byKey.supply },
        matched: { count: agg.byQuad.matched, list: byKey.matched },
        low: { count: agg.byQuad.low, list: byKey.low },
        activate: { count: agg.byQuad.activate, list: byKey.activate }
      },
      mismatch: { total: agg.byQuad.supply + agg.byQuad.activate, supply: agg.byQuad.supply, activate: agg.byQuad.activate },
      recovery: { n: agg.n, above: agg.recAbove, below: agg.recBelow, median: agg.recMedian },
      totals: { visits: agg.v25, visits2019: agg.v19, changePct: agg.changePct }
    };
  }

  /* ---------- SVG 图表（打印友好，浅色） ---------- */
  function svg(w, h, inner) { return '<svg viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">' + inner + '</svg>'; }
  function logTicks(lo, hi) {
    var t = [], v = Math.pow(10, Math.floor(lo));
    while (v <= Math.pow(10, Math.ceil(hi)) + 1e-9) { if (v >= Math.pow(10, lo) * 0.5) t.push(v); v *= 10; }
    return t;
  }
  function axisLabel(v) { return v >= 10000 ? (v / 10000) + '万' : (v >= 1000 ? (v / 1000) + 'k' : v); }

  /* 四象限散点：双对数，中位虚线，四类着色；scope 外的点淡化 */
  function qScatter(allRows, scopeSet, F) {
    var W = 560, H = 360, L = 54, R = 16, T = 18, B = 42;
    var pw = W - L - R, ph = H - T - B;
    var pts = allRows.filter(function (r) { return r.collections > 0 && r.visits > 0; });
    if (pts.length < 3) return '';
    var lx = pts.map(function (r) { return lg(r.collections); }), ly = pts.map(function (r) { return lg(r.visits); });
    var x0 = Math.min.apply(null, lx), x1 = Math.max.apply(null, lx);
    var y0 = Math.min.apply(null, ly), y1 = Math.max.apply(null, ly);
    var px = function (v) { return L + (lg(v) - x0) / (x1 - x0) * pw; };
    var py = function (v) { return T + ph - (lg(v) - y0) / (y1 - y0) * ph; };
    var out = '';
    logTicks(x0, x1).forEach(function (v) {
      var x = px(v); out += '<line x1="' + x.toFixed(1) + '" y1="' + T + '" x2="' + x.toFixed(1) + '" y2="' + (T + ph) + '" stroke="#EADFC6"/>' +
        '<text x="' + x.toFixed(1) + '" y="' + (T + ph + 15) + '" text-anchor="middle" font-size="10" fill="#8A785E">' + axisLabel(v) + '</text>';
    });
    logTicks(y0, y1).forEach(function (v) {
      var y = py(v); out += '<line x1="' + L + '" y1="' + y.toFixed(1) + '" x2="' + (L + pw) + '" y2="' + y.toFixed(1) + '" stroke="#EADFC6"/>' +
        '<text x="' + (L - 6) + '" y="' + (y + 3).toFixed(1) + '" text-anchor="end" font-size="10" fill="#8A785E">' + axisLabel(v) + '</text>';
    });
    /* 中位线 */
    ['collections', 'visits'].forEach(function (k) {
      var v = F.medians[k];
      if (k === 'collections') { var x = px(v); out += '<line x1="' + x + '" y1="' + T + '" x2="' + x + '" y2="' + (T + ph) + '" stroke="#B04A3A" stroke-width="1.4" stroke-dasharray="5 4"/>'; }
      else { var y = py(v); out += '<line x1="' + L + '" y1="' + y + '" x2="' + (L + pw) + '" y2="' + y + '" stroke="#B04A3A" stroke-width="1.4" stroke-dasharray="5 4"/>'; }
    });
    pts.forEach(function (r) {
      var inS = scopeSet.has(r.museum);
      var c = QUAD_COLOR[r.quadrantKey];
      out += '<circle cx="' + px(r.collections).toFixed(1) + '" cy="' + py(r.visits).toFixed(1) + '" r="' + (inS ? 4.4 : 2.6) +
        '" fill="' + c + '" fill-opacity="' + (inS ? 0.92 : 0.22) + '" stroke="#fff" stroke-width=".8"/>';
    });
    out += '<text x="' + (L + pw / 2) + '" y="' + (H - 6) + '" text-anchor="middle" font-size="10.5" fill="#6E6049">藏品数（件，对数）</text>';
    out += '<text x="14" y="' + (T + ph / 2) + '" text-anchor="middle" font-size="10.5" fill="#6E6049" transform="rotate(-90 14 ' + (T + ph / 2) + ')">2025 年到访（万人次，对数）</text>';
    return svg(W, H, out);
  }

  /* 恢复形态散点：x=2023/2019, y=2025/2019，对数；1.0 虚线 */
  function recScatter(rows) {
    var W = 560, H = 340, L = 54, R = 16, T = 18, B = 40;
    var pw = W - L - R, ph = H - T - B;
    var pts = rows.filter(function (r) { return r.r23 > 0 && r.recovery > 0; });
    if (pts.length < 3) return '';
    var xs = pts.map(function (r) { return lg(r.r23); }), ys = pts.map(function (r) { return lg(r.recovery); });
    var x0 = Math.min(-0.9, Math.min.apply(null, xs)), x1 = Math.max(1.1, Math.max.apply(null, xs));
    var y0 = Math.min(-0.9, Math.min.apply(null, ys)), y1 = Math.max(1.1, Math.max.apply(null, ys));
    var px = function (v) { return L + (lg(v) - x0) / (x1 - x0) * pw; };
    var py = function (v) { return T + ph - (lg(v) - y0) / (y1 - y0) * ph; };
    var out = '';
    var ticks = [0.1, 0.2, 0.5, 1, 2, 5, 10];
    ticks.forEach(function (v) {
      if (lg(v) < x0 - 0.05 || lg(v) > x1 + 0.05) return;
      var x = px(v); out += '<line x1="' + x + '" y1="' + T + '" x2="' + x + '" y2="' + (T + ph) + '" stroke="#EADFC6"/>' +
        '<text x="' + x + '" y="' + (T + ph + 15) + '" text-anchor="middle" font-size="10" fill="#8A785E">' + v + '</text>';
    });
    ticks.forEach(function (v) {
      if (lg(v) < y0 - 0.05 || lg(v) > y1 + 0.05) return;
      var y = py(v); out += '<line x1="' + L + '" y1="' + y + '" x2="' + (L + pw) + '" y2="' + y + '" stroke="#EADFC6"/>' +
        '<text x="' + (L - 6) + '" y="' + (y + 3) + '" text-anchor="end" font-size="10" fill="#8A785E">' + v + '</text>';
    });
    /* 1.0 十字 */
    out += '<line x1="' + px(1) + '" y1="' + T + '" x2="' + px(1) + '" y2="' + (T + ph) + '" stroke="#B04A3A" stroke-width="1.3" stroke-dasharray="5 4"/>';
    out += '<line x1="' + L + '" y1="' + py(1) + '" x2="' + (L + pw) + '" y2="' + py(1) + '" stroke="#B04A3A" stroke-width="1.3" stroke-dasharray="5 4"/>';
    function clsOf(r) { var a = r.r23 >= 1, b = r.recovery >= 1; return a && b ? 'on' : (!a && b ? 'late' : (a && !b ? 'back' : 'low')); }
    pts.forEach(function (r) {
      var c = REC_COLOR[clsOf(r)];
      out += '<circle cx="' + px(r.r23).toFixed(1) + '" cy="' + py(r.recovery).toFixed(1) + '" r="4.2" fill="' + c + '" fill-opacity=".9" stroke="#fff" stroke-width=".8"/>';
    });
    out += '<text x="' + (L + pw / 2) + '" y="' + (H - 6) + '" text-anchor="middle" font-size="10.5" fill="#6E6049">恢复率 2023/2019（对数）</text>';
    out += '<text x="14" y="' + (T + ph / 2) + '" text-anchor="middle" font-size="10.5" fill="#6E6049" transform="rotate(-90 14 ' + (T + ph / 2) + ')">恢复率 2025/2019（对数）</text>';
    return svg(W, H, out);
  }

  /* 折线：多年到访，对数；图例统一放在图下方（色点 + 馆名），不压在折线上 */
  function lineChart(series) {
    var W = 560, H = 300, L = 46, R = 16, T = 16, B = 36;
    var pw = W - L - R, ph = H - T - B;
    var years = [2019, 2020, 2021, 2022, 2023, 2024, 2025];
    var allV = series.reduce(function (a, s) { return a.concat(s.values.filter(function (v) { return v > 0; })); }, []);
    if (!allV.length) return '';
    var y0 = lg(Math.min.apply(null, allV)), y1 = lg(Math.max.apply(null, allV));
    var px = function (y) { return L + (years.indexOf(y)) / (years.length - 1) * pw; };
    var py = function (v) { return T + ph - (lg(v) - y0) / (y1 - y0) * ph; };
    var out = '';
    logTicks(y0, y1).forEach(function (v) {
      var y = py(v); out += '<line x1="' + L + '" y1="' + y.toFixed(1) + '" x2="' + (L + pw) + '" y2="' + y.toFixed(1) + '" stroke="#EADFC6"/>' +
        '<text x="' + (L - 6) + '" y="' + (y + 3).toFixed(1) + '" text-anchor="end" font-size="10" fill="#8A785E">' + axisLabel(v) + '</text>';
    });
    years.forEach(function (y) {
      out += '<text x="' + px(y).toFixed(1) + '" y="' + (T + ph + 15) + '" text-anchor="middle" font-size="10" fill="#8A785E">' + y + '</text>';
    });
    var palette = ['#B04A3A', '#4E6F6A', '#C8A45C', '#6B4F3A', '#8A6E3C', '#7B8FA3'];
    series.forEach(function (s, i) {
      var col = palette[i % palette.length];
      var d = '';
      years.forEach(function (y, j) {
        var v = s.values[y - 2019];
        if (!(v > 0)) return;
        var x = px(y), yy = py(v);
        d += (d ? 'L' : 'M') + x.toFixed(1) + ' ' + yy.toFixed(1);
      });
      out += '<path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>';
      years.forEach(function (y) {
        var v = s.values[y - 2019]; if (!(v > 0)) return;
        out += '<circle cx="' + px(y).toFixed(1) + '" cy="' + py(v).toFixed(1) + '" r="2.6" fill="' + col + '" stroke="#fff" stroke-width=".6"/>';
      });
    });
    out += '<text x="' + (L + pw / 2) + '" y="' + (H - 5) + '" text-anchor="middle" font-size="10.5" fill="#6E6049">年份</text>';
    out += '<text x="13" y="' + (T + ph / 2) + '" text-anchor="middle" font-size="10.5" fill="#6E6049" transform="rotate(-90 13 ' + (T + ph / 2) + ')">到访（万人次，对数）</text>';
    /* 图例：色点 + 馆名，每行最多 3 项，自动换行并居中于各列 */
    var perRow = Math.min(series.length, 3);
    var rows = Math.ceil(series.length / perRow);
    var slotW = pw / perRow;
    series.forEach(function (s, i) {
      var col = palette[i % palette.length];
      var row = Math.floor(i / perRow), colIdx = i % perRow;
      var tw = 0;
      for (var k = 0; k < s.name.length; k++) tw += s.name.charCodeAt(k) > 255 ? 10 : 5.6;
      var x0 = L + colIdx * slotW + Math.max(4, (slotW - (tw + 13)) / 2);
      var cy = H + 15 + row * 17;
      out += '<circle cx="' + (x0 + 3.5).toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="3.4" fill="' + col + '"/>' +
        '<text x="' + (x0 + 12).toFixed(1) + '" y="' + (cy + 3.4).toFixed(1) + '" font-size="10" fill="#3A3024">' + esc(s.name) + '</text>';
    });
    return svg(W, H + rows * 17 + 6, out);
  }

  /* ---------- 内容块 ---------- */
  function blk(id, title, gold, inner) {
    return '<div class="r-blk" data-b="' + id + '"><h2' + (gold ? ' class="gold"' : '') + '>' + esc(title) + '</h2>' + inner + '</div>';
  }
  function kpiRow(items) {
    return '<div class="r-kpis">' + items.map(function (x) {
      return '<div class="r-kpi"><b>' + x[0] + '</b><span>' + x[1] + '</span></div>';
    }).join('') + '</div>';
  }
  function quadTag(k) { return '<span class="r-quad q-' + k + '">' + A.QUADS[k].short + '</span>'; }
  function listTable(rows, kind, cols) {
    if (!rows.length) return '<p class="r-tag">当前范围内无该类馆。</p>';
    var head = cols.map(function (c) { return '<th' + (c.num ? ' class="num"' : '') + '>' + c.h + '</th>'; }).join('');
    var body = rows.map(function (r) {
      return '<tr>' + cols.map(function (c) {
        return '<td' + (c.num ? ' class="num"' : '') + '>' + c.f(r) + '</td>';
      }).join('') + '</tr>';
    }).join('');
    return '<table class="r-tbl"><tr>' + head + '</tr>' + body + '</table>';
  }

  /* ---- 结论摘要 ---- */
  function buildVerdicts(ctx) {
    var agg = ctx.agg, sf = ctx.sf, F = ctx.F, c = ctx.cfg;
    var lines = A.narrateFacts(sf, { boundary: false });
    var kpis = kpiRow([
      [agg.n + '', '样本馆（家）'],
      [A.fmt1(agg.v25), '2025 年到访（万人次）'],
      [agg.recAbove + ' / ' + agg.recBelow, '恢复 / 未恢复（家）'],
      [agg.byQuad.supply + ' + ' + agg.byQuad.activate, '错配：补供给 + 盘活（家）']
    ]);
    var finds = lines.map(function (t) { return '<div class="r-find">' + t + '</div>'; }).join('');
    var bound = '<div class="r-bound">口径：' + A.FACT_YEAR + ' 年截面、分界取 42 家全量中位数（藏品 ' +
      A.factNum(F.medians.collections, '件') + '、到访 ' + A.factNum(F.medians.visits, '万人次') + '）；' + A.DECL + '。</div>';
    return blk('verdicts', '摘要', true, kpis + finds + bound);
  }

  /* ---- 错配名单 ---- */
  function buildMismatch(ctx) {
    var agg = ctx.agg, F = ctx.F, c = ctx.cfg;
    if (!agg.n) return blk('mismatch', '供需错配识别结果', false, '<div class="r-empty">当前范围无样本馆。</div>');
    var scopeSet = new Set(agg.rows.map(function (r) { return r.museum; }));
    var chart = (ctx.fullRows.length >= 3 && c.preset !== 'brief') ? '<div class="r-chart">' + qScatter(ctx.fullRows, scopeSet, F) +
      '<div class="r-cap">图 1 · 供需四象限（横轴藏品、纵轴到访，双对数；红虚线为 42 家中位）</div></div>' : '';
    var supply = agg.rows.filter(function (r) { return r.quadrantKey === 'supply'; }).sort(function (a, b) { return b.visits - a.visits; });
    var activate = agg.rows.filter(function (r) { return r.quadrantKey === 'activate'; }).sort(function (a, b) { return b.collections - a.collections; });
    var cols = [
      { h: '馆名', f: function (r) { return r.museum; } },
      { h: '省', f: function (r) { return r.province; } },
      { h: '藏品(件)', num: true, f: function (r) { return A.fmtInt(r.collections); } },
      { h: '到访(万人次)', num: true, f: function (r) { return A.fmt1(r.visits); } },
      { h: '恢复率', num: true, f: function (r) { return pct(r.recovery); } },
      { h: '方向', f: function (r) { return quadTag(r.quadrantKey); } }
    ];
    var out = chart +
      '<p class="r-tcap">表 1　补供给类博物馆 ' + agg.byQuad.supply + ' 家（藏品低于中位、到访高于中位；按 2025 年到访量降序）</p>' +
      listTable(supply, 'supply', cols) +
      '<p class="r-tcap">表 2　盘活存量类博物馆 ' + agg.byQuad.activate + ' 家（藏品高于中位、到访低于中位；按藏品数降序）</p>' +
      listTable(activate, 'activate', cols) +
      '<p class="r-tag">注：匹配良好 ' + agg.byQuad.matched + ' 家、双低 ' + agg.byQuad.low + ' 家；分界取 42 家中位（藏品 ' +
      A.factNum(F.medians.collections, '件') + '、到访 ' + A.factNum(F.medians.visits, '万人次') + '），不随分析范围变化。</p>';
    return blk('mismatch', '供需错配识别结果', false, out);
  }

  /* ---- 建议动作 ---- */
  function buildActions(ctx) {
    var agg = ctx.agg;
    function box(k) {
      var act = A.ACTIONS[k], rows = agg.rows.filter(function (r) { return r.quadrantKey === k; });
      var names = rows.length ? '针对名单前 ' + Math.min(3, rows.length) + ' 家：' + rows.slice(0, 3).map(function (r) { return r.museum; }).join('、') + '。' : '';
      return '<div class="r-actions"><h3>' + act.title + ' · ' + act.tag + '</h3><ol>' +
        act.actions.map(function (a) { return '<li>' + a + '</li>'; }).join('') + '</ol>' +
        '<p class="r-tag">' + names + '</p>' +
        '<div class="r-watch">跟踪：' + act.watch.join('；') + '。</div>' +
        '<div class="r-watch" style="color:#8A6E3C">' + act.boundary + '</div></div>';
    }
    return blk('actions', '分类干预建议', false, box('supply') + box('activate'));
  }

  /* ---- 恢复形态 ---- */
  function buildRecovery(ctx) {
    var agg = ctx.agg, c = ctx.cfg;
    if (!agg.n) return blk('recovery', '疫后恢复形态分析', false, '<div class="r-empty">当前范围无样本馆。</div>');
    var chart = '<div class="r-chart">' + recScatter(agg.rows) +
      '<div class="r-cap">图 1　疫后恢复形态（横轴 2023/2019、纵轴 2025/2019，双对数；红虚线为 1.0，即回到 2019 年水平）</div></div>';
    var order = ['on', 'late', 'back', 'low'];
    var summary = order.map(function (k) { return REC_NAME[k] + ' ' + agg.shape[k] + ' 家'; }).join(' · ');
    var out = chart +
      '<p class="lead">' + agg.n + ' 家样本中：' + agg.recAbove + ' 家 2025 年恢复到 2019 年以上、' + agg.recBelow + ' 家仍未恢复；恢复率中位 ' + pct(agg.recMedian) + '。</p>' +
      '<p class="r-tag">恢复形态四类：' + summary + '。</p>';
    /* 四类名单 */
    order.forEach(function (k) {
      var list = agg.rows.filter(function (r) {
        if (r.r23 == null || r.recovery == null) return false;
        var a = r.r23 >= 1, b = r.recovery >= 1;
        return k === 'on' ? (a && b) : k === 'late' ? (!a && b) : k === 'back' ? (a && !b) : (!a && !b);
      });
      if (!list.length) return;
      out += '<p class="r-tag"><b style="color:' + REC_COLOR[k] + '">' + REC_NAME[k] + '（' + list.length + '）</b>：' +
        list.map(function (r) { return r.museum; }).join('、') + '。</p>';
    });
    return blk('recovery', '疫后恢复形态分析', false, out);
  }

  /* ---- 七年趋势 ---- */
  function buildTrend(ctx) {
    var agg = ctx.agg;
    if (!agg.n) return blk('trend', '2019—2025 年到访趋势', false, '<div class="r-empty">当前范围无样本馆。</div>');
    var top = agg.rows.slice().sort(function (a, b) { return b.visits - a.visits; }).slice(0, 6);
    var series = top.map(function (r) {
      return { name: r.museum, values: A.YEARS.map(function (y) { var row = A.yr(r.museum, y); return row && row.visits > 0 ? row.visits : null; }) };
    });
    var chart = '<div class="r-chart">' + lineChart(series) +
      '<div class="r-cap">图 1　2019—2025 年到访走势（2025 年到访量前 ' + top.length + ' 家，对数刻度；2020—2022 年为疫情期）</div></div>';
    return blk('trend', '2019—2025 年到访趋势', false, chart);
  }

  /* ---- 案例馆画像（案例馆为列，另列 42 家中位作参照） ---- */
  function buildCaseBio(ctx) {
    var rows = caseRows(ctx);
    if (!rows.length) return caseEmpty('casebio');
    var F = ctx.F, fy = A.FACT_YEAR;
    var fullRec = (F.full && F.full.recovery) ? F.full.recovery.median : null;
    var cols = rows.map(function (r) {
      var y = A.yr(r.museum, fy) || {};
      return Object.assign({}, r, { relics: y.relics, exhibits: y.exhibits });
    });
    var med = {
      '藏品（件）': A.fmtInt(F.medians.collections),
      '2025 年到访（万人次）': A.fmt1(F.medians.visits),
      '恢复率 2025/2019': pct(fullRec)
    };
    function chg(r) {
      if (!(r.visits2019 > 0)) return '—';
      var v = (r.visits / r.visits2019 - 1) * 100;
      return (v >= 0 ? '+' : '') + v.toFixed(1) + '%';
    }
    var M = [
      ['省份', function (r) { return esc(r.province); }, 0],
      ['城市', function (r) { return esc(A.cityOf(r) || '—'); }, 0],
      ['质量等级', function (r) { return esc(r.grade || '—'); }, 0],
      ['免费开放', function (r) { return esc(r.free || '—'); }, 0],
      ['藏品（件）', function (r) { return A.fmtInt(r.collections); }, 1],
      ['珍贵文物（件）', function (r) { return r.relics == null ? '—' : A.fmtInt(r.relics); }, 1],
      ['陈列展览（个）', function (r) { return r.exhibits == null ? '—' : A.fmtInt(r.exhibits); }, 1],
      ['2025 年到访（万人次）', function (r) { return A.fmt1(r.visits); }, 1],
      ['2019 年到访（万人次）', function (r) { return r.visits2019 == null ? '—' : A.fmt1(r.visits2019); }, 1],
      ['较 2019 年变化', chg, 1],
      ['恢复率 2023/2019', function (r) { return pct(r.r23); }, 1],
      ['恢复率 2025/2019', function (r) { return pct(r.recovery); }, 1],
      ['四象限归属', function (r) { return quadTag(r.quadrantKey); }, 0]
    ];
    var head = '<tr><th>指标</th>' + cols.map(function (r) { return '<th>' + esc(r.museum) + '</th>'; }).join('') + '<th class="num">42 家中位</th></tr>';
    var body = M.map(function (m) {
      var mid = med[m[0]] !== undefined ? med[m[0]] : '—';
      return '<tr><td>' + m[0] + '</td>' + cols.map(function (r) { return '<td' + (m[2] ? ' class="num"' : '') + '>' + m[1](r) + '</td>'; }).join('') +
        '<td class="num">' + mid + '</td></tr>';
    }).join('');
    var share = (F.full && F.full.totals && F.full.totals.visits) ? ctx.agg.v25 / F.full.totals.visits : null;
    var qs = cols.map(function (r) {
      var qq = A.QUADS[r.quadrantKey];
      return '<b>' + esc(r.museum) + '</b>（' + qq.name + (qq.short && qq.short !== qq.name ? '，' + qq.short : '') + '）';
    }).join('、');
    var lead = '<p class="lead">本报告以 ' + cols.length + ' 家博物馆为案例：' + cols.map(function (r) { return esc(r.museum); }).join('、') + '。所选馆 ' +
      fy + ' 年到访合计 ' + A.fmt1(ctx.agg.v25) + ' 万人次' + (share != null ? '，占 42 家样本的 ' + (share * 100).toFixed(1) + '%' : '') +
      '；按 42 家中位线（藏品 ' + A.factNum(F.medians.collections, '件') + '、到访 ' + A.factNum(F.medians.visits, '万人次') + '）划分，' + qs + '。</p>';
    var note = '<p class="r-tag">注：藏品、珍贵文物、陈列展览取 ' + fy + ' 年当年值；恢复率 = 当年到访 ÷ 2019 年到访；较 2019 年变化 = 2025 年到访 ÷ 2019 年到访 − 1；四象限按 42 家中位线划分，不随分析范围变化。</p>';
    return blk('casebio', '案例馆画像', true, lead +
      '<p class="r-tcap">表 1　案例馆核心指标对照（' + fy + ' 年截面；末列为 42 家样本中位，仅列可对照指标）</p>' +
      '<table class="r-tbl r-tbl-case">' + head + body + '</table>' + note);
  }

  /* ---- 案例馆七年到访走势 ---- */
  function buildCaseChart(ctx) {
    var rows = caseRows(ctx);
    if (!rows.length) return caseEmpty('casechart');
    var series = rows.map(function (r) {
      return { name: r.museum, values: A.YEARS.map(function (y) { var row = A.yr(r.museum, y); return row && row.visits > 0 ? row.visits : null; }) };
    });
    var chart = '<div class="r-chart">' + lineChart(series) +
      '<div class="r-cap">图 1　案例馆 2019—2025 年到访走势（万人次，对数刻度；2020—2022 年为疫情期）</div></div>';
    var t = rows.map(function (r) {
      return '<b>' + esc(r.museum) + '</b>：2023/2019 ' + pct(r.r23) + '、2025/2019 ' + pct(r.recovery);
    }).join('；');
    return blk('casechart', '案例馆到访走势（2019—2025）', false, chart +
      '<p class="r-tag">恢复率（当年到访 ÷ 2019 年到访，1.0 为回到疫前水平）：' + t + '。</p>');
  }

  /* ---- 案例馆诊断与建议（按所在象限给方向） ---- */
  function buildCaseAct(ctx) {
    var rows = caseRows(ctx);
    if (!rows.length) return caseEmpty('caseact');
    var F = ctx.F, fy = A.FACT_YEAR;
    var out = '';
    rows.forEach(function (r) {
      var q = A.QUADS[r.quadrantKey];
      var cmpC = r.collections > F.medians.collections ? '高于' : '低于';
      var cmpV = r.visits > F.medians.visits ? '高于' : '低于';
      out += '<p class="lead"><b>' + esc(r.museum) + '</b>（' + esc(r.province) + (A.cityOf(r) ? ' · ' + esc(A.cityOf(r)) : '') +
        '，' + esc(r.grade || '未定级') + '，' + (r.free === '是' ? '免费开放' : '收费') + '）：' + fy + ' 年藏品 ' + A.fmtInt(r.collections) +
        ' 件（' + cmpC + ' 42 家中位 ' + A.factNum(F.medians.collections, '件') + '）、到访 ' + A.fmt1(r.visits) + ' 万人次（' + cmpV +
        ' 中位 ' + A.factNum(F.medians.visits, '万人次') + '）、恢复率 ' + pct(r.recovery) + '，落在「' + q.name + '」' + (q.short && q.short !== q.name ? '（' + q.short + '）' : '') + '象限。</p>';
    });
    var keys = [];
    rows.forEach(function (r) { if (keys.indexOf(r.quadrantKey) < 0) keys.push(r.quadrantKey); });
    keys.forEach(function (k) {
      var act = A.ACTIONS[k];
      if (!act) return;
      var who = rows.filter(function (r) { return r.quadrantKey === k; }).map(function (r) { return r.museum; });
      out += '<div class="r-actions"><h3>' + esc(act.title) + ' · ' + esc(act.tag) + '（' + who.join('、') + '）</h3><ol>' +
        act.actions.map(function (a) { return '<li>' + a + '</li>'; }).join('') + '</ol>' +
        '<div class="r-watch">跟踪：' + act.watch.join('；') + '。</div>' +
        '<div class="r-watch" style="color:#8A6E3C">' + act.boundary + '</div></div>';
    });
    return blk('caseact', '案例馆诊断与建议', false, out);
  }

  /* ---- 省域背景 ---- */
  function buildProv(ctx) {
    var agg = ctx.agg, F = ctx.F, c = ctx.cfg;
    var byP = {};
    agg.rows.forEach(function (r) { (byP[r.provinceFull] = byP[r.provinceFull] || []).push(r); });
    var rows = Object.keys(byP).map(function (pf) {
      var list = byP[pf];
      return {
        province: A.short(pf), n: list.length,
        visits: sum(list.map(function (r) { return r.visits || 0; })),
        supply: list.filter(function (r) { return r.quadrantKey === 'supply'; }).length,
        activate: list.filter(function (r) { return r.quadrantKey === 'activate'; }).length
      };
    }).sort(function (a, b) { return b.n - a.n || b.visits - a.visits; });
    var tbl = listTable(rows, 'prov', [
      { h: '省', f: function (r) { return r.province; } },
      { h: '样本馆数', num: true, f: function (r) { return r.n; } },
      { h: '馆均到访(万)', num: true, f: function (r) { return r.n ? A.fmt1(r.visits / r.n) : '—'; } },
      { h: '补供给', num: true, f: function (r) { return r.supply; } },
      { h: '盘活', num: true, f: function (r) { return r.activate; } }
    ]);
    /* 省级面板 2022 */
    var panel = A.provYearly.filter(function (r) { return r.year === 2022; });
    var panelRows = panel.map(function (r) {
      return { p: r.province, mus: r['博物馆数量'], scene: r['A级以上旅游景区数'], rev: r['旅游总收入'] };
    }).sort(function (a, b) { return (b.rev || 0) - (a.rev || 0); });
    var ptbl = '<table class="r-tbl"><tr><th>省</th><th class="num">博物馆数量(家)</th><th class="num">A级以上景区(个)</th><th class="num">旅游总收入(亿元)</th></tr>' +
      panelRows.map(function (r) { return '<tr><td>' + esc(r.p) + '</td><td class="num">' + A.fmtInt(r.mus) + '</td><td class="num">' + A.fmtInt(r.scene) + '</td><td class="num">' + A.fmt1(r.rev) + '</td></tr>'; }).join('') + '</table>';
    var out = '<p class="r-tcap">表 1　样本馆省域分布（馆均到访 = 省内样本馆 2025 年到访合计 ÷ 样本馆数）</p>' + tbl +
      '<p class="r-tag">注：样本为 8 省各 5 家、山西 2 家，省域汇总只作示范性诊断，不外推全省；山西 n=2 时馆均值波动大。</p>' +
      '<p class="r-tcap" style="margin-top:10px">表 2　省级背景指标（2013—2022 年面板，取 2022 年值）</p>' + ptbl +
      '<p class="r-tag">注：省级面板（旅游总收入 / 博物馆数量 / A 级景区）与 42 家馆级样本不同源，互为参照、不作对齐。</p>';
    return blk('prov', '省域供需背景', true, out);
  }

  /* ---- 值得追问（反常规，默认关闭；按全样本 42 家计算，不随范围变化） ---- */
  function buildCounter(ctx) {
    var all = ctx.fullRows, n = all.length;
    var fr = all.filter(function (r) { return r.free === '是'; });
    var ch = all.filter(function (r) { return r.free !== '是'; });
    function avg(list) { return list.length ? sum(list.map(function (r) { return r.visits || 0; })) / list.length : 0; }
    function g1(list) { return list.filter(function (r) { return r.grade === '一级'; }).length; }
    function share(a, b) { return b ? Math.round(a / b * 100) + '%' : '—'; }
    var corr = A.spearman(all.map(function (r) { return r.collections; }), all.map(function (r) { return r.visits; }));
    var byVisits = all.slice().sort(function (a, b) { return b.visits - a.visits; });
    var rankOf = {}; byVisits.forEach(function (r, i) { rankOf[r.museum] = i + 1; });
    var maxCol = all.slice().sort(function (a, b) { return b.collections - a.collections; })[0];
    var topV = byVisits[0];
    var lowTop3 = byVisits.slice(0, 3).slice().sort(function (a, b) { return a.collections - b.collections; })[0];
    var inc = all.map(function (r) { return { name: r.museum, d: (r.visits || 0) - (r.visits2019 || 0) }; })
      .sort(function (a, b) { return b.d - a.d; });
    var tot19 = sum(all.map(function (r) { return r.visits2019 || 0; }));
    var tot25 = sum(all.map(function (r) { return r.visits || 0; }));
    var totInc = tot25 - tot19;
    var top5 = inc.slice(0, 5);
    var top5Share = totInc > 0 ? sum(top5.map(function (x) { return x.d; })) / totInc : null;
    var top10Share = tot25 ? sum(byVisits.slice(0, 10).map(function (r) { return r.visits || 0; })) / tot25 : null;
    var below = all.filter(function (r) { return r.visits2019 && r.visits < r.visits2019; }).length;
    var growth = tot19 ? tot25 / tot19 - 1 : null;

    function item(title, fact, why, bound) {
      return '<div class="r-find" style="border-left-color:#B04A3A"><b>' + title + '</b>' +
        '<p style="margin:3px 0">' + fact + '</p>' +
        '<p class="r-tag">可能的解释：' + why + '</p>' +
        '<p class="r-tag" style="color:#8A6E3C">还不能断定：' + bound + '</p></div>';
    }
    var out = '<p class="lead">以下现象与直觉不同，均按全样本 ' + n + ' 家计算、不随分析范围变化；它们提示的是有待检验的问题，而非确定结论。</p>';
    out += item('收费馆客流反而更高',
      ch.length + ' 家收费馆 2025 年均 ' + A.fmt1(avg(ch)) + ' 万人次，' + fr.length + ' 家免费馆年均 ' + A.fmt1(avg(fr)) +
      ' 万人次（约 ' + (avg(fr) ? (avg(ch) / avg(fr)).toFixed(1) : '—') + ' 倍）；但 ' + ch.length + ' 家收费馆里 ' + g1(ch) +
      ' 家是一级馆（' + share(g1(ch), ch.length) + '），免费馆为 ' + share(g1(fr), fr.length) + '。',
      '收费馆多为高等级、高知名度的超级 IP，客流高未必因为收费，而是「馆本身稀有」。',
      '收费馆只有 ' + ch.length + ' 家（其中一级馆占 ' + share(g1(ch), ch.length) + '），不能据此推「收费带来客流」或「门票是主要闸门」。');
    if (corr != null) {
      out += item('藏品多 ≠ 客流高',
        '藏品数与到访量的 Spearman 秩相关 ρ = ' + corr.toFixed(2) + '；藏品最多的' + maxCol.museum + '（' + A.fmtInt(maxCol.collections) +
        ' 件）到访只排第 ' + rankOf[maxCol.museum] + '，而藏品仅 ' + A.fmtInt(topV.collections) + ' 件的' + topV.museum + '到访第 1（' +
        A.fmt1(topV.visits) + ' 万人次），藏品 ' + A.fmtInt(lowTop3.collections) + ' 件的' + lowTop3.museum + '也排第 ' +
        rankOf[lowTop3.museum] + '（' + A.fmt1(lowTop3.visits) + ' 万人次）。',
        '藏品是「沉睡的家底」，客流更多来自知名度、区位与运营，藏品规模只解释一部分。',
        '秩相关不是因果，且只用 ' + n + ' 家 ' + A.FACT_YEAR + ' 年横截面，不能排除第三方因素。');
    }
    if (growth != null && top5Share != null && top10Share != null) {
      out += item('总量 ' + (growth >= 0 ? '+' : '') + (growth * 100).toFixed(1) + '% 是少数馆拉起来的',
        A.FACT_YEAR + ' 年较 2019 年总量 ' + (growth >= 0 ? '+' : '') + (growth * 100).toFixed(1) + '%，增量的 ' + Math.round(top5Share * 100) +
        '% 来自 ' + top5.length + ' 家（' + top5.map(function (x) { return x.name; }).join('、') + '），前 10 家占 ' + A.FACT_YEAR +
        ' 年总量 ' + (top10Share * 100).toFixed(1) + '%；同时 ' + below + ' 家仍低于 2019 年。',
        '平均数会掩盖分布：增长高度集中在大馆，多数馆的恢复远没到「普涨」。',
        '这是描述性观察，不涉及馆际投入归因，也不代表应把资源进一步集中。');
    }
    return blk('counter', '进一步讨论的问题', true, out);
  }

  /* ---- 口径与边界 ---- */
  function buildMethod(ctx) {
    var F = ctx.F, c = ctx.cfg;
    var scope = scopeLabel(c);
    var rows = ctx.agg.rows;
    var out =
      '<p class="lead">样本：42 家 × 2019—2025 年 = 294 行，无缺失（原 45 家剔除 2 家长期缺失、1 家馆级口径存疑）。</p>' +
      '<p>四象限分界：供给轴（藏品数）与需求轴（到访量）均取 <b>42 家中位数</b>——藏品 ' + A.factNum(F.medians.collections, '件') +
      '、到访 ' + A.factNum(F.medians.visits, '万人次') + '，不随筛选/范围变化。</p>' +
      '<p>藏品数取 <b>' + A.FACT_YEAR + ' 年当年值</b>（museum_yearly.csv），不用馆级汇总；恢复率 = 当年到访 ÷ 2019 年到访，1.0 即回到疫前。</p>' +
      '<p>数据来源：' + A.SOURCE + '；2025 年部分公开值未二次核实，异常值已保留并标注（见平台「数据来源与口径」）。</p>' +
      '<p>数值核验：随附 verify.py 对平台展示数字逐项复算，<b>33 / 33 项全部一致</b>。</p>' +
      '<div class="r-bound"><b>结论边界（平台与报告共用同一套 5 条）</b><ol class="r-bounds">' +
      (A.BOUNDARIES || []).map(function (t) { return '<li>' + t + '</li>'; }).join('') + '</ol></div>';
    return blk('method', '数据口径与结论边界', true, out);
  }

  /* ---- 附录明细 ---- */
  function buildAppendix(ctx) {
    var agg = ctx.agg;
    if (!agg.n) return blk('appendix', '附录　样本馆明细', false, '<div class="r-empty">当前范围无样本馆。</div>');
    var cols = [
      { h: '馆名', f: function (r) { return r.museum; } },
      { h: '省', f: function (r) { return r.province; } },
      { h: '城市', f: function (r) { return r.city || ''; } },
      { h: '等级', f: function (r) { return r.grade; } },
      { h: '免费', f: function (r) { return r.free; } },
      { h: '藏品(件)', num: true, f: function (r) { return A.fmtInt(r.collections); } },
      { h: '到访(万)', num: true, f: function (r) { return A.fmt1(r.visits); } },
      { h: '恢复率', num: true, f: function (r) { return pct(r.recovery); } },
      { h: '象限', f: function (r) { return quadTag(r.quadrantKey); } }
    ];
    return blk('appendix', '附录　样本馆明细（' + agg.n + ' 家）', false, '<p class="r-tcap">附表　样本馆名单与 2025 年核心指标（按所在象限排列）</p>' + listTable(agg.rows, 'appendix', cols));
  }

  var BUILDERS = {
    verdicts: buildVerdicts, mismatch: buildMismatch, actions: buildActions,
    recovery: buildRecovery, trend: buildTrend, prov: buildProv,
    casebio: buildCaseBio, casechart: buildCaseChart, caseact: buildCaseAct,
    counter: buildCounter, method: buildMethod, appendix: buildAppendix
  };

  /* ---------- 组装与 A4 分页 ---------- */
  function buildContext() {
    var F = A.buildFacts({ province: '全部', q: '' });
    var all = fullRows(F);
    var rows = applyScope(all, cfg);
    var agg = aggregate(rows);
    var sf = scopeFacts(agg, F, cfg);
    return { F: F, fullRows: all, rows: rows, agg: agg, sf: sf, cfg: cfg };
  }
  function headTitle(ctx, type) {
    var agg = ctx.agg;
    if (!agg.n) return '当前范围（' + scopeLabel(cfg) + '）无样本馆';
    if (type === 'rec') return '恢复专题：' + agg.recAbove + ' 家恢复到 2019 年以上、' + agg.recBelow + ' 家仍未恢复（恢复率中位 ' + pct(agg.recMedian) + '）';
    if (type === 'prov') return '省域背景：' + scopeLabel(cfg) + '对比';
    if (type === 'method') return '数据口径与边界说明';
    if (cfg.scope.kind === 'case') {
      var nm = caseRows(ctx).map(function (r) { return r.museum; });
      if (nm.length) return '案例馆对照诊断：' + nm.join(' × ');
    } else if (type === 'case') {
      return '案例馆报告：请先在左侧「分析范围」选择案例馆';
    }
    if (cfg.scope.kind === 'all' && !cfg.q) {
      var fm = ctx.F.full.mismatch;
      return '42 家样本馆中 ' + fm.total + ' 家供需错配：补供给 ' + fm.supply + ' 家 · 盘活存量 ' + fm.activate + ' 家';
    }
    return scopeLabel(cfg) + '（' + agg.n + ' 家）：' + agg.byQuad.supply + ' 家补供给、' + agg.byQuad.activate + ' 家盘活存量';
  }
  function appendSuffix(el, s) { el.appendChild(document.createTextNode(s)); }

  /* 把已经渲染好的章节块按 A4 逐页排好：文字块整块不拆，表格按行拆并重复表头，跨页标题带「（续）」。
     采用「先放进去、量真实高度、超了就挪」的做法，屏幕与打印同宽（210mm）同内边距，所见即所得。 */
  function paginate(headHtml, blocks, meta, compact) {
    var host = $id('rp-pages'); host.innerHTML = '';
    var probe = document.createElement('div'); probe.className = 'r-page';
    probe.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden';
    host.appendChild(probe);
    var pcs = getComputedStyle(probe);
    var pageH = probe.getBoundingClientRect().height;
    var allowed = pageH - parseFloat(pcs.paddingTop) - parseFloat(pcs.paddingBottom);
    var runHtml = '<div class="r-run"><span>' + esc(meta.runLeft) + '</span><span>' + esc(meta.runRight) + '</span></div>';
    var pages = [], cur = null;
    function open(first) {
      var pg = document.createElement('div'); pg.className = 'r-page' + (compact ? ' r-compact' : '');
      var bd = document.createElement('div'); bd.className = 'r-body';
      bd.innerHTML = first ? headHtml : runHtml;
      pg.appendChild(bd); host.appendChild(pg);
      cur = { pg: pg, body: bd }; pages.push(cur);
    }
    function over() { return cur.body.scrollHeight > allowed + 1; }
    function newPage() { open(false); }
    function mkBlk(bid) {
      var w = document.createElement('div'); w.className = 'r-blk'; if (bid) w.dataset.b = bid;
      cur.body.appendChild(w); return w;
    }
    open(true);

    blocks.forEach(function (src) {
      var h2src = src.querySelector('h2'), bid = src.dataset.b || '';
      /* 先整块试放：放得下就整块留；放不下且本页已有内容就换页再试；只有超过一整页的块才拆表分页 */
      var whole = src.cloneNode(true);
      cur.body.appendChild(whole);
      if (!over()) return;
      cur.body.removeChild(whole);
      if (cur.body.querySelector('.r-blk')) newPage();
      cur.body.appendChild(whole);
      if (!over()) return;
      cur.body.removeChild(whole);
      var wrap = mkBlk(bid), h2 = null;
      if (h2src) { h2 = h2src.cloneNode(true); wrap.appendChild(h2); }
      function contWrap() {
        newPage(); wrap = mkBlk(bid); h2 = null;
        if (h2src) { var c = h2src.cloneNode(true); appendSuffix(c, '（续）'); wrap.appendChild(c); }
      }
      Array.prototype.slice.call(src.children).forEach(function (ch) {
        if (ch === h2src) return;
        if (ch.tagName === 'TABLE') {
          var rows = Array.prototype.slice.call(ch.rows), headRow = rows[0], bodyRows = rows.slice(1), idx = 0;
          var tbl = null, tbody = null;
          function newChunk() {
            tbl = document.createElement('table'); tbl.className = ch.className;
            var th = document.createElement('thead'); th.appendChild(headRow.cloneNode(true)); tbl.appendChild(th);
            tbody = document.createElement('tbody'); tbl.appendChild(tbody);
            wrap.appendChild(tbl);
          }
          newChunk();
          while (idx < bodyRows.length) {
            var tr = bodyRows[idx].cloneNode(true);
            tbody.appendChild(tr);
            if (!over()) { idx++; continue; }
            tbody.removeChild(tr);
            if (!tbody.rows.length) {
              /* 当前页连表头都放不下：把分块撤掉；若本块在该页只有标题，标题一起带到下一页 */
              wrap.removeChild(tbl);
              var carry = null;
              if (h2 && wrap.children.length === 1 && wrap.firstChild === h2) { carry = h2; wrap.removeChild(h2); h2 = null; }
              if (!wrap.children.length && wrap.parentNode) wrap.parentNode.removeChild(wrap);
              newPage(); wrap = mkBlk(bid);
              if (carry) { wrap.appendChild(carry); h2 = carry; }
              else if (h2src) { var c1 = h2src.cloneNode(true); appendSuffix(c1, '（续）'); wrap.appendChild(c1); }
              newChunk();
              continue;
            }
            /* 本页这张表放满了：翻页续排（重复表头 + 标题续） */
            contWrap(); newChunk();
          }
        } else {
          var node = ch.cloneNode(true);
          wrap.appendChild(node);
          if (!over()) return;
          wrap.removeChild(node);
          var carryH2 = null;
          if (h2 && wrap.children.length === 1 && wrap.firstChild === h2) { carryH2 = h2; wrap.removeChild(h2); h2 = null; }
          if (!wrap.children.length && wrap.parentNode) wrap.parentNode.removeChild(wrap);
          newPage(); wrap = mkBlk(bid);
          if (carryH2) { wrap.appendChild(carryH2); h2 = carryH2; }
          else if (h2src) { var c2 = h2src.cloneNode(true); appendSuffix(c2, '（续）'); wrap.appendChild(c2); }
          wrap.appendChild(node);
        }
      });
      if (wrap && !wrap.children.length && wrap.parentNode) wrap.parentNode.removeChild(wrap);
    });

    if (probe.parentNode) probe.parentNode.removeChild(probe);
    /* 去掉可能出现的空白页 */
    pages = pages.filter(function (p) { return p.body.querySelector('.r-head,.r-run') && (p.body.children.length > 1 || p === pages[0]); });
    host.innerHTML = '';
    pages.forEach(function (p, i) {
      var f = document.createElement('div'); f.className = 'r-foot';
      f.innerHTML = '<span>' + esc(meta.footLeft) + '</span><span>第 ' + (i + 1) + ' / ' + pages.length + ' 页</span>';
      p.pg.appendChild(f); host.appendChild(p.pg);
    });
    return pages.length;
  }

  function render() {
    var ctx = buildContext();
    var preset = PRESETS.filter(function (p) { return p.id === cfg.preset; })[0] || PRESETS[0];
    var stamp = now();
    var head = '<div class="r-head">' +
      '<div class="r-brand">黄河流域博物馆供需错配诊断分析平台 · 分析简报</div>' +
      '<h1>' + esc(headTitle(ctx, cfg.preset)) + '</h1>' +
      '<div class="r-meta"><span><b>范围</b> ' + esc(scopeLabel(cfg)) + '</span>' +
      '<span><b>口径</b> ' + A.FACT_YEAR + ' 年截面 · 42 家中位分界</span>' +
      '<span><b>类型</b> ' + esc(preset.name) + '</span>' +
      '<span><b>生成</b> ' + stamp + '</span></div></div>';
    var tmp = document.createElement('div');
    cfg.blocks.forEach(function (id) { var fn = BUILDERS[id]; if (fn) tmp.insertAdjacentHTML('beforeend', fn(ctx)); });
    /* 章节按学术报告体例自动编号（一、二、三……）：只按实际勾选顺序编，附录不编号 */
    var CN = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];
    var no = 0;
    Array.prototype.forEach.call(tmp.children, function (el) {
      if (el.dataset.b === 'appendix') return;
      var h = el.querySelector('h2');
      if (h && no < CN.length) h.textContent = CN[no++] + '、' + h.textContent;
    });
    var blocks = Array.prototype.slice.call(tmp.children);
    paginate(head, blocks, {
      runLeft: '黄河流域博物馆供需错配诊断分析平台 · 分析简报',
      runRight: scopeLabel(cfg) + ' · ' + preset.name,
      footLeft: '黄河流域博物馆供需错配诊断分析平台 ' + A.VERSION + ' · ' + stamp + ' 生成'
    }, !!preset.compact);
    writeUrl();
  }

  /* ---------- 地址栏同步：同一组选择可由链接复原 ---------- */
  function writeUrl() {
    try {
      var p = new URLSearchParams();
      if (cfg.preset !== 'brief') p.set('type', cfg.preset);
      if (cfg.scope.kind !== 'all') p.set('scope', cfg.scope.kind + ':' + cfg.scope.value);
      if (cfg.q) p.set('q', cfg.q);
      var preset = PRESETS.filter(function (x) { return x.id === cfg.preset; })[0] || PRESETS[0];
      if (cfg.blocks.join(',') !== preset.blocks.join(',')) p.set('blocks', cfg.blocks.join(','));
      var qs = p.toString();
      history.replaceState(null, '', location.pathname + (qs ? '?' + qs : ''));
    } catch (e) { /* file:// 或旧浏览器不支持时忽略，不影响生成 */ }
  }
  function readUrl() {
    var p;
    try { p = new URLSearchParams(location.search); } catch (e) { return null; }
    var t = p.get('type');
    var out = { preset: PRESETS.some(function (x) { return x.id === t; }) ? t : null, scope: { kind: 'all', value: null }, q: '', blocks: null };
    var sc = p.get('scope');
    if (sc) {
      var s = parseScope(sc);
      if (s.kind === 'prov' && A.provinces.some(function (x) { return A.full(x.province) === s.value || x.province === s.value; })) {
        out.scope = { kind: 'prov', value: A.full(s.value) };
      } else if (s.kind === 'quad' && A.QUADS[s.value]) out.scope = s;
      else if (s.kind === 'grade' && A.GRADES.indexOf(s.value) >= 0) out.scope = s;
      else if (s.kind === 'free' && (s.value === '是' || s.value === '否')) out.scope = s;
      else if (s.kind === 'case') {
        /* 案例馆：馆名以 | 分隔，1—4 家，须都在样本内 */
        var seen = {}, nm = [];
        String(s.value || '').split('|').forEach(function (n) {
          n = n.trim();
          if (n && !seen[n] && A.byMuseum[n]) { seen[n] = 1; nm.push(n); }
        });
        if (nm.length >= 1 && nm.length <= 4) out.scope = { kind: 'case', value: nm.join('|') };
      }
    }
    if (!out.preset) out.preset = (out.scope.kind === 'case') ? 'case' : 'brief';
    out.q = (p.get('q') || '').trim();
    var bl = p.get('blocks');
    if (bl) {
      var list = bl.split(',').filter(function (id) { return !!BUILDERS[id]; });
      if (list.length) out.blocks = list;
    }
    return out;
  }

  /* ---------- 摘要文字（复制） ---------- */
  function summaryText() {
    var ctx = buildContext();
    var lines = A.narrateFacts(ctx.sf, { boundary: false });
    lines.push('口径：' + A.FACT_YEAR + ' 年截面、分界取 42 家全量中位数；' + A.DECL + '。');
    lines.push('生成时间：' + now() + '；范围：' + scopeLabel(cfg) + '。');
    return lines.join('\n');
  }
  function copyText(t, ok) {
    function done() { A.toast ? A.toast(ok) : alert(ok); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(t).then(done, function () { fallback(); });
    } else fallback();
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = t; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { alert('复制失败，请手动选择复制'); }
      document.body.removeChild(ta);
    }
  }

  /* ---------- 导出单文件 HTML（静态快照，内联样式与结果） ---------- */
  var EXPORT_CSS = '@page{size:A4;margin:0}' +
    '*{box-sizing:border-box}' +
    'body{font-family:"Times New Roman","Songti SC","SimSun","STSong","Noto Serif CJK SC",serif;color:#221B14;font-size:12px;line-height:1.72;background:#EFE7D6;margin:0;padding:16px 0}' +
    '.r-page{width:210mm;height:297mm;padding:16mm 15mm;background:#fff;margin:0 auto 16px;position:relative;overflow:hidden;box-shadow:0 6px 22px -14px rgba(60,44,28,.5);font-family:inherit;color:#221B14}' +
    '.r-head{text-align:center;border-bottom:1px solid #B7A98C;padding-bottom:10px;margin-bottom:11px}' +
    '.r-brand{font-family:"Segoe UI","Microsoft YaHei",sans-serif;font-size:9px;letter-spacing:.2em;color:#8A785E;font-weight:600}' +
    '.r-head h1{font-size:20px;margin:6px 0 5px;line-height:1.38;color:#1F1811;font-weight:700;letter-spacing:.02em}' +
    '.r-meta{font-size:10.5px;color:#5E5241;display:flex;flex-wrap:wrap;justify-content:center;gap:3px 16px}.r-meta b{color:#8A785E;font-weight:400}' +
    '.r-run{display:flex;justify-content:space-between;font-size:9.5px;color:#8A785E;border-bottom:1px solid #D9CDB5;padding-bottom:4px;margin-bottom:9px}' +
    '.r-blk{margin:0 0 12px}' +
    '.r-blk h2{font-size:13.5px;font-weight:700;margin:0 0 5px;color:#1F1811;padding:0 0 3px;border:0;border-bottom:1px solid #D9CDB5}' +
    '.r-blk p{margin:4px 0;font-size:12px;color:#221B14;text-indent:2em;text-align:justify}' +
    '.r-blk p.r-tag,.r-blk p.r-tcap{text-indent:0}' +
    '.r-tag{font-size:10px;color:#5E5241;line-height:1.6;margin:3px 0;text-indent:0;text-align:justify}' +
    '.r-tcap{font-size:10.5px;color:#1F1811;text-align:center;margin:5px 0 1px;font-weight:600;text-indent:0}' +
    '.r-cap{font-size:10px;color:#3A3024;text-align:center;margin:2px 0 5px;text-indent:0}' +
    '.r-find{margin:4px 0;font-size:12px;line-height:1.72;color:#221B14;text-indent:2em;text-align:justify}' +
    '.r-find b{color:#1F1811}.r-find p{font-size:inherit;font-family:inherit;text-indent:0;margin:2px 0}' +
    '.r-bound{font-size:9.5px;line-height:1.6;color:#5E5241;margin:6px 0 0;padding:4px 0 0;border-top:1px dotted #C9BCA2;text-indent:0}' +
    '.r-bounds,.src-bounds{margin:2px 0 0 18px;padding:0} .r-bounds li,.src-bounds li{margin:1px 0}' +
    'table.r-tbl{width:100%;border-collapse:collapse;font-size:10.5px;margin:3px 0 6px;border-top:1.3px solid #2A2118;border-bottom:1.3px solid #2A2118}' +
    'table.r-tbl th,table.r-tbl td{border:0;padding:3px 6px;text-align:center;background:none}' +
    'table.r-tbl th{border-bottom:.8px solid #2A2118;color:#1F1811;font-weight:700;white-space:nowrap}' +
    'table.r-tbl td.num,table.r-tbl th.num{text-align:center}' +
    'table.r-tbl-case{table-layout:fixed}' +
    'table.r-tbl-case th,table.r-tbl-case td,table.r-tbl-case td.num,table.r-tbl-case th.num{text-align:center}' +
    'table.r-tbl-case th:first-child,table.r-tbl-case td:first-child{width:30%;text-align:center;white-space:nowrap}' +
    'table.r-tbl-case th{white-space:normal;vertical-align:bottom;line-height:1.35}' +
    '.r-quad{display:inline;padding:0;border-radius:0;font-size:inherit;font-weight:700;background:none!important;white-space:nowrap}' +
    '.q-supply{color:#9C3B2C}.q-matched{color:#4A3826}.q-low{color:#6E6049}.q-activate{color:#96591F}' +
    '.r-kpis{display:flex;flex-wrap:wrap;gap:0;margin:7px 0 8px;border-top:1px solid #3A2E22;border-bottom:1px solid #3A2E22}' +
    '.r-kpi{flex:1 1 100px;border:0;border-left:1px solid #D9CDB5;padding:5px 8px;background:none}' +
    '.r-kpi:first-child{border-left:0;padding-left:2px}' +
    '.r-kpi b{display:block;font-size:17px;color:#1F1811;line-height:1.2}.r-kpi span{font-size:9.5px;color:#5E5241}' +
    '.r-chart{text-align:center;margin:6px 0}.r-chart svg{max-width:100%;height:auto}.r-chart svg text{font-family:"Times New Roman","Songti SC","SimSun",serif}' +
    '.r-empty{text-align:center;color:#5E5241}' +
    '.r-actions{border:0;padding:0;margin:3px 0 7px;background:none}' +
    '.r-actions h3{font-size:12px;color:#1F1811;margin:5px 0 2px;font-weight:700}' +
    '.r-actions ol{margin:2px 0 2px 20px;padding:0;font-size:11.5px;line-height:1.68}' +
    '.r-actions .r-watch{font-size:10px;color:#5E5241;margin-top:2px}' +
    '.r-foot{position:absolute;left:15mm;right:15mm;bottom:8mm;display:flex;justify-content:space-between;font-size:8.5px;color:#8A785E;border-top:1px solid #D9CDB5;padding-top:4px}' +
    '@page{size:A4;margin:0}' +
    '@media print{body{background:#fff;padding:0}.r-page{margin:0;box-shadow:none;page-break-after:always}.r-page:last-child{page-break-after:auto}}';
  function exportHtml() {
    try { exportHtmlInner(); } catch (e) { A.toast('导出失败：' + (e && e.message ? e.message : '浏览器阻止了下载') + '，可改用「打印 / 存 PDF」'); }
  }
  function exportHtmlInner() {
    var ctx = buildContext();
    var preset = PRESETS.filter(function (p) { return p.id === cfg.preset; })[0] || PRESETS[0];
    var title = headTitle(ctx, cfg.preset);
    var html = '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>' + esc(title) + '</title>' +
      '<style>' + EXPORT_CSS + '</style></head><body>' + $id('rp-pages').innerHTML + '</body></html>';
    var name = '分析简报_' + preset.name.replace(/[（(].*?[）)]/g, '') + '_' + scopeLabel(cfg).replace(/[\\/:*?"<>|\s·「」]/g, '') + '_' + now().replace(/[- :]/g, '') + '.html';
    var blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); document.body.removeChild(a); }, 100);
  }

  /* ---------- 控件 ---------- */
  function buildScopeOptions() {
    var sel = $id('r-scope');
    var html = '<optgroup label="全部"><option value="all">全部 42 家样本馆</option></optgroup>';
    html += '<optgroup label="省份">' + A.provinces.map(function (p) { var full = A.full(p.province); return '<option value="prov:' + full + '">' + A.short(full) + '</option>'; }).join('') + '</optgroup>';
    html += '<optgroup label="象限">' + ['supply', 'matched', 'low', 'activate'].map(function (k) {
      return '<option value="quad:' + k + '">' + A.QUADS[k].name + '（' + A.QUADS[k].short + '）</option>';
    }).join('') + '</optgroup>';
    html += '<optgroup label="等级">' + A.GRADES.map(function (g) { return '<option value="grade:' + g + '">' + g + '</option>'; }).join('') + '</optgroup>';
    html += '<optgroup label="免费开放"><option value="free:是">免费开放</option><option value="free:否">收费</option></optgroup>';
    /* 案例馆：链接带入的已选案例，与 04 页「多馆对比」勾选（1—4 家）各列一项 */
    var opts = [];
    function addCase(names, tag) {
      var nm = [], seen = {};
      (names || []).forEach(function (n) { if (n && !seen[n] && A.byMuseum[n]) { seen[n] = 1; nm.push(n); } });
      if (!nm.length) return;
      nm = nm.slice(0, 4);
      var key = nm.join('|');
      if (opts.some(function (o) { return o.key === key; })) return;
      opts.push({ key: key, label: '案例馆：' + nm.join('、') + (tag ? '（多馆对比已选）' : '') });
    }
    if (cfg.scope.kind === 'case') addCase(caseNames(), false);
    var cmp = (A.state && Array.isArray(A.state.compare)) ? A.state.compare : [];
    if (cmp.length) addCase(cmp, true);
    if (opts.length) html += '<optgroup label="案例馆">' + opts.map(function (o) {
      return '<option value="case:' + esc(o.key) + '">' + esc(o.label) + '</option>';
    }).join('') + '</optgroup>';
    sel.innerHTML = html;
    sel.value = 'all';
  }
  function parseScope(v) {
    var i = v.indexOf(':');
    if (i < 0) return { kind: 'all', value: null };
    return { kind: v.slice(0, i), value: v.slice(i + 1) };
  }
  function buildPresets() {
    var el = $id('rp-presets');
    el.innerHTML = PRESETS.map(function (p) {
      return '<button type="button" data-p="' + p.id + '">' + esc(p.name) + '</button>';
    }).join('');
  }
  function buildBlockChecks() {
    var el = $id('rp-blocks');
    el.innerHTML = BLOCKS.map(function (b) {
      return '<label><input type="checkbox" data-b="' + b.id + '"' + (cfg.blocks.indexOf(b.id) >= 0 ? ' checked' : '') + '> ' +
        esc(b.name) + (b.tag ? '<span class="off-tag">' + b.tag + '</span>' : '') + '</label>';
    }).join('');
  }
  function syncPresetUI() {
    document.querySelectorAll('#rp-presets button').forEach(function (b) { b.classList.toggle('on', b.dataset.p === cfg.preset); });
  }
  function applyPreset(id) {
    var p = PRESETS.filter(function (x) { return x.id === id; })[0] || PRESETS[0];
    cfg.preset = p.id;
    cfg.blocks = p.blocks.slice();
    syncPresetUI();
    buildBlockChecks();
    render();
  }
  function readBlocks() {
    cfg.blocks = [];
    document.querySelectorAll('#rp-blocks input[data-b]').forEach(function (i) { if (i.checked) cfg.blocks.push(i.dataset.b); });
  }
  function init() {
    buildPresets();
    var u = readUrl();
    var preset = PRESETS.filter(function (p) { return p.id === u.preset; })[0] || PRESETS[0];
    cfg.preset = preset.id;
    cfg.blocks = u.blocks ? u.blocks.slice() : preset.blocks.slice();
    cfg.scope = u.scope; cfg.q = u.q || '';
    buildScopeOptions();   /* 放在 cfg 之后：把链接带入的案例馆也列进范围下拉 */
    var sel = $id('r-scope');
    var sv = cfg.scope.kind === 'all' ? 'all' : cfg.scope.kind + ':' + cfg.scope.value;
    sel.value = sv;
    if (sel.value !== sv) { sel.value = 'all'; cfg.scope = { kind: 'all', value: null }; }
    $id('r-q').value = cfg.q;
    syncPresetUI(); buildBlockChecks();
    render();
    $id('rp-presets').addEventListener('click', function (e) {
      var b = e.target.closest('button[data-p]'); if (b) applyPreset(b.dataset.p);
    });
    $id('rp-blocks').addEventListener('change', function () { readBlocks(); render(); });
    $id('r-scope').addEventListener('change', function () { cfg.scope = parseScope(this.value); render(); });
    var qTimer = null;
    $id('r-q').addEventListener('input', function () { clearTimeout(qTimer); qTimer = setTimeout(function () { cfg.q = $id('r-q').value; render(); }, 220); });
    $id('btn-print').addEventListener('click', function () { window.print(); });
    $id('btn-html').addEventListener('click', exportHtml);
    $id('btn-copy').addEventListener('click', function () { copyText(summaryText(), '摘要已复制'); });
  }

  /* ---------- 启动 ---------- */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { A.loadAll().then(init); });
  } else {
    A.loadAll().then(init);
  }
})();
