/* app.js — 公共逻辑：数据加载（fetch 优先 / data.js 回退）、筛选状态、联动、图注、馆详情 */
(function () {
  'use strict';
  const A = {};
  window.App = A;

  /* ---------- 常量 ---------- */
  A.SOURCE = '数据来源：黄河流域特辑数据集 / 各省统计年鉴与文旅公报 / 博物馆官网';
  A.DECL = '口径：描述性统计与相关分析，因果结论需进一步验证';
  A.GRADES = ['一级', '二级', '三级', '未定级'];
  A.GRADE_COLOR = { '一级': '#6B4F3A', '二级': '#C8A45C', '三级': '#8FA3A8', '未定级': '#BFB9AE' };
  // 9 色分类色板：全部落在褐/金/砖/青灰/苔绿的地域色系内，避免 05 页出现彩虹色
  A.PALETTE = ['#6B4F3A', '#C8A45C', '#4E6F6A', '#B04A3A', '#7B8FA3', '#8A6E3C', '#6E7A5A', '#A8848E', '#D2B77E'];
  A.YEARS = [2019, 2020, 2021, 2022, 2023, 2024, 2025];
  A.EXTREME = {
    '秦始皇帝陵博物院': '2023=1122.1、2024=1161.0、2025=1097.7 万人次，连续千万级极端值，保留未剔除',
    '喇家遗址博物馆': '2024=0.29 万人次异常低值，来源已核实，保留原值',
    '孔子博物馆': '2025=500.0 万人次异常高值，已核实机构口径，保留原值',
    '青海省博物馆': '2021 藏品数 2985 与相邻年份口径矛盾（约 15488），保留原值并标注',
    '呼和浩特博物馆': '2024/2025 为一院六馆整体口径，保留原值'
  };
  const FULL2SHORT = { '四川省': '四川', '内蒙古自治区': '内蒙古', '宁夏回族自治区': '宁夏', '山东省': '山东',
    '山西省': '山西', '河南省': '河南', '甘肃省': '甘肃', '陕西省': '陕西', '青海省': '青海' };
  A.SHORT2FULL = {}; for (const k in FULL2SHORT) A.SHORT2FULL[FULL2SHORT[k]] = k;
  A.short = n => FULL2SHORT[n] || n;
  A.full = n => A.SHORT2FULL[n] || n;

  /* ---------- 状态（localStorage 跨页同步） ---------- */
  const KEY = 'yrm-filters';
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { saved = {}; }
  A.state = { province: '全部', year: 2025, compare: [], highlight: null };
  if (saved.province) A.state.province = saved.province;
  if (saved.year && +saved.year >= 2019 && +saved.year <= 2025) A.state.year = +saved.year;
  if (Array.isArray(saved.compare)) A.state.compare = saved.compare;
  A.bus = new EventTarget();
  A.emit = (t, d) => A.bus.dispatchEvent(new CustomEvent(t, { detail: d }));
  A.on = (t, f) => A.bus.addEventListener(t, e => f(e.detail));
  // highlight 为页内瞬时交互状态，不随 localStorage 跨页持久化
  A.save = () => { try { const st = Object.assign({}, A.state); st.highlight = null;
    localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { } };

  /* ---------- 格式化 ---------- */
  A.fmt1 = v => (v === null || v === undefined || isNaN(v)) ? '—' : (+v).toFixed(1);
  A.fmtPct = v => (v === null || v === undefined || isNaN(v)) ? '—' : (v * 100).toFixed(1) + '%';
  A.fmtInt = v => (v === null || v === undefined || isNaN(v)) ? '—' : Math.round(v).toLocaleString('zh-CN');
  A.median = arr => { const s = arr.slice().sort((a, b) => a - b); const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

  /* ---------- CSV 解析（utf-8-sig：剥 BOM） ---------- */
  function csvParse(text) {
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
      else if (c !== '\r') cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }
  const isNum = s => s !== '' && s !== null && !isNaN(+s);
  const num = s => (s === '' || s === null || s === undefined) ? null : +s;

  /* ---------- 数据加载：http 下 fetch 优先（失败回退 data.js 内嵌）；file:// 双击模式直接用内嵌，避免 CORS 报错 ---------- */
  let cache = null;
  A.loadAll = async function () {
    if (cache) return cache;
    let museums, provinces, population, geo, myRaw, pyRaw;
    const embed = () => {
      const E = window.__EMBEDDED__;
      if (!E) throw new Error('数据加载失败且无内嵌回退（data.js 未加载）');
      museums = E.museums; provinces = E.provinces; population = E.population;
      geo = E.geo; myRaw = E.museumYearly; pyRaw = E.provinceYearly;
    };
    if (location.protocol === 'file:') {
      embed();
    } else {
      const fetchTxt = async url => (await fetch(url)).text();
      try {
        [museums, provinces, population, geo, myRaw, pyRaw] = await Promise.all([
          fetch('data/museums.json').then(r => r.json()),
          fetch('data/provinces.json').then(r => r.json()),
          fetch('data/population.json').then(r => r.json()),
          fetch('assets/geo/huanghe9.json').then(r => r.json()),
          fetchTxt('data/museum_yearly.csv'),
          fetchTxt('data/province_yearly.csv')
        ]);
      } catch (e) { embed(); }
    }
    // 馆级年度
    const myRows = csvParse(myRaw);
    const myHead = myRows[0];
    A.yearly = myRows.slice(1).filter(r => r.length === myHead.length && r[0]).map(r => {
      const o = {}; myHead.forEach((h, i) => o[h] = r[i]);
      return { museum: o.museum, province: o.province, year: +o.year,
        visits: num(o.visits), collections: num(o.collections), relics: num(o.relics),
        exhibits: num(o.exhibits), grade: o.grade, free: o.free };
    });
    // 省级年度（数值列转数字，中文列名不动）
    const pyRows = csvParse(pyRaw);
    const pyHead = pyRows[0];
    A.provYearly = pyRows.slice(1).filter(r => r.length === pyHead.length && r[0]).map(r => {
      const o = {}; pyHead.forEach((h, i) => o[h] = isNum(r[i]) ? +r[i] : r[i]);
      return o;
    });
    A.museums = museums;
    A.provinces = provinces;
    A.popMap = {}; (population || []).forEach(p => { A.popMap[p.province] = p; });
    A.populations = population || [];
    A.geo = geo;
    A.byMuseum = {};
    A.museums.forEach(m => { A.byMuseum[m.museum] = m; });
    // 校验
    const ok = A.museums.length === 42 && A.provinces.length === 9 && A.yearly.length === 294;
    if (!ok) console.error('数据自检失败：馆=' + A.museums.length + ' 省=' + A.provinces.length + ' 面板=' + A.yearly.length + '（应为 42/9/294）');
    else console.log('数据加载成功：馆 42 / 省 9 / 馆级面板 294 / 省级面板 ' + A.provYearly.length + ' / 人口 ' + (population || []).length + ' 省×7 年');
    cache = true;
    return A;
  };

  /* ---------- 派生查询 ---------- */
  A.museum = name => A.byMuseum[name];
  A.yr = (name, y) => { for (const r of A.yearly) if (r.museum === name && r.year === y) return r; return null; };
  A.cur = m => A.yr(m.museum, A.state.year) || A.yr(m.museum, 2025);
  A.filtered = () => A.state.province === '全部' ? A.museums
    : A.museums.filter(m => m.province === A.state.province);
  A.pop = (provinceFull, y) => { const p = A.popMap[provinceFull]; return p && p.values ? p.values[y] : null; };
  A.popNote = provinceFull => { const p = A.popMap[provinceFull]; return p ? (p.note || '') + (p.source ? '｜来源：' + p.source : '') : ''; };

  /* ---------- ECharts：本地 vendor 优先，CDN 兜底 ---------- */
  A._charts = {};
  A.ensureEcharts = function (cb) {
    if (window.echarts) return cb();
    const urls = ['assets/vendor/echarts.min.js',
      'https://cdn.jsdelivr.net/npm/echarts@5.5.1/dist/echarts.min.js',
      'https://unpkg.com/echarts@5.5.1/dist/echarts.min.js'];
    (function next(i) {
      if (i >= urls.length) { document.body.insertAdjacentHTML('beforeend',
        '<div style="padding:20px;color:#B04A3A">ECharts 加载失败：请检查网络，或将 echarts.min.js 放入 assets/vendor/ 后刷新</div>'); return; }
      const s = document.createElement('script');
      s.src = urls[i];
      s.onload = cb;
      s.onerror = () => next(i + 1);
      document.head.appendChild(s);
    })(0);
  };
  A.mk = function (domId) {
    const el = document.getElementById(domId); if (!el) return null;
    let c = A._charts[domId];
    if (c && !c.isDisposed()) {
      const dom = c.getDom();
      if (dom && dom.isConnected) return c; // 图表 DOM 仍在页面中：复用
      c.dispose(); // 模态关闭后旧 DOM 已移除：重建
    }
    c = echarts.init(el); A._charts[domId] = c;
    // 容器尺寸变化（栅格重排 / 侧栏折叠 / 字体加载）时自动校正 canvas，避免按旧宽度绘制导致图形溢出
    if (window.ResizeObserver) {
      let w = el.clientWidth, h = el.clientHeight;
      const ro = new ResizeObserver(function () {
        if (c.isDisposed()) { ro.disconnect(); return; }
        if (el.clientWidth !== w || el.clientHeight !== h) {
          w = el.clientWidth; h = el.clientHeight;
          try { c.resize(); } catch (e) { }
        }
      });
      ro.observe(el);
    }
    return c;
  };
  A.set = function (domId, opt) { const c = A.mk(domId); if (c) c.setOption(opt, true); return c; };
  A.bindClick = function (domId, cb) { const c = A._charts[domId]; if (c) { c.off('click'); c.on('click', cb); } };
  window.addEventListener('resize', () => {
    Object.values(A._charts).forEach(c => { try { c.resize(); } catch (e) { } });
    Object.values(A._badgeFns).forEach(f => { try { f(); } catch (e) { } }); // 空态徽标重新定位
  });

  /* ---------- tooltip / 图注 ---------- */
  // value 为 [名称, 数值]；extra 追加口径备注
  A.tip = function (unit, extra) {
    return { trigger: 'item', formatter: p => {
      let name = p.name, v = p.value;
      if (Array.isArray(p.value) && typeof p.value[0] === 'string') { name = p.value[0]; v = p.value[1]; }
      if (typeof v === 'object' && v !== null) v = v[1] !== undefined ? v[1] : '';
      const val = (Array.isArray(v)) ? v.map(x => A.fmt1(x)).join('，') : (typeof v === 'number' ? A.fmt1(v) : v);
      return '<b>' + name + '</b><br>' + (p.seriesName || '') + '：' + val + ' ' + unit +
        '<br><span style="font-size:10px;color:#8A7B62">' + A.SOURCE +
        (extra ? '<br>' + extra : '') + '</span>';
    } };
  };
  A.note = function (id, html) { const el = document.getElementById(id); if (el) el.innerHTML = html; };
  const N = '<span style="font-size:10px;color:#8A7B62">';
  A.noteHtml = (metric, extra) => metric + '｜' + N + A.SOURCE + '｜' + (extra || A.DECL) + '</span>';

  /* ---------- 标题动态计数：data-cnt="全样本模板|筛选后模板"（{n}=当前筛选馆数） ---------- */
  A.syncCounts = function () {
    const n = A.filtered().length;
    const all = n === A.museums.length;
    document.querySelectorAll('[data-cnt]').forEach(el => {
      const parts = (el.getAttribute('data-cnt') || '{n}').split('|');
      const tpl = (all ? parts[0] : (parts[1] || parts[0])).replace(/\{n\}/g, String(n));
      el.textContent = tpl;
    });
  };

  /* ---------- 跨图高亮联动：点馆级图形 → 本页其他图表 emphasis 该馆、其余淡显；点空白恢复 ---------- */
  A.highlightMuseum = function (name) {
    A.state.highlight = A.state.highlight === name ? null : name;
    A.emit('highlight');
  };
  A.clearHighlight = function () {
    if (A.state.highlight !== null) { A.state.highlight = null; A.emit('highlight'); }
  };
  // 点击馆级图形 → 高亮 + 打开馆详情；点击图表空白 → 清除高亮（图表渲染时须重绑）
  A.bindHighlightClick = function (domId, getName) {
    const c = A._charts[domId]; if (!c) return;
    c.off('click');
    c.on('click', p => {
      const name = getName(p);
      if (name) { A.highlightMuseum(name); A.detail(name); }
      else A.clearHighlight();
    });
    A.bindBlankClear(domId);
  };
  A.bindBlankClear = function (domId) {
    const c = A._charts[domId]; if (!c) return;
    const zr = c.getZr();
    zr.off('click'); zr.on('click', e => { if (!e.target) A.clearHighlight(); });
  };
  // 图表数据中不存在高亮馆时返回 null（避免整图无差别淡显）
  A.hlOf = names => A.state.highlight && names.includes(A.state.highlight) ? A.state.highlight : null;

  /* ---------- 等级馆列表模态（02 饼图扇区 / 等级柱点击入口） ---------- */
  A.gradeList = function (grade) {
    const root = document.getElementById('modal-root');
    if (!root) return;
    const ms = A.filtered().filter(m => m.grade === grade);
    root.innerHTML = '<div class="modal-mask"><div class="modal">' +
      '<button class="close">×</button>' +
      '<h3>' + grade + '博物馆（当前筛选 ' + ms.length + ' 家）</h3>' +
      (ms.length ? '<table><tr><th>馆名</th><th>省</th><th>城市</th><th class="num">' + A.state.year + ' 年藏品(件)</th><th class="num">' + A.state.year + ' 年参观(万人次)</th></tr>' +
        ms.map(m => { const y = A.cur(m); return '<tr><td><a href="javascript:void(0)" data-m="' + m.museum + '">' + m.museum + '</a></td><td>' + A.short(m.province) + '</td><td>' + m.city + '</td><td class="num">' + A.fmtInt(y.collections) + '</td><td class="num">' + A.fmt1(y.visits) + '</td></tr>'; }).join('') +
        '</table>' : '<p style="color:#8A7B62;font-size:12.5px;padding:6px 0">当前筛选下该等级无样本。</p>') +
      '<div class="note" style="border:0;padding:0;margin-top:6px">' + A.SOURCE + '｜' + A.DECL + '</div>' +
      '</div></div>';
    A.initModal(root.querySelector('.modal'), 640);
    root.querySelector('.close').addEventListener('click', A.closeDetail);
    root.querySelector('.modal-mask').addEventListener('click', e => { if (e.target.classList.contains('modal-mask')) A.closeDetail(); });
    root.querySelectorAll('a[data-m]').forEach(a => a.addEventListener('click', () => A.detail(a.dataset.m)));
  };

  /* ---------- 空态提示：某等级无样本时，在对应柱位 / 饼图中心标注 ---------- */
  A._badgeFns = {};
  // 柱图：在空等级的柱位上放两行小字（resize 时重新定位）
  A.barBadges = function (domId, empties) {
    A._badgeFns[domId] = () => {
      const c = A._charts[domId]; if (!c) return;
      const items = empties.map(g => ({
        type: 'text', id: 'badge-' + g, silent: true, z: 10,
        x: Math.max(4, c.convertToPixel({ xAxisIndex: 0 }, g) - 42),
        y: c.convertToPixel({ yAxisIndex: 0 }, 0) - 30,
        style: { text: '当前筛选下\n该等级无样本', fill: '#8A7B62', fontSize: 10, lineHeight: 14, textAlign: 'left' }
      }));
      c.setOption({ graphic: items }, { replaceMerge: ['graphic'] });
    };
    A._badgeFns[domId]();
  };
  // 饼图：写在圆环中心（left/top 百分比定位，自适应 resize）
  A.pieBadges = function (domId, empties) {
    const c = A._charts[domId]; if (!c) return;
    c.setOption({ graphic: empties.length ? [{
      type: 'text', id: 'pie-badge', silent: true, z: 10, left: 'center', top: '50%',
      style: { text: '当前筛选下无样本：\n' + empties.join('、'), fill: '#8A7B62', fontSize: 11, lineHeight: 16, textAlign: 'center' }
    }] : [] }, { replaceMerge: ['graphic'] });
  };

  /* ---------- 页面外壳：导航 + 筛选条 ---------- */
  A.PAGES = [['index.html', '01 总览', '整体格局：馆数、参观量、等级与免费结构'],
    ['collection.html', '02 馆藏供给', '各家馆底子，藏品 / 珍贵文物 / 展览可切换'],
    ['demand.html', '03 需求趋势', '参观量如何变化、疫情后各馆恢复速率'],
    ['gap.html', '04 错配诊断 · 核心', '供需四象限分析定位'],
    ['province.html', '05 省际对比', '9 省投入与产出横向比']];
  /* 顶部横幅 + 页脚：全站共享，只注入一次（对齐海报视觉语言） */
  // 样式表没加载时（常见于把 index.html 单独拖到别处双击），给出明确提示，
  // 否则用户只会看到没有样式的裸排版，第一眼像"页面坏了"
  A.checkCss = function () {
    var has = false;
    try {
      for (var i = 0; i < document.styleSheets.length; i++) {
        if ((document.styleSheets[i].href || '').indexOf('style.css') >= 0) { has = true; break; }
      }
    } catch (e) { has = true; }
    if (has || document.querySelector('.css-warn')) return;
    var d = document.createElement('div');
    d.className = 'css-warn';
    d.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:9999;background:#B04A3A;color:#fff;' +
      'padding:9px 16px;font:13px/1.6 "Microsoft YaHei",sans-serif;text-align:center';
    d.textContent = '样式表未加载：请回到「03 平台」文件夹，双击「启动平台.bat」打开；或确认 assets 文件夹与 index.html 在同一目录。';
    document.body.insertBefore(d, document.body.firstChild);
  };

  A.renderChrome = function () {
    A.checkCss();
    if (!document.querySelector('.hdr')) {
      const hdr = document.createElement('header');
      hdr.className = 'hdr';
      hdr.innerHTML =
        '<svg class="hdr-deco" width="300" height="76" viewBox="0 0 300 76" fill="none" aria-hidden="true">' +
          '<g stroke="#C8A45C" stroke-linecap="round" fill="none">' +
            '<path d="M18 62c0-13 10-23 23-23 11 0 19 8 19 18 0 8-6 14-14 14-6 0-11-5-11-11 0-5 4-9 9-9" stroke-width="1.6"/>' +
            '<path d="M62 70c8-16 26-26 45-24 17 2 27 14 24 26" stroke-width="1.3" opacity=".85"/>' +
            '<path d="M148 58q14-13 28 0t28 0 28 0 28 0 28 0" stroke-width="1.2" opacity=".75"/>' +
            '<path d="M148 70q14-13 28 0t28 0 28 0 28 0 28 0" stroke-width="1.2" opacity=".5"/>' +
            '<path d="M186 44q12-11 24 0t24 0 24 0" stroke-width="1" opacity=".45"/>' +
            '<circle cx="250" cy="20" r="9" stroke-width="1.2" opacity=".8"/>' +
            '<circle cx="250" cy="20" r="3" fill="#C8A45C" stroke="none" opacity=".9"/>' +
          '</g>' +
        '</svg>' +
        '<svg class="hdr-seal" width="36" height="36" viewBox="0 0 40 40" aria-hidden="true">' +
          '<circle cx="20" cy="20" r="18" fill="none" stroke="#C8A45C" stroke-width="1.3"/>' +
          '<circle cx="20" cy="20" r="12" fill="none" stroke="#C8A45C" stroke-width="1.1" opacity=".85"/>' +
          '<circle cx="20" cy="20" r="4.6" fill="#C8A45C" opacity=".95"/>' +
          '<g stroke="#C8A45C" stroke-width="1.1" opacity=".75">' +
            '<line x1="20" y1="2" x2="20" y2="6.6"/><line x1="20" y1="33.4" x2="20" y2="38"/>' +
            '<line x1="2" y1="20" x2="6.6" y2="20"/><line x1="33.4" y1="20" x2="38" y2="20"/>' +
            '<line x1="7.3" y1="7.3" x2="10.6" y2="10.6"/><line x1="29.4" y1="32.7" x2="32.7" y2="29.4"/>' +
            '<line x1="7.3" y1="32.7" x2="10.6" y2="29.4"/><line x1="29.4" y1="7.3" x2="32.7" y2="10.6"/>' +
          '</g>' +
        '</svg>' +
        '<div><div class="hdr-t">黄河流域博物馆供需错配诊断分析平台</div>' +
        '<div class="hdr-s">42 家样本馆 · 9 省 · 2019—2025 · 供需错配与处置判断</div></div>' +
        '<div class="hdr-q">核心问题<br><b>哪些馆供需错配，该补供给还是该盘活？</b></div>';
      document.body.insertBefore(hdr, document.body.firstChild);
    }
    if (!document.querySelector('.ftr')) {
      const f = document.createElement('footer');
      f.className = 'ftr';
      let waves = '';
      for (let k = 0; k < 2; k++) {
        let d = 'M0 ' + (7 + k * 11) + 'q15-9 30 0';
        for (let i = 0; i < 40; i++) d += 't30 0';
        waves += '<path d="' + d + '" fill="none" stroke="#C8A45C" stroke-width="1"/>';
      }
      f.innerHTML = '<svg class="ftr-wave" width="1200" height="20" viewBox="0 0 1230 22" preserveAspectRatio="none" aria-hidden="true">' + waves + '</svg>' +
        '<div class="ftr-in"><span><b>黄河流域博物馆供需错配诊断分析平台</b> · 42 家样本馆 · 2019—2025</span>' +
        '<span>5 个主模块 + 1 个下钻功能 · 李星瑶 · 黄敏敏</span></div>';
      document.body.appendChild(f);
    }
  };
  /* ---------- Toast：黑底白字轻提示，替代 alert ---------- */
  A.toast = function (msg, ms) {
    var box = document.getElementById('toast-box');
    if (!box) { box = document.createElement('div'); box.id = 'toast-box'; document.body.appendChild(box); }
    var t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    box.appendChild(t);
    requestAnimationFrame(function () { t.classList.add('on'); });
    setTimeout(function () {
      t.classList.remove('on');
      setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 220);
    }, ms || 1900);
  };

  /* ---------- 首屏加载条 ---------- */
  A.loadbar = {
    start: function () {
      var b = document.getElementById('loadbar');
      if (!b) { b = document.createElement('div'); b.id = 'loadbar'; document.body.appendChild(b); }
      b.classList.remove('done'); b.style.width = '0';
      requestAnimationFrame(function () { b.style.width = '62%'; });
      setTimeout(function () { b.style.width = '86%'; }, 320);
    },
    done: function () {
      var b = document.getElementById('loadbar');
      if (!b) return;
      b.style.width = '100%';
      setTimeout(function () { b.classList.add('done'); }, 260);
    }
  };

  /* ---------- 侧栏可拖拽调宽：拖动改 --sbw，双击复位 ---------- */
  A.initResizer = function (el) {
    var MIN = 170, MAX = 420, DEF = 206;
    var w = parseInt(localStorage.getItem('yrm-sbw'), 10);
    if (!(w >= MIN && w <= MAX)) w = DEF;
    var dragging = false, startX = 0, startW = 0, raf = 0;

    function paint() {
      document.documentElement.style.setProperty('--sbw', w + 'px');
      // 导航字号跟着宽度走：206px 为基准，拖到最宽 420px 约放大 26%，再宽也不再涨
      var navEl = document.getElementById('nav');
      if (navEl) {
        var fs = 1 + (w - 206) / 214 * 0.26;
        navEl.style.setProperty('--nfs', Math.max(.95, Math.min(1.26, fs)).toFixed(3));
      }
      if (raf) return;
      raf = requestAnimationFrame(function () {
        raf = 0;
        Object.values(A._charts).forEach(function (c) { try { c.resize(); } catch (e) { } });
        Object.values(A._badgeFns).forEach(function (f) { try { f(); } catch (e) { } });
      });
    }

    paint();

    el.addEventListener('pointerdown', function (e) {
      dragging = true; startX = e.clientX; startW = w;
      document.body.classList.add('resizing');
      try { el.setPointerCapture(e.pointerId); } catch (err) { }
      e.preventDefault();
    });
    el.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      w = Math.max(MIN, Math.min(MAX, startW + (e.clientX - startX)));
      paint();
    });
    function stop(e) {
      if (!dragging) return;
      dragging = false;
      document.body.classList.remove('resizing');
      try { el.releasePointerCapture(e.pointerId); } catch (err) { }
      localStorage.setItem('yrm-sbw', w);
    }
    el.addEventListener('pointerup', stop);
    el.addEventListener('pointercancel', stop);
    el.addEventListener('dblclick', function () {
      w = DEF; paint(); localStorage.removeItem('yrm-sbw');
      A.toast('导航宽度已复位');
    });
  };

  A.initShell = function (activeIdx) {
    A.renderChrome();
    const nav = document.getElementById('nav');
    if (nav && !document.getElementById('resizer')) {
      const rz = document.createElement('div');
      rz.className = 'resizer'; rz.id = 'resizer';
      rz.title = '拖动调整导航宽度 · 双击复位';
      nav.insertAdjacentElement('afterend', rz);
      A.initResizer(rz);
    }
    if (nav) {
      const items = A.PAGES.map(function (p, i) {
        const m = p[1].match(/^(\d{2})\s*(.*)$/);
        const no = m ? m[1] : '';
        const nm = m ? m[2] : p[1];
        const cls = (i === activeIdx ? 'on' : '') + (i === 3 ? ' brick' : '');
        return '<a' + (cls ? ' class="' + cls + '"' : '') + ' href="' + p[0] + '" title="' + p[2] + '">' +
          '<span class="n">' + no + '</span>' + nm +
          '<span class="q" data-i="' + i + '" title="功能说明" role="button">?</span></a>';
      }).join('');
      nav.innerHTML = '<div class="brand"><h1>黄河流域博物馆<br>供需错配诊断分析平台</h1>' +
        '<small>42 家博物馆 · 2019—2025 · 9 省</small></div>' +
        '<div class="nav-grp">主模块</div><div class="nav">' + items + '</div>' +
        '<div class="nav-grp">下钻</div><div class="nav">' +
        '<a class="sub" href="demand.html" title="在 03 / 04 页勾选 2—4 家馆进行对比">多馆对比 2—4 家' +
        '<span class="q" data-i="5" title="功能说明" role="button">?</span></a></div>' +
        '<div class="nav-note">数据：黄河流域特辑数据集<br>描述性统计与相关分析</div>';
      nav.addEventListener('click', function (e) {
        var q = e.target.closest ? e.target.closest('.q') : null;
        if (!q) return;
        e.preventDefault(); e.stopPropagation();
        A.showHelp(+q.dataset.i);
      });
    }
    const fb = document.getElementById('filter-bar');
    if (!fb) return;
    const provOpts = ['全部'].concat(Object.keys(FULL2SHORT)).map(p =>
      '<option value="' + p + '"' + (A.state.province === p ? ' selected' : '') + '>' + (p === '全部' ? '全部省份' : A.short(p)) + '</option>').join('');
    const yrOpts = A.YEARS.map(y => '<option value="' + y + '"' + (A.state.year === y ? ' selected' : '') + '>' + y + ' 年</option>').join('');
    fb.innerHTML = '<label>省</label><select id="f-prov">' + provOpts + '</select>' +
      '<label>年</label><select id="f-year">' + yrOpts + '</select>' +
      '<span id="f-chips"></span>' +
      '<button class="btn" id="f-compare" style="display:none">多馆对比</button>' +
      '<button class="btn" id="f-clear">一键清除</button>';
    document.getElementById('f-prov').addEventListener('change', e => {
      A.state.province = e.target.value; A.save(); A.syncChips(); A.emit('filter');
      const n = A.filtered().length;
      A.toast(e.target.value === '全部' ? '已显示全部省份 · ' + n + ' 家馆'
        : '已切换到 ' + A.short(e.target.value) + (n ? ' · ' + n + ' 家馆' : ' · 暂无样本馆'));
    });
    document.getElementById('f-year').addEventListener('change', e => {
      A.state.year = +e.target.value; A.save(); A.syncChips(); A.emit('filter');
      A.toast('指标年份已切到 ' + A.state.year + ' 年');
    });
    document.getElementById('f-clear').addEventListener('click', () => {
      A.state.province = '全部'; A.state.year = 2025; A.state.compare = []; A.state.highlight = null;
      A.save();
      const ps = document.getElementById('f-prov'), ys = document.getElementById('f-year');
      if (ps) ps.value = '全部'; if (ys) ys.value = '2025';
      A.syncChips(); A.emit('filter'); A.emit('compare');
      A.toast('已清除全部筛选条件');
    });
    document.getElementById('f-compare').addEventListener('click', () => { if (window.Compare) Compare.open(); });
    A.syncChips();
  };
  A.syncChips = function () {
    const box = document.getElementById('f-chips');
    if (!box) return;
    let html = '';
    if (A.state.province !== '全部') html += '<span class="chip">' + A.short(A.state.province) +
      '<button data-x="prov">×</button></span>';
    html += '<span class="chip">' + A.state.year + ' 年<button data-x="year">×</button></span>';
    A.state.compare.forEach(n => { html += '<span class="chip">' + n + '<button data-x="cmp" data-n="' + n + '">×</button></span>'; });
    box.innerHTML = html;
    box.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
      if (b.dataset.x === 'prov') { A.state.province = '全部'; const s = document.getElementById('f-prov'); if (s) s.value = '全部'; }
      else if (b.dataset.x === 'year') { A.state.year = 2025; const s = document.getElementById('f-year'); if (s) s.value = '2025'; }
      else if (b.dataset.x === 'cmp') { A.state.compare = A.state.compare.filter(n => n !== b.dataset.n); A.emit('compare'); }
      A.save(); A.syncChips(); A.emit('filter');
    }));
    const cb = document.getElementById('f-compare');
    if (cb) { cb.style.display = (A.state.compare.length >= 2 && A.state.compare.length <= 4) ? '' : 'none'; }
  };
  A.toggleCompare = function (name) {
    const i = A.state.compare.indexOf(name);
    if (i >= 0) A.state.compare.splice(i, 1); else if (A.state.compare.length < 4) A.state.compare.push(name);
    A.save(); A.syncChips(); A.emit('compare');
  };
  A.boot = async function (activeIdx, init) {
    A.loadbar.start();
    A.initShell(activeIdx);
    await A.loadAll();
    init && init();
    A.emit('filter');
    A.loadbar.done();
  };

  /* ---------- 馆详情模态 ---------- */
  /* ---------- 功能说明弹窗（导航问号） ---------- */
  A.HELP = [
    { no: '01', t: '总览', items: [
      '一屏看清 42 家样本馆的整体格局：总参观量、馆数、等级与免费开放结构。',
      '左侧地图按省汇总参观量，颜色越深越高；点省份即筛选，点圆点看该馆详情。',
      '右侧 Top15 按 2025 年参观量降序；下方柱图看各等级的免费 / 收费构成。'
    ] },
    { no: '02', t: '馆藏供给', items: [
      '看供给端：42 家馆的等级构成、藏品规模，以及藏品与到访量的对应关系。',
      '藏品 / 珍贵文物 / 陈列展览可切换；散点用对数刻度，避免秦陵等大馆把其他馆压平。',
      '点环图扇区或柱图柱身，可列出该等级的全部馆名与关键指标。'
    ] },
    { no: '03', t: '需求趋势', items: [
      '看需求端：2019—2025 七年参观量走势，2020—2022 疫情断崖已标出。',
      '左侧可勾选最多 8 家馆叠加对比；大馆量级过大时切对数轴看小馆。',
      '下方恢复率排名：2025 年到访 ÷ 2019 年到访，1.0 即回到疫前水平。'
    ] },
    { no: '04', t: '错配诊断 · 核心', items: [
      '核心页：以藏品数（供给）与到访量（需求）的 42 家中位数为界，把样本切成四象限。',
      '左上「供给不足·高需求」= 该补供给；右下「资源闲置」= 该盘活存量。',
      '上方四个圆角标签直接标出各象限家数，与下方两张名单逐条对应。',
      '点圆点看馆详情，点空白取消高亮；X / Y 轴口径可切换。'
    ] },
    { no: '05', t: '省际对比', items: [
      '9 省省级面板（2013—2022）：旅游总收入、博物馆数量、A 级以上景区数可切换。',
      '九宫格小图各省独立纵轴，只看趋势形状；按 2022 年数值降序，兼作排名。',
      '下方省份对比表给出样本馆口径的省际差异，与省级面板互为参照。'
    ] },
    { no: '', t: '多馆对比', items: [
      '在 03 / 04 页勾选 2—4 家馆，点「多馆对比」打开横向对比面板。',
      '并排对比藏品、到访、恢复率等关键指标，用于讲清「谁和谁差在哪」。'
    ] }
  ];

  A.showHelp = function (i) {
    var h = A.HELP[i];
    if (!h) return;
    var old = document.getElementById('help-root');
    if (old) old.parentNode.removeChild(old);
    var d = document.createElement('div');
    d.id = 'help-root';
    d.innerHTML = '<div class="help-mask"><div class="help">' +
      '<button class="close">×</button>' +
      '<h4>' + (h.no ? '<span class="no">' + h.no + '</span>' : '') + h.t + ' · 功能说明</h4>' +
      '<ul>' + h.items.map(function (t) { return '<li>' + t + '</li>'; }).join('') + '</ul>' +
      '<div class="ft"><button class="btn help-ok">知道了</button></div>' +
      '</div></div>';
    document.body.appendChild(d);
    function close() { if (d.parentNode) d.parentNode.removeChild(d); document.removeEventListener('keydown', esc); }
    function esc(e) { if (e.key === 'Escape') close(); }
    d.querySelector('.close').addEventListener('click', close);
    d.querySelector('.help-ok').addEventListener('click', close);
    d.querySelector('.help-mask').addEventListener('click', function (e) {
      if (e.target.classList.contains('help-mask')) close();
    });
    document.addEventListener('keydown', esc);
  };

  /* ---------- 抽屉：拖左边缘改宽度，字号随之小幅放大（上限 1.18 倍） ---------- */
  A.initModal = function (modal, defW) {
    if (!modal || modal.querySelector('.drawer-grip')) return;
    var DEF = defW || 560, MIN = 460;
    var maxW = function () { return Math.max(MIN, Math.min(920, window.innerWidth - 150)); };
    var w = parseInt(localStorage.getItem('yrm-drw'), 10);
    if (!(w >= MIN && w <= 920)) w = DEF;
    w = Math.min(w, maxW());

    function paint() {
      modal.style.setProperty('--drw', w + 'px');
      var fs = 1 + (w - 560) / 360 * 0.18;
      modal.style.setProperty('--dfs', Math.max(.94, Math.min(1.18, fs)).toFixed(3));
      var c = A._charts['dt-chart'];
      if (c) { try { c.resize(); } catch (e) { } }
    }
    paint();

    var grip = document.createElement('div');
    grip.className = 'drawer-grip';
    grip.title = '拖动调整面板宽度 · 双击复位';
    modal.insertBefore(grip, modal.firstChild);

    var drag = false, x0 = 0, w0 = 0;
    grip.addEventListener('pointerdown', function (e) {
      drag = true; x0 = e.clientX; w0 = w;
      document.body.classList.add('resizing');
      try { grip.setPointerCapture(e.pointerId); } catch (er) { }
      e.preventDefault();
    });
    grip.addEventListener('pointermove', function (e) {
      if (!drag) return;
      w = Math.max(MIN, Math.min(maxW(), w0 - (e.clientX - x0)));
      paint();
    });
    function stop(e) {
      if (!drag) return;
      drag = false;
      document.body.classList.remove('resizing');
      try { grip.releasePointerCapture(e.pointerId); } catch (er) { }
      try { localStorage.setItem('yrm-drw', String(w)); } catch (er) { }
    }
    grip.addEventListener('pointerup', stop);
    grip.addEventListener('pointercancel', stop);
    grip.addEventListener('dblclick', function () {
      w = DEF; paint(); localStorage.removeItem('yrm-drw');
      A.toast('面板宽度已复位');
    });
  };

  A.detail = function (name) {
    const m = A.museum(name);
    if (!m) return;
    const y = A.cur(m);
    const peers0 = A.museums.filter(x => x.museum !== name && x.province === m.province && x.grade === m.grade);
    const peers = peers0.length ? peers0 : A.museums.filter(x => x.museum !== name && x.grade === m.grade);
    const ext = A.EXTREME[name] ? '<div class="banner" style="margin-top:8px">⚠ 异常值口径：' + A.EXTREME[name] + '</div>' : '';
    const src = m.visits_2025_source ? '<div class="note" style="border:0;padding:0">2025 参观量来源：' + m.visits_2025_source + '</div>' : '';
    const root = document.getElementById('modal-root');
    root.innerHTML = '<div class="modal-mask"><div class="modal">' +
      '<button class="close">×</button><h3>' + name + '</h3>' +
      '<div class="kv">' +
      '<div><b>省份 / 城市</b>' + m.province + ' · ' + m.city + '</div>' +
      '<div><b>经纬度（GCJ-02）</b>' + A.fmt1(m.lon) + '，' + A.fmt1(m.lat) + '</div>' +
      '<div><b>质量等级</b>' + m.grade + '</div>' +
      '<div><b>免费开放</b>' + m.free + '</div>' +
      '<div><b>藏品（' + A.state.year + ' 年）</b>' + A.fmtInt(y.collections) + ' 件</div>' +
      '<div><b>珍贵文物</b>' + A.fmtInt(y.relics) + ' 件</div>' +
      '<div><b>陈列展览</b>' + A.fmtInt(y.exhibits) + ' 个</div>' +
      '<div><b>到访（' + A.state.year + ' 年）</b>' + A.fmt1(y.visits) + ' 万人次</div>' +
      '<div><b>恢复率 2025/2019</b>' + A.fmtPct(m.recovery_2025_vs_2019) + '</div>' +
      '<div><b>恢复率 2023/2019</b>' + A.fmtPct(m.recovery_2023_vs_2019) + '</div>' +
      '<div><b>疫情前（2019）</b>' + A.fmt1(m.visits_2019) + ' 万人次</div>' +
      '<div><b>2025 年</b>' + A.fmt1(m.visits_2025) + ' 万人次</div>' +
      '</div>' + ext + src +
      '<div class="chart sm" id="dt-chart"></div>' +
      '<div class="note">指标：年参观量（万人次）｜' + A.SOURCE + '｜2020—2022 为疫情期，不可与 2019 直接比较</div>' +
      '<h3 style="margin-top:10px">同省同等级对标</h3>' +
      '<table><tr><th>馆名</th><th>省</th><th class="num">藏品(件)</th><th class="num">' + A.state.year + ' 到访(万人次)</th><th class="num">恢复率 2025/2019</th></tr>' +
      peers.map(p => { const pr = A.cur(p); return '<tr><td><a href="javascript:void(0)" data-m="' + p.museum + '">' + p.museum + '</a></td><td>' + A.short(p.province) + '</td><td class="num">' + A.fmtInt(pr.collections) + '</td><td class="num">' + A.fmt1(pr.visits) + '</td><td class="num">' + A.fmtPct(p.recovery_2025_vs_2019) + '</td></tr>'; }).join('') +
      '</table>' +
      '<div class="note" style="border:0;padding:0;margin-top:6px">' + A.SOURCE + '｜' + A.DECL + '</div>' +
      '</div></div>';
    A.initModal(root.querySelector('.modal'));
    root.querySelector('.close').addEventListener('click', A.closeDetail);
    root.querySelector('.modal-mask').addEventListener('click', e => { if (e.target.classList.contains('modal-mask')) A.closeDetail(); });
    root.querySelectorAll('a[data-m]').forEach(a => a.addEventListener('click', () => A.detail(a.dataset.m)));
    A.ensureEcharts(() => {
      const c = A.mk('dt-chart');
      const rows = A.yearly.filter(r => r.museum === name).sort((a, b) => a.year - b.year);
      c.setOption({
        tooltip: A.tip('万人次', '2020—2022 疫情期'),
        grid: { left: 46, right: 16, top: 30, bottom: 28 },
        xAxis: { type: 'category', data: rows.map(r => r.year + ''), axisLabel: { color: '#8A7B62' } },
        yAxis: { type: 'value', name: '万人次', axisLabel: { color: '#8A7B62' } },
        series: [{ type: 'line', name: '年参观量', data: rows.map(r => r.visits),
          itemStyle: { color: '#6B4F3A' }, lineStyle: { width: 2 }, symbolSize: 7,
          label: { show: true, fontSize: 10, color: '#6B4F3A', formatter: p => A.fmt1(p.value) } }]
      }, true);
    });
  };
  A.closeDetail = function () { const root = document.getElementById('modal-root'); if (root) root.innerHTML = ''; };
})();
