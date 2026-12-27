"""Self-contained HTML report, including corrections and post-correction checks."""

import re
from collections import Counter
from datetime import datetime
from html import escape
from zoneinfo import ZoneInfo

from fzzc_paperformat_engine.selfcheck.checker import PAPER_TYPES, SOURCE_URL, count_words
from fzzc_paperformat_engine.selfcheck.materials import MATERIAL_TYPES

REPORT_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:"
STATUS_LABELS = {"pass": "通过", "issue": "需修改", "pending": "待确认"}
CHART_COLORS = ("#35689e", "#bc602d", "#417a5d", "#845b9e", "#9b7632", "#397e8a")


def finding_category(finding):
    if finding.get("category"):
        return finding["category"]
    key = finding["key"]
    if key.startswith("manual.") and key not in {"manual.layout", "manual.objects", "manual.typography"}:
        return "manual"
    return "unavailable" if finding["status"] == "pending" else "automatic"

# Keep the original report's white page, typography, ruled tables, and chart.
REPORT_STYLE = """
:root { color-scheme: light; --text: #333; --muted: #666; --line: #ddd;
    --paper: #fff; --heading: #f4f4f4; --link: #245b8f; }
* { box-sizing: border-box; }
html { scroll-padding-block-start: 24px; }
body { font-family: Arial, "Microsoft YaHei", sans-serif; line-height: 1.65;
    margin: 0 auto; padding: 24px; max-width: 1120px; color: var(--text); background: var(--paper); }
h1 { font-size: 26px; margin: 0 0 24px; }
h2 { font-size: 22px; margin: 32px 0 16px; }
h3 { font-size: 17px; margin: 0 0 8px; }
p { margin: 8px 0; overflow-wrap: anywhere; }
a { color: var(--link); text-underline-offset: 3px; }
a:focus-visible, [tabindex]:focus-visible { outline: 2px solid var(--link); outline-offset: 3px; }
nav { display: flex; flex-wrap: wrap; gap: 12px 24px; border-block: 1px solid var(--line); padding-block: 12px; margin-block: 24px; }
dl { display: grid; grid-template-columns: 88px minmax(0,1fr); gap: 8px 16px; margin: 0; }
dt { font-weight: bold; } dd { margin: 0; overflow-wrap: anywhere; }
.muted, figcaption { color: var(--muted); font-size: 14px; }
figure { margin: 24px 0; }
.chapter-chart { display: flex; flex-wrap: wrap; align-items: center; gap: 24px; }
.chapter-donut { inline-size: min(208px, 100%); aspect-ratio: 1; border-radius: 50%;
    background: radial-gradient(circle, var(--paper) 46%, transparent 47%), conic-gradient(var(--stops));
    print-color-adjust: exact; }
.chapter-legend { margin: 0; padding-inline-start: 1.3em; }
.chapter-legend li::marker { color: var(--swatch); print-color-adjust: exact; }
@supports not (background: conic-gradient(white, black)) { .chapter-donut { display: none; } }
.table-wrapper { overflow: auto; max-inline-size: 100%; container-type: inline-size; }
table { border-collapse: separate; border-spacing: 0; width: 100%; margin: 8px 0 20px; border-inline-start: 1px solid var(--line); border-block-start: 1px solid var(--line); }
th, td { border-inline-end: 1px solid var(--line); border-block-end: 1px solid var(--line); padding: 10px 12px; text-align: left; vertical-align: top; }
thead { position: sticky; inset-block-start: 0; z-index: 2; }
thead th { background: var(--heading); }
tbody th { position: sticky; inset-inline-start: 0; background: var(--paper); z-index: 1; font-weight: normal; }
.check-table { min-inline-size: 680px; table-layout: fixed; }
.check-table th:nth-child(1) { width: 24%; } .check-table th:nth-child(2) { width: 28%; }
.check-table th:nth-child(3) { width: 36%; } .check-table th:nth-child(4) { width: 12%; }
.check-table td { overflow-wrap: anywhere; }
.issue { color: #a32323; } .pending { color: #805c14; } .pass { color: #23643a; }
.result { font-weight: bold; white-space: nowrap; }
.word-counts { max-width: 720px; } .word-counts td:last-child { font-variant-numeric: tabular-nums; }
article { margin-block: 24px; padding-block-end: 24px; border-block-end: 1px solid var(--line); break-inside: avoid; }
blockquote { margin: 12px 0; padding-inline-start: 16px; border-inline-start: 3px solid var(--line); }
blockquote p { white-space: pre-wrap; }
footer { margin-block-start: 32px; border-block-start: 1px solid var(--line); padding-block-start: 16px; }
@media (max-width: 600px) { body { padding: 16px; } h1 { font-size: 22px; } h2 { font-size: 20px; } }
@media print { body { max-width: none; padding: 0; } nav { display: none; }
    .table-wrapper { overflow: visible; } .check-table { min-inline-size: 0; } th,td { position: static; } }
"""


