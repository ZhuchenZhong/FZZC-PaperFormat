# Agent 自动化

通过桌面程序的 CLI 识别、检查和修复文档，每次调用返回一个 JSON 对象。命令与参数见 [命令行参考](cli.md)，返回契约见 [JSON 接口](interface.md)。

## 调用顺序

1. 用 `capabilities` 确认接口版本、材料类型与平台能力。
2. 用 `schema` 取得本版本的 JSON Schema。
3. 用 `inspect` 识别材料、论文类别和身份字段。
4. 用 `check` 检查原稿。需要修改稿时调用 `fix` 并指定新文件。
5. 读取修改后报告，将剩余问题、人工项和未完成检查分别交给后续流程。

## Python 调用示例

以下示例完成识别、检查、修复和结果分类。运行前修改程序与文档路径，为 `output` 指定新文件名。

```sh
uv venv --python 3.11
uv pip install jsonschema==4.26.0
```

```python
import json
import subprocess
from pathlib import Path

from jsonschema import Draft202012Validator

executable = Path(r"C:\Tools\FZZC-PaperFormat.exe")
source = Path(r"D:\论文\初稿.docx")
output = source.with_name("初稿-修改.docx")


def invoke(arguments):
    completed = subprocess.run(
        [str(executable), *arguments],
        capture_output=True,
        encoding="utf-8",
        timeout=None if "--render" in arguments else 180,
        check=False,
    )
    return completed.returncode, json.loads(completed.stdout)


code, schema = invoke(["schema"])
if code != 0:
    raise RuntimeError(schema["error"]["message"])
Draft202012Validator.check_schema(schema)
validator = Draft202012Validator(schema)


def run(arguments):
    code, payload = invoke(arguments)
    validator.validate(payload)
    if "error" in payload:
        raise RuntimeError(f"{payload['error']['code']}: {payload['error']['message']}")
    if code not in {0, 1, 4}:
        raise RuntimeError(f"未识别的退出码：{code}")
    return code, payload


_, capabilities = run(["capabilities"])
if capabilities["schema_version"] != 1:
    raise RuntimeError("请使用与调用方匹配的接口版本")

_, detected = run(["inspect", str(source)])
material = detected["material"]["type"]
if material not in capabilities["materials"]:
    raise ValueError("请先确定材料类型，再传入 --material")

_, before = run(["check", str(source), "--material", material])
code, corrected = run([
    "fix", str(source),
    "--material", material,
    "--output", str(output),
    "--fail-on", "incomplete",
])

result = corrected["result"]
issues = [f for f in result["findings"] if f["status"] == "issue"]
manual = [f for f in result["findings"] if f["category"] == "manual" and f["status"] != "pass"]
incomplete = [f for f in result["findings"] if f["category"] == "unavailable" and f["status"] != "pass"]

print(json.dumps({
    "output": corrected["output"],
    "output_sha256": corrected["output_sha256"],
    "applied_fixes": len(result["fixes"]),
    "before_counts": before["result"]["counts"],
    "after_counts": result["counts"],
    "issues": issues,
    "manual": manual,
    "incomplete": incomplete,
}, ensure_ascii=False, indent=2))
```

macOS 将 `executable` 改为 `.app/Contents/MacOS/FZZC-PaperFormat`。已知论文类别时，在 `check` 和 `fix` 中传入 `--paper-type`；使用 Windows Word 实际排版时增加 `--render`。

`check=False` 使退出码 `1`、`4` 的正常报告仍可解析。示例为结构检查预留 180 秒，调用方超时会抛出 `subprocess.TimeoutExpired`。Word 有时需要多次分页，示例让带 `--render` 的调用等待程序返回。CLI 没有 `--timeout` 参数。

## 定位引文与下标

