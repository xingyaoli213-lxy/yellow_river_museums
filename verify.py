# -*- coding: utf-8 -*-
"""
verify.py —— 平台数字核验脚本（只读，不修改任何文件）

用途：把平台上展示的关键数字，与 data/ 下的源数据逐项复算比对，
      输出一张"哪条对、哪条错"的清单，作为《平台核验》章节的证据。

用法：
    python verify.py            # 只在窗口打印结果
    python verify.py --save     # 同时写出 verify_report.txt（UTF-8）

口径铁律：
    所有藏品数一律取 museum_yearly.csv 的 2025 年当年值，
    不使用 museums.json 的馆级汇总值（两者有差异，脚本会列出差异家数但不算错）。
"""

import csv
import json
import os
import statistics
import sys

BASE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(BASE, "data")

# Windows 控制台中文乱码处理
if os.name == "nt":
    os.system("chcp 65001 >nul 2>&1")
try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

# ---------------- 预期值（改口径时只需改这里） ----------------
EXP = {
    "n_museum": 42,
    "n_province": 9,
    "csv_rows": 294,
    "years": list(range(2019, 2026)),
    "median_collections": 22412.5,      # 件
    "median_visits": 100.85,            # 万人次
    "total_visits_2025": 7281.7,        # 万人次
    "avg_visits_2025": 173.4,           # 万人次（7281.7 / 42）
    "grade": {"一级": 24, "二级": 6, "三级": 7, "未定级": 5},
    "quadrant": {"左上供给不足高需求": 7, "右上匹配良好": 14, "左下双低": 14, "右下资源闲置": 7},
    "need_supply": ["三星堆博物馆", "天水市博物馆", "洛阳博物馆", "秦始皇帝陵博物院",
                    "西夏博物馆", "西安碑林博物馆", "红军长征胜利纪念馆"],
    "need_activate": ["包头博物馆", "固原博物馆", "鄂尔多斯市博物院", "青海柳湾彩陶博物馆",
                      "济南市博物馆", "济宁市博物馆", "临夏回族自治州彩陶馆（州博物馆）"],
    "qinling": {2023: 1122.14, 2024: 1161.00, 2025: 1097.70},
    "blank_rows": 90,                   # province_yearly.csv
    "blank_years": (2013, 2022),
}

TOL = 0.051  # 数值比较容差（保留一位小数，四舍五入误差）

# ---------------- 输出工具 ----------------
def dwidth(s):
    return sum(2 if ord(ch) > 127 else 1 for ch in s)


def pad(s, n):
    s = str(s)
    return s + " " * max(0, n - dwidth(s))


RESULTS = []
LINES = []


def emit(line=""):
    LINES.append(line)
    print(line)


def check(name, actual, expect=None, ok=None, note=""):
    """登记一条检查。ok 为 None 时按数值/文本自动比对。"""
    if ok is None:
        if isinstance(expect, (int, float)) and isinstance(actual, (int, float)):
            ok = abs(actual - expect) <= TOL
        else:
            ok = actual == expect
    mark = "[ OK ]" if ok else "[FAIL]"
    RESULTS.append((name, ok, note))
    a = "—" if actual is None else actual
    e = "" if expect is None else expect
    line = "  %s %s%s%s" % (mark, pad(name, 36), pad(a, 16), pad("应为 " + str(e) if e != "" else "", 18))
    if note:
        line += "｜" + note
    emit(line)
    return ok


def head(title):
    emit()
    emit("─" * 96)
    emit("  " + title)
    emit("─" * 96)


# ---------------- 读数据 ----------------
def load():
    p_json = os.path.join(DATA, "museums.json")
    p_csv = os.path.join(DATA, "museum_yearly.csv")
    p_prov = os.path.join(DATA, "provinces.json")
    p_py = os.path.join(DATA, "province_yearly.csv")
    for p in (p_json, p_csv, p_prov, p_py):
        if not os.path.exists(p):
            emit("找不到文件：" + p)
            sys.exit(2)
    museums = json.load(open(p_json, encoding="utf-8"))
    provinces = json.load(open(p_prov, encoding="utf-8"))
    rows = list(csv.DictReader(open(p_csv, encoding="utf-8-sig")))
    prow = list(csv.DictReader(open(p_py, encoding="utf-8-sig")))
    return museums, provinces, rows, prow


