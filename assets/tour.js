/* assets/tour.js — 平台导览 3.3（实景引导 · 带着用户在真实页面上操作）
   3.3（2026-12-23）：进入 01 不再直接起导览，先在中屏弹一张欢迎弹窗（简要介绍平台 + 「开始导览 / 我先自己看看」）；
   每次进入 / 刷新 01、?tour=1、侧栏「平台导览」都先弹这张欢迎卡（不再受「已看过」标记影响），点「开始导览」才进入引导。
   引入范围：index.html（01 总览）与 gap.html（04 错配诊断），两页共用同一份脚本与 sessionStorage 状态。
   3.2（2026-12-23）：① 步骤文案精简为要点句式；② 第 1 步后新增「3D 省级地图」一步（共 14 步）；
   ③ 金框去掉位置过渡、逐帧跟随滚动，并裁到引导条之外（不再从引导条下穿过）；
   ④ 高亮跟随改为平滑滚动衔接；⑤ 「勾 2—4 家」步骤勾满后不自动跳步，由用户点「下一步」继续。
   设计原则（用户要求：要带着操作、保留退出键、不要太沉浸）：
   - 不弹全屏浮层、不加暗色遮罩、不锁页面滚动、不抢焦点：只画一圈金框标出当前要看/要点的真实元素，
     引导条（可收起）的位置随每一步的关注点变换：抽屉/对比面板在右侧 → 停在左侧空白列垂直居中；
     关注点在侧栏或主区左侧 → 停在右侧垂直居中；关注点横贯主区或居顶 → 停在内容区底部居中；
     太窄的屏才回到底部铺满。页面始终可以自由操作；
   - 需要动手的步骤（打开馆详情 → 看馆舍 3D → 关抽屉 → 点侧栏进 04 → 勾 2 家 → 点多馆对比 → 关面板）
     会检测真实操作，完成后自动进入下一步；不想自己点时按钮改成「替我…」，代为完成同样继续；
   - 退出键始终在：引导条右上「退出导览 ×」、收起后小条上的「退出 ×」、以及 Esc（弹窗打开时 Esc 先关弹窗，再按一次退出导览）；
   - 首访在 01 自动启动一次（localStorage: hb_tour_v32；3.2 换了新键，看过旧版的人会再看一次新版），退出或看完后不再自动弹；侧栏「平台导览」或 index.html?tour=1 随时重看。
   - 跨页：点侧栏 04 时把进度写入 sessionStorage，gap.html 加载后从对应步骤续上。
   文案里的数字全部用 App.buildFacts() 现算，不写死。 */