以下代码读取上例的原稿报告，按位置提取标记，并用 `source_id` 找到相关段落。字段定义见[段落层级与引文定位](interface.md#block-evidence)。

```python
blocks = {b["id"]: b for b in before["result"]["blocks"]}
for block in blocks.values():
    for mark in block.get("marks", []):
        value = block["text"][mark["start"]:mark["end"]]
        source_block = blocks.get(mark.get("source_id"))
        print(block["id"], value, mark["kind"], mark["basis"],
              source_block["location"] if source_block else "")

for item in before["result"]["findings"]:
    if item["rule_id"] == "fields.missing_bookmark":
        print(item["key"], item["actual"], item["locations"])
```

`kind=uncertain` 时保留原标记。对同一段中的其余标记逐项处理，漏引、无效编号和文末空条目见 `findings`。标题的 `outline_review` 提供层级冲突或待核对的原因。

## 核对目录和页码

原稿和修改稿的段落 ID 可能不同。分别读取两份报告中的 `blocks`，按 `toc_link.status` 定位错误链接。`toc.page_fields` 标出页码域前的多余数字。给 `check` 和 `fix` 都加上 `--render` 后，可用 `toc.page_numbers` 核对实排页码。

```python
for report in (before, corrected):
    result = report["result"]
    for block in result["blocks"]:
        link = block.get("toc_link")
        if link and link["status"] != "matched":
            print(report["command"], block["id"], link["status"],
                  link.get("target_id"), link.get("expected_id"))
            if link.get("before_page_break"):
                print("书签位于标题前的分页符上方")
    layout = result.get("layout")
    if not layout:
        continue
    if not layout["available"]:
        print(layout["reason"])
    elif layout.get("published"):
        print("已更新目录")
        if "toc_page_updates" in layout:
            print("新增或改动的页码数", layout["toc_page_updates"])
        for paragraph, level in layout.get("toc_outline_updates", {}).items():
            print("补全大纲", paragraph, level)
    elif layout.get("toc_preserved_reason"):
        print(layout["toc_preserved_reason"])
```

## 核对内表宽度

当单格内表的表宽和列宽都等于整张外表的宽度，而内外单元格指定的宽度一致时，程序用 Word 试排。确认边线越出纸面、恢复列宽后边线收回，且文字位置、分页均未改变，才记录 `table_widths`。同一份文档中的目录和表格分别核对。

```python
for report in (before, corrected):
    layout = report["result"].get("layout") or {}
    for pid, widths in layout.get("table_widths", {}).items():
        old_cm = widths["before_twips"] * 2.54 / 1440
        new_cm = widths["after_twips"] * 2.54 / 1440
        action = "已恢复" if widths["applied"] else "可恢复"
        print(pid, action, f"{old_cm:.2f} cm → {new_cm:.2f} cm")
```

## 批量检查

CLI 每次处理一个文件。复用上例的 `run`，遍历目录并为每份文档保存报告：

```python
reports = Path("检查报告")
reports.mkdir(exist_ok=False)

for source in sorted(Path("待检查论文").glob("*.docx")):
    code, payload = run([
        "check", str(source),
        "--material", "thesis",
        "--report", str(reports / (source.stem + ".json")),
        "--fail-on", "incomplete",
    ])
    print(source.name, code, payload["result"]["counts"])
```

此例按论文检查。混合材料先逐份调用 `inspect`，再选择 `--material`。并行任务分别指定输出文件和 `--data-dir`；使用 Word 排版的任务串行执行。

## 结果处理

| 返回结果 | 后续操作 |
| --- | --- |
| `status=issue` | 根据位置和建议处理剩余问题 |
| `category=manual` 且未通过 | 交给使用者核对内容或材料 |
| `category=unavailable` 且未通过 | 补充所需材料、转换或排版环境，再次检查 |
| `correction_skipped=true` | 在 Word 中处理已有修订，再执行修复 |
| `error.code=invalid_input` | 修正材料类型、参数或文件路径 |
| `processing_failed` / `launcher_failed` | 保留错误信息，排查处理或启动问题 |

`fix` 返回 `0`、`1` 或 `4` 都表示处理已完成、修改稿已生成。格式是否仍有问题以报告为准；自动化任务是否通过由调用方依据状态和类别决定。

## 任务结果与文件

- 每个任务使用独立的新输出路径，重复使用已有路径返回 `invalid_input`。
- CLI 工作副本位于 `.zcformat/cache/cli`，结束后清理。`--data-dir` 可指定独立工作位置。
- CLI 不创建桌面检测记录；需要使用学生记录、历史版本和跨材料比较时，通过本地工作台 HTTP API 接入。

## HTTP API

需要学生记录、历史版本、预览与下载接口时，按 [开发与构建](development.md#local-development)启动源码服务：

| 地址 | 内容 |
| --- | --- |
| `http://127.0.0.1:8000/docs` | 可交互的 HTTP API 文档 |
| `http://127.0.0.1:8000/openapi.json` | OpenAPI 接口定义 |
| `http://127.0.0.1:8000/api/health` | 服务状态 |

桌面应用内部服务每次启动分配端口；需要固定地址的集成使用源码服务。HTTP API 使用独立的请求与响应结构，以该实例的 OpenAPI 为准。
