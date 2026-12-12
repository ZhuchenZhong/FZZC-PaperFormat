# 开发与构建

开发使用 React 界面、本地 API 和匹配版本的核心组件。

<a id="local-development"></a>

## 本地开发

使用 CPython 3.11、uv、Node.js 22.12+，并下载与系统和架构匹配的核心 wheel。

```sh
uv venv --python 3.11
uv pip install --require-hashes -r requirements.txt
uv pip install --no-deps ./fzzc_paperformat_engine-0.2.0-cp311-cp311-win_amd64.whl
npm --prefix src/web ci
npm --prefix src/web run build
uv run --no-project --python .venv python main.py --open-browser
```

以上使用 Windows x64 wheel；macOS 文件的平台标记见 [Python 接口](sdk.md#wheel)。

前端开发服务使用 `npm --prefix src/web run dev`，地址为 `http://127.0.0.1:5173`；API 为 `http://127.0.0.1:8000`。API 的交互文档位于 `/docs`。

源码运行使用项目的 `data/`；桌面应用使用程序旁的 `.zcformat`。目录配置见 [数据与设置](storage.md#custom-directory)。

## 文档

文档源在 `docs/`，配置为 `zensical.toml`，工具依赖锁在 `docs/requirements.txt`。

```sh
uv pip install --require-hashes -r docs/requirements.txt
uv run --no-project --python .venv python scripts/build_docs.py
```

静态站点生成到 `build/docs-site/`，包含页面、导航、搜索和 JSON Schema。构建同时校验 `docs/examples/` 中的响应示例。

本地预览：

```sh
uv run --no-project --python .venv python -m http.server 8001 --bind 127.0.0.1 --directory build/docs-site
```

打开 `http://127.0.0.1:8001`。修改文档后重新构建并刷新页面。

### 文档发布

[在线文档](https://zhuchenzhong.github.io/FZZC-PaperFormat/) 由 GitHub Pages 托管。更新合入公开仓库的 `main` 后，[Documentation](https://github.com/ZhuchenZhong/FZZC-PaperFormat/actions/workflows/docs.yml) 工作流自动构建并发布；Pull Request 只运行构建检查。

修改文档后运行上述构建命令，确认示例和链接有效，再提交、推送。部署结果可在工作流的 `deploy` 任务中查看。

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

<a id="checksums"></a>

## 下载校验

从同一个 Release 下载分发包和对应的 `SHA256SUMS-平台.txt`，在下载目录核对 SHA-256。

Windows PowerShell：

```powershell
$asset = "FZZC-PaperFormat-windows-x64.zip"
$line = Get-Content .\SHA256SUMS-windows-x64.txt |
    Where-Object { $_.EndsWith("  $asset") }
$expected = ($line -split "  ", 2)[0]
$actual = (Get-FileHash -LiteralPath $asset -Algorithm SHA256).Hash
if ($actual -ine $expected) { throw "SHA-256 不匹配" }
"SHA-256 校验通过"
```

macOS 将同平台的 ZIP、wheel、`.so` 和清单放在同一目录，执行：

```sh
shasum -a 256 -c SHA256SUMS-macos-arm64.txt
```

Intel 版本使用 `SHA256SUMS-macos-x64.txt`。仅核对某个文件时运行 `shasum -a 256 文件名`，与清单中对应值比较。

## 接口维护

CLI 与 SDK 使用 `fzzc_paperformat_engine.api`。`schema_version` 标识接口结构，`rule_version` 标识规则版本；调用方通过 `capabilities` 获取。

变更记录使用根目录无扩展名 `CHANGELOG`。问题反馈包含版本、复现步骤及脱敏的最小文档样例。