(function () {
  'use strict';
  if (window.Tour) return;
  var A = function () { return window.App || null; };
  var SEEN_KEY = 'hb_tour_v32';
  var STATE_KEY = 'hb_tour_v32_state';
  var PAGE_URL = { index: 'index.html', collection: 'collection.html', demand: 'demand.html', gap: 'gap.html', province: 'province.html' };

  var root = null, card = null, ring = null, badge = null, cue = null, okBox = null, okTxt = null, pill = null;
  var active = false, armed = false, stepDone = false, bootTimer = null, advTimer = null, tickTimer = null, rafId = 0;
  var cur = 0, curEl = null, lastRingKey = '', resizeTimer = null, lastDockModal = null, lastModalW = -1, lastElSize = '';
  var welMask = null;   /* 首访欢迎弹窗（见下方“首访欢迎弹窗”段） */
  var inited = false;

  var Tour = {};

  /* ============================================================
     基础工具
     ============================================================ */
  function reduce() {
    try { return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; }
  }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function curPage() {
    var p = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
    if (p.indexOf('collection') >= 0) return 'collection';
    if (p.indexOf('demand') >= 0) return 'demand';
    if (p.indexOf('gap') >= 0) return 'gap';
    if (p.indexOf('province') >= 0) return 'province';
    if (p.indexOf('index') >= 0 || !p || p.indexOf('.html') < 0) return 'index';
    return 'other';
  }
  function pageOf(href) {
    var h = String(href || '').split('#')[0].split('?')[0];
    if (!h) return curPage();
    var m = h.match(/([a-z0-9_]+)\.html$/i);
    if (!m) return null;
    var n = m[1].toLowerCase();
    return PAGE_URL[n] ? n : null;
  }
  function hasModal() { return !!document.querySelector('#modal-root .modal'); }
  function hasSteps(pg) { for (var i = 0; i < STEPS.length; i++) if (STEPS[i].pg === pg) return true; return false; }
  function firstOnPage(pg, from) {
    from = Math.max(0, from || 0);
    for (var i = from; i < STEPS.length; i++) if (STEPS[i].pg === pg) return i;
    return -1;
  }
  function nextIndexOnPage(pg, from) { return firstOnPage(pg, from); }
  function toast(msg) { try { if (window.App && App.toast) App.toast(msg); } catch (e) { } }
  function markSeen() { try { localStorage.setItem(SEEN_KEY, '1'); } catch (e) { } }
  function hasSeen() { try { return localStorage.getItem(SEEN_KEY) === '1'; } catch (e) { return true; } }
  function saveState() { try { sessionStorage.setItem(STATE_KEY, JSON.stringify({ on: true, step: cur })); } catch (e) { } }
  function loadState() { try { return JSON.parse(sessionStorage.getItem(STATE_KEY) || 'null'); } catch (e) { return null; } }
  function clearState() { try { sessionStorage.removeItem(STATE_KEY); } catch (e) { } }
  function cleanTourParam() {
    if (!/[?&]tour=1\b/.test(location.search)) return;
    try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) { }
  }
  function factsNow() { try { return (window.App && App.buildFacts) ? App.buildFacts() : null; } catch (e) { return null; } }
  function factsFull() { try { return (window.App && App.buildFacts) ? App.buildFacts({ province: '全部', q: '' }) : null; } catch (e) { return null; } }
  function fmtInt(v) { try { return (window.App && App.fmtInt) ? App.fmtInt(v) : String(v); } catch (e) { return String(v); } }
  function fmt1(v) { try { return (window.App && App.fmt1) ? App.fmt1(v) : String(v); } catch (e) { return String(v); } }
  function topMuseum() {
    try {
      var ms = (window.App && App.filtered) ? App.filtered() : (window.App ? App.museums : []);
      ms = (ms || []).slice().sort(function (a, b) {
        var va = (App.cur ? App.cur(a) : (a.visits_2025 || {})).visits || 0;
        var vb = (App.cur ? App.cur(b) : (b.visits_2025 || {})).visits || 0;
        return vb - va;
      });
      if (ms.length) return ms[0].museum;
      if (window.App && App.museums && App.museums.length) return App.museums[0].museum;
      return null;
    } catch (e) { return null; }
  }
  function compareCount() {
    try { return (window.App && App.state && App.state.compare) ? App.state.compare.length : 0; } catch (e) { return 0; }
  }
  function openDetailTop() {
    var n = topMuseum();
    try { if (n && window.App && App.detail) App.detail(n); } catch (e) { }
  }
  function closeDetailNow() {
    try { if (window.App && App.closeDetail) App.closeDetail(); } catch (e) { }
  }
  function openCompare() {
    try {
      if (hasModal()) return;
      if (compareCount() >= 2 && window.Compare && Compare.open) Compare.open();
    } catch (e) { }
  }
  function pickTwo() {
    try {
      var need = Math.max(0, 2 - compareCount());
      if (!need) return;
      var names = [], list = document.querySelectorAll('#list-supply input[data-cmp], #list-activate input[data-cmp]');
      for (var i = 0; i < list.length && names.length < need; i++) {
        if (!list[i].checked) names.push(list[i].getAttribute('data-cmp'));
      }
      names.forEach(function (n) { try { App.toggleCompare(n); } catch (e) { } });
    } catch (e) { }
  }

  /* ============================================================
     步骤（索引写成命名常量，检测逻辑里会引用）
     ============================================================ */
  function dIntro() {
    var f = factsNow(), ff = factsFull();
    var tail = '本导览在真实页面上逐步带你操作，可随时退出。';
    if (f && f.scope && f.scope.full) {
      return f.scope.n + ' 家样本馆中 ' + f.mismatch.total + ' 家供需错配：补供给 ' + f.mismatch.supply + ' 家、盘活存量 ' + f.mismatch.activate + ' 家。' + tail;
    }
    var fullTxt = ff ? ('42 家全量为 ' + ff.full.mismatch.total + ' 家错配（补供给 ' + ff.full.mismatch.supply + ' 家、盘活 ' + ff.full.mismatch.activate + ' 家）') : '当前结论按筛选现算';
    return '当前结论按筛选条件现算；' + fullTxt + '。' + tail;
  }
  function dQuad() {
    var f = factsNow();
    if (!f) return '横轴为藏品（供给），纵轴为 2025 年到访（需求）；红色虚线为 42 家中位数。';
    var q = f.quadrants;
    return '横轴藏品、纵轴 2025 年到访；红色虚线为 42 家中位数。当前：补供给 ' + q.supply.count + ' 家、匹配良好 ' + q.matched.count +
      ' 家、双低 ' + q.low.count + ' 家、盘活存量 ' + q.activate.count + ' 家（对应下方两份名单）。';
  }
  function dGo() {
    var n = compareCount();
    return '已选 ' + n + ' 家。点击打开多馆对比面板：雷达图、七年走势、指标对比表。';
  }

  var I_INTRO = 0, I_MAP = 1, I_OPEN = 2, I_3D = 3, I_CLOSE_D = 4, I_NAV = 5, I_QUAD = 6,
    I_PICK = 7, I_GO = 8, I_RADAR = 9, I_TREND = 10, I_TABLE = 11, I_CLOSE_M = 12, I_EXPORT = 13;

  var STEPS = [
    {
      pg: 'index', sel: '#core-strip', kind: 'see', dock: 'bottom',
      title: '先看结论：哪些馆供需错配',
      descFn: dIntro
    },
    {
      pg: 'index', sel: '.map-wrap', kind: 'see', pad: 4, dock: 'bottom',
      title: '看分布：3D 省级地图',
      desc: '42 家馆按省份分布，颜色越亮数值越高；上方可切换参观量、馆均藏品、一级馆数。拖动旋转、滚轮缩放，点击省份可下钻。'
    },
    {
      pg: 'index', sel: '#c-top', kind: 'act', dock: 'right', cue: '点任意一条条形',
      title: '轮到你：点开一家馆的详情',
      desc: '在「馆级排名 Top 15」中点击任意一条条形，右侧打开该馆详情抽屉。',
      check: function () { return hasModal(); },
      okText: '已打开详情 → 看馆舍 3D',
      fixLabel: '替我点开一家', fix: openDetailTop
    },
    {
      pg: 'index', sel: '#m3d-slot', kind: 'see', pad: 5, dock: 'left',
      title: '馆舍 3D：实景模型与体量示意',
      desc: '11 家为实景照片生成的馆舍模型，其余 31 家为按等级、藏品与到访量换算的参数化体块；均为非实测复原。拖动旋转，滚轮缩放。',
      ensure: function () { if (!hasModal()) openDetailTop(); }
    },
    {
      pg: 'index', sel: '#modal-root .modal .close', kind: 'act', pad: 9, dock: 'left', cue: '点 × 关闭',
      title: '关掉详情抽屉',
      desc: '点右上角 × 关闭抽屉，下一步进入 04 错配诊断。',
      skipIf: function () { return !hasModal(); },
      check: function () { return !hasModal(); },
      okText: '已关闭 → 去 04',
      fixLabel: '替我关掉', fix: closeDetailNow
    },
    {
      pg: 'index', sel: '#nav a[href="gap.html"]:not(.sub)', kind: 'act', pad: 4, dock: 'right', cue: '点这里进入 04',
      title: '轮到你：点侧栏「04 错配诊断」',
      desc: '该页是全平台主结论页；点击后导览跟到 04 继续。',
      fixLabel: '带我去 04 →'
    },
    {
      pg: 'gap', sel: '#c-fig', kind: 'see', pad: 5, dock: 'bottom',
      title: '两条中位线，把样本馆分成四类',
      descFn: dQuad
    },
    {
      pg: 'gap', sel: '#list-supply', kind: 'act', pad: 5, dock: 'right', cue: '在「对比」列勾 2 家',
      title: '轮到你：在名单里勾 2—4 家馆',
      desc: '在任一名单最左侧「对比」列勾选 2—4 家；勾满 2 家后上方「多馆对比」按钮可用。',
      check: function () { return compareCount() >= 2; },
      holdNext: true,
      okText: '已勾满 2 家 · 点「下一步」继续',
      fixLabel: '帮我勾 2 家', fix: pickTwo
    },
    {
      pg: 'gap', sel: '#cmp-go', kind: 'act', pad: 7, dock: 'bottom', cue: '点「多馆对比」',
      title: '点「多馆对比」打开面板',
      descFn: dGo,
      req: function () { return compareCount() >= 2; }, back: I_PICK,
      check: function () { return !!document.querySelector('#modal-root .modal #cp-radar'); },
      okText: '已打开对比面板 →',
      fixLabel: '替我打开对比', fix: openCompare
    },
    {
      pg: 'gap', sel: '#cp-radar', kind: 'see', pad: 5, modal: true, dock: 'left',
      title: '① 雷达图：五个维度对比',
      desc: '到访量、藏品、珍贵文物、陈列展览、恢复率，按 42 家 min–max 归一到 0—1；线段颜色区分馆。',
      ensure: openCompare
    },
    {
      pg: 'gap', sel: '#cp-trend', kind: 'see', pad: 5, modal: true, dock: 'left',
      title: '② 七年走势：2019—2025 年参观量',
      desc: '纵轴为对数刻度；2020—2022 年受疫情影响，不宜与 2019 年直接比较。',
      ensure: openCompare
    },
    {
      pg: 'gap', sel: '#cp-table', kind: 'see', pad: 5, modal: true, dock: 'left',
      title: '③ 指标对比表',
      desc: '2025 年到访量、藏品、珍贵文物、陈列展览与恢复率，可直接引用。',
      ensure: openCompare
    },
    {
      pg: 'gap', sel: '#modal-root .modal .close', kind: 'act', pad: 9, dock: 'left', cue: '点 × 关闭面板',
      title: '关掉对比面板',
      desc: '点右上角 × 或按 Esc 关闭。',
      skipIf: function () { return !hasModal(); },
      check: function () { return !hasModal(); },
      okText: '已关闭 → 看导出',
      fixLabel: '替我关掉', fix: closeDetailNow
    },
    {
      pg: 'gap', sel: '#f-exp', kind: 'end', pad: 6, dock: 'bottom', cue: '点开看看',
      title: '最后：数据导出都在「导出 ▾」',
      desc: '含明细数据 CSV、本页图表 PNG、分析简报（可打印）与打印本页；当前省份与搜索筛选会带入导出与简报。'
    }
  ];

  /* ============================================================
     引导层 DOM
     ============================================================ */
  function ensureRoot() {
    if (root) return;
    root = document.createElement('div');
    root.id = 'tg-root';
    root.className = 'tg-root';
    root.hidden = true;
    root.setAttribute('data-kind', 'see');
    root.innerHTML =
      '<div class="tg-ring" hidden aria-hidden="true">' +
        '<i class="tg-badge">1</i><span class="tg-cue" hidden></span>' +
      '</div>' +
      '<div class="tg-card" role="region" aria-label="平台导览（实景引导）">' +
        '<div class="tg-head">' +
          '<span class="tg-no">导览 <b>1</b> / ' + STEPS.length + '</span>' +
          '<span class="tg-track"><i></i></span>' +
          '<button type="button" class="tg-min" title="把引导条收起到右下角，不退出导览">收起</button>' +
          '<button type="button" class="tg-exit" title="退出导览（Esc）">退出导览 ×</button>' +
        '</div>' +
        '<div class="tg-body">' +
          '<div class="tg-txt" aria-live="polite">' +
            '<span class="tg-chip">看这里</span>' +
            '<b class="tg-title"></b>' +
            '<p class="tg-desc"></p>' +
            '<div class="tg-ok" hidden>✓ <span></span></div>' +
          '</div>' +
          '<div class="tg-btns">' +
            '<button type="button" class="tg-btn tg-prev">← 上一步</button>' +
            '<button type="button" class="tg-btn tg-next">下一步 →</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="tg-pill" hidden>' +
        '<button type="button" class="tg-pill-open" title="展开导览"><b>平台导览</b><span class="tg-pill-no">1 / ' + STEPS.length + '</span><em>继续 ›</em></button>' +
        '<button type="button" class="tg-pill-exit" title="退出导览" aria-label="退出导览">退出 ×</button>' +
      '</div>';
    document.body.appendChild(root);
    card = root.querySelector('.tg-card');
    ring = root.querySelector('.tg-ring');
    badge = root.querySelector('.tg-badge');
    cue = root.querySelector('.tg-cue');
    okBox = root.querySelector('.tg-ok');
    okTxt = okBox.querySelector('span');
    pill = root.querySelector('.tg-pill');

    root.addEventListener('click', onRootClick);
    document.addEventListener('click', onDocClick, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', function () {
      if (!active || !root) return;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        if (!active) return;
        updateDock();
        lastRingKey = '';
        if (curEl) reveal(curEl);
        updateDock();
        syncRing(true);
      }, 120);
    });
  }

  function onRootClick(e) {
    var b = e.target.closest ? e.target.closest('button') : null;
    if (!b) return;
    e.preventDefault();
    if (b.classList.contains('tg-next')) return onNext();
    if (b.classList.contains('tg-prev')) return onPrev();
    if (b.classList.contains('tg-exit') || b.classList.contains('tg-pill-exit')) return exitTour();
    if (b.classList.contains('tg-min')) return minimize();
    if (b.classList.contains('tg-pill-open')) return expand();
  }

  /* 真实点击跨页链接：把进度写到下一步（目标页）；01 上点侧栏「平台导览」直接原地重播，不用刷新 */
  function onDocClick(e) {
    var tourA = e.target.closest ? e.target.closest('#nav-tour') : null;
    if (tourA && curPage() === 'index') {
      e.preventDefault();
      if (active) closeUI();
      openWelcome();   /* 点「平台导览」也先弹出开头欢迎卡，点「开始导览」再起引导 */
      return;
    }
    if (!active) return;
    var a = e.target.closest ? e.target.closest('a[href]') : null;
    if (!a) return;
    var raw = a.getAttribute('href') || '';
    if (!raw || /^(javascript:|#|mailto:)/i.test(raw)) return;
    var pg = pageOf(raw);
    if (!pg || pg === curPage()) return;
    if (/[?&]tour=1\b/.test(raw)) return;   /* 「平台导览」链接：交给它自己的重播逻辑 */
    var nxt = nextIndexOnPage(pg, cur + 1);
    if (nxt != null) { cur = nxt; saveState(); }
  }

  function onKey(e) {
    if (!active) return;
    var t = e.target || {};
    var tag = (t.tagName || '').toUpperCase();
    var typing = /INPUT|TEXTAREA|SELECT/.test(tag) || t.isContentEditable;
    if (e.key === 'Escape' || e.key === 'Esc') {
      if (hasModal()) {
        /* 弹窗开着时 Esc 先关弹窗；焦点不在弹窗里时由这里代关 */
        if (!(t.closest && t.closest('#modal-root .modal'))) {
          e.preventDefault(); e.stopPropagation(); closeDetailNow();
        }
        return;
      }
      e.preventDefault(); e.stopPropagation();
      exitTour();
      return;
    }
    if (typing) return;
    if (e.key === 'ArrowRight') {
      if (cur < STEPS.length - 1) { e.preventDefault(); onNext(); }
    } else if (e.key === 'ArrowLeft') {
      if (cur > 0) { e.preventDefault(); onPrev(); }
    }
  }

  /* ============================================================
     停靠与目标高亮
     ============================================================ */
  /* 引导条跟随每一步的关注点换位置（桌面端）：
     - 抽屉 / 对比面板打开（关注点在右侧栏）→ 停在左侧空白列（紧接侧栏、垂直居中），不压住右侧面板；
     - 关注点在侧栏或主区左侧 → 停在右侧垂直居中；
     - 关注点横贯主区 / 居顶 → 停在主内容区底部水平居中；
     - 右侧或左侧实在放不下（窄桌面窗口）→ 回到底部；≤768px 窄屏由 CSS 贴底铺满。 */
  var DOCK_SIDE_MAX = 540, DOCK_BOTTOM_MAX = 760, DOCK_EDGE = 20;
  function clearCardPos() {
    if (!card) return;
    card.style.left = ''; card.style.top = ''; card.style.width = '';
    card.style.right = ''; card.style.bottom = ''; card.style.margin = '';
  }
  function setCardPos(left, top, width) {
    card.style.left = Math.round(left) + 'px';
    card.style.top = Math.round(top) + 'px';
    card.style.width = Math.round(width) + 'px';
    card.style.right = 'auto'; card.style.bottom = 'auto'; card.style.margin = '0';
  }
  function dockBottom(areaL, areaR, vh) {
    var w = Math.min(DOCK_BOTTOM_MAX, Math.max(280, areaR - areaL - 32));
    var left = areaL + (areaR - areaL - w) / 2;
    setCardPos(left, 0, w);
    var h = card.offsetHeight || 170;
    setCardPos(left, Math.max(86, vh - 16 - h), w);
    root.setAttribute('data-dock', 'bottom');
  }
  function updateDock() {
    if (!root || !card) return;
    var vw = window.innerWidth, vh = window.innerHeight;
    if (vw <= 768) { clearCardPos(); root.setAttribute('data-dock', 'bottom'); return; }
    var s = STEPS[cur] || {};
    var hint = s.dock || 'auto';
    var pad = s.pad == null ? 6 : s.pad;
    var tr = (curEl && document.contains(curEl)) ? curEl.getBoundingClientRect() : null;
    var modalEl = document.querySelector('#modal-root .modal');
    var mr = modalEl ? modalEl.getBoundingClientRect() : null;
    if (mr && (mr.width < 10 || mr.left > vw - 10)) mr = null;
    var sbEl = document.querySelector('.sidebar');
    var sbr = sbEl ? sbEl.getBoundingClientRect() : null;
    var sbRight = (sbr && sbr.width > 0 && sbr.right < vw * 0.45) ? sbr.right : 0;
    var mainEl = document.querySelector('.main');
    var mnr = mainEl ? mainEl.getBoundingClientRect() : null;
    var areaL = (mnr && mnr.width > 0) ? Math.max(0, mnr.left) : 0;
    var areaR = (mnr && mnr.width > 0) ? Math.min(vw, mnr.right) : vw;
    if (areaR - areaL < 280) { areaL = 0; areaR = vw; }

    var mode = hint;
    if (mode === 'left' && !mr) mode = 'auto';
    if (mode === 'auto') {
      if (mr) mode = 'left';
      else if (tr) {
        var rr = tr.right + pad, rl = tr.left - pad;
        if (vw - rr >= 360 && (rr - rl) <= vw * 0.62) mode = 'right';
        else if (rl - sbRight >= 360 && (tr.left + tr.right) / 2 > vw * 0.55) mode = 'left';
        else mode = 'bottom';
      } else mode = 'bottom';
    }

    /* 侧栏 / 主区左侧的目标：停在右侧垂直居中 */
    if (mode === 'right') {
      var bound = Math.max(sbRight || areaL, tr ? (tr.right + pad + 16) : 0);
      var avail = vw - DOCK_EDGE - bound;
      if (avail >= 320) {
        var wR = Math.min(DOCK_SIDE_MAX, avail);
        var leftR = vw - DOCK_EDGE - wR;
        setCardPos(leftR, 0, wR);
        var hR = card.offsetHeight || 170;
        setCardPos(leftR, Math.max(86, (vh - hR) / 2), wR);
        root.setAttribute('data-dock', 'right');
        return;
      }
      dockBottom(areaL, areaR, vh);
      return;
    }

    /* 右侧有抽屉 / 面板：停在抽屉左侧空白列，紧接侧栏、垂直居中 */
    if (mode === 'left' && mr) {
      var colR = mr.left, padX = 20;
      var inner = colR - sbRight - padX * 2;
      var wL, leftL;
      if (inner >= 360) {
        wL = Math.min(DOCK_SIDE_MAX, inner);
        leftL = sbRight + padX;
      } else {
        /* 抽屉左侧装不下正常栏宽时，允许盖住侧栏向左借位（此时面板已把背景压暗）；仍不足 340 就回到底部 */
        leftL = 12;
        wL = Math.min(440, colR - 24);
      }
      if (wL >= 340) {
        setCardPos(leftL, 0, wL);
        var hL = card.offsetHeight || 170;
        setCardPos(leftL, Math.max(86, (vh - hL) / 2), wL);
        root.setAttribute('data-dock', 'left');
        return;
      }
    }

    /* 底部 / 顶部：在主内容区内水平居中；默认底部，底部太挤且上方更空时翻到顶部 */
    var wB = Math.min(DOCK_BOTTOM_MAX, Math.max(280, areaR - areaL - 32));
    var leftB = areaL + (areaR - areaL - wB) / 2;
    setCardPos(leftB, 0, wB);
    var hB = card.offsetHeight || 170;
    var below = tr ? (vh - (tr.bottom + pad)) : vh;
    var above = tr ? Math.max(0, (tr.top - pad) - 74) : vh;
    /* 只有未指定停靠（auto）的步骤才允许从底翻到顶：指定 bottom 的步骤若翻了顶，
       reveal 会把目标滚到顶部 90px 处、正好压到顶部引导条下面。 */
    var toTop = hint === 'top' || (hint === 'auto' && below < hB + 30 && above > below && above >= hB + 30);
    var topB = toTop ? 86 : Math.max(86, vh - 16 - hB);
    setCardPos(leftB, topB, wB);
    root.setAttribute('data-dock', toTop ? 'top' : 'bottom');
  }

  /* 滚动容器：桌面端（≥769px）外壳锁一屏高，内容在 .main 里滚、抽屉在 .modal 里滚、侧栏自己滚；
     窄屏（≤768px）是整页（window）滚动。统一沿祖先找第一个真正可滚的容器，找不到就滚窗口。 */
  function scrollerOf(el) {
    var p = el.parentElement;
    while (p && p !== document.body && p !== document.documentElement) {
      var cs;
      try { cs = getComputedStyle(p); } catch (e) { cs = null; }
      if (cs && /(auto|scroll)/.test(cs.overflowY) && p.scrollHeight > p.clientHeight + 2) return p;
      p = p.parentElement;
    }
    return null;
  }
  var scrollRaf = 0, scrollSeq = 0;
  function smoothScrollTo(isWin, sc, target) {
    cancelAnimationFrame(scrollRaf);
    var seq = ++scrollSeq;
    try { target = Math.max(0, target); } catch (e) { }
    if (reduce()) {
      try { if (isWin) window.scrollTo(0, target); else sc.scrollTop = target; } catch (e1) { }
      return;
    }
    var start = isWin ? (window.pageYOffset || document.documentElement.scrollTop || 0) : sc.scrollTop;
    var delta = target - start;
    if (Math.abs(delta) < 2) return;
    var dur = Math.min(460, Math.max(200, Math.abs(delta) * 0.42));
    var t0 = null;
    var step = function (ts) {
      if (seq !== scrollSeq) return;
      if (t0 === null) t0 = ts;
      var p = Math.min(1, (ts - t0) / dur);
      var e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      var y = start + delta * e;
      if (isWin) window.scrollTo(0, y); else sc.scrollTop = y;
      if (p < 1) scrollRaf = requestAnimationFrame(step);
    };
    scrollRaf = requestAnimationFrame(step);
  }
  /* 手动滚动（滚轮 / 触摸）时立即让出，不跟用户抢 */
  if (window.addEventListener) {
    var stopScrollAnim = function () { scrollSeq++; cancelAnimationFrame(scrollRaf); };
    window.addEventListener('wheel', stopScrollAnim, { passive: true, capture: true });
    window.addEventListener('touchstart', stopScrollAnim, { passive: true, capture: true });
  }
  function reveal(el) {
    if (!el) return;
    var sc = scrollerOf(el);
    var isWin = !sc;
    var sr = isWin ? null : sc.getBoundingClientRect();
    var r = el.getBoundingClientRect();
    var dockNow = root.getAttribute('data-dock') || 'bottom';
    var bottomDock = dockNow === 'bottom';
    var ch = (card && !root.classList.contains('is-min') && bottomDock) ? card.offsetHeight + 30 : 16;
    var boxTop = isWin ? 0 : sr.top, boxBottom = isWin ? window.innerHeight : sr.bottom;
    var topZone = boxTop + 86, botZone = boxBottom - ch;
    /* 引导条翻到顶部时，以引导条下沿为安全区上沿，避免把目标滚到引导条下面 */
    if (dockNow === 'top' && card && !root.classList.contains('is-min')) {
      var cb = card.getBoundingClientRect();
      if (cb.height > 10) topZone = Math.max(topZone, cb.bottom + 16);
    }
    if (sc) {
      if (sc.classList.contains('sidebar')) { topZone = boxTop + 10; botZone = boxBottom - 10; }
      else if (sc.classList.contains('modal')) { topZone = boxTop + 66; botZone = boxBottom - 30; }
    }
    if (r.top >= topZone && r.bottom <= botZone) return;
    var want = (sc && sc.classList.contains('modal')) ? 74 : 90;
    var delta = r.top - boxTop - want;
    var base = isWin ? (window.pageYOffset || document.documentElement.scrollTop || 0) : sc.scrollTop;
    smoothScrollTo(isWin, sc, Math.max(0, base + delta));
  }

  function syncRing(force) {
    if (!ring) return;
    if (!active || !curEl || root.classList.contains('is-min')) { ring.hidden = true; return; }
    var r = curEl.getBoundingClientRect();
    var vw = window.innerWidth, vh = window.innerHeight;
    if (r.width < 2 || r.height < 2 || r.bottom <= 0 || r.top >= vh || r.right <= 0 || r.left >= vw) { ring.hidden = true; return; }
    var s = STEPS[cur];
    var pad = s.pad == null ? 6 : s.pad;
    var L = Math.max(4, r.left - pad), T = Math.max(4, r.top - pad);
    var R = Math.min(vw - 4, r.right + pad), B = Math.min(vh - 4, r.bottom + pad);
    /* 金框不越出目标所在滚动容器的可见区：否则目标滚出视口时会画到页脚 / 页面底纹上（露在内容之外的“空框”） */
    var scEl = scrollerOf(curEl);
    if (scEl) {
      var sq = scEl.getBoundingClientRect();
      var mL = sq.left + 2, mT = sq.top + 2, mR = sq.right - 2, mB = sq.bottom - 2;
      L = Math.max(L, mL); T = Math.max(T, mT); R = Math.min(R, mR); B = Math.min(B, mB);
    }
    /* 金框不穿到引导条下面：按引导条停靠方向把框裁到它之外（滚动时也逐帧生效） */
    if (card && !root.classList.contains('is-min')) {
      var cr = card.getBoundingClientRect();
      if (cr.width > 10 && cr.height > 10) {
        var dk = root.getAttribute('data-dock') || 'bottom';
        var ovX = Math.min(R, cr.right) - Math.max(L, cr.left);
        var ovY = Math.min(B, cr.bottom) - Math.max(T, cr.top);
        if (ovX > 0 && ovY > 0) {
          if (dk === 'right') R = Math.min(R, cr.left - 6);
          else if (dk === 'left') L = Math.max(L, cr.right + 6);
          else if (cr.top > T + 24) B = Math.min(B, cr.top - 6);
          else if (cr.bottom < B - 24) T = Math.max(T, cr.bottom + 6);
        }
      }
    }
    if (R - L < 24 || B - T < 24) { ring.hidden = true; lastRingKey = ''; return; }
    var W = R - L, H = B - T;
    var key = Math.round(L) + ',' + Math.round(T) + ',' + Math.round(W) + ',' + Math.round(H) + ',' + (cue.hidden ? 0 : 1);
    if (!force && key === lastRingKey && !ring.hidden) return;
    lastRingKey = key;
    ring.hidden = false;
    ring.style.left = L + 'px'; ring.style.top = T + 'px';
    ring.style.width = W + 'px'; ring.style.height = H + 'px';
    badge.style.left = (L < 20 ? 3 : -11) + 'px';
    badge.style.top = (T < 28 ? 3 : -11) + 'px';

    /* 操作提示小药丸：侧栏里的目标贴在框右侧、与链接垂直居中（不盖住相邻导航项）；
       其余默认贴在框下方居中，下方放不下（靠近屏底 / 引导条）就翻到框上方；左右夹在视口内 */
    if (!cue.hidden) {
      var cw = cue.offsetWidth || 80, chh = cue.offsetHeight || 22;
      var inSide = !!(curEl.closest && curEl.closest('.sidebar'));
      if (inSide) {
        cue.style.left = (W + 10) + 'px';
        cue.style.top = Math.round(Math.max(6, Math.min(vh - chh - 6, T + H / 2 - chh / 2)) - T) + 'px';
      } else {
        var half = cw / 2 + 6;
        var cx = Math.max(half, Math.min(vw - half, L + W / 2));
        var dk = root.getAttribute('data-dock') || 'bottom';
        var occl = (dk === 'bottom' || dk === 'top') ? (card.offsetHeight + 28) : 0;
        var below = B + 8 + chh <= vh - 8 && (root.classList.contains('is-min') || B + 8 + chh <= vh - occl);
        /* 很高的目标（如整张排行/名单卡）：药丸别甩到框底远处，贴在框顶上方，离标题与操作区更近 */
        var tall = H > 340 && T > chh + 22;
        var top = tall ? -(chh + 8) : (below ? (H + 8) : -(chh + 8));
        cue.style.left = Math.round(cx - L - cw / 2) + 'px';
        cue.style.top = Math.round(top) + 'px';
      }
    }
  }

  function resyncTarget(doReveal) {
    var s = STEPS[cur];
    curEl = s.sel ? document.querySelector(s.sel) : null;
    if (!curEl) { if (ring) ring.hidden = true; return; }
    if (doReveal) reveal(curEl);
    syncRing(true);
  }
  /* 目标当前尺寸（宽x高）：用来判断目标是否晚于本步才完成布局（地图 / 图表 / 名单渲染） */
  function elSize(el) {
    if (!el || !document.contains(el)) return '';
    var r = el.getBoundingClientRect();
    return Math.round(r.width) + 'x' + Math.round(r.height);
  }

  /* ============================================================
     渲染与步骤流转
     ============================================================ */
  function paint() {
    var s = STEPS[cur], len = STEPS.length;
    root.setAttribute('data-kind', s.kind || 'see');
    root.setAttribute('data-step', String(cur));
    root.classList.remove('is-min', 'is-done');
    pill.hidden = true;
    if (card) card.style.display = '';
    root.hidden = false;

    root.querySelector('.tg-no').innerHTML = '导览 <b>' + (cur + 1) + '</b> / ' + len;
    root.querySelector('.tg-track i').style.width = ((cur + 1) / len * 100) + '%';
    root.querySelector('.tg-pill-no').textContent = (cur + 1) + ' / ' + len;
    badge.textContent = String(cur + 1);

    var chip = root.querySelector('.tg-chip');
    chip.textContent = s.kind === 'act' ? '轮到你操作' : (s.kind === 'end' ? '收尾' : '看这里');
    var title = (typeof s.title === 'function') ? s.title() : s.title;
    var desc = (typeof s.descFn === 'function') ? s.descFn() : (typeof s.desc === 'function' ? s.desc() : s.desc);
    root.querySelector('.tg-title').textContent = title || '';
    root.querySelector('.tg-desc').textContent = desc || '';
    /* 换步时文字轻微淡入，避免生硬切换 */
    root.classList.remove('tg-swap');
    void root.offsetWidth;
    root.classList.add('tg-swap');

    okBox.hidden = true; stepDone = false;
    clearTimeout(advTimer);

    var prev = root.querySelector('.tg-prev'), next = root.querySelector('.tg-next');
    prev.hidden = cur === 0;
    if (cur === len - 1) next.textContent = '完成导览 ✓';
    else if (s.check && s.fixLabel) next.textContent = s.fixLabel + ' →';
    else next.textContent = '下一步 →';

    if (cue) {
      if (s.cue) { cue.textContent = s.cue; cue.hidden = false; } else { cue.textContent = ''; cue.hidden = true; }
    }
    ring.hidden = true; lastRingKey = '';
  }

  function cleanupStep() {
    clearTimeout(advTimer);
    stepDone = false;
    if (root) root.classList.remove('is-done');
    if (okBox) okBox.hidden = true;
    curEl = null;
    lastElSize = '';
    lastRingKey = '';
    if (ring) ring.hidden = true;
  }

  function markDone() {
    if (stepDone) return;
    stepDone = true;
    root.classList.add('is-done');
    okTxt.textContent = STEPS[cur].okText || '已完成，马上进入下一步…';
    okBox.hidden = false;
    clearTimeout(advTimer);
    var s = STEPS[cur];
    /* 勾选名单这一步：勾满后停在当前步展示结果，用户点「下一步」再继续，不自动跳走 */
    if (s.holdNext) {
      var nb = root.querySelector('.tg-next');
      if (nb) nb.textContent = '下一步 →';
      return;
    }
    var idx = cur;
    advTimer = setTimeout(function () {
      if (active && cur === idx && stepDone && root && !root.classList.contains('is-min')) go(idx + 1, 1);
    }, 1000);
  }
  function unmarkDone() {
    if (!stepDone) return;
    stepDone = false;
    clearTimeout(advTimer);
    root.classList.remove('is-done');
    okBox.hidden = true;
    var s = STEPS[cur];
    if (s && s.holdNext) {
      var nb = root.querySelector('.tg-next');
      if (nb) nb.textContent = (s.fixLabel || '下一步') + ' →';
    }
  }

  function tick() {
    if (!active || !root) return;
    var s = STEPS[cur];
    if (root.classList.contains('is-min')) return;
    if (s.sel && (!curEl || !document.contains(curEl))) {
      curEl = document.querySelector(s.sel);
      if (curEl) { lastRingKey = ''; lastElSize = ''; }
    }
    /* 目标在本步内才撑开 / 收窄（地图 GL 就绪、图表或名单渲染完）：尺寸一变就把视野与金框对齐一次 */
    if (curEl) {
      var szNow = elSize(curEl);
      if (szNow !== lastElSize) {
        var pv = lastElSize ? lastElSize.split('x') : [0, 0], nv = szNow.split('x');
        var dW = Math.abs((+nv[0] || 0) - (+pv[0] || 0)), dH = Math.abs((+nv[1] || 0) - (+pv[1] || 0));
        lastElSize = szNow;
        if (!stepDone && (dW >= 24 || dH >= 24)) { reveal(curEl); lastRingKey = ''; }
      }
    }
    /* 弹窗开 / 关 / 拖宽后引导条重新停靠：右侧有面板时停到左侧空白列，不压住面板 */
    var hm = hasModal();
    var mEl = hm ? document.querySelector('#modal-root .modal') : null;
    var mwNow = mEl ? Math.round(mEl.getBoundingClientRect().width) : 0;
    if (hm !== lastDockModal || mwNow !== lastModalW) { lastDockModal = hm; lastModalW = mwNow; updateDock(); lastRingKey = ''; }
    /* 抽屉被用户自己关掉：提示步骤直接收尾 */
    if (cur === I_3D && !hasModal()) { go(I_CLOSE_D, 1); return; }
    if (s.modal && !hasModal() && cur >= I_RADAR && cur <= I_TABLE) { go(I_CLOSE_M, 1); return; }
    if (s.check) {
      var ok = false;
      try { ok = !!s.check(); } catch (e) { ok = false; }
      if (ok && !stepDone) markDone();
      else if (!ok && stepDone) unmarkDone();
    }
    syncRing(false);
  }

  function startTick() {
    clearInterval(tickTimer);
    tickTimer = setInterval(tick, 280);
  }

  function startLoop() {
    cancelAnimationFrame(rafId);
    (function frame() {
      if (!active) return;
      syncRing(false);
      rafId = requestAnimationFrame(frame);
    })();
  }

  function enter(i, dir) {
    if (!active) return;
    dir = dir || 1;
    var s = STEPS[i];
    if (!s) return;
    if (s.req) {
      var back = s.back == null ? I_PICK : s.back;
      if (i !== back) {
        var need = false;
        try { need = !!s.req(); } catch (e) { need = false; }
        if (!need) return go(back, dir);
      }
    }
    if (s.skipIf) {
      var skip = false;
      try { skip = !!s.skipIf(); } catch (e) { skip = false; }
      if (skip) {
        var ni = i + (dir < 0 ? -1 : 1);
        if (ni < 0) return;
        if (ni > STEPS.length - 1) return finish();
        return go(ni, dir);
      }
    }
    cleanupStep();
    cur = i;
    saveState();
    paint();
    if (s.ensure) { try { s.ensure(); } catch (e) { } }
    if (s.sel) { try { curEl = document.querySelector(s.sel); } catch (e) { curEl = null; } }
    updateDock();
    var my = i;
    lastElSize = elSize(curEl);
    requestAnimationFrame(function () {
      if (!active || cur !== my) return;
      resyncTarget(true);
      updateDock();
      requestAnimationFrame(function () {
        if (!active || cur !== my) return;
        updateDock(); syncRing(true);
        lastElSize = elSize(curEl);
      });
    });
    /* 目标晚于本步才完成布局（如 3D 地图、图表首次渲染撑开容器）：尺寸稳定后再对齐一次视野，避免停在上一步的位置 */
    [520, 1100].forEach(function (ms) {
      setTimeout(function () {
        if (!active || cur !== my || !curEl || !document.contains(curEl)) return;
        /* 无条件再对齐一次：目标尺寸不变但位置因上方内容晚渲染而下移时，第一次 reveal 会落空 */
        lastElSize = elSize(curEl);
        reveal(curEl); syncRing(true);
      }, ms);
    });
    startTick();
    startLoop();
    tick();
  }

  function go(i, dir) {
    if (!active) return;
    dir = dir || 1;
    if (i > STEPS.length - 1) return finish();
    if (i < 0) return;
    var s = STEPS[i];
    if (s.pg !== curPage()) {
      cur = i; saveState();
      location.href = PAGE_URL[s.pg] || 'index.html';
      return;
    }
    enter(i, dir);
  }

  function onNext() {
    if (!active) return;
    var s = STEPS[cur];
    if (root.classList.contains('is-min')) expand();
    if (cur === STEPS.length - 1) return finish();
    if (s.check) {
      if (stepDone) return go(cur + 1, 1);
      /* 需要动手的步骤：替用户完成，随后 tick 检测到真实状态自动进入下一步 */
      if (s.fix) {
        try { s.fix(); } catch (e) { }
        var idx = cur;
        setTimeout(function () { if (active && cur === idx) tick(); }, 220);
      }
      return;
    }
    go(cur + 1, 1);
  }
  function onPrev() {
    if (!active) return;
    if (root.classList.contains('is-min')) expand();
    if (cur > 0) go(cur - 1, -1);
  }

  /* ============================================================
     收起 / 展开 / 退出 / 完成
     ============================================================ */
  function minimize() {
    if (!active) return;
    root.classList.add('is-min');
    pill.hidden = false;
    ring.hidden = true;
    clearTimeout(advTimer);
  }
  function expand() {
    if (!active) return;
    root.classList.remove('is-min');
    pill.hidden = true;
    updateDock();
    resyncTarget(true);
    startTick();
    tick();
  }

  function closeUI() {
    active = false;
    clearTimeout(bootTimer); armed = false;
    clearTimeout(advTimer);
    clearInterval(tickTimer); tickTimer = null;
    cancelAnimationFrame(rafId);
    cleanupStep();
    if (root) {
      root.hidden = true;
      root.classList.remove('on', 'is-min', 'is-done', 'is-core');
      root.removeAttribute('data-dock');
    }
    clearCardPos();
    if (pill) pill.hidden = true;
    if (cue) cue.hidden = true;
  }

  function finish() {
    if (!active) return;
    markSeen(); clearState(); closeUI();
    toast('导览结束 · 侧栏「平台导览」可随时重看');
  }
  function exitTour() {
    if (!active) return;
    markSeen(); clearState(); closeUI();
    toast('已退出导览 · 页面可自由使用，侧栏「平台导览」可重看');
  }

  /* ============================================================
     启动与跨页续接
     ============================================================ */
  function arm(fn, delay) {
    armed = true;
    clearTimeout(bootTimer);
    bootTimer = setTimeout(function () { armed = false; bootTimer = null; fn(); }, delay);
  }

  function start(i) {
    if (welMask && !welMask.hidden) welMask.hidden = true;
    ensureRoot();
    if (!hasSteps(curPage())) return;
    active = true; armed = false;
    clearTimeout(bootTimer);
    cur = (i == null) ? 0 : i;
    stepDone = false;
    if (cur !== 0) cur = 0;
    if (STEPS[cur].pg !== curPage()) {
      var f = firstOnPage(curPage(), 0);
      if (f < 0) { active = false; return; }
      cur = f;
    }
    root.classList.remove('on', 'is-min');
    root.hidden = false;
    enter(cur, 1);
    root.classList.add('on');
    cleanTourParam();
  }

  function resume(saved) {
    if (!hasSteps(curPage())) return;
    ensureRoot();
    var s = Math.max(0, Math.min(STEPS.length - 1, saved | 0));
    var pick = firstOnPage(curPage(), s);
    if (pick < 0) {
      for (var j = Math.min(s, STEPS.length - 1); j >= 0; j--) {
        if (STEPS[j].pg === curPage()) { pick = j; break; }
      }
    }
    if (pick < 0) return;
    active = true; armed = false; cur = pick; stepDone = false;
    root.classList.remove('on', 'is-min');
    root.hidden = false;
    enter(pick, 1);
    root.classList.add('on');
  }

  /* ============================================================
     欢迎弹窗（中屏）：先用一两句话介绍平台，再由用户选「开始导览 / 我先自己看看」
     每次进入 / 刷新 01、?tour=1、侧栏「平台导览」都先弹这张卡；点「开始导览」才真正进入实景引导。
     （不再用 hb_tour_v32 拦弹窗；该键仍会写入，仅作历史标记）
     ============================================================ */
  function welcomeN() {
    try { var f = factsFull(); if (f && f.full && f.full.n) return f.full.n; } catch (e) { }
    return 42;
  }
  function welcomeOpen() { return !!(welMask && !welMask.hidden); }
  function ensureWelcome() {
    if (welMask) return welMask;
    welMask = document.createElement('div');
    welMask.className = 'tg-wel-mask';
    welMask.hidden = true;
    welMask.innerHTML =
      '<div class="tg-wel" role="dialog" aria-modal="true" aria-labelledby="tg-wel-t">' +
        '<span class="tg-wel-chip">平台入门 · 约 1 分钟</span>' +
        '<h3 class="tg-wel-t" id="tg-wel-t">欢迎来到黄河流域博物馆供需错配诊断分析平台</h3>' +
        '<p class="tg-wel-p">这里把 <b class="tg-wel-n">42</b> 家样本馆 2019—2025 年的馆藏、到访与恢复情况放在一起看，帮你看清哪些馆供需错配、该补供给还是该盘活存量。</p>' +
        '<p class="tg-wel-p">接下来我会沿着真实页面带你过一遍主要功能：总览 → 需求趋势 → 错配名单 → 多馆对比 → 分析简报。跟着点就行，随时可以退出。</p>' +
        '<div class="tg-wel-btns">' +
          '<button type="button" class="tg-wel-skip">我先自己看看</button>' +
          '<button type="button" class="tg-wel-go">开始导览 →</button>' +
        '</div>' +
        '<div class="tg-wel-ft">导览中按 Esc 可随时退出；之后想再看，点侧栏「平台导览」。</div>' +
      '</div>';
    document.body.appendChild(welMask);
    welMask.querySelector('.tg-wel-go').addEventListener('click', function () { hideWelcome(true); });
    welMask.querySelector('.tg-wel-skip').addEventListener('click', function () { hideWelcome(false); });
    welMask.addEventListener('click', function (e) { if (e.target === welMask) hideWelcome(false); });
    welMask.addEventListener('keydown', function (e) {
      if (e.key !== 'Tab') return;
      var bs = [welMask.querySelector('.tg-wel-skip'), welMask.querySelector('.tg-wel-go')];
      var i = bs.indexOf(document.activeElement);
      e.preventDefault();
      bs[(i + (e.shiftKey ? -1 : 1) + bs.length) % bs.length].focus();
    });
    document.addEventListener('keydown', function (e) {
      if (!welMask || welMask.hidden) return;
      if (e.key === 'Escape' || e.key === 'Esc') { e.preventDefault(); e.stopPropagation(); hideWelcome(false); }
    }, true);
    return welMask;
  }
  function openWelcome() {
    if (active) return;
    var m = ensureWelcome();
    var nEl = m.querySelector('.tg-wel-n');
    if (nEl) nEl.textContent = String(welcomeN());
    m.hidden = false;
    setTimeout(function () { var g = m.querySelector('.tg-wel-go'); if (g) { try { g.focus(); } catch (e) { } } }, 40);
  }
  function hideWelcome(go) {
    if (!welMask || welMask.hidden) return;
    welMask.hidden = true;
    markSeen();   /* 仍写入 hb_tour_v32 留作历史标记；弹不弹欢迎卡已不再看它（每次进入 01 都弹） */
    if (go && !active) start(0);
  }

  Tour.start = function () { if (active) return; openWelcome(); };
  Tour.close = exitTour;
  Tour.next = onNext;
  Tour.prev = onPrev;
  Tour.state = function () { return { active: active, step: cur, total: STEPS.length, page: curPage(), done: stepDone }; };
  Tour.auto = function () {
    if (active || armed || welcomeOpen()) return false;
    if (curPage() !== 'index') return false;
    var force = /[?&]tour=1\b/.test(location.search);
    /* 每次进入 01（首次、刷新、重新打开、?tour=1）都先弹欢迎弹窗，点「开始导览」才真正起引导。
       不再看 hb_tour_v32：此前「已看过就不再弹」会让老浏览器 / 刷新后什么都看不到；导览进行中的跨页续接在 init 里走 resume，不经这里。 */
    arm(openWelcome, force ? 320 : 650);
    return true;
  };

  function init() {
    if (inited) return; inited = true;
    /* 先把隐藏的引导层建好（只挂监听、不显示）：这样「平台导览」侧栏链接在本页就能原地重播，不必刷新 */
    if (hasSteps(curPage())) ensureRoot();
    var force = /[?&]tour=1\b/.test(location.search);
    if (force && curPage() === 'index') { arm(openWelcome, 320); return; }
    var st = loadState();
    if (st && st.on && hasSteps(curPage())) {
      arm(function () { resume(st.step); }, 480);
      return;
    }
    if (curPage() === 'index') Tour.auto();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  window.Tour = Tour;
})();
