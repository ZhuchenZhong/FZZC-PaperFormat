# 命令行参考

桌面程序同时提供 CLI，用于材料识别、格式检查和自动修复。无参数时打开界面，带命令时输出 UTF-8 JSON。

## 调用方式

Windows PowerShell：

```powershell
& .\FZZC-PaperFormat.exe --help
& .\FZZC-PaperFormat.exe inspect ".\论文.docx"
& .\FZZC-PaperFormat.exe check ".\论文.docx" --material thesis --report ".\检查.json"
```

macOS 终端：

```sh
APP="./FZZC-PaperFormat.app/Contents/MacOS/FZZC-PaperFormat"
"$APP" --help
"$APP" inspect "./论文.docx"
"$APP" check "./论文.docx" --material thesis --report "./检查.json"
```

源码环境使用 `python main.py <命令>`；CLI 总帮助使用 `python main.py --cli --help`。环境安装见 [开发与构建](development.md)。

下文以 `PROGRAM` 表示可执行文件路径，`[]` 表示可选参数，`|` 表示可选值。实际调用时去掉这些语法标记。

## 命令索引

| 命令 | 用途 | 返回内容 |
| --- | --- | --- |
| [`capabilities`](#capabilities) | 查询能力 | 规则版本、材料和论文类别、平台能力 |
| [`schema`](#schema) | 获取响应契约 | JSON Schema 2020-12 |
| [`inspect`](#inspect) | 识别文档 | 身份字段、材料候选、识别依据 |
| [`check`](#check) | 检查格式 | 检查项、统计和段落位置 |
| [`fix`](#fix) | 修复并重新检查 | 修改稿路径、修改记录、修复后报告 |

所有命令支持 `-h` / `--help`，例如 `PROGRAM fix --help`。

## capabilities

```text
PROGRAM capabilities
```

返回当前程序的接口版本、规则版本、输入格式、17 类材料、论文类别和平台排版能力。无输入文件或其他选项，成功退出码为 `0`。

```powershell
$capabilities = & .\FZZC-PaperFormat.exe capabilities | ConvertFrom-Json
$capabilities.materials
$capabilities.paper_types
```

`materials` 和 `paper_types` 的键可分别传入 `--material`、`--paper-type`。完整输出见[能力声明示例](examples/capabilities.json)，字段见 [JSON 接口](interface.md#capabilities)。

## schema

```text
PROGRAM schema
```

输出 JSON Schema 2020-12，用于验证 `capabilities`、`inspect`、`check`、`fix` 和错误响应。成功退出码为 `0`；本命令返回 Schema 本身，不包装为检查报告。

macOS 保存 Schema：

```sh
"$APP" schema > response-v1.json
```

也可从 [JSON 接口](interface.md#schema)下载同一份文件。`schema` 不接受 `--report`。

## inspect

```text
PROGRAM inspect FILE [--report NEW.json] [--data-dir DIR]
```

识别材料类型、姓名、学号、专业和题目，返回候选值、证据与解析器版本。成功退出码为 `0`；未能确定材料类型时仍返回识别结果，`material.type` 可为 `null` 或 `unsupported`。

```powershell
& .\FZZC-PaperFormat.exe inspect ".\开题报告.docx" --report ".\识别.json"
```

识别存在冲突时，核对 `material.warnings` 和 `material.evidence`，在后续 `check` 或 `fix` 中指定材料类型。`inspect` 不接受 `--material`，也不执行格式检查。完整输出见[识别示例](examples/inspect.json)。

## check

```text
PROGRAM check FILE [--material TYPE] [--paper-type TYPE] [--title TEXT]
                   [--render] [--fail-on issue|incomplete|never]
                   [--report NEW.json] [--data-dir DIR]
```

检查输入文档，返回 `result.findings`、分类统计和段落位置。省略材料与论文类别时自动识别。输入文件保持不变。

```powershell
& .\FZZC-PaperFormat.exe check ".\论文.docx" --material thesis --paper-type software --report ".\检查.json"
```

默认存在 `issue` 时返回 `1`，否则返回 `0`。该退出码表示检查结果；`1` 仍有完整 JSON 报告。完整输出见[检查示例](examples/check.json)。

## fix

```text
PROGRAM fix FILE --output NEW.docx
                 [--material TYPE] [--paper-type TYPE] [--title TEXT]
                 [--render] [--fail-on issue|incomplete|never]
                 [--report NEW.json] [--data-dir DIR]
```

生成新 DOCX，重新检查后返回报告。`output` 和 `output_sha256` 指向修改稿；`result.fixes` 记录本次修改，`result.findings` 表示修复后的结果。

```powershell
& .\FZZC-PaperFormat.exe fix ".\论文.docx" --material thesis --output ".\论文-修改.docx" --report ".\修改.json"
```

成功完成处理后，按 `--fail-on` 策略返回 `0`、`1` 或 `4`，三种情况均已生成修改稿。输出文件须使用新路径，不能覆盖原稿或已有文件。

发现未处理的文字、格式、移动或分节修订时，`result.correction_skipped=true`，`result.fixes` 为空。程序保留修订并跳过自动修改。请先在 Word 中处理修订，再重新运行。完整输出见[修复示例](examples/fix.json)。

## 参数参考

### 输入与文件输出

| 参数 | 适用命令 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `FILE` | `inspect`、`check`、`fix` | 必填 | 一个 DOC / DOCX 文件路径 |
| `--output NEW.docx` | `fix` | 必填 | 新修改稿路径，扩展名为 `.docx` |
| `--report NEW.json` | `inspect`、`check`、`fix` | 不另存 | 将正常响应另存为 UTF-8 JSON；错误响应仅输出到 stdout |
| `--data-dir DIR` | `inspect`、`check`、`fix` | 程序旁 `.zcformat` | 指定处理缓存位置，详见[数据目录](#data-directory) |

相对路径以调用进程的当前工作目录为基准；路径含空格时加引号。每次调用处理一个文件，目录和标准输入不作为文档输入。DOC 的转换依赖见 [开始使用](index.md#word)。

输出文件与报告须使用不同的新路径，父目录会自动创建。`--report` 的 JSON 与 stdout 解析后的对象相同；它不保存启动或参数错误。

### 检查与修复选项

| 参数 | 默认值 | 说明 |
| --- | --- | --- |
| `--material TYPE` | 自动识别 | [材料类型 ID](coverage.md#materials)，如 `thesis`、`proposal`、`task_book`；也可查询 `capabilities.materials` |
| `--paper-type TYPE` | 根据专业识别 | 论文类别 ID，见下表；无法识别时为 `unclassified` |
| `--title TEXT` | 识别到的题目 | 指定检查题目长度所用的文字。题目缺失或有歧义时，`title.length` 返回 `pending` |
| `--render` | 关闭 | 使用 Windows 版 Word 实际分页。仅 `fix` 可更新自动目录 |
| `--fail-on MODE` | `issue` | 根据结果设置退出码，见[退出码](#exit-codes) |

以上选项仅适用于 `check`、`fix`。

| 论文类别 ID | 含义 |
| --- | --- |
| `unclassified` | 类型待确认 |
| `software` | 计算机软件类 |
| `engineering` | 工程设计类 |
| `experimental` | 试验研究类 |
| `theoretical` | 理论探讨类 |
| `humanities` | 经济、管理及文科类 |
| `foreign` | 外语专业 |
| `music` | 音乐专业 |

`--render` 仅对 `thesis` 生效。Word 核对封面、摘要、章节起始页、目录页码和跨页表格，分别测量公式中心与编号右端。疑似空白页见 `result.layout.empty_pages`。

- `check --render` 核对原稿的目录和实际页码。编号、标题、跳转目标和页码分别报告。自动目录过期时返回 `toc.stale`。
- `fix --render` 先修复格式，再更新可定位的自动目录。`result.layout.published` 表示是否写入了目录更新。
- 单格内表误用整张外表的列宽时，Word 对照两次排版。边线收回纸面且文字位置和分页保持不变时，`check` 给出修复建议，`fix` 恢复列宽。结果见 `result.layout.table_widths`。

静态目录只核对可匹配的页码。排版未完成时，原因写入 `result.layout.reason`，相应检查归入 `unavailable`。详见[段落层级与引文定位](interface.md#block-evidence)和[排版结果](interface.md#resultlayout)。

## 标准输出与退出码

除帮助信息外，每次调用向 stdout 写入一个 UTF-8 JSON 对象，以换行结束。字段与错误结构见 [JSON 接口](interface.md)。诊断信息使用 stderr；脚本应分别捕获两个流。

<a id="exit-codes"></a>

| 退出码 | 含义 | 输出 |
| --- | --- | --- |
| `0` | 处理完成，满足所选策略 | 正常 JSON |
| `1` | 存在需修改项 | 正常报告 |
| `2` | 参数、文件格式或路径有误 | `invalid_input` 错误 |
| `3` | 处理或启动失败 | `processing_failed` 或 `launcher_failed` 错误 |
| `4` | 没有需修改项，但有未完成检查 | 正常报告；仅 `--fail-on incomplete` 使用 |

`check`、`fix` 的退出策略：

| `--fail-on` | 有 `issue` | 无 `issue`，有 `unavailable` | 其余正常结果 |
| --- | --- | --- | --- |
| `issue` | `1` | `0` | `0` |
| `incomplete` | `1` | `4` | `0` |
| `never` | `0` | `0` | `0` |

人工判断项不单独触发非零退出码。`never` 只改变正常报告的退出策略，参数错误和处理失败仍返回 `2` 或 `3`。

<a id="data-directory"></a>

## 数据目录

分发版默认在程序旁的 `.zcformat/cache/cli` 建立任务目录，结束后清理。CLI 不创建桌面检测记录；需要保存的结果通过 `--output`、`--report` 指定。

`--data-dir DIR` 指定本次处理目录：通常使用 `DIR/cache/cli`；当目录名为 `data` 时使用同级 `cache/cli`。例如：

```powershell
& .\FZZC-PaperFormat.exe check ".\论文.docx" --data-dir ".\任务数据" --report ".\检查.json"
```

该选项改变处理缓存位置，程序运行组件仍位于应用旁。源码 CLI 默认使用当前工作目录的 `.zcformat`，可通过 `FZZC_PAPERFORMAT_STORAGE_DIR` 指定；命令行 `--data-dir` 优先。

## 常见错误

| 情况 | 处理 |
| --- | --- |
| 材料类型无法确定 | 运行 `inspect`，核对候选后传入 `--material` |
| 输出文件已存在 | 为 `--output` 或 `--report` 指定新文件名 |
| DOC 无法转换 | 检查文件能否在 Word 中打开，并安装对应转换程序 |
| `--render` 未完成 | 读取 `result.layout.reason`，检查本机 Word 或使用结构检查结果 |
| `launcher_failed` | 核对应用目录写权限和分发包完整性；重新解压后运行 |

脚本调用、Schema 校验、批处理和结果分类见 [Agent 自动化](automation.md)。
