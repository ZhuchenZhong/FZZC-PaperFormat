# 开始使用

至诚论文格式助手检查并修复 Word 文档格式，目前适配福州大学至诚学院 2027 届毕业论文及配套材料。

## 桌面应用

从 [Releases](https://github.com/ZhuchenZhong/FZZC-PaperFormat/releases) 下载对应系统的压缩包，解压到有写权限的固定目录。

| 平台 | 文件 | 启动 |
| --- | --- | --- |
| Windows 10 / 11 x64 | `FZZC-PaperFormat-windows-x64.zip` | 解压后打开 `FZZC-PaperFormat.exe` |
| macOS 13+ Apple 芯片 | `FZZC-PaperFormat-macos-arm64.zip` | 打开 `FZZC-PaperFormat.app` |
| macOS 13+ Intel 芯片 | `FZZC-PaperFormat-macos-x64.zip` | 打开 `FZZC-PaperFormat.app` |

应用自带 Python 运行环境。Windows 缺少 WebView2 时，安装 [WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/)。macOS 首次启动若提示无法验证开发者，可按 [Apple 的打开方法](https://support.apple.com/en-us/102445)，在“系统设置 → 隐私与安全性”中选择“仍要打开”。

## 检查文档

1. 点击上传区选择文档，或直接拖入文件。每次处理一份 DOCX 或 DOC 文档。要手动指定材料类型，先展开「规范选择」。
2. 程序自动识别材料并开始检查。如出现「确认文档信息」，核对姓名、学号、题目和材料类型后继续。确认的论文题目会用于修改稿的正文页眉。
3. 在「文档对照」中切换「修改位置」和「待确认」。关闭「同步滚动」可单独翻阅原稿或修改稿。
4. 下载修改稿或含批注稿。后续上传会保留为新版本。

在「检测记录」中打开旧报告，选择「按最新规范重新处理」。如果姓名、学号、题目或材料类型有变化，核对后再生成新版本。选择「返回原记录」可取消本次重检。

| 结果 | 处理方式 |
| --- | --- |
| 需修改 | 查看问题位置、修改结果和处理建议 |
| 人工判断 | 核对签名、内容、事实或评审要求 |
| 检查未完成 | 按原因补充材料或排版环境，再次检查 |

检查与自动修复的具体范围见 [适配范围](coverage.md)。

## Word 格式与排版

| 操作 | Windows | macOS |
| --- | --- | --- |
| DOCX 检查与修复 | 直接处理 | 直接处理 |
| DOC 转换 | Microsoft Word 或 LibreOffice | LibreOffice |
| 实际分页、自动目录更新 | Microsoft Word | 未提供 |

LibreOffice 安装在自定义位置时，通过 `FZZC_PAPERFORMAT_SOFFICE_PATH` 指定 `soffice` 的完整路径。

## 选择集成入口

| 用途 | 入口 |
| --- | --- |
| 日常检查和查看修改 | 桌面界面 |
| AI agent、脚本、批处理 | [CLI](cli.md) |
| Python 程序内调用 | [Python 接口](sdk.md) |
| 开发界面与记录功能 | [开发指南](development.md) |

设置与文件保存在程序旁的 `.zcformat`。API 配置、更新与迁移见 [数据与设置](storage.md)；下载文件的 SHA-256 校验见 [开发与构建](development.md#checksums)。
