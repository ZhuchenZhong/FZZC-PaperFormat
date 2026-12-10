# 命令行与 AI agent

同一程序无参数打开界面，带命令时处理文件并输出 UTF-8 JSON。

## 命令入口

Windows PowerShell：

```powershell
& .\FZZC-PaperFormat.exe capabilities
& .\FZZC-PaperFormat.exe schema
& .\FZZC-PaperFormat.exe inspect ".\论文.docx"
& .\FZZC-PaperFormat.exe check ".\论文.docx" --material thesis --paper-type software --report ".\检查.json"
& .\FZZC-PaperFormat.exe fix ".\论文.docx" --material thesis --paper-type software --output ".\论文-修改.docx" --report ".\修改.json" --render
```

macOS 终端：

```sh
APP="./FZZC-PaperFormat.app/Contents/MacOS/FZZC-PaperFormat"
"$APP" capabilities
"$APP" inspect "./论文.docx"
"$APP" fix "./论文.docx" --material thesis --output "./论文-修改.docx"
```

源码环境使用 `python main.py <命令>`，安装步骤见 [开发与构建](development.md)。

## 命令与参数

| 命令 | 作用 |
| --- | --- |
| `capabilities` | 列出接口版本、规范版本、材料类型、论文类别及平台能力 |
| `schema` | 输出用于验证命令响应的 JSON Schema |
| `inspect FILE` | 提取身份字段、材料候选和识别依据 |
| `check FILE` | 检查文件，保留输入文件 |
| `fix FILE --output NEW.docx` | 生成修复稿并重新检查 |

`inspect`、`check`、`fix` 的公共参数：

| 参数 | 含义 |
| --- | --- |
| `--data-dir DIR` | 指定此次运行的数据位置，处理缓存放在该目录下；目录名为 `data` 时缓存位于同级 `cache` |
| `--report NEW.json` | 将 stdout 中的完整 JSON 另存到新文件 |

`check` 和 `fix` 还支持：

| 参数 | 含义 |
| --- | --- |
| `--material TYPE` | 材料类型，如 `thesis`、`proposal`、`task_book`；完整列表由 `capabilities` 返回 |
| `--paper-type TYPE` | `software`、`engineering`、`experimental`、`theoretical`、`humanities`、`foreign`、`music` 或 `unclassified` |
| `--title TEXT` | 报告中的论文题目 |
| `--render` | 调用本机 Word 核验分页及目录。`fix` 会保存经过内容校验的目录更新；`check` 只在工作副本上排版 |
| `--fail-on issue` | 默认值；发现需修改项时返回退出码 1 |
| `--fail-on incomplete` | 需修改项返回 1；没有需修改项但存在未完成的自动检查时返回 4 |
| `--fail-on never` | 正常完成处理就返回 0，结果仍包含所有问题 |

输出 DOCX 和 JSON 路径需要是新文件。CLI 的工作副本在处理结束后清理，不写入桌面检测记录。

## 退出码

| 代码 | 含义 |
| --- | --- |
| `0` | 操作完成，满足所选 `--fail-on` 策略 |
| `1` | 有需修改项，JSON 报告已经生成 |
| `2` | 参数、输入格式、文件路径或输出路径有误 |
| `3` | 处理或启动失败 |
| `4` | `--fail-on incomplete` 检测到未完成的自动检查 |

`--help` 输出命令帮助。其余命令的 stdout 是一个 JSON 对象，详见 [JSON 接口](interface.md)。

## Agent 调用

[Agent 自动化](automation.md) 提供材料识别、检查修复、Schema 校验和结果处理的 Python 示例。
