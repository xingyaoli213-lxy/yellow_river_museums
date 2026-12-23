/* ============================================================
   馆舍 3D · 详情抽屉按需加载器（黄敏敏 V20；V23 起支持真实照片图生 GLB）
   ------------------------------------------------------------
   - 两条路径：
     a) 真实照片图生 3D（REAL_FILES 所列馆）：每家一个独立内嵌 GLB 脚本（assets/models/embedded/real/<slug>.js），
        打开该馆详情时才加载该馆脚本与本地 GLTFLoader.js 内存解析，
        界面标注「馆舍 3D 模型 · 实景照片生成 / 非实测复原」；失败或无数据时自动回退到体块。
     b) 其余馆参数化体块：纯 three.js 几何体拼装；不加载模型文件、不依赖网络
   - 体量按公开数据三维度换算（非真实建筑复原，界面标注「馆舍体量示意 · 非实测复原」）：
       面阔 w  ← 藏品数（件）的对数
       进深 d  ← 2025 年到访量（万人次）的对数
       主体高 h ← 到访量对数 + 质量等级修正
       层数 fl / 柱数 co / 屋顶样式 ro / 侧翼 wi / 配色 pa 同由等级、藏品、到访推导
     42 家参数组合互不重复（签名 = w,d,h,fl,co,ro,wi，脚本已校验唯一）
   - 仅在 App.detail 打开详情抽屉时按需加载本地 three.min.js（真实模型另按需加载 GLTFLoader.js 与本馆 GLB 脚本）
   - 关闭抽屉：取消 RAF、dispose 几何体/材质/贴图/渲染器、移除画布
   - 缓慢自转、可拖拽；尊重 prefers-reduced-motion；打印时 CSS 隐藏
   ============================================================ */
