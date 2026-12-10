# Agent 自动化

同一可执行文件可用于批处理和 agent 工具调用。命令返回一个 JSON 对象；完整字段见 [JSON 接口](interface.md)，参数见 [CLI](cli.md)。

## 调用顺序

1. `capabilities`：确认接口版本、材料类型与平台能力。
2. `schema`：取得本版本的 JSON Schema。
3. `inspect`：识别材料、论文类别和身份字段。
4. `check`：取得原稿问题。需要修复时调用 `fix` 并指定新文件。
5. 读取修改后报告，将剩余问题、人工项和未完成检查分别交给后续流程。

## Python 调用示例

示例通过可执行文件处理论文，使用 `jsonschema` 校验返回结果：

```sh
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
        timeout=180,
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
    "issues": issues,
    "manual": manual,
    "incomplete": incomplete,
}, ensure_ascii=False, indent=2))
```

macOS 将 `executable` 改为 `.app/Contents/MacOS/FZZC-PaperFormat`。已知任务类别时传入 `--paper-type`；需要 Word 实际排版时增加 `--render`。

## 任务结果与文件

- `fix` 返回 `0`、`1` 或 `4` 时，输出文件已经生成；根据报告决定后续处理。
- 每个任务使用独立的新输出路径，重复使用已有路径返回 `invalid_input`。
- CLI 工作副本位于 `.zcformat/cache/cli`，结束后清理。`--data-dir` 可指定独立工作位置。
- CLI 不创建桌面检测记录；需要使用学生记录、历史版本和跨材料比较时，通过本地工作台 HTTP API 接入。

## HTTP API

桌面工作台或源码服务启动后，`http://127.0.0.1:8000/docs` 提供交互接口文档，`/openapi.json` 提供机器可读的 OpenAPI。桌面程序采用动态端口时，以实际服务端口替换 `8000`。

HTTP API 提供上传、版本、学生记录、预览和下载接口，字段定义见运行实例的 OpenAPI。
