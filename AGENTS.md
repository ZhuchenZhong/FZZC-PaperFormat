# 至诚论文格式助手：Agent 入口

至诚论文格式助手面向福州大学至诚学院论文及配套材料。

1. 读取 [CLI 文档](docs/cli.md) 与 [JSON 接口](docs/interface.md)。
2. 运行 `FZZC-PaperFormat.exe capabilities` 和 `schema`，读取能力与 JSON Schema；macOS 使用 `.app/Contents/MacOS/FZZC-PaperFormat`。
3. 用 `inspect` 识别材料。确认类型后调用 `check` 或 `fix`，为修改稿指定新的输出路径。
4. 按 `status` 和 `category` 处理报告：格式不符、人工判断、检查未完成分别交付。

完整调用示例见 [Agent 自动化](docs/automation.md)。Python 集成使用 `fzzc_paperformat_engine.api`，见 [组件接口](docs/sdk.md)。
