# JSON 接口

CLI 与 Python 接口共用返回结构，当前 `schema_version=1`。

[CLI 文档](cli.md) · [Agent 自动化](automation.md)

## 获取 Schema

```powershell
& .\FZZC-PaperFormat.exe schema
```

`schema` 输出 JSON Schema 2020-12，可交给校验器，也可[下载 Schema 文件](../src/api/src/fzzc_paperformat_api/schemas/response-v1.json)。

除帮助信息外，CLI 的 stdout 是一个 UTF-8 JSON 对象，以换行结束；诊断信息使用 stderr。`--report` 将正常响应以缩进格式写入新文件，与 stdout 解析后的对象相同；错误响应只输出到 stdout。`schema` 返回 Schema 本身，其余响应适用下面的结构。

## 完整响应示例

| 命令 | 完整 JSON | 示例退出码 |
| --- | --- | --- |
| `capabilities` | [能力声明](examples/capabilities.json) | `0` |
| `inspect` | [材料与身份识别](examples/inspect.json) | `0` |
| `check` | [检查报告](examples/check.json) | `1`，发现格式问题 |
| `fix` | [修复后报告](examples/fix.json) | `1`，已生成修改稿，仍有需处理项 |
| 输入或参数错误 | [错误响应](examples/invalid-input.json) | `2` |

## 能力声明 `capabilities`

| 字段 | 类型 | 含义 |
| --- | --- | --- |
| `schema_version` | integer | 返回结构版本，目前为 `1` |
| `product` | string | `FZZC-PaperFormat` |
| `institution` | string | 当前适配院校 |
| `rule_version` | string | 当前规则版本 |
| `source_url` | string | 适配依据的来源页 |
| `formats` | string[] | 支持的输入扩展名，如 `docx`、`doc` |
| `materials` | object | 材料 ID → 显示名称 |
| `paper_types` | object | 论文类别 ID → 显示名称 |
| `commands` | string[] | 当前 CLI 命令 |
| `categories` | object | 检查类别 ID → 显示名称 |
| `layout` | object | 平台 → 排版适配说明 |

`layout` 描述平台能力；本次能否调用排版程序，由检查结果中的 `result.layout.available` 表示。材料和论文类别请使用返回的 ID 传参。

## 文件响应的公共字段

`inspect`、`check`、`fix` 均包含：

| 字段 | 类型 | 含义 |
| --- | --- | --- |
| `schema_version` | integer | 接口版本 |
| `command` | string | 本次命令 |
| `rule_version` | string | 本次使用的规则版本 |
| `source` | string | 输入文件绝对路径 |
| `source_sha256` | string | 输入文件 SHA-256，64 位小写十六进制 |

### 材料识别 `inspect`

在公共字段外返回：

| 字段 | 类型 | 含义 |
| --- | --- | --- |
| `identity.values` | object | `name`、`student_no`、`title`、`major` 四个字符串；未提取到的值为空字符串 |
| `identity.candidates` | object | 同名四个字段的候选数组；每项包含 `value` 和段落 `anchor` |
| `identity.warnings` | string[] | 缺失、候选冲突等识别情况 |
| `material.type` | string / null | 已确定的材料类型；无法确定时为 `null`，管理类资料可能为 `unsupported` |
| `material.suggested` | string / null | 建议的材料类型；冲突时可与 `type` 不同 |
| `material.warnings` | string[] | 材料识别冲突 |
| `material.confidence` | string，可选 | `high`、`medium`、`unknown`；表示证据等级 |
| `material.evidence` | object[]，可选 | 每项含 `source`、`type`、`detail`；`source` 为 `cover`、`structure`、`ooxml` |
| `paper_type` | string | 建议的论文类别，`unclassified` 表示尚未确定 |
| `parser_version` | string | 解析器版本 |

当 `material.type` 不在 `capabilities.materials` 中时，先核对候选，再通过 `--material` 指定材料类型。`paper_type` 按论文的任务类别填写。

### 检查 `check` 与修复 `fix`

两者都在 `result` 中返回检查报告。`check` 保留输入文件；`fix` 另含 `output` 和 `output_sha256`，分别为生成文件的绝对路径和 SHA-256。

| `result` 字段 | 类型 | 含义 |
| --- | --- | --- |
| `rule_version` | string | 报告使用的规则版本 |
| `material_type` / `paper_type` | string | 实际检查类型 |
| `findings` | object[] | 全部检查项，含通过项 |
| `counts` | object | `pass`、`issue`、`pending` 三类数量，均为非负整数 |
| `category_counts` | object | 未通过项按 `automatic`、`manual`、`unavailable` 分类计数；省略的键等于 `0` |
| `fixes` | object[] | 本次已执行修改；`check` 为空数组 |
| `original_counts` | object | 处理前的结构检查统计，不包含后来运行的实际排版结果 |
| `blocks` | object[] | 段落定位列表，每项包含 `id`、`text`、`location`、`kind` |
| `parser_version` | string | 解析器版本 |
| `coverage` | string | 当前材料的检查范围 |
| `layout` | object，可选 | 请求排版后的运行结果，详见下文 |
| `correction_skipped` | boolean | 文档包含未接受的修订，自动格式修复跳过 |

`fix` 的 `counts` 和 `findings` 表示修改后的检查结果，`fixes` 记录本次修改。`correction_skipped=true` 时，先在 Word 中处理修订，再重新检查与修复。