(function (global) {
  'use strict';

  var VENDOR = 'assets/vendor/';
  /* 已接入真实照片图生 3D 模型的馆 → 各自的内嵌 GLB 脚本（assets/models/embedded/real/<slug>.js，键名须与该脚本写入的馆名一致） */
  var REAL_FILES = {
    '陕西历史博物馆': 'shaanxi',
    '秦始皇帝陵博物院': 'qin',
    '山东博物馆': 'shandong',
    '河南博物院': 'henan',
    '孔子博物馆': 'kongzi',
    '山西博物院': 'shanxi',
    '洛阳博物馆': 'luoyang',
    '成都博物馆': 'chengdu',
    '内蒙古博物院': 'neimenggu',
    '甘肃省博物馆': 'gansu',
    '呼和浩特博物馆': 'huhehaote'
  };
  var REAL_NAMES = Object.keys(REAL_FILES);
  var _libPromise = null;

  /* 42 家参数表（由 data/museums.json 换算生成）
     w 面阔 · d 进深 · h 主体高 · fl 层数 · co 正面柱数 · ro 屋顶样式
     wi 侧翼 · pa 等级配色(0 一级 / 1 二级 / 2 三级 / 3 未定级) · g 等级 · c 藏品件 · v 2025 到访万人次 */
  var PARAMS = {"三星堆博物馆":{"w":2.3,"d":2.18,"h":2.33,"fl":3,"co":4,"ro":3,"wi":1,"pa":0,"g":"一级","c":1100,"v":608.0},"临夏回族自治州彩陶馆（州博物馆）":{"w":2.9,"d":1.75,"h":1.67,"fl":1,"co":5,"ro":1,"wi":0,"pa":1,"g":"二级","c":36145,"v":42.05},"临汾市博物馆":{"w":2.56,"d":1.8,"h":1.81,"fl":1,"co":4,"ro":2,"wi":0,"pa":0,"g":"一级","c":5055,"v":55.32},"内蒙古博物院":{"w":3.15,"d":2.05,"h":2.16,"fl":3,"co":6,"ro":3,"wi":1,"pa":0,"g":"一级","c":150466,"v":272.0},"内蒙古河套文化博物院":{"w":2.58,"d":1.66,"h":1.54,"fl":1,"co":4,"ro":1,"wi":0,"pa":1,"g":"二级","c":5748,"v":23.0},"包头博物馆":{"w":3.14,"d":1.84,"h":1.79,"fl":1,"co":6,"ro":2,"wi":0,"pa":1,"g":"二级","c":141402,"v":71.16},"呼和浩特博物馆":{"w":3.14,"d":2.04,"h":2.06,"fl":2,"co":6,"ro":2,"wi":1,"pa":1,"g":"二级","c":141783,"v":246.4},"喇家遗址博物馆":{"w":2.07,"d":1.57,"h":1.26,"fl":1,"co":3,"ro":0,"wi":0,"pa":3,"g":"未定级","c":294,"v":13.29},"四川博物院":{"w":3.2,"d":1.98,"h":2.05,"fl":2,"co":6,"ro":2,"wi":1,"pa":0,"g":"一级","c":196452,"v":168.55},"固原博物馆":{"w":2.84,"d":1.75,"h":1.75,"fl":1,"co":5,"ro":2,"wi":0,"pa":0,"g":"一级","c":24511,"v":41.95},"天水市博物馆":{"w":2.75,"d":1.94,"h":2.0,"fl":2,"co":5,"ro":2,"wi":1,"pa":0,"g":"一级","c":14568,"v":134.3},"孔子博物馆":{"w":3.3,"d":2.15,"h":2.29,"fl":3,"co":6,"ro":3,"wi":1,"pa":0,"g":"一级","c":364191,"v":500.0},"宁夏回族自治区博物馆":{"w":2.97,"d":1.94,"h":2.0,"fl":2,"co":5,"ro":2,"wi":1,"pa":0,"g":"一级","c":52271,"v":130.6},"山东博物馆":{"w":3.2,"d":2.08,"h":2.2,"fl":3,"co":6,"ro":3,"wi":1,"pa":0,"g":"一级","c":201876,"v":328.0},"山西博物院":{"w":3.41,"d":2.09,"h":2.21,"fl":3,"co":7,"ro":3,"wi":1,"pa":0,"g":"一级","c":657736,"v":343.12},"庆城县博物馆":{"w":2.62,"d":1.65,"h":1.45,"fl":1,"co":5,"ro":1,"wi":0,"pa":2,"g":"三级","c":7056,"v":22.36},"延安革命纪念馆":{"w":2.9,"d":2.01,"h":2.1,"fl":3,"co":5,"ro":3,"wi":1,"pa":0,"g":"一级","c":35869,"v":208.4},"开封市博物馆":{"w":2.83,"d":1.99,"h":2.07,"fl":2,"co":5,"ro":2,"wi":1,"pa":0,"g":"一级","c":23212,"v":182.7},"成都博物馆":{"w":3.22,"d":2.09,"h":2.21,"fl":3,"co":6,"ro":3,"wi":1,"pa":0,"g":"一级","c":221967,"v":339.0},"河南博物院":{"w":3.18,"d":2.1,"h":2.21,"fl":3,"co":6,"ro":3,"wi":1,"pa":0,"g":"一级","c":178592,"v":354.3},"洛阳博物馆":{"w":2.81,"d":2.1,"h":2.22,"fl":3,"co":5,"ro":3,"wi":1,"pa":0,"g":"一级","c":21613,"v":363.2},"济南市博物馆":{"w":3.04,"d":1.76,"h":1.76,"fl":1,"co":6,"ro":2,"wi":0,"pa":0,"g":"一级","c":77395,"v":44.53},"济宁市博物馆":{"w":3.16,"d":1.88,"h":1.92,"fl":1,"co":6,"ro":2,"wi":0,"pa":0,"g":"一级","c":161148,"v":90.4},"玉树州博物馆":{"w":2.5,"d":1.33,"h":0.94,"fl":1,"co":4,"ro":0,"wi":0,"pa":3,"g":"未定级","c":3600,"v":3.07},"甘孜藏族自治州民族博物馆":{"w":2.64,"d":1.47,"h":1.13,"fl":1,"co":5,"ro":0,"wi":0,"pa":3,"g":"未定级","c":7888,"v":7.09},"甘肃省博物馆":{"w":3.3,"d":2.05,"h":2.15,"fl":3,"co":6,"ro":3,"wi":1,"pa":0,"g":"一级","c":350000,"v":258.0},"盐池县博物馆":{"w":2.59,"d":1.78,"h":1.63,"fl":1,"co":4,"ro":1,"wi":0,"pa":2,"g":"三级","c":6074,"v":50.99},"石嘴山市博物馆":{"w":2.27,"d":1.53,"h":1.29,"fl":1,"co":4,"ro":0,"wi":0,"pa":2,"g":"三级","c":920,"v":10.66},"秦始皇帝陵博物院":{"w":2.63,"d":2.28,"h":2.46,"fl":3,"co":5,"ro":3,"wi":1,"pa":0,"g":"一级","c":7621,"v":1097.7},"红军长征胜利纪念馆":{"w":2.35,"d":1.97,"h":1.88,"fl":2,"co":4,"ro":1,"wi":1,"pa":2,"g":"三级","c":1493,"v":160.8},"菏泽市博物馆":{"w":2.7,"d":1.69,"h":1.5,"fl":1,"co":5,"ro":1,"wi":0,"pa":2,"g":"三级","c":11499,"v":27.52},"西夏博物馆":{"w":2.66,"d":1.93,"h":1.91,"fl":2,"co":5,"ro":2,"wi":1,"pa":1,"g":"二级","c":8700,"v":123.95},"西安碑林博物馆":{"w":2.75,"d":1.9,"h":1.96,"fl":2,"co":5,"ro":2,"wi":1,"pa":0,"g":"一级","c":14544,"v":107.7},"郑州博物馆":{"w":2.97,"d":1.96,"h":2.03,"fl":2,"co":5,"ro":2,"wi":1,"pa":0,"g":"一级","c":53792,"v":150.0},"鄂尔多斯市博物院":{"w":2.9,"d":1.8,"h":1.82,"fl":1,"co":5,"ro":2,"wi":0,"pa":0,"g":"一级","c":36295,"v":56.8},"阿坝州博物馆":{"w":2.91,"d":1.41,"h":1.05,"fl":1,"co":5,"ro":0,"wi":0,"pa":3,"g":"未定级","c":37556,"v":5.1},"陕西历史博物馆":{"w":3.57,"d":2.16,"h":2.3,"fl":3,"co":7,"ro":3,"wi":1,"pa":0,"g":"一级","c":1725754,"v":521.0},"青海柳湾彩陶博物馆":{"w":2.91,"d":1.4,"h":1.19,"fl":1,"co":5,"ro":1,"wi":0,"pa":1,"g":"二级","c":38648,"v":4.59},"青海省博物馆":{"w":2.77,"d":1.88,"h":1.93,"fl":1,"co":5,"ro":2,"wi":0,"pa":0,"g":"一级","c":16742,"v":94.0},"韩城市博物馆":{"w":2.72,"d":1.47,"h":1.21,"fl":1,"co":5,"ro":0,"wi":0,"pa":2,"g":"三级","c":12622,"v":7.14},"黄南州民族博物馆":{"w":2.45,"d":1.39,"h":1.1,"fl":1,"co":4,"ro":0,"wi":0,"pa":2,"g":"三级","c":2703,"v":4.32},"黄河博物馆":{"w":2.82,"d":1.5,"h":1.17,"fl":1,"co":5,"ro":0,"wi":0,"pa":3,"g":"未定级","c":22000,"v":8.61}};

  /* 等级配色：暖米白墙体 + 由等级区分的屋顶色（一级朱红 / 二级赭石 / 三级灰青 / 未定级灰褐） */
  var PALETTES = [
    { wall: '#F3E7CF', wallShade: '#E3D2B3', roof: '#AE4A33', roofDark: '#7C2F22', col: '#8A3B2B', base: '#E0CFAF', base2: '#EDE0C5', trim: '#D5B985', gold: '#DDB55E', glass: '#5D6E73', door: '#3D2B1E' },
    { wall: '#F1E3C8', wallShade: '#DFCFAF', roof: '#A2603A', roofDark: '#7A4226', col: '#7B5337', base: '#DECDAE', base2: '#EBDEC3', trim: '#CBA873', gold: '#D4AE5E', glass: '#5A696D', door: '#3D2B1E' },
    { wall: '#EEE5D2', wallShade: '#DCCFB6', roof: '#877B63', roofDark: '#655B49', col: '#695A46', base: '#D9CBB1', base2: '#E7DBC5', trim: '#B9A785', gold: '#C9B07A', glass: '#55605F', door: '#3C2F24' },
    { wall: '#ECE6D9', wallShade: '#DAD2C2', roof: '#958C80', roofDark: '#736B62', col: '#6A6259', base: '#D8CEBD', base2: '#E5DDCE', trim: '#B6AA96', gold: '#C6B58E', glass: '#55605F', door: '#3C2F24' }
  ];

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src; s.async = false;
      s.onload = resolve;
      s.onerror = function () { reject(new Error('load fail: ' + src)); };
      document.head.appendChild(s);
    });
  }

  function ensureLibs() {
    if (global.THREE) return Promise.resolve();
    if (_libPromise) return _libPromise;
    _libPromise = loadScript(VENDOR + 'three.min.js');
    return _libPromise;
  }

  /* ---------- 通用小工具 ---------- */
  function box(parent, mat, sw, sh, sd, x, y, z) {
    var m = new THREE.Mesh(new THREE.BoxGeometry(sw, sh, sd), mat);
    m.position.set(x || 0, y || 0, z || 0);
    parent.add(m);
    return m;
  }
  function stdMat(color, rough, metal) {
    return new THREE.MeshStandardMaterial({ color: color, roughness: rough == null ? 0.9 : rough, metalness: metal || 0 });
  }

  /* 四坡曲面屋顶：底 w×d，顶 topW×topD（topD = 0 时为正脊 / 攒尖），高 h；t^1.6 曲线做出檐口平缓、近脊陡峭的举折感 */
  function roofGeo(w, d, h, topW, topD, segs) {
    var seg = segs || 5;
    var pos = [];
    function tri(a, b, c) { pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]); }
    function quad(a, b, c, e) { tri(a, b, c); tri(a, c, e); }
    function ring(t) {
      return { hw: (w + (topW - w) * t) / 2, hd: (d + (topD - d) * t) / 2, y: h * Math.pow(t, 1.6) };
    }
    for (var i = 0; i < seg; i++) {
      var r0 = ring(i / seg), r1 = ring((i + 1) / seg);
      var a = [-r0.hw, r0.y, r0.hd], b = [r0.hw, r0.y, r0.hd], c = [r0.hw, r0.y, -r0.hd], e = [-r0.hw, r0.y, -r0.hd];
      if (i === seg - 1 && topW <= 0.001 && topD <= 0.001) {
        var apex = [0, h, 0];
        tri(a, b, apex); tri(b, c, apex); tri(c, e, apex); tri(e, a, apex);
      } else {
        var a1 = [-r1.hw, r1.y, r1.hd], b1 = [r1.hw, r1.y, r1.hd], c1 = [r1.hw, r1.y, -r1.hd], e1 = [-r1.hw, r1.y, -r1.hd];
        quad(a, b, b1, a1);                 // 正坡
        quad(c, e, e1, c1);                 // 背坡
        if (r1.hd > 1e-4) { quad(b, c, c1, b1); quad(e, a, a1, e1); }   // 两山坡（顶为矩形，围合鼓座）
        else { tri(b, c, b1); tri(e, a, a1); }                          // 两山尖（正脊 / 攒尖）
      }
    }
    var q0 = [-w / 2, 0, d / 2], q1 = [w / 2, 0, d / 2], q2 = [w / 2, 0, -d / 2], q3 = [-w / 2, 0, -d / 2];
    tri(q0, q3, q2); tri(q0, q2, q1);       // 底封口（朝下）
    if (topW > 0.001 && topD > 0.001) {
      var t0 = [-topW / 2, h, topD / 2], t1 = [topW / 2, h, topD / 2], t2 = [topW / 2, h, -topD / 2], t3 = [-topW / 2, h, -topD / 2];
      tri(t0, t1, t2); tri(t0, t2, t3);     // 顶封口（朝上，会被鼓座压住）
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    return geo;
  }

  /* 带檐板、正脊、垂脊、翘角、宝顶的屋顶组；rotY 可把正脊转到另一方向（侧翼用） */
  function addRoof(parent, w, d, h, topW, topD, x, y, z, mat, darkMat, goldMat, rotY) {
    var grp = new THREE.Group();
    grp.position.set(x || 0, y || 0, z || 0);
    grp.rotation.y = rotY || 0;
    grp.add(new THREE.Mesh(roofGeo(w, d, h, topW, topD), mat));
    var eave = new THREE.Mesh(new THREE.BoxGeometry(w + 0.06, 0.05, d + 0.06), darkMat);
    eave.position.y = 0.0; grp.add(eave);
    var hwT = topW / 2, hdT = Math.max(0, topD / 2);
    var corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (var k = 0; k < 4; k++) {
      var sx = corners[k][0], sz = corners[k][1];
      var pA = new THREE.Vector3(sx * w / 2, 0.03, sz * d / 2);
      var pB = new THREE.Vector3(sx * hwT, h + 0.03, sz * hdT);
      var dir = pB.clone().sub(pA), len = dir.length();
      if (len < 0.06) continue;
      var rib = new THREE.Mesh(new THREE.BoxGeometry(len + 0.04, 0.05, 0.055), darkMat);
      rib.position.copy(pA).add(pB).multiplyScalar(0.5);
      rib.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir.normalize());
      grp.add(rib);
    }
    if (topW > 0.05 && topD <= 0.001) {
      var ridge = new THREE.Mesh(new THREE.BoxGeometry(topW + 0.16, 0.075, 0.11), darkMat);
      ridge.position.y = h + 0.015; grp.add(ridge);
      for (var s = -1; s <= 1; s += 2) {
        var orn = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.14, 0.08), darkMat);
        orn.position.set(s * (topW / 2 + 0.06), h + 0.065, 0); grp.add(orn);
      }
    }
    if (topW <= 0.001 && topD <= 0.001) {
      var fin = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 10), goldMat);
      fin.position.y = h + 0.05; grp.add(fin);
      var spike = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.18, 8), goldMat);
      spike.position.y = h + 0.16; grp.add(spike);
    }
    for (var t = 0; t < 4; t++) {
      var tx = corners[t][0], tz = corners[t][1];
      var tip = new THREE.Mesh(new THREE.ConeGeometry(0.052, 0.24, 6), darkMat);
      tip.position.set(tx * (w / 2 + 0.035), 0.075, tz * (d / 2 + 0.035));
      tip.rotation.set(tz * 0.95, 0, -tx * 0.95);
      grp.add(tip);
    }
    parent.add(grp);
    return grp;
  }

  function buildBuilding(p) {
    var pal = PALETTES[p.pa] || PALETTES[3];
    var g = new THREE.Group();
    var w = p.w, d = p.d, h = p.h, fl = p.fl, co = p.co, ro = p.ro, wi = p.wi;

    var wallMat = stdMat(pal.wall, 0.93, 0);
    var wallShadeMat = stdMat(pal.wallShade || pal.wall, 0.92, 0);
    var roofMat = stdMat(pal.roof, 0.74, 0.04);
    var roofDarkMat = stdMat(pal.roofDark, 0.82, 0.03);
    var colMat = stdMat(pal.col, 0.76, 0.02);
    var baseMat = stdMat(pal.base, 0.95, 0);
    var base2Mat = stdMat(pal.base2, 0.94, 0);
    var trimMat = stdMat(pal.trim, 0.78, 0.03);
    var goldMat = stdMat(pal.gold, 0.42, 0.55);
    var glassMat = stdMat(pal.glass, 0.22, 0.42);
    var darkMat = stdMat(pal.door, 0.8, 0.02);
    var carpetMat = stdMat('#8E352B', 0.92, 0);

    /* 台基（两层 + 压顶线）+ 正面大台阶（带垂带、红毯） */
    box(g, baseMat, w + 1.04, 0.14, d + 1.00, 0, 0.07, 0);
    box(g, trimMat, w + 1.09, 0.035, d + 1.05, 0, 0.1575, 0);
    box(g, base2Mat, w + 0.54, 0.12, d + 0.52, 0, 0.175 + 0.06, 0);
    box(g, trimMat, w + 0.58, 0.028, d + 0.56, 0, 0.295 + 0.004, 0);
    var baseH = 0.30;

    var sw = Math.min(1.10, w * 0.42);
    for (var st = 0; st < 5; st++) {
      var sy = 0.30 - st * 0.056;
      var sz = d / 2 + 0.30 + st * 0.155;
      box(g, base2Mat, sw, sy, 0.16, 0, sy / 2, sz);
      box(g, carpetMat, Math.min(0.46, sw * 0.46), 0.012, 0.155, 0, sy + 0.006, sz);
    }
    for (var ck = -1; ck <= 1; ck += 2) {
      box(g, trimMat, 0.13, 0.31, 0.90, ck * (sw / 2 + 0.075), 0.155, d / 2 + 0.64);
      box(g, baseMat, 0.19, 0.05, 0.98, ck * (sw / 2 + 0.075), 0.33, d / 2 + 0.64);
    }

    /* 主体墙身 + 墙裙 + 角柱 + 层间腰线 + 檐下额枋 */
    box(g, wallMat, w, h, d, 0, baseH + h / 2, 0);
    box(g, baseMat, w + 0.06, 0.11, d + 0.06, 0, baseH + 0.055, 0);
    for (var px = -1; px <= 1; px += 2) {
      for (var pz = -1; pz <= 1; pz += 2) {
        box(g, colMat, 0.11, h, 0.11, px * (w / 2 - 0.025), baseH + h / 2, pz * (d / 2 - 0.025));
      }
    }
    for (var f = 1; f < fl; f++) {
      box(g, trimMat, w + 0.08, 0.05, d + 0.08, 0, baseH + h * f / fl, 0);
    }
    box(g, trimMat, w + 0.30, 0.115, d + 0.34, 0, baseH + h - 0.045, 0.02);

    /* 正面柱列：柱础 + 收分柱身 + 柱头（柱顶托住檐下额枋） */
    var nCo = Math.max(2, co);
    var colTopY = baseH + h - 0.10;
    var shaftH = Math.max(0.2, colTopY - baseH - 0.12);
    for (var c = 0; c < nCo; c++) {
      var cx = -w / 2 + 0.18 + (w - 0.36) * c / (nCo - 1);
      box(g, base2Mat, 0.15, 0.06, 0.16, cx, baseH + 0.03, d / 2 + 0.055);
      var shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.058, shaftH, 10), colMat);
      shaft.position.set(cx, baseH + 0.06 + shaftH / 2, d / 2 + 0.055); g.add(shaft);
      box(g, trimMat, 0.16, 0.06, 0.17, cx, colTopY - 0.03, d / 2 + 0.055);
    }

    /* 中央入口：石质门套 + 玻璃门 + 竖梃 + 门楣横档 + 匾额（金边深底，示意不写字） */
    var doorW = Math.min(0.48, w * 0.20), doorH = Math.min(0.74, h * 0.42);
    box(g, base2Mat, doorW + 0.24, doorH + 0.20, 0.09, 0, baseH + (doorH + 0.20) / 2, d / 2 + 0.035);
    box(g, trimMat, doorW + 0.10, doorH + 0.08, 0.05, 0, baseH + (doorH + 0.08) / 2, d / 2 + 0.09);
    box(g, darkMat, doorW, doorH, 0.05, 0, baseH + doorH / 2, d / 2 + 0.105);
    for (var m = -1; m <= 1; m++) {
      box(g, goldMat, 0.022, doorH, 0.02, m * doorW / 3, baseH + doorH / 2, d / 2 + 0.135);
    }
    box(g, goldMat, doorW, 0.028, 0.02, 0, baseH + doorH * 0.74, d / 2 + 0.135);
    var paW = Math.min(0.50, w * 0.21), paY = baseH + doorH + 0.31;
    box(g, goldMat, paW, 0.145, 0.03, 0, paY, d / 2 + 0.10);
    box(g, darkMat, paW - 0.06, 0.09, 0.034, 0, paY, d / 2 + 0.10);

    /* 窗（二层以上）：正面 4 扇/层 + 两侧各 4 扇/层，带窗台线 */
    if (fl > 1) {
      var winH = Math.min(0.26, h / fl * 0.44), winW = 0.27;
      for (var wf = 1; wf < fl; wf++) {
        var wy = baseH + h * (wf + 0.48) / fl;
        for (var ws = -1; ws <= 1; ws += 2) {
          for (var wt = 0; wt < 2; wt++) {
            var wx = ws * w * (0.20 + wt * 0.205);
            box(g, glassMat, winW, winH, 0.035, wx, wy, d / 2 + 0.012);
            box(g, trimMat, winW + 0.08, 0.035, 0.07, wx, wy - winH / 2 - 0.02, d / 2 + 0.025);
            box(g, trimMat, winW + 0.08, 0.035, 0.06, wx, wy + winH / 2 + 0.02, d / 2 + 0.02);
            box(g, glassMat, winW, winH, 0.035, wx, wy, -d / 2 - 0.012);
            for (var sx2 = -1; sx2 <= 1; sx2 += 2) {
              var szw = sx2 * d * (0.20 + wt * 0.19);
              box(g, glassMat, 0.035, winH, winW, w / 2 + 0.012, wy, szw);
              box(g, trimMat, 0.07, 0.035, winW + 0.08, w / 2 + 0.025, wy - winH / 2 - 0.02, szw);
            }
          }
        }
      }
    }

    /* 侧翼（到访量高的馆）：台基 + 墙身 + 腰线 + 侧窗 + 曲面坡顶（正脊沿进深方向） */
    var rh = Math.max(0.44, Math.min(0.98, 0.36 + h * 0.27));
    if (wi) {
      var ww = Math.max(0.50, w * 0.25), wd = d * 0.70, wh = h * 0.56;
      for (var side = -1; side <= 1; side += 2) {
        var wx0 = side * (w / 2 + ww / 2 + 0.03);
        box(g, baseMat, ww + 0.28, 0.13, wd + 0.28, wx0, 0.065, 0);
        box(g, trimMat, ww + 0.32, 0.03, wd + 0.32, wx0, 0.145, 0);
        box(g, wallMat, ww, wh, wd, wx0, baseH + wh / 2, 0);
        box(g, trimMat, ww + 0.07, 0.05, wd + 0.07, wx0, baseH + wh * 0.52, 0);
        box(g, trimMat, ww + 0.22, 0.09, wd + 0.22, wx0, baseH + wh - 0.04, 0);
        if (fl > 1) {
          for (var wl = 0; wl < 2; wl++) {
            var wyy = baseH + wh * (0.30 + wl * 0.36), wzz = wd * (0.22 + (wl % 2) * 0.0);
            for (var sideZ = -1; sideZ <= 1; sideZ += 2) {
              box(g, glassMat, 0.035, 0.17, 0.23, wx0 + side * (ww / 2 + 0.012), wyy, sideZ * wd * 0.22);
            }
          }
        }
        if (ro === 0) {
          box(g, roofMat, ww + 0.24, 0.07, wd + 0.24, wx0, baseH + wh + 0.045, 0);
          box(g, trimMat, ww + 0.24, 0.08, 0.05, wx0, baseH + wh + 0.12, wd / 2 + 0.095);
          box(g, trimMat, ww + 0.24, 0.08, 0.05, wx0, baseH + wh + 0.12, -wd / 2 - 0.095);
        } else {
          var wrW = wd + 0.50, wrD = ww + 0.50, wrH = rh * 0.62;
          addRoof(g, wrW, wrD, wrH, wrW * 0.46, 0, wx0, baseH + wh + 0.02, 0, roofMat, roofDarkMat, goldMat, Math.PI / 2);
        }
      }
    }

    /* 屋顶：0 平顶 · 1 单檐（庑殿） · 2 重檐 · 3 三重檐（围合式裙檐 + 鼓座 + 上层屋顶） */
    var roofBaseY = baseH + h + 0.02;
    var roofW = w + (p.pa === 0 ? 0.96 : 0.80), roofD = d + (p.pa === 0 ? 0.96 : 0.80);
    if (ro === 0) {
      box(g, roofMat, roofW, 0.085, roofD, 0, roofBaseY + 0.042, 0);
      var parH = 0.14, pt = 0.055, pY = roofBaseY + 0.085 + parH / 2;
      box(g, trimMat, roofW, parH, pt, 0, pY, roofD / 2 - pt / 2);
      box(g, trimMat, roofW, parH, pt, 0, pY, -(roofD / 2 - pt / 2));
      box(g, trimMat, pt, parH, roofD, roofW / 2 - pt / 2, pY, 0);
      box(g, trimMat, pt, parH, roofD, -(roofW / 2 - pt / 2), pY, 0);
      var lw = w * 0.36, ld = d * 0.28, lz = -d * 0.06;
      box(g, wallShadeMat, lw, 0.15, ld, 0, roofBaseY + 0.085 + 0.075, lz);
      box(g, roofDarkMat, lw + 0.16, 0.05, ld + 0.16, 0, roofBaseY + 0.085 + 0.15 + 0.025, lz);
    } else if (ro === 1) {
      addRoof(g, roofW, roofD, rh, roofW * 0.46, 0, 0, roofBaseY, 0, roofMat, roofDarkMat, goldMat);
    } else if (ro === 2) {
      var d1W = w * 0.66, d1D = d * 0.66;
      var t1H = rh * 0.52, t1Top = roofBaseY + t1H;
      addRoof(g, roofW, roofD, t1H, d1W, d1D, 0, roofBaseY, 0, roofMat, roofDarkMat, goldMat);
      var drumH1 = 0.20;
      box(g, wallMat, d1W, drumH1, d1D, 0, t1Top - 0.012 + drumH1 / 2, 0);
      box(g, trimMat, d1W + 0.06, 0.045, d1D + 0.06, 0, t1Top - 0.012 + drumH1 * 0.72, 0);
      var y2 = t1Top - 0.012 + drumH1 - 0.015;
      var r2W = d1W + 0.52, r2D = d1D + 0.52, t2H = rh * 0.50;
      addRoof(g, r2W, r2D, t2H, r2W * 0.44, 0, 0, y2, 0, roofMat, roofDarkMat, goldMat);
    } else {
      var a1W = w * 0.74, a1D = d * 0.74;
      var h1 = rh * 0.36, y1t = roofBaseY + h1;
      addRoof(g, roofW, roofD, h1, a1W, a1D, 0, roofBaseY, 0, roofMat, roofDarkMat, goldMat);
      var dh1 = 0.18;
      box(g, wallMat, a1W, dh1, a1D, 0, y1t - 0.012 + dh1 / 2, 0);
      box(g, trimMat, a1W + 0.06, 0.045, a1D + 0.06, 0, y1t - 0.012 + dh1 * 0.72, 0);
      var yb2 = y1t - 0.012 + dh1 - 0.015;
      var a2W = w * 0.47, a2D = d * 0.47;
      var r2w = a1W + 0.46, r2d = a1D + 0.46, h2 = rh * 0.32, y2t = yb2 + h2;
      addRoof(g, r2w, r2d, h2, a2W, a2D, 0, yb2, 0, roofMat, roofDarkMat, goldMat);
      var dh2 = 0.16;
      box(g, wallMat, a2W, dh2, a2D, 0, y2t - 0.012 + dh2 / 2, 0);
      box(g, trimMat, a2W + 0.06, 0.04, a2D + 0.06, 0, y2t - 0.012 + dh2 * 0.72, 0);
      var yb3 = y2t - 0.012 + dh2 - 0.015;
      var r3w = a2W + 0.46, r3d = a2D + 0.46, h3 = rh * 0.36;
      addRoof(g, r3w, r3d, h3, r3w * 0.40, 0, 0, yb3, 0, roofMat, roofDarkMat, goldMat);
    }

    return g;
  }

  function addGround(scene, w, d) {
    var R = Math.max(w, d);
    function disc(r, color, opacity, y) {
      var m = new THREE.Mesh(
        new THREE.CircleGeometry(r, 56),
        new THREE.MeshBasicMaterial({ color: color, transparent: true, opacity: opacity, depthWrite: false })
      );
      m.rotation.x = -Math.PI / 2; m.position.y = y; scene.add(m);
      return m;
    }
    /* 外圈渐隐场地（三层同心，比单圆更柔和） */
    disc(R * 1.42 + 1.5, 0xE9D9BE, 0.26, 0.001);
    disc(R * 1.08 + 1.1, 0xE4D1B1, 0.40, 0.002);
    disc(R * 0.80 + 0.9, 0xDEC9A6, 0.34, 0.003);
    /* 前广场铺装 + 土色收边 */
    var plMat = stdMat('#E9DCC4', 0.96, 0);
    var edgeMat = stdMat('#D3BF9D', 0.96, 0);
    box(scene, edgeMat, w + 2.78, 0.022, d + 3.12, 0, -0.024, 0.32);
    box(scene, plMat, w + 2.60, 0.03, d + 2.94, 0, -0.036, 0.32);
    /* 中轴前路 */
    box(scene, edgeMat, 0.98, 0.012, 1.02, 0, 0.006, d / 2 + 1.60);
    box(scene, plMat, 0.86, 0.014, 0.96, 0, 0.008, d / 2 + 1.60);
    /* 两翼绿化带 + 边石 */
    var lawnMat = stdMat('#9DAF7F', 0.95, 0);
    for (var s = -1; s <= 1; s += 2) {
      box(scene, edgeMat, w * 0.26 + 0.10, 0.035, 0.44, s * (w / 2 + 0.38), 0.012, d / 2 + 0.86);
      box(scene, lawnMat, w * 0.26, 0.045, 0.36, s * (w / 2 + 0.38), 0.018, d / 2 + 0.86);
    }
    /* 门前两株对植小树（树干 + 两团树冠） */
    var trunkMat = stdMat('#7A5A3C', 0.9, 0);
    var leafMat = stdMat('#8CA36C', 0.92, 0);
    var leafMat2 = stdMat('#9BB07C', 0.92, 0);
    for (var t = -1; t <= 1; t += 2) {
      var tx = t * (w / 2 + 0.40), tz = d / 2 + 0.52;
      var trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.045, 0.34, 8), trunkMat);
      trunk.position.set(tx, 0.17, tz); scene.add(trunk);
      var crown = new THREE.Mesh(new THREE.IcosahedronGeometry(0.21, 1), leafMat);
      crown.position.set(tx, 0.47, tz); crown.scale.set(1, 0.94, 1); scene.add(crown);
      var crown2 = new THREE.Mesh(new THREE.IcosahedronGeometry(0.14, 1), leafMat2);
      crown2.position.set(tx + t * 0.06, 0.60, tz - 0.04); scene.add(crown2);
    }
  }

  /* 固定机位：所有馆用同一相机，体量差异（藏品/到访换算）可直接对比 */
  function frameCamera(camera) {
    camera.position.set(6.55, 6.15, 7.55);
    camera.lookAt(0, 2.15, 0);
  }

  /**
   * 在容器里挂载一个馆舍参数化体块。
   * @param {HTMLElement} host 挂载容器（.m3d-slot）
   * @param {string} name 馆名
   * @returns {{destroy:function}} 清理句柄
   */
  /* 先自行检测 WebGL：不支持时直接给占位提示，避免 THREE.WebGLRenderer 在 console 里报 error */
  function hasWebGL() {
    try {
      if (!global.WebGLRenderingContext) return false;
      var cv = document.createElement('canvas');
      return !!(cv.getContext('webgl') || cv.getContext('experimental-webgl'));
    } catch (e) { return false; }
  }

  var REAL_LIB = null, REAL_LOADING = {};
  function hasReal(name) { return REAL_NAMES.indexOf(name) >= 0; }
  function realEntry(name) {
    try { var d = global.__MUSEUM_REAL_3D__; return (d && d[name] && d[name].b64) ? d[name] : null; } catch (e) { return null; }
  }
  function ensureGLTF() {
    if (global.THREE && global.THREE.GLTFLoader) return Promise.resolve();
    return ensureLibs().then(function () {
      if (global.THREE && global.THREE.GLTFLoader) return;
      if (!REAL_LIB) REAL_LIB = loadScript(VENDOR + 'GLTFLoader.js');
      return REAL_LIB;
    });
  }
  function ensureRealData(name) {
    if (realEntry(name)) return Promise.resolve();
    var slug = REAL_FILES[name];
    if (!slug) return Promise.reject(new Error('unknown real model'));
    if (!REAL_LOADING[name]) {
      REAL_LOADING[name] = loadScript('assets/models/embedded/real/' + slug + '.js').then(function () {
        if (!realEntry(name)) throw new Error('real data missing');
      }, function (e) { delete REAL_LOADING[name]; throw e; });
    }
    return REAL_LOADING[name];
  }
  function b64ToBuf(b64) {
    var bin = atob(b64), len = bin.length, out = new Uint8Array(len);
    for (var i = 0; i < len; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  }
  function disposeObject(obj) {
    if (!obj) return;
    obj.traverse(function (o) {
      if (o.geometry) { try { o.geometry.dispose(); } catch (e) {} }
      if (o.material) {
        var mats = Array.isArray(o.material) ? o.material : [o.material];
        for (var i = 0; i < mats.length; i++) {
          var m = mats[i]; if (!m) continue;
          for (var k in m) { var v = m[k]; if (v && v.isTexture) { try { v.dispose(); } catch (e) {} } }
          try { m.dispose(); } catch (e) {}
        }
      }
    });
  }

  function mount(host, name) {
    var handle = { destroy: function () {} };
    if (!host) return handle;
    var p = PARAMS[name];
    var wantReal = hasReal(name);

    if (!p && !wantReal) {
      host.innerHTML = '<div class="m3d-wrap"><div class="m3d-ph">该馆暂无馆舍体量参数</div></div>';
      return handle;
    }

    host.innerHTML =
      '<div class="m3d-wrap">' +
        (wantReal
          ? '<span class="m3d-badge" title="依据馆舍实景照片由 AI 生成，非实测复原">馆舍 3D 模型 · <b>实景照片生成</b></span>' +
            '<span class="m3d-tip">拖动旋转 · 滚轮缩放</span>' +
            '<span class="m3d-sub">依实景照片 AI 生成 · 非实测复原</span>'
          : '<span class="m3d-badge" title="面阔 ' + p.w + ' · 进深 ' + p.d + ' · 主体高 ' + p.h + ' · ' + p.fl + ' 层 · ' + p.g + '">馆舍体量示意 · <b>非实测复原</b></span>' +
            '<span class="m3d-tip">拖动旋转 · 滚轮缩放</span>' +
            '<span class="m3d-sub">体量按 等级 / 藏品数 / 2025 年到访 换算</span>') +
        '<div class="m3d-zoom" style="display:none" role="group" aria-label="缩放控制">' +
          '<button type="button" class="m3d-zbtn" data-z="in" title="放大" aria-label="放大">+</button>' +
          '<button type="button" class="m3d-zbtn" data-z="out" title="缩小" aria-label="缩小">−</button>' +
          '<button type="button" class="m3d-zbtn" data-z="reset" title="恢复默认视角" aria-label="恢复默认视角">⟲</button>' +
        '</div>' +
        '<div class="m3d-ph">' + (wantReal ? '模型加载中…' : '体块生成中…') + '</div>' +
      '</div>';
    var wrap = host.querySelector('.m3d-wrap');
    var ph = host.querySelector('.m3d-ph');
    var zoomBox = host.querySelector('.m3d-zoom');
    var destroyed = false;
    var renderer = null, raf = 0, frameFn = null, scene = null;

    /* ---------- 缩放（滚轮 / 双指捏合 / 按钮；1 = 默认机位） ---------- */
    /* 缩放范围：体块外接范围大，上限略收一些，避免推太近穿进屋里 */
    var zoomState = { cur: 1, apply: null, min: 0.65, max: 2.0 };
    function clampZoom(z) { return Math.max(zoomState.min, Math.min(zoomState.max, z)); }
    function syncZoomBtns() {
      if (!zoomBox) return;
      var bi = zoomBox.querySelector('[data-z="in"]'), bo = zoomBox.querySelector('[data-z="out"]');
      if (bi) bi.disabled = zoomState.cur >= zoomState.max - 0.005;
      if (bo) bo.disabled = zoomState.cur <= zoomState.min + 0.005;
    }
    function setZoom(z) {
      zoomState.cur = clampZoom(z);
      if (zoomState.apply) zoomState.apply(zoomState.cur);
      syncZoomBtns();
    }
    function showZoom() {
      if (!zoomBox) return;
      zoomBox.style.display = '';
      syncZoomBtns();
    }
    if (zoomBox) {
      zoomBox.addEventListener('click', function (e) {
        var b = e.target && e.target.closest ? e.target.closest('.m3d-zbtn') : null;
        if (!b) return;
        var act = b.getAttribute('data-z');
        if (act === 'in') setZoom(zoomState.cur * 1.22);
        else if (act === 'out') setZoom(zoomState.cur / 1.22);
        else setZoom(1);
      });
    }

    handle.destroy = function () {
      destroyed = true;
      zoomState.apply = null;
      if (raf) cancelAnimationFrame(raf);
      disposeObject(scene);
      if (renderer) {
        try { renderer.dispose(); } catch (e) {}
        try { renderer.forceContextLoss && renderer.forceContextLoss(); } catch (e) {}
      }
      if (wrap && wrap.parentNode) wrap.parentNode.removeChild(wrap);
    };
    function failText() {
      if (destroyed) return;
      if (ph) { ph.textContent = '当前环境不支持 WebGL 或 3D 组件'; ph.classList.add('m3d-err'); }
    }
    function baseRenderer() {
      var W = wrap.clientWidth || 520, H = wrap.clientHeight || 380;
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
      renderer.setPixelRatio(Math.min(2, global.devicePixelRatio || 1));
      renderer.setSize(W, H, false);
      wrap.appendChild(renderer.domElement);
      return { W: W, H: H };
    }
    /* 拖动旋转（单指 / 鼠标）+ 双指捏合缩放 + 滚轮缩放 + 双击复位 */
    function bindInteract(el, opts) {
      var pointers = {}, pinchD = 0;
      function count() { var n = 0; for (var k in pointers) n++; return n; }
      el.addEventListener('pointerdown', function (e) {
        pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
        if (count() === 1) { pinchD = 0; if (opts.down) opts.down(e); }
        else { pinchD = 0; if (opts.cancel) opts.cancel(); }
        try { el.setPointerCapture && el.setPointerCapture(e.pointerId); } catch (er) {}
      });
      el.addEventListener('pointermove', function (e) {
        var p = pointers[e.pointerId]; if (!p) return;
        p.x = e.clientX; p.y = e.clientY;
        var ids = Object.keys(pointers);
        if (ids.length >= 2) {
          var a = pointers[ids[0]], b = pointers[ids[1]];
          var d = Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));
          if (pinchD > 0 && d > 0) setZoom(zoomState.cur * (d / pinchD));
          pinchD = d;
          return;
        }
        if (opts.move) opts.move(e);
      });
      function end(e) {
        delete pointers[e.pointerId]; pinchD = 0;
        if (count() === 0) { if (opts.up) opts.up(e); } else if (opts.cancel) opts.cancel();
      }
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
      el.addEventListener('wheel', function (e) {
        e.preventDefault();
        var dy = e.deltaY; if (e.deltaMode === 1) dy *= 16; else if (e.deltaMode === 2) dy *= 120;
        if (!dy) return;
        setZoom(zoomState.cur * Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0016)));
      }, { passive: false });
      el.addEventListener('dblclick', function () { setZoom(1); });
    }
    /* 给定默认机位与注视点，生成一个按倍率沿视线推拉相机的 apply */
    function makeZoomApply(camera, basePos, target) {
      var off = new THREE.Vector3().subVectors(basePos, target);
      return function (z) {
        camera.position.copy(target).addScaledVector(off, 1 / z);
        camera.lookAt(target);
      };
    }

    /* ---------- 真实照片图生 3D 模型路径（内嵌 GLB base64，按需加载） ---------- */
    function buildRealNow(gltf, entry) {
      var dims = baseRenderer();
      renderer.outputEncoding = THREE.sRGBEncoding;
      scene = new THREE.Scene();
      scene.add(new THREE.HemisphereLight(0xfff8ea, 0xd8c9a8, 0.92));
      var key = new THREE.DirectionalLight(0xfff1d6, 0.62); key.position.set(5, 9, 7); scene.add(key);
      var fill = new THREE.DirectionalLight(0xffffff, 0.34); fill.position.set(-6, 5, -5); scene.add(fill);

      var root = gltf.scene || gltf.scenes[0];
      scene.updateMatrixWorld(true);
      var box = new THREE.Box3().setFromObject(root);
      var size = box.getSize(new THREE.Vector3());
      var center = box.getCenter(new THREE.Vector3());
      var horiz = Math.max(size.x, size.z) || 1;
      var s = 3.9 / horiz;
      root.scale.multiplyScalar(s);
      root.position.set(-center.x * s, -box.min.y * s, -center.z * s);
      var pivot = new THREE.Group();
      pivot.add(root);
      pivot.rotation.y = (entry && entry.yaw != null) ? entry.yaw : -0.55;
      scene.add(pivot);

      var hN = size.y * s;
      var halfDiag = 0.5 * Math.sqrt(size.x * size.x + size.z * size.z) * s;   // 旋转到任意角度的水平外接半径
      var aspect = dims.W / dims.H;
      var fov = 32, tanY = Math.tan(fov * Math.PI / 360), tanX = tanY * aspect;
      var dist = Math.max(halfDiag * 1.05 / tanX, hN * 0.62 / tanY);
      var camera = new THREE.PerspectiveCamera(fov, aspect, 0.01, 200);
      camera.position.set(0, hN * 0.55 + dist * 0.26, dist);
      camera.lookAt(0, hN * 0.46, 0);
      var basePos = camera.position.clone(), zTarget = new THREE.Vector3(0, hN * 0.46, 0);
      zoomState.cur = 1; zoomState.min = 0.65; zoomState.max = 2.0;
      zoomState.apply = makeZoomApply(camera, basePos, zTarget);

      if (ph && ph.parentNode) ph.parentNode.removeChild(ph);
      var reduce = !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
      var dragging = false, lastX = 0;
      bindInteract(renderer.domElement, {
        down: function (e) { dragging = true; lastX = e.clientX; },
        move: function (e) { var dx = e.clientX - lastX; lastX = e.clientX; pivot.rotation.y += dx * 0.007; },
        up: function () { dragging = false; },
        cancel: function () { dragging = false; }
      });
      showZoom();
      frameFn = function () {
        if (destroyed) return;
        if (!dragging && !reduce) pivot.rotation.y += 0.0024;
        renderer.render(scene, camera);
        raf = requestAnimationFrame(frameFn);
      };
      frameFn();
    }

    /* ---------- 参数化体块路径（默认；真实模型不可用时也退回这里） ---------- */
    function buildBlockNow() {
      try {
        var W = wrap.clientWidth || 520, H = wrap.clientHeight || 380;
        renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
        renderer.setPixelRatio(Math.min(2, global.devicePixelRatio || 1));
        renderer.setSize(W, H, false);
        wrap.appendChild(renderer.domElement);

        scene = new THREE.Scene();
        var camera = new THREE.PerspectiveCamera(36, W / H, 0.1, 1000);

        scene.add(new THREE.HemisphereLight(0xfff4e2, 0xbfa98a, 0.54));
        var key = new THREE.DirectionalLight(0xfff0d6, 0.82); key.position.set(6, 10, 8); scene.add(key);
        var rim = new THREE.DirectionalLight(0xfff4e4, 0.22); rim.position.set(-7, 5, -6); scene.add(rim);
        var low = new THREE.DirectionalLight(0xd8c3a2, 0.10); low.position.set(2, -4, 7); scene.add(low);

        var building = buildBuilding(p);
        building.rotation.y = 0.56;
        scene.add(building);
        addGround(scene, p.w, p.d, p);
        frameCamera(camera);
        zoomState.cur = 1; zoomState.min = 0.65; zoomState.max = 1.3;
        zoomState.apply = makeZoomApply(camera, camera.position.clone(), new THREE.Vector3(0, 2.15, 0));

        if (ph && ph.parentNode) ph.parentNode.removeChild(ph);

        var reduce = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
        var dragging = false, lastX = 0, vel = 0;
        var el = renderer.domElement;

        bindInteract(el, {
          down: function (e) { dragging = true; lastX = e.clientX; vel = 0; },
          move: function (e) {
            var dx = e.clientX - lastX; lastX = e.clientX;
            vel = dx * 0.01;
            building.rotation.y += vel;
          },
          up: function () { dragging = false; },
          cancel: function () { dragging = false; }
        });
        showZoom();

        frameFn = function () {
          if (destroyed) return;
          if (!dragging && !reduce) {
            if (Math.abs(vel) > 0.0005) { vel *= 0.94; building.rotation.y += vel; }
            else building.rotation.y += 0.0038;
          }
          renderer.render(scene, camera);
          raf = requestAnimationFrame(frameFn);
        };
        frameFn();
      } catch (err) {
        if (destroyed) return;
        if (ph) { ph.textContent = '当前环境不支持 WebGL 或 3D 组件'; ph.classList.add('m3d-err'); }
      }
    }

    function realFallback() {
      if (destroyed) return;
      try {
        if (renderer) {
          try { renderer.dispose(); } catch (e) {}
          if (renderer.domElement && renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement);
        }
        renderer = null; scene = null;
        if (ph) { ph.textContent = '体块生成中…'; ph.classList.remove('m3d-err'); }
        buildBlockNow();
      } catch (e) { failText(); }
    }

    ensureLibs().then(function () {
      if (destroyed) return;
      if (!hasWebGL()) { failText(); return; }
      if (wantReal) {
        return ensureGLTF().then(function () { return ensureRealData(name); }).then(function () {
          var entry = realEntry(name);
          if (!entry) throw new Error('real data missing');
          return new Promise(function (res, rej) {
            try {
              new THREE.GLTFLoader().parse(b64ToBuf(entry.b64), '', function (gltf) { res(gltf); }, function (err) { rej(err); });
            } catch (e) { rej(e); }
          }).then(function (gltf) {
            if (destroyed) { disposeObject(gltf && gltf.scene); return; }
            try { buildRealNow(gltf, entry); } catch (e) { realFallback(); }
          });
        }).catch(function () { realFallback(); });
      }
      try { buildBlockNow(); } catch (e) { failText(); }
    }).catch(function () { failText(); });

    return handle;
  }

  global.Museum3D = { mount: mount, PARAMS: PARAMS, realModels: REAL_NAMES.slice() };
})(window);
