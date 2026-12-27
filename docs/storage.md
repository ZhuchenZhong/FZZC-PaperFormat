# 数据与设置

桌面版使用程序旁的 `.zcformat`：Windows 位于 EXE 旁，macOS 位于 `.app` 旁。

## 文件位置

以下路径均相对于 `.zcformat`：

| 路径 | 内容 |
| --- | --- |
| `data/workbench/originals/` | 上传原稿 |
| `data/workbench/corrected/` | 修改稿与批注稿 |
| `data/workbench/index.sqlite3` | 学生、材料、历史版本和检查结果 |
| `data/workbench/review-settings.json` | 可选复核的 API 地址、模型和密钥 |
| `runtime/` | Windows 从单 EXE 释放的运行组件 |
| `webview/` | Windows 界面缓存 |
| `cache/` | 转换、CLI 和 Word 排版工作文件 |
| `logs/` | 运行日志 |

重检前会校验原稿的 SHA-256。同一份原稿的多个版本共用原文件，各自保存报告、修改稿和批注稿。

## 复核设置

基础检查与修复在本机完成。文献查证和模型复核分别配置，在文档页面手动启动。

| 功能 | 设置 | 使用的数据 |
| --- | --- | --- |
| 文献查证 | 在「复核设置」中启用 Crossref 查证，无需密钥 | 文献题名、作者、DOI 等出版信息 |
| 模型复核 | 启用模型复核，填写接口地址、模型名称和 API Key | 待复核问题及对应正文节选 |

模型服务须兼容 OpenAI Chat Completions。接口地址填写基址，如 `https://api.example.com/v1`；本机服务可使用 `http://127.0.0.1:端口/v1` 并留空密钥。

填写后可「测试连接」，再「保存设置」。测试连接读取模型列表，保存后立即生效。修改设置时，密钥留空表示保留；更换接口地址后须重新填写，或选择「清除已保存密钥」。

界面保存的 API 密钥位于 `data/workbench/review-settings.json`，备份该文件会同时备份密钥。

## 更新、备份与迁移

1. 退出应用。
2. 更新时替换 EXE 或 `.app`，保留旁边的 `.zcformat`。
3. 备份或迁移时，复制应用与整个 `.zcformat`。

文件管理器可能需要开启“显示隐藏文件”。Windows 首次启动时，如果默认数据目录尚未创建，程序会从旧版目录复制记录和设置。迁移前先退出旧版。上次中断的任务可在新目录中重新检查，原目录保持不变。

<a id="custom-directory"></a>

## 自定义目录

`FZZC_PAPERFORMAT_DATA_DIR` 指定文档、记录和设置的位置；运行组件、界面缓存与日志仍位于应用旁，因此应用目录须可写。桌面版兼容旧变量 `AIBASE_DATA_DIR`，新变量优先。

Windows PowerShell：

```powershell
$env:FZZC_PAPERFORMAT_DATA_DIR = "D:\论文资料\zcformat-data"
& .\FZZC-PaperFormat.exe
```

macOS：

```sh
FZZC_PAPERFORMAT_DATA_DIR="$HOME/Documents/zcformat-data" \
  ./FZZC-PaperFormat.app/Contents/MacOS/FZZC-PaperFormat
```

使用现有数据时，将原 `.zcformat/data` 下的内容复制到指定目录后启动。

## CLI 与 Python

CLI 在任务目录中建立工作副本，结束后清理；通过 `--output`、`--report` 保存结果，不创建桌面检测记录。`--data-dir` 的具体路径规则见 [命令行参考](cli.md#data-directory)。

Python 接口通过 `work_dir` 指定任务目录；`FZZC_PAPERFORMAT_STORAGE_DIR` 设置运行缓存根目录。完整示例见 [Python 接口](sdk.md)。
