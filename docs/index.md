# 开始使用

至诚论文格式助手用于福州大学至诚学院 2027 届毕业论文及配套材料的检查与修复。

## 桌面应用

从 [Releases](https://github.com/ZhuchenZhong/FZZC-PaperFormat/releases) 获取对应系统的版本。

| 平台 | 文件 | 启动 |
| --- | --- | --- |
| Windows 10 / 11 x64 | `FZZC-PaperFormat-windows-x64.zip` | 解压后打开 `FZZC-PaperFormat.exe` |
| macOS 13+ Apple 芯片 | `FZZC-PaperFormat-macos-arm64.zip` | 将 `.app` 放到有写权限的固定文件夹后打开 |
| macOS 13+ Intel | `FZZC-PaperFormat-macos-x64.zip` | 同上 |

应用自带 Python 运行环境。Windows 界面使用 WebView2 Runtime；macOS 使用系统 WebKit。未公证的 macOS 版本首次打开时，可在“系统设置 → 隐私与安全性”中确认打开。

1. 选择或拖入 DOCX / DOC 文件。
2. 确认识别出的材料、姓名、学号和题目。
3. 查看原稿与修改稿，按问题位置检查变化。
4. 下载修改稿或含批注稿。后续上传会保留为新版本。

结果分为“需修改”“人工判断”“检查未完成”。具体功能见 [适配范围](coverage.md)。

## Word 格式与排版

DOCX 直接读取。DOC 转换使用 Windows 上的 Word 或 LibreOffice，macOS 上的 LibreOffice。

Windows 安装 Word 后，可检查实际分页并更新自动目录。各平台支持的功能见 [适配范围](coverage.md)。

## 选择集成入口

| 用途 | 入口 |
| --- | --- |
| 日常检查和查看修改 | 桌面界面 |
| AI agent、脚本、批处理 | [CLI](cli.md) |
| Python 程序内调用 | [Python 接口](sdk.md) |
| 开发界面与记录功能 | [开发指南](development.md) |

设置与文件放在程序旁的 `.zcformat`。更新和迁移方法见 [数据与设置](storage.md)。