## 检查项 `findings[]`

| 字段 | 类型 | 含义 |
| --- | --- | --- |
| `key` | string | 当前报告中该项的标识，可能带段落或位置后缀 |
| `rule_id` | string | 检查类型标识，等于 `key` 第一个冒号之前的部分 |
| `label` | string | 显示名称 |
| `status` | string | `pass`、`issue` 或 `pending` |
| `category` | string | `automatic`、`manual` 或 `unavailable` |
| `severity` | string | 显示严重程度；程序判断使用 `status` |
| `can_fix` | boolean | 当前检查项是否支持自动修复 |
| `actual` / `expected` | string | 当前值与期望值，供展示 |
| `advice` | string | 处理建议，供展示 |
| `source` / `source_url` | string | 规则出处及链接 |
| `locations` | object[] | 每项包含段落 `id`、位置描述 `location` 和原文 `text` |

```json
{
  "key": "typography.keyword_gap:p12",
  "rule_id": "typography.keyword_gap",
  "label": "关键词前空一行",
  "status": "issue",
  "category": "automatic",
  "severity": "error",
  "can_fix": true,
  "actual": "紧接摘要",
  "expected": "关键词前空一行",
  "advice": "已具备自动修复条件。",
  "source": "附件17 · 五、书写规范；六、排版要求",
  "source_url": "https://jwc.fdzcxy.edu.cn/news/news_view.asp?news_id=179636894298494&class_id=1",
  "locations": [{"id": "p12", "location": "摘要 · 段落 12", "text": "关键词：学习，系统，设计"}]
}
```

状态和类别是两个维度：

| 维度 | 值 | Agent 处理方式 |
| --- | --- | --- |
| 状态 | `pass` | 本项通过 |
| 状态 | `issue` | 存在已发现的问题，查看位置与修复条件 |
| 状态 | `pending` | 尚未判定，继续按类别处理 |
| 类别 | `automatic` | 程序执行的检查 |
| 类别 | `manual` | 交给人判断，如签名、内容与事实确认 |
| 类别 | `unavailable` | 根据原因补充资料、排版环境或后续检查 |

`locations=[]` 表示全局项或没有段落定位。`p12` 和 `key` 的位置后缀只对这份报告有效；跨版本比较时重新读取段落位置。`actual`、`expected` 和中文提示用于展示，程序分支使用 `status`、`category`、`rule_id`。

## 修改记录 `fixes[]`

| 字段 | 类型 | 含义 |
| --- | --- | --- |
| `key` | string | 修改类型及位置标识 |
| `label` | string | 修改名称 |
| `location` | string | 修改位置描述 |
| `anchor` | string / null，可选 | 段落定位；页面或全局修改可能没有此字段 |
| `before` / `after` | string | 修改前后值 |
| `source` | string | 该修改的规则依据 |

`fixes` 记录已执行修改；`can_fix` 表示修复能力，不代表修改已经发生。

## 排版结果 `result.layout`

仅论文启用 `--render` 时出现。

| 字段 | 类型 | 含义 |
| --- | --- | --- |
| `available` | boolean | 本次是否完成排版 |
| `reason` | string | `available=false` 时的原因 |
| `engine` | string | 成功时使用的排版程序 |
| `pages` | integer | 实际总页数 |
| `paragraphs` | object | 段落 ID → `{physical, adjusted}`；前者为物理页码，后者为分节调整后的编号数值 |
| `tables` | object[] | 按文档顺序记录表格的 `first`、`last` 物理页码 |
| `toc_count` | integer | 识别的自动目录数量 |
| `toc_updated` | boolean | 自动目录内容是否发生变化 |
| `published` | boolean，可选 | 目录更新是否已通过内容检查并写回本次工作副本 |

原稿目录过期时，`check` 返回 `toc.stale` 问题。`fix` 将通过校验的目录更新写入输出文件，`published` 表示这次写入是否完成。

## 错误与退出码

```json
{"schema_version":1,"error":{"code":"invalid_input","message":"输出文件已存在，请指定新的 DOCX 路径"}}
```

| 退出码 | JSON | 含义 |
| --- | --- | --- |
| `0` | 正常响应 | 满足所选 `--fail-on` 策略 |
| `1` | 正常报告 | 存在需修改项；`fix` 的输出文件已生成 |
| `2` | `error.code=invalid_input` | 参数、输入文件或输出路径有误 |
| `3` | `processing_failed` / `launcher_failed` | 处理失败或桌面运行组件启动失败 |
| `4` | 正常报告 | `--fail-on incomplete` 下没有 `issue`，但有 `unavailable` |

默认 `--fail-on issue`。`--fail-on never` 在处理成功时返回 `0`，报告仍保留问题；`--fail-on incomplete` 优先返回 `1`，其次为 `4`。人工项不单独触发非零退出码，需要读取报告后安排处理。

Python 组件返回相同的正常对象，错误以 Python 异常抛出，没有进程退出码或 CLI 错误包装。

## 兼容约定

| 字段 | 版本含义 |
| --- | --- |
| `schema_version` | 响应结构版本，当前为整数 `1` |
| `rule_version` | 检查规则版本 |
| `parser_version` | 文档解析器版本 |

同一结构版本可新增字段，调用方保留或忽略未知字段。检查项随规则更新而变化，按 `status`、`category` 和 `rule_id` 处理，不依赖固定总数或中文提示。
