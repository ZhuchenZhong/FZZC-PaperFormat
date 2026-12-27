# Python 接口

通过 `fzzc_paperformat_engine.api` 在 Python 中识别、检查和修复 Word 文档。

| 平台 | 单文件组件 | Python |
| --- | --- | --- |
| Windows x64 | `.pyd` | CPython 3.11 x64 |
| macOS arm64 | `.so` | CPython 3.11 arm64 |
| macOS x64 | `.so` | CPython 3.11 x64 |

组件使用 CPython 扩展接口。Python 进程内调用使用本页接口；C#、Node.js、Go 等程序可通过 [CLI](cli.md) 获取 JSON 结果。

## 使用 wheel 安装

从 [Releases](https://github.com/ZhuchenZhong/FZZC-PaperFormat/releases) 下载匹配 Python 3.11、系统和架构的 wheel。以 Windows x64 为例：

```sh
uv venv --python 3.11
uv pip install ./fzzc_paperformat_engine-0.3.0-cp311-cp311-win_amd64.whl
```

macOS 将文件名的平台部分替换为 `macosx_11_0_arm64` 或 `macosx_11_0_x86_64`。安装 wheel 会同时安装所需的 `lxml` 与 `python-docx`。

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

## 函数参考

### capabilities

```python
capabilities() -> dict
```

返回规则版本、支持的材料、论文类别和平台能力。无参数；字段与 CLI `capabilities` 相同，见[能力声明](interface.md#capabilities)。

### process_file

```python
process_file(
    source, *, operation="check", output=None, material_type=None,
    paper_type=None, title=None, render=False, work_dir=None,
) -> dict
```

`source` 可作为位置参数，其余为仅限关键字参数。

| 参数 | 默认值 | 作用 |
| --- | --- | --- |
| `source` | 必填 | DOC / DOCX 路径，接受字符串或 `Path` |
| `operation` | `check` | `inspect`、`check` 或 `fix` |
| `output` | `None` | `fix` 必填，接受字符串或 `Path`，须为新 DOCX |
| `material_type` | `None` | 自动识别或指定材料类型 |
| `paper_type` | `None` | 依据专业识别或指定类别 |
| `title` | `None` | 用于检查题目长度。省略时使用文档中识别到的题目，无法确定时 `title.length` 返回 `pending` |
| `render` | `False` | 对 `thesis` 调用 Windows 版 Word。`check` 核对原稿分页，`fix` 更新自动目录、核验内表列宽并复测修改稿 |
| `work_dir` | `None` | 任务目录，接受字符串或 `Path`；解析规则见下文 |

`material_type`、`paper_type`、`title`、`render` 用于 `check` 和 `fix`，不改变 `inspect` 的识别结果。可用类型见 [材料类型](coverage.md#materials)及 `capabilities()`。

返回 `dict`，结构见 [JSON 接口](interface.md)。`fix` 返回修复后的报告和输出文件 SHA-256；剩余格式问题写入报告，不抛出异常。输入文件保持不变。

`work_dir` 未指定时，使用 `FZZC_PAPERFORMAT_STORAGE_DIR/cache/cli`。该变量未设置时，从 `FZZC_PAPERFORMAT_DATA_DIR` 推导：目录名为 `data` 时使用其父目录，否则使用该目录；二者均未设置时使用当前工作目录的 `.zcformat/cache/cli`。任务在该目录下创建独立工作副本，结束后清理。

### 异常

| 异常 | 原因 |
| --- | --- |
| `ValueError` | 操作、材料或论文类别无效，文件格式不符，或 DOC 转换未完成 |
| `FileNotFoundError` | 输入文件不存在 |
| `FileExistsError` | 输出文件已存在，或输出与输入相同 |
| 其他异常 | 读取、写入、解析或处理失败；保留异常信息供调用方处理 |

SDK 通过异常报告失败，不使用 CLI 退出码或 `error` 包装。人工项与未完成检查仍包含在正常报告中。

## 直接加载单文件

也可直接加载 Releases 中的 `.pyd` / `.so`。在 CPython 3.11 环境中先安装依赖：

```sh
uv pip install "lxml>=5.4.0" "python-docx>=1.2.0"
```

以下示例加载 Windows x64 组件；macOS 将 `path` 改为对应 `.so` 文件路径：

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

加载名称须为 `fzzc_paperformat_engine`，之后使用相同的 `api` 接口。Word 适配脚本使用运行缓存根目录下的 `cache/office`。

## 分发与版本

应用、wheel 和单文件扩展按版本及平台配套发布。接口兼容以 `schema_version` 为准，规则版本由 `rule_version` 表示；下载校验见 [开发与构建](development.md#checksums)。
