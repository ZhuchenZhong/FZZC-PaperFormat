# Python 接口

通过 `fzzc_paperformat_engine.api` 在 Python 中识别、检查和修复 Word 文档。

| 平台 | 组件 | Python |
| --- | --- | --- |
| Windows x64 | `.pyd` | CPython 3.11 x64 |
| macOS arm64 | `.so` | CPython 3.11 arm64 |
| macOS x64 | `.so` | CPython 3.11 x64 |

Windows 的 `.pyd` 是 Python 原生扩展 DLL。C#、Node.js、Go 等程序通过 [CLI](cli.md) 调用；Python 程序通过下面的接口调用。

## 使用 wheel 安装

下载与平台匹配的 wheel 后安装：

```sh
uv venv --python 3.11
uv pip install /path/to/fzzc_paperformat_engine-0.1.0-cp311-cp311-PLATFORM.whl
```

## 调用接口

```python
import os
from pathlib import Path

storage = Path(".zcformat").resolve()
os.environ["FZZC_PAPERFORMAT_STORAGE_DIR"] = str(storage)

from fzzc_paperformat_engine.api import capabilities, process_file

print(capabilities()["rule_version"])
result = process_file(
    "论文.docx",
    operation="fix",
    output="论文-修改.docx",
    material_type="thesis",
    paper_type="software",
    render=False,
    work_dir=storage / "cache" / "agent",
)
print(result["output_sha256"])
```

`process_file` 参数：

| 参数 | 默认值 | 作用 |
| --- | --- | --- |
| `source` | 必填 | DOC / DOCX 路径 |
| `operation` | `check` | `inspect`、`check` 或 `fix` |
| `output` | `None` | `fix` 必填，须为新 DOCX |
| `material_type` | `None` | 自动识别或指定材料类型 |
| `paper_type` | `None` | 依据专业识别或指定类别 |
| `title` | `None` | 报告题名 |
| `render` | `False` | 是否使用本机 Word 进行排版核验 |
| `work_dir` | 当前工作目录下 `.zcformat/cache/cli` | 转换与检查工作目录；可通过上例环境变量指定数据位置 |

返回值见 [JSON 接口](interface.md)。参数或路径错误抛出 `ValueError`、`FileNotFoundError`、`FileExistsError`；其他处理错误按 Python 异常返回。

## 直接加载单文件

独立二进制的命名包含 Python 与平台标记，例如 `FZZC-engine-cp311-cp311-win_amd64.pyd`。安装 `lxml`、`python-docx` 后，可用标准模块名加载：

```python
import importlib.util
import sys

path = "FZZC-engine-cp311-cp311-win_amd64.pyd"
name = "fzzc_paperformat_engine"
spec = importlib.util.spec_from_file_location(name, path)
module = importlib.util.module_from_spec(spec)
sys.modules[name] = module
spec.loader.exec_module(module)

from fzzc_paperformat_engine.api import process_file
```

直接加载时需要对应版本的 CPython、`lxml` 和 `python-docx`。Word 适配脚本使用 `.zcformat/cache/office`。

## 分发与版本

应用、wheel 和单文件扩展按版本及平台配套发布，可通过 `SHA256SUMS` 校验。

