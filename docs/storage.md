# 数据与设置

桌面版使用程序旁的 `.zcformat`：Windows 位于 EXE 旁，macOS 位于 `.app` 旁。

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

更新时替换应用并保留 `.zcformat`。迁移或备份时，先退出应用，再复制应用与整个 `.zcformat`。文件管理器可能需要开启“显示隐藏文件”。

应用目录须可写。`FZZC_PAPERFORMAT_DATA_DIR` 可指定自定义数据目录；旧版 `AIBASE_DATA_DIR` 继续兼容。Windows 首次迁移旧版数据时保留旧目录。

CLI 在当前任务的缓存目录建立工作副本，完成后清理。只有 `--output` 和 `--report` 指定的结果长期保留，CLI 不创建桌面归档记录。

基础检查和修复在本机完成。可选的文献查证与模型复核在手动启动后使用已配置服务，发送对应文献或正文节选。备份 `review-settings.json` 时会一并备份其中的 API 密钥。