def group_findings(findings):
    groups = {}
    for finding in findings:
        key = (
            (
                finding["rule_id"],
                finding["status"],
                finding["actual"],
                finding["expected"],
            )
            if finding["key"].startswith("page.")
            else finding["key"]
        )
        groups.setdefault(key, []).append(finding)
    return list(groups.values())


def word_counts(blocks, material_type):
    """Display statistics from the same identified paragraphs, not compliance scores."""
    if material_type not in {"thesis", "literature_review"}:
        return []
    counts = []
    current = None
    for block in blocks:
        kind, text = block["kind"], block["text"]
        if kind in {"abstract_zh", "abstract_en", "chapter", "conclusion"}:
            label = {
                "abstract_zh": "中文摘要",
                "abstract_en": "英文摘要",
                "conclusion": "结论",
            }.get(kind, text)
            current = {"label": label, "count": 0, "kind": kind}
            counts.append(current)
        elif kind in {"references", "toc", "thanks", "appendix"}:
            current = None
        elif kind == "heading":
            continue
        elif (
            current
            and current["kind"] in {"abstract_zh", "abstract_en"}
            and (block.get("role") == "keywords" or (
                "role" not in block and re.match(r"^(关键词|key\s*words)\s*[:：]", text, re.IGNORECASE)
            ))
        ):
            current = None
        elif current:
            current["count"] += block["word_count"] if "word_count" in block else count_words(text)
    return counts


def chapter_chart(counts):
    total = sum(count for _, count in counts)
    cumulative = 0
    stops, legend = [], []
    for index, (name, count) in enumerate(counts):
        color = CHART_COLORS[index % len(CHART_COLORS)]
        start = 100 * cumulative / total
        cumulative += count
        end = 100 * cumulative / total
        stops.append(f"{color} {start:.6f}% {end:.6f}%")
        legend.append(
            f"<li style='--swatch:{color}'>{escape(name)}（{100 * count / total:.1f}%）</li>"
        )
    return f"""<figure>
    <figcaption>章节字数分布</figcaption>
    <div class='chapter-chart'>
    <div class='chapter-donut' aria-hidden='true' style='--stops:transparent 0%,{",".join(stops)}'></div>
    <ul class='chapter-legend'>{"".join(legend)}</ul>
    </div></figure>"""


def render_statistics(blocks, material_type):
    counts = word_counts(blocks, material_type)
    if not counts:
        return ""
    rows = "".join(
        f"<tr><th scope='row'>{escape(r['label'])}</th><td>{r['count']:,}</td></tr>"
        for r in counts
    )
    body_count = sum(
        r["count"] for r in counts if r["kind"] in {"chapter", "conclusion"}
    )
    if body_count:
        rows += (
            f"<tr><th scope='row'>正文合计（含结论）</th><td>{body_count:,}</td></tr>"
        )
    chart_data = tuple(
        (r["label"], r["count"])
        for r in counts
        if r["kind"] in {"chapter", "conclusion"} and r["count"] > 0
    )
    chart = chapter_chart(chart_data) if chart_data else ""
    return f"""<section id='statistics'><h2>字数统计</h2>
    <p class='muted'>按识别出的段落统计中文字符和英文单词，不含标题及关键词。</p>
    <div class='table-wrapper' role='region' aria-label='字数统计' tabindex='0'>
    <table class='word-counts'><thead><tr><th scope='col'>内容</th><th scope='col'>字数</th></tr></thead><tbody>{rows}</tbody></table></div>{chart}</section>"""


def render_comparison(comparison):
    if not comparison:
        return ""
    parts = [f"<section><h2>与 V{int(comparison['previous_version'])} 的比较</h2>"]
    for key, label in [
        ("resolved", "已解决"),
        ("new", "新增"),
        ("remaining", "仍需修改"),
        ("unconfirmed", "待确认"),
    ]:
        values = comparison[key]
        parts.append(
            f"<p><b>{label} {len(values)} 项：</b>{escape('、'.join(values) or '无')}</p>"
        )
    return "".join(parts) + "</section>"


