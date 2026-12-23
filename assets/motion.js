/* 黄河流域博物馆供需错配诊断分析平台 · 动效脚本（motion.js）
   2026-12-14

   只干两件事：
   1. KPI 数字从 0 滚到目标值（每页只跑一次，筛选变了不再重播）
   2. 分区滚动进场（IntersectionObserver）

   不碰 app.js 的渲染逻辑，不改任何数据；
   系统开了「减少动态效果」就什么都不做。
*/
(function () {
  'use strict';

  var reduce = false;
  try {
    reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch (e) { reduce = false; }

  /* ---------------- 1. KPI 数字滚动 ---------------- */
  var fired = {};

  function fmt(v, dec, comma) {
    var s = v.toFixed(dec);
    if (comma) {
      var p = s.split('.');
      p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      s = p.join('.');
    }
    return s;
  }

  function roll(el, target) {
    var raw = String(target).replace(/[,\s]/g, '');
    var num = parseFloat(raw);
    if (!isFinite(num) || num <= 0) return;

    var dot = raw.indexOf('.');
    var dec = dot < 0 ? 0 : raw.length - dot - 1;
    var comma = /,/.test(String(target));

    var t0 = performance.now();
    var dur = 680;
    var done = false;

    // 收尾一律回原文，不差一分一厘
    function finish() {
      if (done) return;
      done = true;
      el.textContent = target;
    }

    function step(t) {
      if (done) return;
      var p = Math.min(1, (t - t0) / dur);
      var e = 1 - Math.pow(1 - p, 3);           // ease-out cubic
      el.textContent = fmt(num * e, dec, comma);
      if (p < 1) requestAnimationFrame(step);
      else finish();
    }
    requestAnimationFrame(step);
    // 保险：标签页被切到后台时 rAF 会暂停，数字会停在半路；
    // 这里用定时器兜底，保证一秒内一定落回真实值
    setTimeout(finish, dur + 260);
  }

  function watchKpi() {
    var ids = ['kpi-n', 'kpi-p', 'kpi-v', 'kpi-g'];

    ids.forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;

      function tryRun() {
        if (fired[id]) return true;
        var t = (el.textContent || '').trim();
        if (!/\d/.test(t)) return false;
        fired[id] = 1;
        if (!reduce) roll(el, t);
        return true;
      }

      if (tryRun()) return;

      // app.js 稍后才写入数字：等它写第一次
      if (typeof MutationObserver === 'undefined') return;
      var mo = new MutationObserver(function () {
        if (tryRun()) mo.disconnect();
      });
      mo.observe(el, { childList: true, characterData: true, subtree: true });

      // 兜底：3 秒后还不出现就放弃，别让观察器挂着
      setTimeout(function () { mo.disconnect(); }, 3000);
    });
  }

  /* ---------------- 2. 分区滚动进场 ---------------- */
  function revealSections() {
    var sects = document.querySelectorAll('.sect');
    if (!sects.length) return;

    if (reduce || !('IntersectionObserver' in window)) return;   // 不加 .mo-ready，内容照常显示

    document.documentElement.classList.add('mo-ready');

    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          en.target.classList.add('mo-in');
          io.unobserve(en.target);
        }
      });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.04 });

    Array.prototype.forEach.call(sects, function (s) { io.observe(s); });

    // 首屏已经在视口里的，直接点亮，不等滚动
    requestAnimationFrame(function () {
      Array.prototype.forEach.call(sects, function (s) {
        var r = s.getBoundingClientRect();
        if (r.top < window.innerHeight * 0.92) {
          s.classList.add('mo-in');
          io.unobserve(s);
        }
      });
    });
  }

  /* ---------------- 启动 ---------------- */
  function boot() {
    watchKpi();
    revealSections();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
