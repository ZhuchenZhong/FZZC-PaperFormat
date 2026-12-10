<a id="readme-top"></a>
<div align="center">

<img src="src/web/public/app-mark.svg" alt="至诚论文格式" width="80" height="80" />

# 至诚论文格式

**福州大学至诚学院毕业论文与配套材料的格式检查、修复和对照工具。**

[下载](#安装) · [使用文档](https://zhuchenzhong.github.io/FZZC-PaperFormat/) · [反馈](#联系与反馈)

</div>

<details>
<summary>目录</summary>

- [关于项目](#关于项目)
  - [技术栈](#技术栈)
- [开始使用](#开始使用)
  - [环境要求](#环境要求)
  - [安装](#安装)
- [使用](#使用)
  - [桌面应用](#桌面应用)
  - [命令行与 AI agent](#命令行与-ai-agent)
  - [Python 接口](#python-接口)
- [路线图](#路线图)
- [参与贡献](#参与贡献)
- [许可](#许可)
- [联系与反馈](#联系与反馈)
- [参考资料](#参考资料)

</details>

## 关于项目

**FZZC-PaperFormat** 目前适配福州大学至诚学院 2027 届论文及配套材料。导入 Word 文档后，检查并修复格式，查看原稿与修改稿，下载修改后或含批注的文件。基础检查在本机完成，无需配置 API。

- **格式检查与修复**：页面、标题、段落、摘要、关键词、目录标题、页眉页码，以及常见表格、注释和引用格式。
- **材料识别**：论文、开题报告、任务书、中期检查、文献综述、声明、封面和评审表等 17 类材料。
- **修改对照**：原稿与修改稿并排显示，按问题定位，保留原稿与历次检测记录。
- **问题定位**：按段落查看格式问题、修改内容和规范依据。
- **Agent 接入**：同一可执行文件提供 CLI，输出 JSON；Python 项目可调用独立编译组件。

[适配范围](https://zhuchenzhong.github.io/FZZC-PaperFormat/coverage/)

### 技术栈

| 部分 | 技术 |
| --- | --- |
| 界面与预览 | React、TypeScript、Vite、docx-preview |
| API 与本地记录 | FastAPI、SQLite |
| 文档处理 | Python、OOXML |
| 桌面启动器 | Windows：C# / WebView2；macOS：Swift / WebKit |
| 文档 | Zensical |

## 开始使用

### 环境要求

桌面分发包自带 Python 和运行依赖。Windows 使用系统中的 WebView2 Runtime；macOS 应用放在有写权限的固定目录中。

DOCX 可直接处理。旧式 DOC 在 Windows 上由 Word 或 LibreOffice 转换，macOS 使用 LibreOffice。真实分页与自动目录更新目前使用 Windows 上的 Word。

### 安装

在 [Releases](https://github.com/ZhuchenZhong/FZZC-PaperFormat/releases) 选择对应系统的分发包，解压后打开程序。

| 系统 | 分发包 | 启动入口 |
| --- | --- | --- |
| Windows 10 / 11，x64 | `FZZC-PaperFormat-windows-x64.zip` | 解压后打开 `FZZC-PaperFormat.exe` |
| macOS 13+，Apple 芯片 | `FZZC-PaperFormat-macos-arm64.zip` | 打开 `FZZC-PaperFormat.app` |
| macOS 13+，Intel 芯片 | `FZZC-PaperFormat-macos-x64.zip` | 打开 `FZZC-PaperFormat.app` |

源码运行与开发见 [开发与构建](https://zhuchenzhong.github.io/FZZC-PaperFormat/development/)。

## 使用

### 桌面应用

1. 导入 DOC / DOCX 文档，识别材料类型并开始检查。
2. 在原稿与修改稿之间查看变化，点击问题查看定位和规范依据。
3. 下载修改稿继续编辑，或下载含批注稿逐项处理。
4. 在检测记录中查看同一材料的历史版本。

文档、API 设置和记录保存在程序旁的 **`.zcformat`**；macOS 位于 `.app` 旁。更新时保留这个目录，迁移时连同程序一起复制。文献查证与模型复核可在设置中启用，见 [数据与设置](https://zhuchenzhong.github.io/FZZC-PaperFormat/storage/)。

### 命令行与 AI agent

同一程序无参数打开界面，带命令时直接处理文件：

```powershell
& .\FZZC-PaperFormat.exe capabilities
& .\FZZC-PaperFormat.exe schema
& .\FZZC-PaperFormat.exe inspect ".\论文.docx"
& .\FZZC-PaperFormat.exe check ".\论文.docx" --material thesis --report ".\检查.json"
& .\FZZC-PaperFormat.exe fix ".\论文.docx" --material thesis --output ".\论文-修改.docx"
```

命令输出 UTF-8 JSON，可用于脚本和 Agent 自动化。

[CLI 文档](https://zhuchenzhong.github.io/FZZC-PaperFormat/cli/) · [JSON 接口](https://zhuchenzhong.github.io/FZZC-PaperFormat/interface/) · [Agent 自动化](https://zhuchenzhong.github.io/FZZC-PaperFormat/automation/)

### Python 接口

Windows 提供单文件 `.pyd`，macOS 提供 `.so`，并附便于安装的 wheel。组件对应 CPython 3.11、目标系统及架构。

安装匹配的 wheel 后：

```python
from fzzc_paperformat_engine.api import capabilities, process_file

print(capabilities())
report = process_file(
    "论文.docx",
    operation="fix",
    material_type="thesis",
    output="论文-修改.docx",
)
```

[Python 接口文档](https://zhuchenzhong.github.io/FZZC-PaperFormat/sdk/)

## 路线图

- 完善图表与公式排版。
- 改进跨平台分页和目录更新。

[更新记录](CHANGELOG)

## 参与贡献

欢迎改进界面、文档预览、记录管理和自动化接入。开始前阅读 [开发与构建](https://zhuchenzhong.github.io/FZZC-PaperFormat/development/)；Agent 可从 [AGENTS.md](AGENTS.md) 进入。

提交问题时附系统、软件版本、复现步骤及最小文档样例。涉及论文的样例请先去除姓名、学号和签名。提交代码时说明改动与验证结果，涉及界面时附对应效果。

## 许可

[源码许可](LICENSE) · [组件许可](ENGINE-LICENSE) · [第三方声明](THIRD-PARTY-NOTICES.md)

## 联系与反馈

维护者：[k1d](https://github.com/ZhuchenZhong)。问题与建议通过 [Issues](https://github.com/ZhuchenZhong/FZZC-PaperFormat/issues) 提交。

## 参考资料

福州大学至诚学院教务处：[2027 届毕业设计（论文）工作通知与附件](https://jwc.fdzcxy.edu.cn/news/news_view.asp?news_id=179636894298494&class_id=1)。

<p align="right"><a href="#readme-top">返回顶部</a></p>
