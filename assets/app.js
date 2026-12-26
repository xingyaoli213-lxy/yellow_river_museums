/* app.js — 公共逻辑：数据加载（fetch 优先 / data.js 回退）、筛选状态、联动、图注、馆详情 */
(function () {
  'use strict';
  const A = {};
  window.App = A;

  /* ---------- 常量 ---------- */
  /* 数据来源不再逐图重复（五页同源，重复五遍只是噪音）：统一收进侧栏「数据来源与口径」弹窗 */
  A.SOURCE = '数据来源：黄河流域特辑数据集 / 各省统计年鉴与文旅公报 / 博物馆官网';
  A.DECL = '描述性统计与相关分析；因果结论需进一步验证';
  A.VERSION = 'v1.1（2026-12）';
  /* 结论边界：平台（数据来源与口径弹窗）与分析简报共用同一套 5 条，避免各页措辞不一致 */
  A.BOUNDARIES = [
    '样本为黄河流域 9 省 42 家样本馆（2019—2025 年），约占流域 9 省 2,750 家博物馆的 1.5%，不是全量普查，结论不外推为省域全貌。',
    '四象限分界固定取 42 家全量中位数，不随筛选变化；筛选后的子样本家数少时（如山西 2 家、收费馆 5 家、n＜10）只作参照，不单独下结论。',
    '指标为描述性统计与相关分析，不能推出因果（例如收费馆客流更高，不代表收费带来客流）。',
    '2020 年珍贵文物整列缺失、2025 年部分参观量为公开值未二次核实；极端值保留原值并标注，不与相邻年份强行拉齐。',
    '平台不含预算、票价收入、展陈面积等成本与投入数据；「补供给 / 盘活存量」只给方向，不涉及具体政策与金额。'
  ];
  /* 导出文件名用的日期标签（YYYYMMDD） */
  A.dateTag = function () { var d = new Date(), z = function (n) { return (n < 10 ? '0' : '') + n; }; return d.getFullYear() + z(d.getMonth() + 1) + z(d.getDate()); };
  A.GRADES = ['一级', '二级', '三级', '未定级'];
  /* 三级与未定级原来偏浅，在米白底上几乎看不见散点；各加深一档，保持同一色系 */
  A.GRADE_COLOR = { '一级': '#6B4F3A', '二级': '#C8A45C', '三级': '#6E8C93', '未定级': '#A29A8D' };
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
  /* 城市去省份前缀（省份已单独成列 / 已写在前）：『陕西西安』→『西安』、『内蒙古呼和浩特』→『呼和浩特』 */
  A.cityOf = function (m) {
    const c = String((m && m.city) || '').trim();
    const p = A.short((m && m.province) || '');
    if (p && c.indexOf(p) === 0 && c.length > p.length) return c.slice(p.length).replace(/^[·\-\s]+/, '');
    return c;
  };

  /* ---------- 状态（localStorage 跨页同步） ---------- */
  const KEY = 'yrm-filters';
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { saved = {}; }
  A.state = { province: '全部', year: 2025, compare: [], highlight: null, q: '' };
  if (saved.province) A.state.province = saved.province;
  if (saved.year && +saved.year >= 2019 && +saved.year <= 2025) A.state.year = +saved.year;
  if (Array.isArray(saved.compare)) A.state.compare = saved.compare;
  if (typeof saved.q === 'string') A.state.q = saved.q;
  A.bus = new EventTarget();
  A.emit = (t, d) => A.bus.dispatchEvent(new CustomEvent(t, { detail: d }));
  A.on = (t, f) => A.bus.addEventListener(t, e => f(e.detail));
  // highlight 为页内瞬时交互状态，不随 localStorage 跨页持久化
  A.save = () => { try { const st = Object.assign({}, A.state); st.highlight = null;
    localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) { } };

  /* ---------- 过滤条能力（按页裁剪） ----------
     三态：'on' 正常可用；'lock' 显示但禁用（本页口径固定）；'off' 不渲染，chips 也不同步显示。
     页面在自己的 A.boot 之前赋值，例如 A.filterCfg = { prov:'off', year:'lock' }。
     可选 yearLabel 覆盖年份标签文字，用于说明该筛选只作用于局部（如 05 页只影响底部对比表）。
     目的：不留"点了没反应"的控件——05 页省级面板用不到省份/搜索，03 页七年趋势用不到年份。*/
  A.filterCfg = { q: 'on', prov: 'on', year: 'on' };

  /* ---------- 格式化 ---------- */
  A.fmt1 = v => (v === null || v === undefined || isNaN(v)) ? '—' : (+v).toFixed(1);
  A.fmtPct = v => (v === null || v === undefined || isNaN(v)) ? '—' : (v * 100).toFixed(1) + '%';
  A.fmtInt = v => (v === null || v === undefined || isNaN(v)) ? '—' : Math.round(v).toLocaleString('zh-CN');
  A.median = arr => { const s = arr.slice().sort((a, b) => a - b); const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  /* Spearman 秩相关：只反映「单调同向/反向」的强弱，不要求线性，也不含因果含义。
     并列值取平均秩，与 SPSS 口径一致。样本少于 4 个返回 null（无意义）。 */
  A.spearman = function (xs, ys) {
    const n = xs.length;
    if (n < 4) return null;
    const rank = arr => {
      const idx = arr.map((v, i) => i).sort((a, b) => arr[a] - arr[b]);
      const r = new Array(n);
      let i = 0;
      while (i < n) {
        let j = i;
        while (j + 1 < n && arr[idx[j + 1]] === arr[idx[i]]) j++;
        const avg = (i + j) / 2 + 1;
        for (let k = i; k <= j; k++) r[idx[k]] = avg;
        i = j + 1;
      }
      return r;
    };
    const a = rank(xs), b = rank(ys);
    const ma = a.reduce((s, v) => s + v, 0) / n, mb = b.reduce((s, v) => s + v, 0) / n;
    let num = 0, da = 0, db = 0;
    for (let i = 0; i < n; i++) {
      num += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) * (a[i] - ma); db += (b[i] - mb) * (b[i] - mb);
    }
    return (da > 0 && db > 0) ? num / Math.sqrt(da * db) : null;
  };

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
  /* 关键词：馆名 / 城市 / 省份，不区分大小写；省份下拉与关键词是「与」关系。
     加省份匹配是因为实际使用中"搜陕西"远比"选省份下拉"顺手——否则搜"陕西"只会命中陕西历史博物馆一家，
     看起来像筛选没生效。 */
  A.matchQ = (m, q) => {
    if (!q) return true;
    const k = q.toLowerCase();
    return String(m.museum || '').toLowerCase().indexOf(k) >= 0
      || String(m.city || '').toLowerCase().indexOf(k) >= 0
      || String(m.province || '').toLowerCase().indexOf(k) >= 0;
  };
  A.filtered = () => {
    const q = (A.state.q || '').trim();
    return A.museums.filter(m =>
      (A.state.province === '全部' || m.province === A.state.province) && A.matchQ(m, q));
  };
  /* 仅按省份过滤（忽略关键词）——用于「搜索无结果」时给出补救提示 */
  A.filteredProv = () => A.state.province === '全部' ? A.museums
    : A.museums.filter(m => m.province === A.state.province);
  A.pop = (provinceFull, y) => { const p = A.popMap[provinceFull]; return p && p.values ? p.values[y] : null; };
  A.popNote = provinceFull => { const p = A.popMap[provinceFull]; return p ? (p.note || '') + (p.source ? '｜来源：' + p.source : '') : ''; };

  /* ---------- ECharts：本地 vendor 优先，CDN 兜底 ---------- */
  A._charts = {};
  A._ecQ = [];
  A._ecLoad = null;   // 正在加载时共用同一个 Promise：重复调用不再插第二个 <script>
  A._ecStart = function () {
    if (A._ecLoad) return A._ecLoad;
    A._ecLoad = new Promise(function (res, rej) {
      const urls = ['assets/vendor/echarts.min.js',
        'https://cdn.jsdelivr.net/npm/echarts@5.5.1/dist/echarts.min.js',
        'https://unpkg.com/echarts@5.5.1/dist/echarts.min.js'];
      (function next(i) {
        if (i >= urls.length) {
          document.body.insertAdjacentHTML('beforeend',
            '<div style="padding:20px;color:#B04A3A">ECharts 加载失败：请检查网络，或将 echarts.min.js 放入 assets/vendor/ 后刷新</div>');
          rej(new Error('echarts load failed')); return;
        }
        const s = document.createElement('script');
        s.src = urls[i];
        s.onload = function () { res(); };
        s.onerror = function () { next(i + 1); };
        document.head.appendChild(s);
      })(0);
    });
    return A._ecLoad;
  };
  A.ensureEcharts = function (cb) {
    if (window.echarts) { if (cb) cb(); return; }
    if (cb) A._ecQ.push(cb);
    if (A._ecLoad) return;
    A._ecStart().then(function () {
      const fs = A._ecQ.splice(0);
      fs.forEach(function (f) { try { f(); } catch (e) { console.error(e); } });
    }, function () {
      A._ecLoad = null;
      if (A.toast) A.toast('图表组件加载失败：请确认 assets/vendor/echarts.min.js 存在（或刷新重试）', 4200);
    });
  };
  /* 等 ECharts 库加载并解析完（供首屏渲染用：先把约 1 MB 的库准备好，再等首屏可见后 setOption，入场动画才看得见） */
  A.echartsReady = function () {
    if (window.echarts) return Promise.resolve();
    return new Promise(function (res) {
      A.ensureEcharts(function () { res(); });
      setTimeout(res, 4000); // 加载失败也不让首屏一直空着（ensureEcharts 已给出错误提示）
    });
  };
  /* 窄屏判定：按图表容器实测宽度而非 window.innerWidth——侧栏折叠加宽后窗口仍窄，但图表已经够宽 */
  A.narrow = function (domId) {
    const el = document.getElementById(domId);
    return !!(el && el.clientWidth && el.clientWidth < 520);
  };
  /* 画布分辨率：至少 2 倍超采样（1 倍时放大就糊）；浏览器缩放改的是 window.devicePixelRatio，
     但 canvas 的 dpr 在 init 时写死，必须按新值重建实例，见 A.reflowDpr。 */
  A.DPR_FLOOR = 2;
  A.effDpr = function () { return Math.max(A.DPR_FLOOR, window.devicePixelRatio || 1); };
  A._dprEff = A.effDpr();
  A.mk = function (domId) {
    const el = document.getElementById(domId); if (!el) return null;
    let c = A._charts[domId];
    if (c && !c.isDisposed()) {
      const dom = c.getDom();
      if (dom && dom.isConnected) return c; // 图表 DOM 仍在页面中：复用
      c.dispose(); // 模态关闭后旧 DOM 已移除：重建
    }
    /* devicePixelRatio 显式传入：zrender 的图层 dpr 只在创建实例时读一次，
       默认拿的是当时的 window.devicePixelRatio（多为 1）。浏览器放大后，canvas 位图仍是低分辨率，
       再由 CSS 拉大 → 整张图发虚。这里至少按 2 倍超采样，放大到 200% 仍然锐利；
       超过 2 倍的缩放由 A.reflowDpr 按新 dpr 重建实例兜底。 */
    c = echarts.init(el, null, { devicePixelRatio: A.effDpr() }); A._charts[domId] = c;
    A.syncAR(domId); // 记录屏幕宽高比（打印时按纸面宽度等比缩放、居中，见 style.css @media print）
    // 容器尺寸变化（栅格重排 / 侧栏折叠 / 字体加载）时自动校正 canvas，避免按旧宽度绘制导致图形溢出
    if (window.ResizeObserver) {
      let w = el.clientWidth, h = el.clientHeight;
      const ro = new ResizeObserver(function () {
        if (c.isDisposed()) { ro.disconnect(); return; }
        if (el.clientWidth !== w || el.clientHeight !== h) {
          w = el.clientWidth; h = el.clientHeight;
          try { c.resize(); } catch (e) { }
          A.syncAR(domId);
        }
      });
      ro.observe(el);
    }
    return c;
  };
  /* 把图表的当前宽高比写到容器 CSS 变量 --car 上（供打印样式用：aspect-ratio:var(--car)）。
     屏幕上的 canvas 是固定像素尺寸；到 A4 纸面容器变窄时，打印样式按这个比例算容器高度，
     画 canvas 铺满整格 → 图表在所在板块居中、不偏左、不越界、不压下方图注。 */
  A.syncAR = function (domId) {
    const el = document.getElementById(domId), c = A._charts[domId];
    if (!el || !c || (c.isDisposed && c.isDisposed())) return;
    const w = el.clientWidth || (c.getWidth ? c.getWidth() : 0);
    const h = el.clientHeight || (c.getHeight ? c.getHeight() : 0);
    if (w > 0 && h > 0) el.style.setProperty('--car', w + ' / ' + h);
  };
  /* 入场动画：条形从基线生长、折线自左向右绘出。切换指标、勾选馆时图是「画出来」的，
     而不是瞬间跳到终值。高亮联动会整页重绘，重绘时不播动画（否则每点一次图，所有点都重飞一遍），
     由 A._animOff 在 emit('highlight') 期间置位；页面初始化与筛选仍走动画。 */
  A.set = function (domId, opt) {
    const c = A.mk(domId);
    if (c && opt) {
      if (opt.animation === undefined) opt.animation = !A._animOff;
      if (opt.animation) {
        if (opt.animationDuration === undefined) opt.animationDuration = 680;
        if (opt.animationEasing === undefined) opt.animationEasing = 'cubicOut';
      }
      A._opts[domId] = opt; // 供打印前把动画推到终态
    }
    if (c) c.setOption(opt, true);
    /* 折线由 A.drawLine 逐段画出（ECharts 自身不做描边动画，折线会一次性到位） */
    if (c && opt && !opt.geo && !A._animOff && !A._noDraw &&
      (opt.series || []).some(s => s && s.type === 'line' && s.data && s.data.length > 1)) {
      requestAnimationFrame(function () { A.drawLine(domId); });
    }
    return c;
  };
  A._opts = {};
  /* 折线「画出来」：用超长虚线 + 偏移量做描边动画，线条沿路径逐渐延伸；
     线两端各留 1.2 倍路径长的虚线段，偏移归零时整条线恰好完整。
     ECharts 自带的入场动画只让散点淡入，折线仍是一次性出现，所以单独补这一层。 */
  A.drawLine = function (domId, dur) {
    const c = A._charts[domId];
    if (!c || c.isDisposed() || A._noDraw) return;
    const zr = c.getZr();
    zr.storage.getDisplayList(true).forEach(function (el) {
      if (el.type !== 'ec-polyline' || el.__drawn) return;
      const pts = el.shape && el.shape.points;
      if (!pts || pts.length < 4) return;
      let L = 0;
      for (let i = 2; i < pts.length; i += 2) {
        const dx = pts[i] - pts[i - 2], dy = pts[i + 1] - pts[i - 1];
        L += Math.sqrt(dx * dx + dy * dy);
      }
      if (!L) return;
      el.__drawn = 1;
      const len = L * 1.25;
      el.style.lineDash = [len, len];
      el.style.lineDashOffset = len;
      el.dirtyStyle();
      el.animate('style', false).when(dur || 760, { lineDashOffset: 0 }).start();
    });
    zr.refresh();
  };
  A.bindClick = function (domId, cb) { const c = A._charts[domId]; if (c) { c.off('click'); c.on('click', cb); } };
  /* 打印：不做 resize、不取位图。canvas 由 CSS 按纸宽等比缩放，肉眼看不出差别；
     而 beforeprint 里 resize 会把 geo 地图的 canvas 清空、重绘又赶不上 Chrome 取快照，
     结果就是「打印出来只有地图空白一片」（2026-12-09 实测对比确认）。 */
  /* 打印前把入场动画直接推到终态：纸面若截在动画第 0 帧，图形会是空的（本次实测散点整幅空白）。
     只重设选项（animation:false），不做 resize —— resize 会清空 geo 画布，是第 11 批踩过的坑。 */
  window.addEventListener('beforeprint', function () {
    A._noDraw = true; // 纸面不要截到描边动画的中途
    Object.keys(A._charts).forEach(function (id) {
      const c = A._charts[id], o = A._opts[id];
      if (!c || c.isDisposed() || !o) return;
      /* 地理坐标系（地图页）不能在打印前重设：canvas 会被清空，快照拿到的是空白地图 */
      if (o.geo) return;
      try { c.setOption(Object.assign({}, o, { animation: false }), true); } catch (e) { }
    });
  });
  window.addEventListener('afterprint', function () { A._noDraw = false; });
  window.addEventListener('resize', () => {
    A.reflowDpr(); // 缩放窗口（浏览器 Ctrl+± 也会触发）时 dpr 变了就重建画布
    Object.keys(A._charts).forEach(id => {
      const c = A._charts[id];
      try { c.resize(); } catch (e) { }
      A.syncAR(id);
    });
    Object.values(A._badgeFns || {}).forEach(f => { try { f(); } catch (e) { } }); // 空态徽标重新定位
  });

  /* ---------- 清晰度：devicePixelRatio 变化 → 按新 dpr 重建全部图表实例 ----------
     zrender 的 painter / layer 各自缓存创建时的 dpr，chart.resize() 只改 CSS 尺寸、
     不改位图分辨率，所以「放大后发虚」只能靠重建实例解决（echarts.init 会重新读 dpr）。
     重建用页面已有的 render（A.emit('filter') 走全量重绘），并按 A.state 复原筛选与高亮，
     重绘期间关掉入场动画，避免整页重播。 */
  A.reflowDpr = function () {
    if (A._noDraw) return; // 打印中（beforeprint 期间）不重建，免得纸面截到空图
    const d = A.effDpr();
    if (Math.abs(d - A._dprEff) < 0.01) return;
    A._dprEff = d;
    Object.keys(A._charts).forEach(function (id) {
      const c = A._charts[id];
      if (c && !c.isDisposed()) { try { c.dispose(); } catch (e) { } }
      delete A._charts[id];
    });
    A._animOff = true;
    try {
      A.emit('filter');
      if (window.Compare) A.emit('compare');
    } finally { A._animOff = false; }
    /* 打开着的抽屉里也有图：页面重绘不管抽屉，这里按原内容重建一次 */
    if (document.getElementById('cp-radar') && window.Compare) {
      try { window.Compare.open(); } catch (e) { }
    } else if (document.getElementById('dt-chart') && A._detailName) {
      try { A.detail(A._detailName); } catch (e) { }
    }
    Object.values(A._badgeFns || {}).forEach(f => { try { f(); } catch (e) { } });
  };
  /* 缩放浏览器、把窗口拖到另一块缩放比例不同的屏，都会改 dpr；matchMedia 每变一次要重新注册 */
  A.watchDpr = function () {
    if (!window.matchMedia) return;
    let mq;
    try { mq = window.matchMedia('(resolution: ' + (window.devicePixelRatio || 1) + 'dppx)'); } catch (e) { return; }
    const onChange = function () {
      if (mq.removeEventListener) mq.removeEventListener('change', onChange);
      A.reflowDpr();
      A.watchDpr();
    };
    if (mq.addEventListener) mq.addEventListener('change', onChange);
  };
  A.watchDpr();

  /* ---------- tooltip / 图注 ---------- */
  // value 为 [名称, 数值]；extra 追加口径备注
  A.tip = function (unit, extra) {
    return { trigger: 'item', formatter: p => {
      let name = p.name, v = p.value;
      if (Array.isArray(p.value) && typeof p.value[0] === 'string') { name = p.value[0]; v = p.value[1]; }
      if (typeof v === 'object' && v !== null) v = v[1] !== undefined ? v[1] : '';
      const val = (Array.isArray(v)) ? v.map(x => A.fmt1(x)).join('，') : (typeof v === 'number' ? A.fmt1(v) : v);
      return '<b>' + name + '</b><br>' + (p.seriesName || '') + '：' + val + ' ' + unit +
        (extra ? '<br><span style="font-size:12px;color:#6E6049">' + extra + '</span>' : '');
    } };
  };
  A.note = function (id, html) { const el = document.getElementById(id); if (el) el.innerHTML = html; };
  /* 图注统一两行：指标（这张图画的是什么）+ 口径（算法、限定、坑）。来源见侧栏「数据来源与口径」 */
  A.noteHtml = (metric, extra) =>
    '<span class="note-l"><b>指标</b>' + metric + '</span>' +
    '<span class="note-l"><b>口径</b>' + (extra || A.DECL) + '</span>';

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
    A._animOff = true;
    try { A.emit('highlight'); } finally { A._animOff = false; }
  };
  A.clearHighlight = function () {
    if (A.state.highlight !== null) {
      A.state.highlight = null;
      A._animOff = true;
      try { A.emit('highlight'); } finally { A._animOff = false; }
    }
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
  /* 只摘掉「上一次我们挂的那一个」空白点击处理器。
     原来写 zr.off('click') 会把 ECharts 自己注册在 zr 上的 click 派发一并清掉，
     于是 c.on('click') 永远不触发——表现为「点圆点没反应、进不去详情」。 */
  A._blankH = {};
  A.bindBlankClear = function (domId) {
    const c = A._charts[domId]; if (!c) return;
    const zr = c.getZr();
    if (A._blankH[domId]) zr.off('click', A._blankH[domId]);
    const h = e => { if (!e.target) A.clearHighlight(); };
    A._blankH[domId] = h;
    zr.on('click', h);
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
        '</table>' : '<p style="color:#6E6049;font-size:12.5px;padding:6px 0">当前筛选下该等级无样本。</p>') +
      '<div class="note" style="border:0;padding:0;margin-top:6px">' + A.DECL + '</div>' +
      '</div></div>';
    if (A._release) { try { A._release(); } catch (e0) { } A._release = null; }
    A.initModal(root.querySelector('.modal'), 640);
    A._release = A.trapFocus(root.querySelector('.modal'));
    root.querySelector('.close').addEventListener('click', A.closeDetail);
    root.querySelector('.modal-mask').addEventListener('click', e => { if (e.target.classList.contains('modal-mask')) A.closeDetail(); });
    root.querySelectorAll('a[data-m]').forEach(a => a.addEventListener('click', () => A.detail(a.dataset.m)));
  };

  /* 空态说明：统一写在图表下方一行小字。
     原来画在图内（柱顶、环心）会和「N 家样本」「0 家」标签叠在一起，换任何宽度都难保不压住。 */
  A._badgeFns = {};
  A.emptyNote = function (domId, empties, txt) {
    const el = document.getElementById(domId); if (!el) return;
    const box = el.parentNode;
    const old = box.querySelector('.pie-empty');
    if (old) box.removeChild(old);
    const c = A._charts[domId];
    if (c && !c.isDisposed()) c.setOption({ graphic: [] }, { replaceMerge: ['graphic'] });
    if (!empties || !empties.length) return;
    const p = document.createElement('p');
    p.className = 'pie-empty';
    p.textContent = txt || ('当前筛选下无样本：' + empties.join('、'));
    box.insertBefore(p, el.nextSibling);
  };
  A.pieBadges = function (domId, empties) {
    A.emptyNote(domId, empties,
      '当前筛选下无样本等级：' + (empties || []).join('、') + '（环图只统计有样本的等级）');
  };
  /* 柱图空等级：0 值柱没有高度，柱顶标签与图内徽标会互相叠字，改为柱图下方一行说明 */
  A.barBadges = function (domId, empties) {
    A.emptyNote(domId, empties,
      '当前筛选下无样本等级：' + (empties || []).join('、') + '（对应柱位为空）');
  };

  /* ---------- 页面外壳：导航 + 筛选条 ---------- */
  A.PAGES = [['index.html', '01 总览', '整体格局：馆数、参观量、等级与免费结构'],
    ['collection.html', '02 馆藏供给', '各家馆底子，藏品 / 珍贵文物 / 展览可切换'],
    ['demand.html', '03 需求趋势', '参观量如何变化、疫情后各馆恢复速率'],
    ['gap.html', '04 错配诊断', '供需四象限分析定位'],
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
        '<img class="hdr-seal" src="assets/hdr-icon.png" alt="" width="36" height="36" aria-hidden="true">' +
        '<div class="hdr-main"><div class="hdr-t">黄河流域博物馆供需错配诊断分析平台</div></div>' +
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
        '<div class="ftr-in"><span>5 个主模块 + 1 个下钻功能 · 李星瑶 · 黄敏敏</span><span class="ftr-ver" title="平台版本">' + A.VERSION + '</span></div>';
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

  /* ===== 通用空数据态 =====
     用法：在渲染函数最前面写
       if (A.empty('容器id', 有数据 ? null : A.EMPTY_ALL)) return;
     传 null → 移除遮罩、返回 false（继续正常渲染）
     传对象 → 清空图表 + 盖遮罩、返回 true（调用方直接 return）
     cfg: { t 主文案, s 副文案, btn 按钮文字, onBtn 点击回调 } */
  A.EMPTY_BASE = {
    t: '当前筛选下没有馆',
    s: '换一个省份、放宽等级或免费开放条件，或点顶部「一键清除」还原 42 家全量'
  };
  /* 空态文案按「为什么空」区分：有关键词时是搜索无命中，没有关键词时是筛选组合本身为空。
     两者混用会让人以为数据缺失。A.EMPTY_ALL 用 getter 暴露，8 处调用点无需改动。 */
  A.emptyCfg = function () {
    const q = (A.state.q || '').trim();
    if (!q) return A.EMPTY_BASE;
    return {
      t: '没有找到与「' + q + '」匹配的馆',
      s: '试试更换关键词（馆名 / 城市 / 省份），或清除搜索词查看当前筛选下的 ' + A.filteredProv().length + ' 家馆',
      btn: '清除搜索词',
      onBtn: function () { A.setSearch(''); }
    };
  };
  Object.defineProperty(A, 'EMPTY_ALL', {
    get: function () { return A.emptyCfg(); },
    configurable: true
  });
  A.empty = function (domId, cfg) {
    var el = document.getElementById(domId);
    if (!el) return false;
    var mask = null;
    for (var i = 0; i < el.children.length; i++) {
      if (el.children[i].className === 'empty-mask') { mask = el.children[i]; break; }
    }
    if (!cfg) {
      if (mask && mask.parentNode) mask.parentNode.removeChild(mask);
      return false;
    }
    // 清掉上一次残留的图形，避免透过遮罩隐约看到旧数据
    var c = A._charts[domId];
    if (c && !c.isDisposed()) { try { c.clear(); } catch (e) { } }
    if (!mask) {
      if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
      mask = document.createElement('div');
      mask.className = 'empty-mask';
      el.appendChild(mask);
    }
    var html = '<div class="em-t">' + (cfg.t || '当前条件下没有数据') + '</div>';
    if (cfg.s) html += '<div class="em-s">' + cfg.s + '</div>';
    if (cfg.btn) html += '<button type="button" class="em-btn">' + cfg.btn + '</button>';
    mask.innerHTML = html;
    if (cfg.btn && cfg.onBtn) mask.querySelector('.em-btn').onclick = cfg.onBtn;
    return true;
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

  /* ---------- 侧栏：固定统一标准宽度（由 ui.css 的 --sbw 控制，各模块页完全一致） ----------
     早先支持拖拽调宽并把宽度记在 localStorage，不同时间拖出的宽度不同，导致各模块页版式大小不一，
     这里去掉拖拽与记忆，统一成一套标准。 */
  /* 分析简报入口：带着当前的省份 / 关键词筛选过去，避免从筛选视图点开又回到全量；
     已勾多馆对比（1—4 家）时优先带「案例馆」范围（V26.4），直接出一份案例馆对照报告。 */
  A.reportUrl = function () {
    var cmp = (A.state.compare || []).filter(function (n) { return A.byMuseum && A.byMuseum[n]; }).slice(0, 4);
    if (cmp.length) return 'report.html?scope=' + encodeURIComponent('case:' + cmp.join('|'));
    var parts = [];
    if (A.state.province && A.state.province !== '全部') parts.push('scope=' + encodeURIComponent('prov:' + A.state.province));
    if (A.state.q) parts.push('q=' + encodeURIComponent(A.state.q));
    return 'report.html' + (parts.length ? '?' + parts.join('&') : '');
  };
  A.initShell = function (activeIdx) {
    A.renderChrome();
    const nav = document.getElementById('nav');
    try { localStorage.removeItem('yrm-sbw'); } catch (e0) { }   /* 清掉旧版拖拽宽度记忆，保证各页标准一致 */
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
      nav.innerHTML = '<div class="nav-grp">主模块</div><div class="nav">' + items + '</div>' +
        '<div class="nav-grp">下钻</div><div class="nav">' +
        '<a class="sub" id="nav-cmp" href="gap.html" title="勾选 2—4 家馆后点此直接对比；未勾选则带你到 04 页去勾">多馆对比' +
        '<span class="sub-n" id="nav-cmp-n">2—4 家</span>' +
        '<span class="q" data-i="5" title="功能说明" role="button">?</span></a></div>' +
        '<div class="nav-grp">说明</div><div class="nav">' +
        '<a class="sub" id="nav-tour" href="index.html?tour=1" title="在真实页面上带你点一遍平台怎么用（随时可退出、可重看）">平台导览' +
        '<span class="sub-n">实景引导</span></a>' +
        '<a class="sub" id="nav-src" href="javascript:void(0)" title="样本口径、数据来源、异常值处理">数据来源与口径</a></div>';
      nav.addEventListener('click', function (e) {
        var q = e.target.closest ? e.target.closest('.q') : null;
        if (!q) return;
        e.preventDefault(); e.stopPropagation();
        A.showHelp(+q.dataset.i);
      });
      /* 「多馆对比」不是页面，是弹窗：原来写成 href="demand.html"，点过去既没有勾选框也没有已选对象，
         属于假控件。这里改成真动作——够 2 家就开弹窗；不够就说清去哪勾，并把人送到 04 页。 */
      var src = document.getElementById('nav-src');
      if (src) src.addEventListener('click', function (e) { e.preventDefault(); A.showSources(); });
      var cl = document.getElementById('nav-cmp');
      if (cl) cl.addEventListener('click', function (e) {
        if (e.target.closest && e.target.closest('.q')) return;
        e.preventDefault();
        var n = A.state.compare.length;
        if (n >= 2 && window.Compare) { Compare.open(); return; }
        var onGap = location.pathname.indexOf('gap.html') >= 0;
        A.toast(n === 1 ? '已选 1 家 · 再勾 1 家才能对比（到下方名单里勾）'
          : (onGap ? '在下面两张名单里勾选 2—4 家，再点这里' : '要到「04 错配诊断」的名单里勾选 2—4 家，已带你过去'));
        if (!onGap) setTimeout(function () { location.href = 'gap.html'; }, 1200);
      });
    }
    const fb = document.getElementById('filter-bar');
    if (!fb) return;
    /* 按页裁剪：q/prov/year 三态见 A.filterCfg */
    const FC = A.filterCfg || {};
    const fOn = k => (FC[k] || 'on') !== 'off';
    const fLock = k => (FC[k] || 'on') === 'lock';
    const qOff = !fOn('q') || A.pageNoSearch;
    const provOpts = ['全部'].concat(Object.keys(FULL2SHORT)).map(p =>
      '<option value="' + p + '"' + (A.state.province === p ? ' selected' : '') + '>' + (p === '全部' ? '全部省份' : A.short(p)) + '</option>').join('');
    const yrOpts = A.YEARS.map(y => '<option value="' + y + '"' + (A.state.year === y ? ' selected' : '') + '>' + y + ' 年</option>').join('');
    const qv = (A.state.q || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    fb.innerHTML =
      (qOff ? '' : '<input id="f-q" class="f-q" type="search" placeholder="搜索馆名 / 城市 / 省份" value="' + qv + '" autocomplete="off">') +
      (fOn('prov') ? '<label>省</label><select id="f-prov">' + provOpts + '</select>' : '') +
      (fOn('year') ? '<label>' + (FC.yearLabel || '年') + (fLock('year') ? '<em class="f-lock">固定</em>' : '') +
        '</label><select id="f-year">' + yrOpts + '</select>' : '') +
      '<span id="f-chips"></span>' +
      '<button class="btn" id="f-compare" style="display:none">多馆对比</button>' +
      '<span class="exp-wrap"><button class="btn" id="f-exp">导出 ▾</button>' +
      '<span class="exp-menu" id="f-exp-menu">' +
      '<button type="button" data-a="csv">明细数据（CSV）</button>' +
      '<button type="button" data-a="png">本页图表（PNG）</button>' +
      '<button type="button" data-a="report">分析简报（可打印）</button>' +
      '<button type="button" data-a="print">打印本页 / 存 PDF</button></span></span>' +
      '<button class="btn" id="f-clear">一键清除</button>';
    const qi = document.getElementById('f-q');
    let qTimer = null;
    if (qi) {
      qi.addEventListener('input', () => {
        clearTimeout(qTimer);
        qTimer = setTimeout(() => A.setSearch(qi.value, true), 220);
      });
      qi.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); clearTimeout(qTimer); A.setSearch(qi.value); }
        if (e.key === 'Escape') { qi.value = ''; A.setSearch('', true); }
      });
    }
    const expBtn = document.getElementById('f-exp'), expMenu = document.getElementById('f-exp-menu');
    expBtn.addEventListener('click', e => {
      e.stopPropagation();
      expMenu.classList.toggle('on');
    });
    expMenu.addEventListener('click', e => {
      const b = e.target.closest('button[data-a]');
      if (!b) return;
      expMenu.classList.remove('on');
      if (b.dataset.a === 'csv') A.exportCsv();
      else if (b.dataset.a === 'png') A.exportPng();
      else if (b.dataset.a === 'report') { location.href = A.reportUrl(); }
      else if (b.dataset.a === 'print') window.print();   // @media print 里已去掉侧栏/控件，只留条件标签与图表
    });
    document.addEventListener('click', () => expMenu.classList.remove('on'));
    const fp = document.getElementById('f-prov');
    if (fp) fp.addEventListener('change', e => {
      A.state.province = e.target.value; A.save(); A.syncChips(); A.emit('filter');
      const n = A.filtered().length;
      A.toast(e.target.value === '全部' ? '已显示全部省份 · ' + n + ' 家馆'
        : '已切换到 ' + A.short(e.target.value) + (n ? ' · ' + n + ' 家馆' : ' · 暂无样本馆'));
    });
    const fy = document.getElementById('f-year');
    if (fy) {
      // 本页口径锁死（如 04 四象限固定 2025）：显示但禁用，并说明原因，避免"点了没反应像坏了"
      if (fLock('year')) { fy.disabled = true; fy.title = '本页指标口径固定 ' + A.state.year + ' 年，不随筛选变化'; }
      fy.addEventListener('change', e => {
        A.state.year = +e.target.value; A.save(); A.syncChips(); A.emit('filter');
        A.toast('指标年份已切到 ' + A.state.year + ' 年');
      });
    }
    document.getElementById('f-clear').addEventListener('click', () => {
      A.state.province = '全部'; A.state.year = 2025; A.state.compare = []; A.state.highlight = null; A.state.q = '';
      A.save();
      const ps = document.getElementById('f-prov'), ys = document.getElementById('f-year'), qs = document.getElementById('f-q');
      if (ps) ps.value = '全部'; if (ys) ys.value = '2025'; if (qs) qs.value = '';
      A.syncChips(); A.emit('filter'); A.emit('compare');
      A.toast('已清除全部筛选条件');
    });
    document.getElementById('f-compare').addEventListener('click', () => { if (window.Compare) Compare.open(); });
    A.syncChips();
  };
  A.syncChips = function () {
    const box = document.getElementById('f-chips');
    if (!box) return;
    const FC = A.filterCfg || {};
    const fOn = k => (FC[k] || 'on') !== 'off';
    const fLock = k => (FC[k] || 'on') === 'lock';
    let html = '';
    const q = (A.state.q || '').trim();
    if (q && fOn('q') && !A.pageNoSearch) html += '<span class="chip chip-q">关键词「' + q + '」<button data-x="q">×</button></span>';
    if (fOn('prov') && A.state.province !== '全部') html += '<span class="chip">' + A.short(A.state.province) +
      '<button data-x="prov">×</button></span>';
    if (fOn('year')) {
      // 锁定页只报口径，不给 ×（清了也会被重新锁回，属于假按钮）
      html += fLock('year')
        ? '<span class="chip" title="本页指标口径固定，不随筛选变化">' + A.state.year + ' 年 · 固定</span>'
        : '<span class="chip">' + A.state.year + ' 年<button data-x="year">×</button></span>';
    }
    A.state.compare.forEach(n => { html += '<span class="chip">' + n + '<button data-x="cmp" data-n="' + n + '">×</button></span>'; });
    box.innerHTML = html;
    box.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
      if (b.dataset.x === 'q') { A.state.q = ''; const i = document.getElementById('f-q'); if (i) i.value = ''; }
      else if (b.dataset.x === 'prov') { A.state.province = '全部'; const s = document.getElementById('f-prov'); if (s) s.value = '全部'; }
      else if (b.dataset.x === 'year') { A.state.year = 2025; const s = document.getElementById('f-year'); if (s) s.value = '2025'; }
      else if (b.dataset.x === 'cmp') { A.state.compare = A.state.compare.filter(n => n !== b.dataset.n); A.emit('compare'); }
      A.save(); A.syncChips(); A.emit('filter');
    }));
    const cb = document.getElementById('f-compare');
    if (cb) { cb.style.display = (!A.pageCmpDock && A.state.compare.length >= 2 && A.state.compare.length <= 4) ? '' : 'none'; }
    /* 侧栏下钻项随时报出已选几家，避免"点了没反应" */
    const nc = document.getElementById('nav-cmp-n');
    if (nc) {
      const n = A.state.compare.length;
      nc.textContent = n >= 2 ? n + ' 家' : '2—4 家';
      nc.className = 'sub-n' + (n >= 2 ? ' on' : '');
    }
  };
  A.toggleCompare = function (name) {
    const i = A.state.compare.indexOf(name);
    if (i >= 0) A.state.compare.splice(i, 1);
    else if (A.state.compare.length < 4) A.state.compare.push(name);
    else A.toast('最多对比 4 家 · 先点「多馆对比」或清空已选');
    A.save(); A.syncChips(); A.emit('compare');
  };

  /* ---------- 关键词搜索 ---------- */
  A.setSearch = function (v, silent) {
    A.state.q = (v || '').trim();
    const inp = document.getElementById('f-q');
    if (inp && inp.value !== A.state.q) inp.value = A.state.q;
    A.save(); A.syncChips(); A.emit('filter');
    if (!silent) {
      const n = A.filtered().length;
      A.toast(A.state.q ? (n ? '「' + A.state.q + '」匹配 ' + n + ' 家馆' : '「' + A.state.q + '」没有匹配的馆')
        : '已清除搜索词');
    }
  };

  /* ---------- 导出：CSV 明细 / 当前页图表 PNG ---------- */
  A._dl = function (href, filename) {
    const a = document.createElement('a');
    a.href = href; a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(function () { if (a.parentNode) a.parentNode.removeChild(a); }, 400);
  };
  A._stamp = function () {
    const p = A.state.province === '全部' ? '全流域' : A.short(A.state.province);
    const q = (A.state.q || '').trim();
    return '黄河流域博物馆_' + p + (q ? '_' + q.replace(/[\\/:*?"<>|\s]/g, '') : '') + '_' + A.state.year + '年';
  };
  /* 明细：当前筛选下的馆 × 全部 7 年，长表格式，Excel 可直接透视 */
  A.exportCsv = function () {
    const ms = A.filtered();
    if (!ms.length) { A.toast('当前筛选下没有馆，无法导出'); return; }
    const head = ['博物馆', '省份', '城市', '年份', '藏品数(件)', '珍贵文物(件)',
      '陈列展览(个)', '年到访量(万人次)', '质量等级', '是否免费开放'];
    const cell = function (v) {
      if (v === null || v === undefined || v === '') return '';
      const s = String(v);
      return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const lines = [head.join(',')];
    ms.slice().sort((a, b) => a.province.localeCompare(b.province, 'zh') || b.visits_2025 - a.visits_2025)
      .forEach(function (m) {
        A.yearly.filter(r => r.museum === m.museum).sort((a, b) => a.year - b.year)
          .forEach(function (r) {
            lines.push([m.museum, A.short(m.province), A.cityOf(m), r.year,
              r.collections === null ? '' : r.collections,
              r.relics === null ? '' : r.relics,
              r.exhibits === null ? '' : r.exhibits,
              r.visits === null ? '' : r.visits,
              m.grade || '', m.free || ''].map(cell).join(','));
          });
      });
    const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    A._dl(url, A._stamp() + '_明细_共' + ms.length + '馆' + (lines.length - 1) + '行_' + A.dateTag() + '.csv');
    setTimeout(function () { URL.revokeObjectURL(url); }, 3000);
    A.toast('已导出 ' + ms.length + ' 家馆 × 7 年，共 ' + (lines.length - 1) + ' 行明细');
  };
  /* 图片：把本页已渲染的图表逐张导出（2 倍像素，约 2000px 宽），文件名取所在卡片标题。
     3D 地图（#map，ECharts GL geo3D / WebGL 画布）不在「本页图表」导出范围：它是交互视图，
     getDataURL 对 WebGL 图层不可靠，打印稿也不收它（两处口径一致：导出与打印都不含 3D 地图）。 */
  A.exportPng = function () {
    const is3dMap = function (id) {
      return id === 'map' || !!(A._opts[id] && (A._opts[id].geo || A._opts[id].geo3D));
    };
    const ids = Object.keys(A._charts).filter(function (id) {
      if (is3dMap(id)) return false;
      const c = A._charts[id], el = document.getElementById(id);
      return c && !c.isDisposed() && el && el.isConnected && el.clientWidth > 120
        && !(el.querySelector && el.querySelector('.empty-mask'));
    });
    if (!ids.length) { A.toast('本页暂无可导出的图表'); return; }
    ids.forEach(function (id, i) {
      setTimeout(function () {
        const c = A._charts[id], el = document.getElementById(id);
        if (!c || c.isDisposed()) return;
        const card = el.closest ? el.closest('.card') : null;
        let name = card ? (card.querySelector('h3') || {}).textContent : '';
        name = (name || id).replace(/\s*·.*$/, '').replace(/[\\/:*?"<>|\s]/g, '');
        let url;
        try {
          url = c.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: '#FDFAF3' });
        } catch (e) { return; }
        A._dl(url, A._stamp() + '_' + name + '_' + A.dateTag() + '.png');
      }, i * 500);
    });
    A.toast('正在导出 ' + ids.length + ' 张图表（约 2000px 宽）');
  };
  /* ---------- 模块功能条 ----------
     罗列本模块有哪几块功能（陈述句，不用问句），同时充当页内目录：
     点一项滚到对应区块并闪一下边框。 */
  A.steps = function (list) {
    var box = document.getElementById('steps');
    if (!box || !list || !list.length) return;
    box.innerHTML = '<span class="modnav-lab">本模块功能：</span>' +
      list.map(function (s, i) {
        return '<button type="button" class="modnav-i" data-to="' + (s.to || '') + '">' +
          '<b>' + (i + 1) + '</b><span class="modnav-t">' + s.t + '</span>' +
          (s.d ? '<em>（' + s.d + '）</em>' : '') + '</button>';
      }).join('<span class="modnav-d">·</span>');
    box.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('.modnav-i') : null;
      if (!b || !b.dataset.to) return;
      var el = document.getElementById(b.dataset.to);
      if (!el) return;
      /* 筛选条会吸在内容区顶部，直接 scrollIntoView 会把区块标题压到它底下。
         这里按筛选条实测高度留出避让距离，落到「标题完整可见」的位置。 */
      var fb = document.getElementById('filter-bar');
      var off = (fb ? fb.getBoundingClientRect().height : 0) + 14;
      el.style.scrollMarginTop = off + 'px';
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      el.classList.add('flash');
      setTimeout(function () { el.classList.remove('flash'); }, 1400);
    });
  };

  /* 等页面真的画出来（load 完成、标签页可见、连续两帧 rAF 之后）再渲染图表。
     原因：echarts.min.js（约 1 MB）与 data.js 冷启动解析较慢时，若在首屏可见之前就 setOption，
     入场动画会在白屏期间跑完，用户看到的就是「一步到位」的静态图，第二次进入（资源已缓存）才看得到动画。
     最后 2 秒兜底，任何异常都不会让图表一直空着。 */
  A.afterPaint = function () {
    return new Promise(function (res) {
      var done = false;
      function fin() { if (!done) { done = true; res(); } }
      function waitVisible() {
        if (document.visibilityState === 'hidden') { setTimeout(waitVisible, 120); return; }
        requestAnimationFrame(function () { requestAnimationFrame(fin); });
      }
      function start() {
        var f = (document.fonts && document.fonts.ready) ? document.fonts.ready : Promise.resolve();
        var cap = new Promise(function (r) { setTimeout(r, 400); }); // 字体迟迟不就绪也不干等
        Promise.race([f, cap]).then(waitVisible, waitVisible);
      }
      if (document.readyState === 'complete') start();
      else window.addEventListener('load', start, { once: true });
      setTimeout(fin, 2000);
    });
  };

  A.boot = async function (activeIdx, init) {
    A.loadbar.start();
    A.initShell(activeIdx);
    A.attachHelp();
    await A.loadAll();
    await A.echartsReady();    // 先把 echarts 库加载、解析完
    await A.afterPaint();      // 首屏可见后再画图，保证每次进入模块都能看到入场动画
    A._bootInit = init || null;
    if (init) init(); else A.emit('filter');
    A.loadbar.done();
  };

  /* 浏览器前进/后退若走 bfcache 恢复了整页，脚本不会重跑，这里补播一次入场动画 */
  window.addEventListener('pageshow', function (e) {
    if (!e.persisted || !A._bootInit) return;
    A.afterPaint().then(function () { A._animOff = false; A._bootInit(); });
  });

  /* ---------- 馆详情模态 ---------- */
  /* ---------- 功能说明弹窗（导航问号） ---------- */
  A.HELP = [
    { no: '01', t: '总览', items: [
      '本模块汇总 42 家样本馆的总量、分布与结构，对应三个功能区块。',
      '总量为四个 KPI：样本馆数、覆盖省份、2025 年总参观量、一级馆数，随筛选条件同步变化。',
      '总量下方的「核心发现」条直接给出 42 家中供需错配的家数与补供给 / 盘活构成，点「查看错配名单」直达 04 错配诊断。',
      '分布为省级 3D 地图：按省汇总，可切换着色指标，点击省份下钻。',
      '结构包含馆级排名与质量等级：Top 15 按 2025 年到访量降序；质量等级 × 免费开放为交叉分布，柱体按免费、收费两段堆叠。'
    ] },
    { no: '02', t: '馆藏供给', items: [
      '本模块描述供给端：质量等级构成、各等级平均到访量、馆藏规模与年到访量的对应关系。',
      '散点图横轴可切换藏品、珍贵文物、陈列展览，双对数刻度用于同图容纳千万级与万级。',
      '环形图扇区与柱图柱体均可点击，列出该等级全部馆名与关键指标。'
    ] },
    { no: '03', t: '需求趋势', items: [
      '本模块描述需求端：2019—2025 七年参观量走势与疫后恢复率排名。',
      '左侧列表勾选最多 8 家馆叠加对比；纵轴固定为对数刻度，以便大馆与小馆同图可读。',
      '恢复率 = 当年到访 ÷ 2019 年到访，1.0 表示回到疫前水平。'
    ] },
    { no: '04', t: '错配诊断', items: [
      '本模块以供给（藏品数）与需求（到访量）的 42 家中位数为界，把样本切成四象限。',
      'X 与 Y 须同口径：总量对总量、人均对人均；恢复率为无量纲比率，可与任一供给口径组合。',
      '左上「供给不足·高需求」对应补供给名单，右下「资源闲置」对应盘活存量名单。',
      '两张名单逐条列出象限内各馆，可在「对比」列勾选 2—4 家后打开多馆对比。',
      '象限标签中的数字为各象限家数，与名单条数一致。'
    ] },
    { no: '05', t: '省际对比', items: [
      '本模块使用省级面板（2013—2022）：旅游总收入、博物馆数量、A 级以上景区数可切换。',
      '九宫格小图各省独立纵轴，用于比较趋势形状；按 2022 年数值降序排列。',
      '下方省份对比表为 42 家样本馆按省汇总，与省级面板口径不同，互为参照。'
    ] },
    { no: '', t: '多馆对比 · 下钻', items: [
      '入口在 04 错配诊断页两张名单的「对比」列，勾选 2—4 家后点击对比条上的按钮。',
      '面板包含雷达图（5 项指标按 42 家归一化）、七年到访走势与指标对比表。',
      '勾选跨页保留；已选 2 家以上时，侧栏「多馆对比」可直接打开。'
    ] }
  ];

  /* 焦点管理：弹窗 / 抽屉打开时把 Tab 锁在浮层内，关闭后把焦点还给原来的触发按钮。
     各浮层共用 A._release；打开新浮层前先释放旧浮层，避免焦点链悬空。 */
  A._release = null;
  A.trapFocus = function (root, opener) {
    opener = opener || document.activeElement;
    var sel = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
    var first = root.querySelector('.close') || root.querySelector(sel) || root;
    setTimeout(function () { try { first.focus(); } catch (e) { } }, 30);
    function onKey(e) {
      if (e.key === 'Escape') {
        var c = root.querySelector('.close,.help-ok');
        if (c) { e.preventDefault(); c.click(); }
        return;
      }
      if (e.key !== 'Tab') return;
      var f = Array.prototype.slice.call(root.querySelectorAll(sel)).filter(function (x) { return x.offsetParent !== null; });
      if (!f.length) return;
      var a = document.activeElement;
      if (e.shiftKey && (a === f[0] || !root.contains(a))) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && (a === f[f.length - 1] || !root.contains(a))) { e.preventDefault(); f[0].focus(); }
    }
    root.addEventListener('keydown', onKey);
    return function () {
      root.removeEventListener('keydown', onKey);
      if (opener && opener.isConnected && opener.focus) { try { opener.focus(); } catch (e) { } }
    };
  };

  /* 通用说明弹窗：导航问号与图表问号共用一套壳 */
  A.showHelpBox = function (title, items, no, raw) {
    var old = document.getElementById('help-root');
    if (old) old.parentNode.removeChild(old);
    var d = document.createElement('div');
    d.id = 'help-root';
    d.innerHTML = '<div class="help-mask"><div class="help">' +
      '<button class="close">×</button>' +
      '<h4>' + (no ? '<span class="no">' + no + '</span>' : '') + title + (raw ? '' : ' · 说明') + '</h4>' +
      '<ul>' + (items || []).map(function (t) { return '<li>' + t + '</li>'; }).join('') + '</ul>' +
      '<div class="ft"><button class="btn help-ok">关闭</button></div>' +
      '</div></div>';
    if (A._release) { try { A._release(); } catch (e0) { } A._release = null; }
    document.body.appendChild(d);
    var rel = A.trapFocus(d.querySelector('.help'));
    A._release = rel;
    function close() {
      if (d.parentNode) d.parentNode.removeChild(d);
      document.removeEventListener('keydown', esc);
      if (A._release === rel) A._release = null;
      rel();
    }
    function esc(e) { if (e.key === 'Escape') close(); }
    d.querySelector('.close').addEventListener('click', close);
    d.querySelector('.help-ok').addEventListener('click', close);
    d.querySelector('.help-mask').addEventListener('click', function (e) {
      if (e.target.classList.contains('help-mask')) close();
    });
    document.addEventListener('keydown', esc);
  };
  A.showHelp = function (i) {
    var h = A.HELP[i];
    if (!h) return;
    A.showHelpBox(h.t, h.items, h.no);
  };

  /* ---------- 数据来源与口径：五页同源，只在这里写一次 ---------- */
  A.SOURCES = [
    { h: '样本口径', p: '研究对象为黄河流域 9 省 42 家博物馆，2019—2025 七年面板，42 × 7 = 294 行，无缺失。原始 45 家，剔除山西省艺术博物馆、山西省民俗博物馆（2020—2023 全字段缺失）与大同市博物馆（2024 年参观量含明堂公园，馆级口径无法确认）。分布为山西 2 家，陕西、甘肃、青海、宁夏、内蒙古、四川、河南、山东各 5 家。' },
    { h: '数据来源', p: '馆级面板：黄河流域特辑数据集（2019—2023）；博物馆年报系统与各馆官网补采（2024—2025 参观量，42 家全覆盖）。<br>省级面板：各省统计年鉴与文旅公报（2013—2022，9 省 × 10 年 = 90 行）。<br>人口：各省统计局公报（9 省常住人口 2019—2025，63 个值），用于人均类指标。<br>经纬度：腾讯地图检索（42 家，GCJ-02）。' },
    { h: '指标口径', p: '藏品、珍贵文物、陈列展览取 museum_yearly.csv 的当年值（默认 2025），不用 museums.json 的馆级汇总。两者在 9 家馆上存在差异（如甘肃省博物馆 35.0 万件 vs 8.9 万件；陕西历史博物馆 172.6 万件 vs 10.9 万件），保留原值不修改。<br>四象限分界取 42 家全量中位数，不随筛选变化。<br>恢复率 = 当年到访 ÷ 2019 年到访。<br>省级面板与馆级样本不是同一套口径，不做横向对齐。' },
    { h: '缺失值处理', p: '2020 年珍贵文物源数据整列缺失，按空值处理，不记 0；涉及该年份的散点图不显示点位，并在图注中说明。其余年份无缺失。' },
    { h: '异常值（保留原值）', p: '秦始皇帝陵博物院 2023 / 2024 / 2025 = 1122.1 / 1161.0 / 1097.7 万人次，连续千万级。<br>喇家遗址博物馆 2024 = 0.29 万人次；孔子博物馆 2025 = 500.0 万人次。<br>青海省博物馆 2021 年藏品 2985 件，与相邻年份约 15488 件矛盾。<br>呼和浩特博物馆 2024 / 2025 为一院六馆整体口径。' },
    { h: '辅助数据', p: '馆藏精品明细 13 家 × 4 件 = 52 件（各馆官网采集，用于盘活存量建议，未进入平台图表）；省级文旅公报 2023—2024 共 18 行。' },
    { h: '行业背景', p: '国家文物局公开数据，2024 年底：9 省博物馆合计 2750 家，一级馆 110 家，占全国 327 家的 33.6%。全国 2024 年博物馆 7046 家、14.9 亿人次、免费开放率 91.46%。' },
    { h: '声明', p: '以上为描述性统计与相关分析结果，用于识别供需错配的候选对象，不构成因果结论；处置建议需结合馆情调研进一步验证。' }
  ];
  A.showSources = function () {
    var old = document.getElementById('help-root');
    if (old) old.parentNode.removeChild(old);
    var d = document.createElement('div');
    d.id = 'help-root';
    d.innerHTML = '<div class="help-mask"><div class="help src-help">' +
      '<button class="close">×</button>' +
      '<h4>数据来源与口径</h4>' +
      '<p class="src-lead">五个模块共用一套数据。各图图注只写该图自身的指标与口径，来源与样本处理统一在此说明。</p>' +
      A.SOURCES.map(function (x) { return '<div class="src-sec"><h5>' + x.h + '</h5><p>' + x.p + '</p></div>'; }).join('') +
      '<div class="src-sec"><h5>结论边界（平台与报告共用同一套 5 条）</h5><ol class="src-bounds">' +
        A.BOUNDARIES.map(function (t) { return '<li>' + t + '</li>'; }).join('') + '</ol></div>' +
      '<div class="src-sec"><h5>版本与署名</h5><p>平台版本 ' + A.VERSION + '。图表库 Apache ECharts 5 与 ECharts GL 2.0.9（Apache-2.0）；行政区划边界来自阿里云 DataV.GeoAtlas（仅作可视化底图）；黄河干流河道来自 Natural Earth 1:10m rivers（公共领域）。页面与依赖全部本地化，无外部 CDN，可离线双击打开。</p></div>' +
      '<div class="ft"><button class="btn help-ok">关闭</button></div>' +
      '</div></div>';
    if (A._release) { try { A._release(); } catch (e0) { } A._release = null; }
    document.body.appendChild(d);
    var rel = A.trapFocus(d.querySelector('.help'));
    A._release = rel;
    function close() {
      if (d.parentNode) d.parentNode.removeChild(d);
      document.removeEventListener('keydown', esc);
      if (A._release === rel) A._release = null;
      rel();
    }
    function esc(e) { if (e.key === 'Escape') close(); }
    d.querySelector('.close').addEventListener('click', close);
    d.querySelector('.help-ok').addEventListener('click', close);
    d.querySelector('.help-mask').addEventListener('click', function (e) {
      if (e.target.classList.contains('help-mask')) close();
    });
    document.addEventListener('keydown', esc);
  };

  /* ---------- 图表标题问号：每张卡片单独讲清"看什么、怎么用" ---------- */
  A.CARD_HELP = {};
  A.cardHelp = function (map) { for (var k in map) A.CARD_HELP[k] = map[k]; };
  A.attachHelp = function () {
    var hs = document.querySelectorAll('h3[data-help]');
    for (var i = 0; i < hs.length; i++) {
      var h = hs[i];
      if (h.querySelector('.h3-q')) continue;
      var b = document.createElement('span');
      b.className = 'h3-q'; b.textContent = '?';
      b.setAttribute('role', 'button');
      b.setAttribute('title', '图表说明');
      b.setAttribute('data-help', h.getAttribute('data-help'));
      /* 插在标题文字后面、灰色说明前面——挂在 h3 末尾会被 .h3-tip 推到卡片最右边，看着像孤立的点 */
      var tip = h.querySelector('.h3-tip');
      if (tip) h.insertBefore(b, tip); else h.appendChild(b);
    }
  };
  document.addEventListener('click', function (e) {
    var q = e.target.closest ? e.target.closest('.h3-q') : null;
    if (!q) return;
    e.preventDefault(); e.stopPropagation();
    var h = A.CARD_HELP[q.getAttribute('data-help')];
    if (h) A.showHelpBox(h.t, h.items, h.no);
  });

  /* ---------- 抽屉：拖左边缘改宽度，字号随之小幅放大（上限 1.18 倍） ---------- */
  A.initModal = function (modal, defW) {
    if (!modal || modal.querySelector('.drawer-grip')) return;
    var DEF = defW || 560, MIN = 460;
    var maxW = function () { return Math.max(MIN, Math.min(920, window.innerWidth - 150)); };
    var w = DEF;
    try { w = parseInt(localStorage.getItem('yrm-drw'), 10); } catch (e0) { w = DEF; }
    if (!(w >= MIN && w <= 920)) w = DEF;
    w = Math.min(w, maxW());

    function paint() {
      modal.style.setProperty('--drw', w + 'px');
      var fs = 1 + (w - 560) / 360 * 0.18;
      modal.style.setProperty('--dfs', Math.max(.94, Math.min(1.18, fs)).toFixed(3));
      var c = A._charts['dt-chart'];
      if (c) { try { c.resize(); } catch (e) { } }
      // 面板内可能不止一张图（多馆对比有雷达图与趋势图），统一随宽度重排
      modal.querySelectorAll('[id]').forEach(function (el) {
        if (el.id === 'dt-chart') return;
        var cc = A._charts[el.id];
        if (cc) { try { cc.resize(); } catch (e) { } }
      });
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
      w = DEF; paint(); try { localStorage.removeItem('yrm-drw'); } catch (e0) { }
      A.toast('面板宽度已复位');
    });
  };

  /* ============================================================
     规则底座（2026-12-19）：事实层 / 四类处置动作库 / 自动解读句
     - 所有数字都由 data.js 现算，不写死；
     - 后续的报告生成、管理简报与 LLM 只读取这里的事实与口径，不自行造数：
         App.buildFacts(opts)      → 结构化事实（四象限、两份名单、恢复率、结构、按省小计）
         App.ACTIONS               → 四类处置动作库（动作方向 / 跟踪指标 / 边界）
         App.narrateFacts(facts)   → 通用解读句（可直接放进报告段落）
         App.interpret(page, ctx)  → 各模块的「本页解读」句
       opts: { province: '全部'|省全称, q: '关键词' }，缺省取当前筛选。
       口径与 04 页一致：2025 年截面，分界取 42 家全量中位数，不随筛选变化。
     ============================================================ */
  A.FACT_YEAR = 2025;
  A.QUADS = {
    supply:   { key: 'supply',   pos: 'LH', code: '①', name: '供给不足 · 高需求', short: '补供给',   tone: '#B04A3A' },
    matched:  { key: 'matched',  pos: 'RH', code: '②', name: '匹配良好',          short: '匹配良好', tone: '#6B4F3A' },
    low:      { key: 'low',      pos: 'LD', code: '③', name: '双低',              short: '双低',     tone: '#6E6049' },
    activate: { key: 'activate', pos: 'RD', code: '④', name: '资源闲置',          short: '盘活存量', tone: '#B04A3A' }
  };
  /* 四类处置动作库：只给方向、跟踪指标与边界；不写具体政策与金额，也不做因果推断 */
  A.ACTIONS = {
    supply: {
      key: 'supply', title: '补供给', tag: '新增投入候选',
      actions: [
        '纳入新增投入候选：展陈提升、免费开放补助、巡展与宣教项目',
        '优先补齐展览与服务短板：梳理馆藏精品，增加临展与公共教育活动',
        '复核藏品与报表口径，确认供给薄弱是否属实'
      ],
      watch: ['2026 年到访量与恢复率', '陈列展览数、珍贵文物数变化'],
      boundary: '方向建议，不构成因果结论；落实前需结合馆情调研核实。'
    },
    activate: {
      key: 'activate', title: '盘活存量', tag: '优先运营更新',
      actions: [
        '暂缓扩大藏品与基建投入，转向临展更新、馆际巡展与社教活动',
        '以馆藏精品主题展与线上传播提升场馆可见度',
        '与同城高客流馆、景区线路联动，促进客流转化'
      ],
      watch: ['2026 年到访量与恢复率', '临展与社教活动场次'],
      boundary: '方向建议，不构成因果结论；落实前需结合馆情调研核实。'
    },
    matched: {
      key: 'matched', title: '匹配良好', tag: '维持节奏，提炼经验',
      actions: [
        '维持现有投入与运营节奏，作为流域内对标样本',
        '沉淀可复制的展览与公共服务做法'
      ],
      watch: ['到访量与恢复率是否稳定', '等级、免费开放等年度属性变化'],
      boundary: '方向建议，不构成因果结论。'
    },
    low: {
      key: 'low', title: '双低', tag: '先诊断，谨慎重投入',
      actions: [
        '先做馆情诊断：区分供给基础弱、区位受限、口径差异或阶段性闭馆',
        '谨慎新增重资产投入，优先评估整合、联动与轻量改善'
      ],
      watch: ['到访量与恢复率', '展览与开放状态变化'],
      boundary: '方向建议，不构成因果结论；重大调整须另行论证。'
    }
  };

  /* 中位数等数值的展示格式：≥1 万按「x.xx 万」写，否则千分位 */
  A.factNum = function (v, unit) {
    if (v === null || v === undefined || isNaN(v)) return '—';
    if (Math.abs(v) >= 10000) return (v / 10000).toFixed(2).replace(/\.?0+$/, '') + ' 万' + (unit || '');
    return (+v.toFixed(1)).toLocaleString('zh-CN') + (unit ? ' ' + unit : '');
  };

  A.buildFacts = function (opts) {
    opts = opts || {};
    const province = opts.province !== undefined ? opts.province : A.state.province;
    const q = String(opts.q !== undefined ? opts.q : (A.state.q || '')).trim();
    const year = A.FACT_YEAR;
    const rowOf = m => A.yr(m.museum, year) || A.yr(m.museum, 2025);
    const pointOf = m => {
      const r = rowOf(m), r19 = A.yr(m.museum, 2019);
      const vis19 = r19 ? r19.visits : null;
      return {
        museum: m.museum, province: A.short(m.province), provinceFull: m.province,
        city: m.city || '', grade: m.grade || '', free: m.free || '',
        collections: r && r.collections !== null ? r.collections : null,
        visits: r && r.visits !== null ? r.visits : null,
        exhibits: r && r.exhibits !== null ? r.exhibits : null,
        visits2019: vis19,
        recovery: m.recovery_2025_vs_2019 != null ? m.recovery_2025_vs_2019 : ((r && vis19) ? r.visits / vis19 : null)
      };
    };
    const quadKey = (p, mx, my) => ((p.collections < mx ? 'L' : 'R') + (p.visits > my ? 'H' : 'D'));
    const QMAP = { LH: 'supply', RH: 'matched', LD: 'low', RD: 'activate' };

    /* 分界线：42 家全量（不随筛选变化） */
    const allPts = A.museums.map(pointOf).filter(p => p.collections !== null && p.visits !== null);
    const medX = A.median(allPts.map(p => p.collections));
    const medY = A.median(allPts.map(p => p.visits));

    /* 当前范围 */
    const scopeMs = A.museums.filter(m => (province === '全部' || m.province === province) && A.matchQ(m, q));
    const pts = scopeMs.map(pointOf).filter(p => p.collections !== null && p.visits !== null);
    const buckets = { supply: [], matched: [], low: [], activate: [] };
    pts.forEach(p => {
      p.quadrant = quadKey(p, medX, medY);
      p.quadrantKey = QMAP[p.quadrant];
      p.quadrantName = A.QUADS[p.quadrantKey].name;
      buckets[p.quadrantKey].push(p);
    });
    /* 名单排序与 04 页一致：补供给按到访降序、盘活按藏品降序 */
    buckets.supply.sort((a, b) => b.visits - a.visits);
    buckets.activate.sort((a, b) => b.collections - a.collections);
    buckets.matched.sort((a, b) => b.visits - a.visits);
    buckets.low.sort((a, b) => b.visits - a.visits);

    const recs = pts.map(p => p.recovery).filter(v => v !== null && v !== undefined && !isNaN(v));
    const recovery = {
      n: recs.length,
      above: recs.filter(v => v >= 1).length,
      below: recs.filter(v => v < 1).length,
      median: recs.length ? A.median(recs) : null,
      min: recs.length ? Math.min.apply(null, recs) : null,
      max: recs.length ? Math.max.apply(null, recs) : null
    };
    const v25 = pts.reduce((s, p) => s + (p.visits || 0), 0);
    const v19 = pts.reduce((s, p) => s + (p.visits2019 || 0), 0);
    const grade = {}; A.GRADES.forEach(g => { grade[g] = 0; });
    pts.forEach(p => { if (p.grade && grade[p.grade] !== undefined) grade[p.grade]++; });
    const freeYes = pts.filter(p => p.free === '是').length;

    /* 按省小计（辖区视角：省里管多少人、多少错配） */
    const provFulls = A.provinces.map(p => A.full(p.province));
    const byProvince = provFulls.map(pf => {
      const list = pts.filter(p => p.provinceFull === pf);
      return {
        province: A.short(pf), provinceFull: pf, n: list.length,
        visits: list.reduce((s, p) => s + (p.visits || 0), 0),
        collections: list.reduce((s, p) => s + (p.collections || 0), 0),
        supply: list.filter(p => p.quadrantKey === 'supply').length,
        activate: list.filter(p => p.quadrantKey === 'activate').length
      };
    });

    /* 全样本固定摘要：筛选后核心结论仍可对照（核心发现条、导览、报告用） */
    const fullBuckets = { supply: 0, matched: 0, low: 0, activate: 0 };
    allPts.forEach(p => { fullBuckets[QMAP[quadKey(p, medX, medY)]]++; });
    const fullRecs = allPts.map(p => p.recovery).filter(v => v !== null && v !== undefined && !isNaN(v));
    const fullV25 = allPts.reduce((s, p) => s + (p.visits || 0), 0);
    const fullV19 = allPts.reduce((s, p) => s + (p.visits2019 || 0), 0);
    const fullGrade = {}; A.GRADES.forEach(g => { fullGrade[g] = 0; });
    allPts.forEach(p => { if (p.grade && fullGrade[p.grade] !== undefined) fullGrade[p.grade]++; });

    const scopeLabel = province === '全部'
      ? (q ? '搜索「' + q + '」' : '全流域')
      : (A.short(province) + (q ? ' · 搜索「' + q + '」' : ''));

    return {
      scope: {
        province, provinceShort: province === '全部' ? '全流域' : A.short(province), q, year,
        n: pts.length, full: province === '全部' && !q, label: scopeLabel
      },
      medians: { collections: medX, visits: medY },
      quadrants: {
        supply:   { meta: A.QUADS.supply,   count: buckets.supply.length,   list: buckets.supply },
        matched:  { meta: A.QUADS.matched,  count: buckets.matched.length,  list: buckets.matched },
        low:      { meta: A.QUADS.low,      count: buckets.low.length,      list: buckets.low },
        activate: { meta: A.QUADS.activate, count: buckets.activate.length, list: buckets.activate }
      },
      mismatch: {
        total: buckets.supply.length + buckets.activate.length,
        supply: buckets.supply.length, activate: buckets.activate.length
      },
      recovery,
      totals: {
        visits: v25, visits2019: v19, change: v25 - v19,
        changePct: v19 ? (v25 / v19 - 1) : null,
        avgVisits: pts.length ? v25 / pts.length : null
      },
      structure: { grade, free: { yes: freeYes, no: pts.length - freeYes } },
      byProvince,
      full: {
        n: allPts.length,
        mismatch: { total: fullBuckets.supply + fullBuckets.activate, supply: fullBuckets.supply, activate: fullBuckets.activate },
        quadrants: fullBuckets,
        recovery: {
          above: fullRecs.filter(v => v >= 1).length,
          below: fullRecs.filter(v => v < 1).length,
          median: fullRecs.length ? A.median(fullRecs) : null
        },
        totals: { visits: fullV25, visits2019: fullV19, changePct: fullV19 ? (fullV25 / fullV19 - 1) : null },
        structure: { grade: fullGrade }
      }
    };
  };

  /* 自动解读句（通用版）：只引用 facts 里的数字，不外推、不写因果；报告 / 简报 / LLM 上下文可直接用 */
  A.narrateFacts = function (facts, opts) {
    const f = facts || A.buildFacts();
    opts = opts || {};
    const sc = f.scope;
    if (!sc.n) return ['当前筛选（' + sc.label + '）下没有样本馆，清除筛选后再看全样本结论。'];
    const out = [];
    const q = f.quadrants;
    const head = sc.full ? '42 家样本馆' : sc.label + '（' + sc.n + ' 家）';
    out.push(head + '中 ' + f.mismatch.total + ' 家供需错配：补供给 ' + f.mismatch.supply + ' 家、盘活存量 ' +
      f.mismatch.activate + ' 家；匹配良好 ' + q.matched.count + ' 家、双低 ' + q.low.count + ' 家。');
    const names = (list, k) => list.slice(0, k).map(p => p.museum).join('、') + (list.length > k ? ' 等' : '');
    if (q.supply.count) out.push('补供给名单（藏品低于 42 家中位 ' + A.factNum(f.medians.collections, '件') +
      '、到访高于 ' + A.factNum(f.medians.visits, '万人次') + '）：' + names(q.supply.list, 3) + '。');
    if (q.activate.count) out.push('盘活存量名单（藏品高于中位、到访低于中位）：' + names(q.activate.list, 3) + '。');
    if (f.recovery.n) out.push('2025 年合计到访 ' + A.fmt1(f.totals.visits) + ' 万人次' +
      (f.totals.visits2019 ? '（2019 年 ' + A.fmt1(f.totals.visits2019) + '，' +
        (f.totals.changePct >= 0 ? '增长 ' : '下降 ') + Math.abs(f.totals.changePct * 100).toFixed(1) + '%）' : '') +
      '；' + f.recovery.above + ' 家恢复至疫前以上、' + f.recovery.below + ' 家仍未恢复，恢复率中位 ' + A.fmtPct(f.recovery.median) + '。');
    if (opts.boundary !== false) {
      out.push('口径：' + A.FACT_YEAR + ' 年截面、分界取 42 家全量中位数；' + A.DECL + '。');
    }
    return out;
  };

  /* 各模块的「本页解读」句（供 02 / 03 / 05 等页的 #page-insight 或后续报告调用） */
  A.interpret = function (page, ctx) {
    ctx = ctx || {};
    const needFull = page === '05';
    const f = ctx.facts || (needFull ? A.buildFacts({ province: '全部', q: '' }) : A.buildFacts());
    const sc = f.scope;
    if (page === '04') {
      if (ctx.counts) {
        return ['当前组合（' + (ctx.combo || '藏品数 × 2025 到访') + '）下，' + ctx.n + ' 家中：补供给 ' +
          ctx.counts.supply + ' 家、盘活存量 ' + ctx.counts.activate + ' 家；匹配良好 ' + ctx.counts.matched +
          ' 家、双低 ' + ctx.counts.low + ' 家。' + (ctx.note || '')];
      }
      return A.narrateFacts(f, { boundary: false }).slice(0, 3);
    }
    if (page === '01') return A.narrateFacts(f, { boundary: false }).slice(0, 3);
    if (!sc.n && !needFull) return [];
    if (page === '02') {
      if (!sc.n) return [];
      const g = f.structure.grade;
      const items = A.GRADES.filter(x => g[x] > 0).map(x => x + ' ' + g[x] + ' 家');
      const out = ['当前筛选 ' + sc.n + ' 家：' + items.join('、') + '；免费开放 ' + f.structure.free.yes +
        ' 家、收费 ' + f.structure.free.no + ' 家。'];
      if (ctx.rho !== undefined && ctx.rho !== null) {
        const abs = Math.abs(ctx.rho);
        const lvl = abs < .3 ? '弱' : abs < .6 ? '中等' : abs < .8 ? '较强' : '很强';
        out.push('当前口径下 Spearman 秩相关系数 ρ = ' + ctx.rho.toFixed(2) + '，为' + lvl + '强度' +
          (ctx.rho >= 0 ? '正' : '负') + '相关；秩相关只反映单调同向程度，不含因果含义。');
      }
      return out;
    }
    if (page === '03') {
      if (!sc.n) return [];
      const out = [];
      const r = f.recovery;
      if (r.n) out.push((sc.full ? '42 家' : '当前筛选 ' + sc.n + ' 家') + '中，' + r.above +
        ' 家 2025 年恢复率达到或超过 2019 年，' + r.below + ' 家仍未恢复；恢复率中位 ' + A.fmtPct(r.median) + '。');
      const lower = A.filtered().filter(m => m.recovery_2025_vs_2019 != null)
        .slice().sort((a, b) => a.recovery_2025_vs_2019 - b.recovery_2025_vs_2019);
      if (lower.length) out.push('恢复率最低的 3 家：' + lower.slice(0, 3).map(m => m.museum + ' ' +
        A.fmtPct(m.recovery_2025_vs_2019)).join('、') + '；恢复率 = 2025 年到访 ÷ 2019 年到访，低于 100% 即未回到疫前。');
      return out;
    }
    if (page === '05') {
      const out = [];
      const sup = f.byProvince.filter(x => x.supply > 0).sort((a, b) => b.supply - a.supply || b.visits - a.visits);
      const act = f.byProvince.filter(x => x.activate > 0).sort((a, b) => b.activate - a.activate || b.collections - a.collections);
      if (f.mismatch.total) {
        out.push('错配省份分布：补供给 ' + f.mismatch.supply + ' 家（' +
          (sup.length ? sup.map(x => x.province + ' ' + x.supply + ' 家').join('、') : '无') + '）；盘活存量 ' +
          f.mismatch.activate + ' 家（' + (act.length ? act.map(x => x.province + ' ' + x.activate + ' 家').join('、') : '无') + '）。');
      }
      out.push('样本为 8 省各 5 家、山西 2 家，省域汇总仅作示范，不外推全省；上方省级面板为 2013—2022 年口径，与馆级数据不同源。');
      return out;
    }
    return A.narrateFacts(f, { boundary: false });
  };

  /* 把自动解读句写进页面的 #page-insight（没有该容器的页面直接跳过） */
  A.renderInsight = function (lines) {
    const el = document.getElementById('page-insight');
    if (!el) return;
    if (!lines || !lines.length) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    el.innerHTML = '<span class="ins-tag">本页解读</span><div class="ins-body">' +
      lines.map(t => '<span class="ins-s">' + t + '</span>').join('') + '</div>';
  };

  A.detail = function (name) {
    const m = A.museum(name);
    if (!m) return;
    A._detailName = name; // 供缩放后按原内容重建抽屉
    const y = A.cur(m);
    const peers0 = A.museums.filter(x => x.museum !== name && x.province === m.province && x.grade === m.grade);
    const peers = peers0.length ? peers0 : A.museums.filter(x => x.museum !== name && x.grade === m.grade);
    const ext = A.EXTREME[name] ? '<div class="banner" style="margin-top:8px">⚠ 异常值口径：' + A.EXTREME[name] + '</div>' : '';
    // 恢复形态：以 1.0（回到 2019 年）为界做两期交叉，与 03 页「恢复形态小结」同一口径
    const r23 = m.recovery_2023_vs_2019, r25 = m.recovery_2025_vs_2019;
    let recKind = '', recCol = '#6B4F3A', recDef = '';
    if (r23 != null && r25 != null) {
      if (r25 >= 1) { recKind = r23 >= 1 ? '持续在线' : '低位回升'; recCol = r23 >= 1 ? '#6B4F3A' : '#8C7A5E'; }
      else { recKind = r23 >= 1 ? '高位回落' : '双期未复'; recCol = r23 >= 1 ? '#B04A3A' : '#A98A5E'; }
      recDef = '2023 年 ' + (r23 >= 1 ? '≥' : '<') + '1、2025 年 ' + (r25 >= 1 ? '≥' : '<') + '1';
    }
    const recBlock = '<div class="dt-rec">' +
      '<div><b>恢复形态</b>' + (recKind ? '<span class="rec-tag" style="--c:' + recCol + '">' + recKind + '</span>' : '<span class="dt-num">—</span>') + '</div>' +
      '<div><b>恢复率 2025/2019（最新年）</b><span class="dt-num">' + A.fmtPct(m.recovery_2025_vs_2019) + '</span></div>' +
      '<div><b>恢复率 2023/2019（放开首年）</b><span class="dt-num">' + A.fmtPct(m.recovery_2023_vs_2019) + '</span></div>' +
      '</div>';
    const noteBlock = '<div class="dt-note">' +
      '<div class="dt-row"><b>恢复率</b><p>当年到访 ÷ 2019 年到访，1.0 = 回到疫前；2023 为转段后第一个完整年（放开初期），2025 为最新完整年（当前水平）。</p></div>' +
      (recKind ? '<div class="dt-row"><b>形态</b><p>以 1.0 为界两期交叉，该馆 2023 年 ' + (r23 >= 1 ? '≥' : '<') + '1、2025 年 ' + (r25 >= 1 ? '≥' : '<') + '1，属「' + recKind + '」。</p></div>' : '') +
      '</div>';
    const src = m.visits_2025_source ? '<div class="dt-src">2025 参观量来源：' + m.visits_2025_source + '</div>' : '';
    const root = document.getElementById('modal-root');
    /* soft：详情抽屉不压暗底色，右侧面板拉开时左侧图表仍可见 —— 点圆点的「联动高亮」才看得见 */
    root.innerHTML = '<div class="modal-mask soft"><div class="modal">' +
      '<button class="close">×</button><h3>' + name + '</h3>' +
      '<div class="m3d-slot" id="m3d-slot"></div>' +
      '<div class="kv">' +
      '<div><b>省份 / 城市</b>' + m.province + ' · ' + A.cityOf(m) + '</div>' +
      '<div><b>经纬度（GCJ-02）</b>' + A.fmt1(m.lon) + '，' + A.fmt1(m.lat) + '</div>' +
      '<div><b>质量等级</b>' + m.grade + '</div>' +
      '<div><b>免费开放</b>' + m.free + '</div>' +
      '<div><b>藏品（' + A.state.year + ' 年）</b>' + A.fmtInt(y.collections) + ' 件</div>' +
      '<div><b>珍贵文物</b>' + A.fmtInt(y.relics) + ' 件</div>' +
      '<div><b>陈列展览</b>' + A.fmtInt(y.exhibits) + ' 个</div>' +
      '<div><b>到访（' + A.state.year + ' 年）</b>' + A.fmt1(y.visits) + ' 万人次</div>' +
      '<div><b>疫情前（2019）</b>' + A.fmt1(m.visits_2019) + ' 万人次</div>' +
      '<div><b>2025 年（最新）</b>' + A.fmt1(m.visits_2025) + ' 万人次</div>' +
      '</div>' + recBlock + noteBlock + ext + src +
      '<div class="chart sm" id="dt-chart"></div>' +
      '<div class="note dt-chart-note">指标：年参观量（万人次）｜口径：2020—2022 为疫情期，不可与 2019 直接比较</div>' +
      '<h3 style="margin-top:10px">同省同等级对标</h3>' +
      '<table><tr><th>馆名</th><th>省</th><th class="num">藏品(件)</th><th class="num">' + A.state.year + ' 到访(万人次)</th><th class="num">恢复率 2025/2019</th></tr>' +
      peers.map(p => { const pr = A.cur(p); return '<tr><td><a href="javascript:void(0)" data-m="' + p.museum + '">' + p.museum + '</a></td><td>' + A.short(p.province) + '</td><td class="num">' + A.fmtInt(pr.collections) + '</td><td class="num">' + A.fmt1(pr.visits) + '</td><td class="num">' + A.fmtPct(p.recovery_2025_vs_2019) + '</td></tr>'; }).join('') +
      '</table>' +
      '<div class="note" style="border:0;padding:0;margin-top:6px">' + A.DECL + '</div>' +
      '</div></div>';
    if (A._release) { try { A._release(); } catch (e0) { } A._release = null; }
    A.initModal(root.querySelector('.modal'));
    A._release = A.trapFocus(root.querySelector('.modal'));
    root.querySelector('.close').addEventListener('click', A.closeDetail);
    root.querySelector('.modal-mask').addEventListener('click', e => { if (e.target.classList.contains('modal-mask')) A.closeDetail(); });
    root.querySelectorAll('a[data-m]').forEach(a => a.addEventListener('click', () => A.detail(a.dataset.m)));
    A.ensureEcharts(() => {
      const c = A.mk('dt-chart');
      const rows = A.yearly.filter(r => r.museum === name).sort((a, b) => a.year - b.year);
      c.setOption({
        tooltip: A.tip('万人次', '2020—2022 疫情期'),
        grid: { left: 48, right: 20, top: 36, bottom: 28 },
        xAxis: { type: 'category', data: rows.map(r => r.year + ''), axisLabel: { color: '#6E6049', fontSize: 11, margin: 8 } },
        yAxis: { type: 'value', name: '万人次', nameGap: 10, nameTextStyle: { color: '#8E7B5C', fontSize: 11, align: 'left' },
          axisLabel: { color: '#6E6049', fontSize: 10.5 }, splitLine: { lineStyle: { color: 'rgba(217,205,181,.55)' } } },
        series: [{ type: 'line', name: '年参观量', data: rows.map(r => r.visits),
          itemStyle: { color: '#6B4F3A' }, lineStyle: { width: 2 }, symbolSize: 6,
          label: { show: true, fontSize: 11, color: '#6B4F3A', distance: 5, formatter: p => A.fmt1(p.value) } }]
      }, true);
      requestAnimationFrame(function () { A.drawLine('dt-chart', 600); });
    });
    /* V19：馆名下方挂载馆舍 3D 缩略图（按需加载，关闭抽屉时销毁） */
    if (window.Museum3D) {
      try { if (A._m3d) A._m3d.destroy(); A._m3d = window.Museum3D.mount(root.querySelector('#m3d-slot'), name); }
      catch (e) { /* 3D 失败不影响详情主体 */ }
    }
  };
  A.closeDetail = function () {
    A._detailName = null;
    if (A._m3d) { try { A._m3d.destroy(); } catch (e) {} A._m3d = null; }
    const root = document.getElementById('modal-root'); if (root) root.innerHTML = '';
    if (A._release) { var rel = A._release; A._release = null; rel(); }
  };
})();