def render_report(item: dict) -> str:
    result = item["result"]
    material_type = item.get("material_type", "thesis")
    material_label = MATERIAL_TYPES[material_type]
    major = item.get("identity", {}).get("values", {}).get("major", "")
    stamp = (
        datetime.fromisoformat(item["created_at"])
        .astimezone(ZoneInfo("Asia/Shanghai"))
        .strftime("%Y-%m-%d %H:%M")
    )
    metadata = [
        ("姓名", item["name"]),
        ("学号", item["student_no"]),
        ("材料", material_label),
    ]
    if major:
        metadata.append(("专业", major))
    if material_type == "thesis":
        metadata.append(("论文类型", PAPER_TYPES[item["paper_type"]]))
    metadata += [
        ("文件", item["filename"]),
        ("版本", f"V{item['number']}"),
        ("检查时间", stamp),
    ]
    info = "".join(
        f"<dt>{label}</dt><dd>{escape(str(value))}</dd>" for label, value in metadata
    )
    rows, notes = [], []
    groups = group_findings(result["findings"])
    for index, group in enumerate(groups, 1):
        finding = group[0]
        label = finding["label"]
        if len(group) > 1:
            label = label.split("节", 1)[-1] + f"（{len(group)} 处）"
        status = finding["status"]
        status_label = (
            "人工判断" if finding_category(finding) == "manual" and status != "pass"
            else "检查未完成" if finding_category(finding) == "unavailable" and status != "pass"
            else "建议修改"
            if status == "issue" and finding["severity"] == "suggestion"
            else STATUS_LABELS[status]
        )
        name = escape(label)
        if status != "pass":
            name = f"<a href='#finding-{index}'>{name}</a>"
        rows.append(
            f"<tr><th scope='row'>{name}</th><td>{escape(finding['expected'])}</td><td>{escape(finding['actual'])}</td><td class='result {status}'>{status_label}</td></tr>"
        )
        if status == "pass":
            continue
        locations = {p["id"]: p for member in group for p in member["locations"]}
        excerpts = "".join(
            f"<blockquote><p class='muted'>{escape(p['location'])}</p><p>{escape(p['text'])}</p></blockquote>"
            for p in list(locations.values())[:8]
        )
        affected = ""
        if len(group) > 1:
            affected = f"<p>涉及位置：{escape('；'.join(member['label'] for member in group))}</p>"
        notes.append(f"""<article id='finding-{index}'><h3>{escape(label)} <span class='{status}'>{status_label}</span></h3>
            <p>{escape(finding["advice"])}</p>{affected}{excerpts}
            <p class='muted'>依据：<a href='{escape(SOURCE_URL)}' target='_blank' rel='noopener noreferrer'>{escape(finding["source"])}</a></p>
            <a href='#checks'>返回检测结果</a></article>""")
    statistics = render_statistics(result["blocks"], material_type)
    stats_link = "<a href='#statistics'>字数统计</a>" if statistics else ""
    counts = result["counts"]
    categories = result.get("category_counts") or Counter(
        finding_category(f) for f in result["findings"] if f["status"] != "pass"
    )
    fixes = result.get("fixes", [])
    correction_section = ""
    if "fixes" in result:
        correction_rows = "".join(
            f"<tr><th scope='row'>{escape(fix['label'])}</th><td>{escape(fix['location'])}</td><td>{escape(fix['before'])}</td><td>{escape(fix['after'])}</td></tr>"
            for fix in fixes
        )
        correction_summary = (
            f"共修复 {len(fixes)} 处格式。下方检测结果基于修复稿。"
            if fixes
            else "未自动修改格式。"
        )
        correction_section = (
            f"<section id='corrections'><h2>已修复</h2><p>{correction_summary}</p>"
        )
        if fixes:
            correction_section += (
                "<div class='table-wrapper' role='region' aria-label='修复明细' tabindex='0'><table><thead><tr><th scope='col'>内容</th><th scope='col'>位置</th><th scope='col'>修复前</th><th scope='col'>修复后</th></tr></thead><tbody>"
                + correction_rows
                + "</tbody></table></div>"
            )
        correction_section += "</section>"
    return f"""<!doctype html><html lang='zh-CN'><head><meta charset='utf-8'>
    <meta name='viewport' content='width=device-width, initial-scale=1'>
    <meta http-equiv='Content-Security-Policy' content="{REPORT_CSP}">
    <title>{escape(item["title"])} - 检查报告</title><style>{REPORT_STYLE}</style></head><body>
    <header id='information'><h1>{"论文标题" if material_type == "thesis" else "课题名称"}：{escape(item["title"])}</h1><dl>{info}</dl></header>
    <nav aria-label='报告目录'><a href='#information'>{"论文信息" if material_type == "thesis" else "材料信息"}</a>{stats_link}<a href='#checks'>检测结果</a><a href='#notes'>修改建议与原文</a></nav>
    {correction_section}{render_comparison(result.get("comparison"))}{statistics}
    <section id='checks'><h2>检测结果</h2><p>需修改 {counts["issue"]} 项，人工判断 {categories.get("manual", 0)} 项，检查未完成 {categories.get("unavailable", 0)} 项，已通过 {counts["pass"]} 项。</p>
    <div class='table-wrapper' role='region' aria-label='检测结果' tabindex='0'><table class='check-table'>
    <thead><tr><th scope='col'>检测内容</th><th scope='col'>规范要求</th><th scope='col'>实际结果</th><th scope='col'>结论</th></tr></thead><tbody>{"".join(rows)}</tbody></table></div></section>
    <section id='notes'><h2>修改建议与原文</h2>{"".join(notes) or "<p>没有需要修改或确认的项目。</p>"}</section>
    <footer class='muted'><p>检查依据：<a href='{escape(SOURCE_URL)}' target='_blank' rel='noopener noreferrer'>福州大学至诚学院 2027 届规范</a>（{escape(result["rule_version"])}）</p><p>{escape(result["coverage"])}</p></footer>
    </body></html>"""