def main():
    museums, provinces, rows, prow = load()

    emit("黄河流域博物馆供需错配分析平台 · 数字核验")
    emit("数据目录：data/（与本脚本同级）")
    emit("核验时间：%s" % __import__("datetime").datetime.now().strftime("%Y-%m-%d %H:%M:%S"))

    # ---- 1. 数据规模 ----
    head("1 / 数据规模（对应验收 A2）")
    check("博物馆数量", len(museums), EXP["n_museum"], note="museums.json")
    check("省份数量", len(provinces), EXP["n_province"], note="provinces.json")
    check("馆级年度行数", len(rows), EXP["csv_rows"], note="museum_yearly.csv")
    names_csv = {r["museum"] for r in rows}
    check("CSV 中的馆数", len(names_csv), EXP["n_museum"])
    check("两文件馆名完全一致", len(names_csv ^ {m["museum"] for m in museums}), 0,
          note="差集为空即一致")

    years = sorted({int(float(r["year"])) for r in rows})
    check("年份范围", "%d—%d" % (years[0], years[-1]), "2019—2025", ok=(years == EXP["years"]))
    bad = [n for n in names_csv
           if sorted(int(float(r["year"])) for r in rows if r["museum"] == n) != EXP["years"]]
    check("每馆均为完整 7 年", len(bad), 0, note="缺年馆数")

    blanks = [(r["museum"], r["year"], k) for r in rows
              for k in ("visits", "collections", "exhibits") if not r[k].strip()]
    check("核心数值缺失条数", len(blanks), 0, note="visits/collections/exhibits")

    null_relics = [(r["museum"], r["year"]) for r in rows if not r["relics"].strip()]
    check("珍贵文物空值家数", len(null_relics), 42, note="方案A：2020 年整列记 null")
    ynull = sorted({int(float(y)) for _, y in null_relics})
    check("珍贵文物空值仅限哪些年", "、".join(map(str, ynull)), "2020", ok=(ynull == [2020]))

    miss_geo = [m["museum"] for m in museums if not m.get("lon") or not m.get("lat")]
    check("经纬度缺失家数", len(miss_geo), 0)

    # ---- 2. 关键统计量（藏品取 CSV 2025） ----
    head("2 / 关键统计量（藏品按口径铁律取 CSV 2025 当年值）")
    y25 = [r for r in rows if int(float(r["year"])) == 2025]
    coll = [float(r["collections"]) for r in y25]
    vis = [float(r["visits"]) for r in y25]
    mc, mv = statistics.median(coll), statistics.median(vis)
    check("藏品中位数（件）", round(mc, 1), EXP["median_collections"])
    check("到访中位数（万人次）", round(mv, 2), EXP["median_visits"])
    check("2025 总参观量（万人次）", round(sum(vis), 1), EXP["total_visits_2025"])
    check("2025 馆均参观量（万人次）", round(sum(vis) / len(y25), 1), EXP["avg_visits_2025"])

    from collections import Counter
    gc = Counter(r["grade"] for r in y25)
    for g, n in EXP["grade"].items():
        check("等级：%s" % g, gc.get(g, 0), n)

    # ---- 3. 四象限与两份名单（对应 A9 / A10） ----
    head("3 / 四象限与可执行名单（中位数分界，42 家全量）")
    q = {"左上供给不足高需求": [], "右上匹配良好": [], "左下双低": [], "右下资源闲置": []}
    for r in y25:
        c, v = float(r["collections"]), float(r["visits"])
        k = ("左" if c < mc else "右") + ("上" if v > mv else "下")
        q[{"左上": "左上供给不足高需求", "右上": "右上匹配良好",
           "左下": "左下双低", "右下": "右下资源闲置"}[k]].append(r["museum"])
    for k, n in EXP["quadrant"].items():
        check("象限·%s（家）" % k, len(q[k]), n)

    def cmp_list(label, got, want):
        miss = [x for x in want if x not in got]
        extra = [x for x in got if x not in want]
        check(label, len(got), len(want), ok=(not miss and not extra))
        if miss:
            emit("         缺少：" + "、".join(miss))
        if extra:
            emit("         多出：" + "、".join(extra))

    cmp_list("补供给名单家数", q["左上供给不足高需求"], EXP["need_supply"])
    cmp_list("盘活存量名单家数", q["右下资源闲置"], EXP["need_activate"])

    # ---- 4. 极端值（对应 A8） ----
    head("4 / 极端值是否保留（对应验收 A8）")
    qin = {int(float(r["year"])): float(r["visits"]) for r in rows
           if r["museum"] == "秦始皇帝陵博物院"}
    for y, v in EXP["qinling"].items():
        check("秦陵 %d 年参观量（万人次）" % y, qin.get(y), v, note="保留未剔除")

    # ---- 5. 省级面板 ----
    head("5 / 省级面板（对应 05 省际对比）")
    check("省级行数", len(prow), EXP["blank_rows"])
    check("省级省份数", len({r["province"] for r in prow}), EXP["n_province"])
    py = sorted({int(float(r["year"])) for r in prow})
    check("省级年份范围", "%d—%d" % (py[0], py[-1]), "2013—2022",
          ok=(py[0], py[-1]) == EXP["blank_years"])
    ind = [k for k in prow[0].keys() if k not in ("province", "year")]
    check("省级指标个数", len(ind), 8)

    # ---- 6. 交叉一致性（提示项，不算错） ----
    head("6 / 交叉一致性（口径提示）")
    jv = {m["museum"]: m.get("visits_2025") for m in museums}
    dv = [(r["museum"], jv.get(r["museum"]), float(r["visits"])) for r in y25
          if jv.get(r["museum"]) is not None and abs(jv[r["museum"]] - float(r["visits"])) > TOL]
    check("JSON 与 CSV 的 2025 到访量差异家数", len(dv), 0, note="两文件应完全一致")
    for n, a, b in dv[:5]:
        emit("         %s：JSON=%.2f  CSV=%.2f" % (n, a, b))

    jc = {m["museum"]: m.get("collections") for m in museums}
    dc = [(r["museum"], jc[r["museum"]], float(r["collections"])) for r in y25
          if jc.get(r["museum"]) is not None
          and abs(jc[r["museum"]] - float(r["collections"])) > max(1.0, 0.005 * float(r["collections"]))]
    emit("  [提示] 藏品数 JSON 汇总值与 CSV 2025 值不同：%d / %d 家" % (len(dc), len(y25)))
    emit("         按口径铁律，平台一律用 CSV 2025 值，JSON 汇总值不参与展示，此处不算错。")

    # ---- 7. 数据质量抽检（源数据问题，提示项，不判错） ----
    head("7 / 数据质量抽检（源数据本身的问题，只提示、不判错）")
    emit("  说明：空值（null）不计入为 0 的统计；2020 年珍贵文物已按方案 A 记 null。")
    zero_by = {}
    for col, cn in (("relics", "珍贵文物"), ("exhibits", "陈列展览"), ("visits", "年到访量")):
        z = {}
        for r in rows:
            v = r[col].strip()
            if v == "":
                continue
            if abs(float(v)) < 1e-9:
                y = int(float(r["year"]))
                z[y] = z.get(y, 0) + 1
        zero_by[col] = z
        s = "、".join("%d 年 %d 家" % (y, n) for y, n in sorted(z.items())) or "无"
        emit("  %-10s为 0 的分布：%s" % (cn, s))
    for y, n in sorted(zero_by["relics"].items()):
        if n > 10:
            emit("  [警告] %d 年有 %d 家珍贵文物记为 0，疑为源数据整列缺失后被填 0，" % (y, n))
            emit("         与「缺失记 null 不填 0」的清洗口径不符；")
            emit("         在平台切到「珍贵文物」指标 + 该年份时，散点会整体塌到底部。")
            emit("         处置建议：源数据缺就记 null（图上不显示该点），并在图注说明该年缺失。")

    # ---- 8. 逐值抽查 3 馆（对应 A3） ----
    head("8 / 逐值抽查 3 馆 × 7 年（对应验收 A3，可与平台抽屉人工对照）")
    for nm in ("秦始皇帝陵博物院", "三星堆博物馆", "青海柳湾彩陶博物馆"):
        emit()
        emit("  %s" % nm)
        line = "    %s" % pad("年份", 8)
        for k in ("visits", "collections", "relics", "exhibits"):
            line += pad({"visits": "到访(万人次)", "collections": "藏品(件)",
                         "relics": "珍贵文物(件)", "exhibits": "陈列展览(个)"}[k], 18)
        emit(line)
        for r in sorted([r for r in rows if r["museum"] == nm], key=lambda x: float(x["year"])):
            line = "    %s" % pad(str(int(float(r["year"]))), 8)
            for k in ("visits", "collections", "relics", "exhibits"):
                line += pad(r[k] if r[k].strip() else "—", 18)
            emit(line)

    # ---- 汇总 ----
    total = len(RESULTS)
    fail = [r for r in RESULTS if not r[1]]
    head("核验结果")
    emit("  共核验 %d 项：通过 %d 项，失败 %d 项" % (total, total - len(fail), len(fail)))
    if fail:
        emit()
        for name, _, note in fail:
            emit("  [FAIL] " + name + (("｜" + note) if note else ""))
        emit()
        emit("  ⚠ 存在不一致项，请先核对数据再修改平台。")
    else:
        emit()
        emit("  ✓ 全部一致，平台展示数字与源数据吻合，可直接用于报告与答辩。")

    if "--save" in sys.argv:
        out = os.path.join(BASE, "verify_report.txt")
        with open(out, "w", encoding="utf-8") as f:
            f.write("\n".join(LINES) + "\n")
        emit()
        emit("  已保存：%s" % out)

    return 0 if not fail else 1


if __name__ == "__main__":
    sys.exit(main())
