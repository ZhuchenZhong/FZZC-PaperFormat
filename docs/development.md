# 开发与构建

开发使用 React 界面、本地 API 和匹配版本的核心组件。

## 本地开发

使用 CPython 3.11、uv、Node.js 22.12+，并下载与系统和架构匹配的核心 wheel。

```sh
uv venv --python 3.11
uv pip install --require-hashes -r requirements.txt
uv pip install --no-deps /path/to/fzzc_paperformat_engine-0.1.1-cp311-cp311-PLATFORM.whl
npm --prefix src/web ci
npm --prefix src/web run build
uv run --no-project --python .venv python main.py --open-browser
```

前端开发服务使用 `npm --prefix src/web run dev`，地址为 `http://127.0.0.1:5173`；API 为 `http://127.0.0.1:8000`。API 的交互文档位于 `/docs`。

源码运行使用项目的 `data/`；桌面应用使用程序旁的 `.zcformat`。数据位置可通过环境变量设置。

## 文档

文档源在 `docs/`，配置为 `zensical.toml`，工具依赖锁在 `docs/requirements.txt`。

```sh
uv pip install --require-hashes -r docs/requirements.txt
uv run --no-project --python .venv python scripts/build_docs.py
```

静态站点生成到 `build/docs-site/`，包含页面、导航、搜索和 JSON Schema。构建同时校验 `docs/examples/` 中的响应示例。

[在线文档](https://zhuchenzhong.github.io/FZZC-PaperFormat/) 部署在 GitHub Pages。公开仓库 `main` 分支的文档、配置或 Schema 更新会自动构建并发布；Pull Request 执行构建检查。手动发布时，在 Actions 中打开 `Documentation`，选择 `main` 分支后运行工作流。

Schema 源位于 `src/api/src/fzzc_paperformat_api/schemas/response-v1.json`，CLI 的 `schema` 命令与文档下载使用这一份文件。修改接口时同步更新字段说明和 `docs/examples/`，运行对应 CLI 回归。

## 分发包

Windows、macOS arm64、macOS x64 分发包通过 GitHub Actions 构建。流水线编译核心，测试原生组件，打包桌面应用，再对最终程序运行 CLI 测试并生成 SHA-256 清单。

本地打包：

```powershell
powershell -File scripts/build_windows.ps1 -EngineWheel C:\path\to\engine.whl
```

```sh
python scripts/build_macos.py --engine-wheel /path/to/engine.whl
```

构建在目标系统与架构上执行。Windows 使用 .NET Framework 4.8 编译器，macOS 使用 Xcode Command Line Tools。

每个平台产物包括桌面包、Python wheel 和单文件 `.pyd` / `.so`。组件用法见 [Python 接口](sdk.md)。

## 接口维护

CLI 与 SDK 使用 `fzzc_paperformat_engine.api`。`schema_version` 标识接口结构，`rule_version` 标识规则版本；调用方通过 `capabilities` 获取。

变更记录使用根目录无扩展名 `CHANGELOG`。问题反馈包含版本、复现步骤及脱敏的最小文档样例。
