/* compare.js — 多馆对比下钻（勾选 2—4 家：雷达图 / 趋势叠加 / 指标对比表） */
(function () {
  'use strict';
  const C = {};
  window.Compare = C;
  const A = window.App;

  C.DIMS = [
    { key: 'visits', label: '到访量(万人次)' },
    { key: 'collections', label: '藏品(件)' },
    { key: 'relics', label: '珍贵文物(件)' },
    { key: 'exhibits', label: '陈列展览(个)' },
    { key: 'recovery', label: '恢复率(%)' }
  ];

  C.open = function () {
    const names = A.state.compare.slice(0, 4);
    if (names.length < 2) return;
    const root = document.getElementById('modal-root');
    root.innerHTML = '<div class="modal-mask"><div class="modal">' +
      '<button class="close">×</button><h3>多馆对比（' + names.length + ' 家）</h3>' +
      '<div class="chart tall" id="cp-radar"></div>' +
      '<div class="note">指标：' + C.DIMS.map(d => d.label).join(' / ') + '｜雷达图各维度按 42 家 min-max 归一化（0—1），tooltip 显示原始值｜' + A.SOURCE + '</div>' +
      '<div class="chart" id="cp-trend"></div>' +
      '<div class="note">指标：年参观量（万人次）｜2020—2022 为疫情期，不可与 2019 直接比较｜' + A.SOURCE + '</div>' +
      '<h3 style="margin-top:8px">指标对比表</h3><div id="cp-table"></div>' +
      '<div class="note" style="border:0;padding:0;margin-top:6px">' + A.SOURCE + '｜' + A.DECL + '</div>' +
      '</div></div>';
    root.querySelector('.close').addEventListener('click', A.closeDetail);
    root.querySelector('.modal-mask').addEventListener('click', e => { if (e.target.classList.contains('modal-mask')) A.closeDetail(); });
    A.ensureEcharts(() => {
      const cur = names.map(n => ({ n, m: A.museum(n), r: A.yr(n, 2025) }));
      // 归一化范围（42 家全量）
      const ranges = {};
      C.DIMS.forEach(d => {
        const vals = A.museums.map(m => {
          const r = A.yr(m.museum, 2025);
          return d.key === 'recovery' ? (m.recovery_2025_vs_2019 == null ? null : m.recovery_2025_vs_2019 * 100) : (r ? r[d.key] : null);
        }).filter(v => v !== null);
        ranges[d.key] = [Math.min.apply(null, vals), Math.max.apply(null, vals)];
      });
      const val = (o, d) => d.key === 'recovery' ? (o.m.recovery_2025_vs_2019 == null ? null : o.m.recovery_2025_vs_2019 * 100) : (o.r ? o.r[d.key] : null);
      const norm = (v, d) => v === null ? null : +((v - ranges[d.key][0]) / (ranges[d.key][1] - ranges[d.key][0])).toFixed(3);
      const radarSeries = cur.map((o, i) => ({
        type: 'radar',
        symbolSize: 5,
        name: o.n,
        data: [{ value: C.DIMS.map(d => norm(val(o, d), d)), name: o.n }],
        lineStyle: { width: 2, color: A.PALETTE[i % A.PALETTE.length] },
        itemStyle: { color: A.PALETTE[i % A.PALETTE.length] }
      }));
      const c1 = A.mk('cp-radar');
      c1.setOption({
        color: A.PALETTE,
        legend: { top: 6, type: 'scroll', textStyle: { fontSize: 11 } },
        tooltip: { trigger: 'item', formatter: p => {
          const o = cur.find(x => x.n === p.name);
          if (!o) return p.name;
          const rows = C.DIMS.map((d, i) => {
            const raw = val(o, d);
            return d.label + '：' + (raw === null ? '—' : A.fmt1(raw));
          });
          return '<b>' + o.n + '</b><br>' + rows.join('<br>') +
            '<br><span style="font-size:10px;color:#8A7B62">' + A.SOURCE + '</span>';
        } },
        radar: {
          indicator: C.DIMS.map(d => ({ name: d.label, max: 1 })),
          radius: '62%', center: ['50%', '56%'],
          axisName: { color: '#6B4F3A', fontSize: 11 }
        },
        series: radarSeries
      }, true);
      const c2 = A.mk('cp-trend');
      c2.setOption({
        color: A.PALETTE,
        legend: { top: 6, type: 'scroll', textStyle: { fontSize: 11 } },
        tooltip: { trigger: 'axis', formatter: ps => {
          let h = '<b>' + ps[0].axisValue + ' 年</b>';
          ps.forEach(p => { h += '<br>' + p.marker + p.seriesName + '：' + A.fmt1(p.value) + ' 万人次'; });
          return h + '<br><span style="font-size:10px;color:#8A7B62">' + A.SOURCE + '｜2020—2022 疫情期</span>';
        } },
        grid: { left: 46, right: 16, top: 40, bottom: 28 },
        xAxis: { type: 'category', data: A.YEARS.map(String), axisLabel: { color: '#8A7B62' } },
        yAxis: { type: 'value', name: '万人次', axisLabel: { color: '#8A7B62' } },
        series: cur.map(o => ({
          type: 'line', name: o.n, symbolSize: 6,
          data: A.YEARS.map(y => { const r = A.yr(o.n, y); return r ? r.visits : null; })
        }))
      }, true);
      document.getElementById('cp-table').innerHTML =
        '<table><tr><th>馆名</th>' + C.DIMS.map(d => '<th class="num">' + d.label + '</th>').join('') + '</tr>' +
        cur.map(o => '<tr><td>' + o.n + '</td>' + C.DIMS.map(d => {
          const v = val(o, d);
          return '<td class="num">' + (v === null ? '—' : (d.key === 'recovery' ? A.fmt1(v) + '%' : A.fmtInt(v))) + '</td>';
        }).join('') + '</tr>').join('') + '</table>';
    });
  };
})();
