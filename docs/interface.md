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

封面与正文结构冲突时，`material.type` 为 `null`，`confidence` 为 `unknown`。`suggested` 给出候选类型，`warnings` 和 `evidence` 说明冲突原因。当 `material.type` 不在 `capabilities.materials` 中时，先核对候选，再通过 `--material` 指定材料类型。`paper_type` 按论文的任务类别填写。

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
| `blocks` | object[] | 段落定位列表，每项包含 `id`、`text`、`location`、`kind`、`role` 和 `word_count`。参见[层级与引文定位](#block-evidence) |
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
| `anchor` | string / null，可选 | 修改稿的段落 ID。页面或全局修改可能没有此字段 |
| `before` / `after` | string | 修改前后值 |
| `source` | string | 该修改的规则依据 |

`fixes` 记录已执行修改；`can_fix` 表示修复能力，不代表修改已经发生。

## 段落角色与字数

`kind` 标识章节或独立标题，普通段落为空字符串。`role` 细分段落用途，标题沿用 `kind`，其余取值如下。

| `role` | 含义 |
| --- | --- |
| `text` | 普通文字 |
| `abstract_title` | 摘要前的论文题名 |
| `keywords` | 摘要关键词 |
| `caption` | 图题或表题 |
| `code` | 代码 |

`word_count` 为该段计入所在部分的字数。标题、摘要题名、关键词和代码记为 0。一般按中文字符和英文单词统计，外语类论文的正文与结论按英文单词统计。论文篇幅见 `length.body`，范围为正文各章与结论。

<a id="block-evidence"></a>

### 段落层级与引文定位

`result.blocks[]` 按文档顺序返回段落。段落 ID 只在本次报告内有效。

| 字段 | 类型 | 含义 |
| --- | --- | --- |
| `area` | string | 所在区域，如 `front`、`abstract_zh`、`abstract_en`、`toc`、`chapter`、`conclusion`、`references`、`thanks`、`appendix` |
| `level` | integer | 标题层级，从 1 开始。普通段落为 0 |
| `parent_id` | string，可选 | 最近的上级标题 ID。正文段落指向所属标题 |
| `heading_path` | integer[]，可选 | 原文编号路径，如 `3.2.1` 对应 `[3, 2, 1]` |
| `outline_evidence` | string[]，可选 | 标题和普通段落的判定依据 |
| `outline_review` | string，可选 | 标题层级或归属需要核对的原因 |
| `toc_link` | object，可选 | 目录条目的跳转目标与正文标题的对应关系 |
| `reference_number` | integer，可选 | 文末条目的编号 |
| `reference_parent_id` | string，可选 | 跨段文献的续行指向首段 ID。统计条目时只计首段 |
| `reference_placeholder` | boolean，可选 | 文末条目只有编号或占位文字时为 `true`，不计入文献篇数 |
| `marks` | object[]，可选 | 段落内识别出的数字方括号标记，按原文顺序排列 |

`outline_evidence` 中，`outline`、`toc` 和 `number` 分别表示 Word 大纲、目录和编号。`chapter` 表示显式章名，`layout` 表示排版特征，`style` 表示同篇文档的标题样式，`sequence` 表示上下级或相邻编号关系。`pattern` 表示重复出现的标题与正文组合，`parallel` 表示并列的参数行。

### 目录链接 `toc_link`

`status` 是当前条目的核对结果。`target_id` 是书签实际指向的段落，`expected_id` 是按目录文字、顺序和层级匹配的正文标题。两个 ID 均为字符串，能唯一定位时返回。ID 只在当前报告内有效。

| `status` | 含义 |
| --- | --- |
| `matched` | 书签指向对应的正文标题 |
| `missing` | 目标书签不存在 |
| `mismatch` | 链接指向另一段，或跳到标题前的分页符上方 |
| `conflict` | 同一条目的链接与页码域指向不同段落 |
| `unresolved` | 书签范围或正文标题无法唯一定位 |

例如 `{"status":"mismatch","target_id":"p52","expected_id":"p67"}` 表示条目应跳转到 `p67`，实际指向 `p52`。两段位于同一页时，链接仍会报错。

`before_page_break` 是可选布尔值。值为 `true` 时，书签起点在段首分页符之前。即使 `target_id` 与 `expected_id` 相同，从目录跳转时也可能停在上一页。

### 方括号标记 `marks[]`

| 字段 | 类型 | 含义 |
| --- | --- | --- |
| `start` / `end` | integer | 在当前 `block.text` 中的 Unicode 码点位置，从 0 开始，含起点、不含终点 |
| `kind` | string | `citation` 引文、`index` 下标、`interval` 区间、`code` 行内代码、`invalid` 无效编号、`uncertain` 待确认 |
| `basis` | string | 主要判断依据，见下表 |
| `source_id` | string，可选 | 支持本次判断的段落 ID，如变量定义或文末条目 |
| `fields` | object[]，可选 | 按文档顺序记录交叉引用中各个数字的范围、目标和核对结果 |
| `numbers` | integer[] | 仅引文返回。按出现顺序展开编号和区间，如 `[1,3-5]` 对应 `[1, 3, 4, 5]` |
| `vertical` | string | 仅引文返回。目标位置为 `baseline`（与正文排齐）或 `superscript`（上标） |

| `basis` | 依据 |
| --- | --- |
| `numeric` / `direct` | 数字引文或文中直接提及的编号 |
| `author` / `bookmark` / `field` | 作者、文末书签或 Word 域 |
| `attribution` | 作者与同章变量重名，句中有明确的引述动作。计入引文，上下标不符时交由人工核对 |
| `missing_bookmark` | 交叉引用的目标书签不存在。保留显示值，检查项定位到出错的域 |
| `unnumbered_target` | 交叉引用读取 Word 段落编号，文末条目只有手写序号 |
| `result_mismatch` | 当前显示的编号与 `REF` 域读取的书签文字或相对位置不符 |
| `symbol` / `operand` / `subscript` / `repeated` | 同章变量、相邻标识符、嵌套或连续下标、标识符重复出现 |
| `interval` / `literal` | 数值区间或代码片段 |
| `grammar` / `mismatch` | 编号写法无效或与交叉引用目标不符 |
| `conflict` | 同一个名称同时指向变量和文献作者 |

[完整检查报告](examples/check.json)的 `p18` 中，`Values[1]` 的标记为 `index`，句末的 `[1]` 为 `citation`。前者保留原样。后者的目标位置为上标，实际修改见 `fixes`。

使用 Python 的 `text[start:end]` 或 JavaScript 的 `Array.from(text).slice(start, end).join("")` 截取标记。自动编号已包含在 `text` 中。修改后按 `fix` 返回的段落和偏移重新定位。

交叉引用按每个域覆盖的数字核对。`[1-3]` 的两个端点应分别指向第 1 和第 3 条文献。若右端指向第 2 条，标记为 `invalid` / `mismatch`。

`REF` 域的 `\r`、`\n` 和 `\w` 开关读取段落编号。若目标只有手写序号，Word 刷新域时可能显示 `0`。普通 `REF` 读取书签内的文字，`\h` 增加超链接。书签圈住整条文献时，刷新可能将当前的数字替换成整条文献。`\p` 读取目标相对位置。

书签丢失、编号或显示值不符时，`references.bookmark` 返回 `issue`，原有域和显示值保留。目标归属或域结果无法确定时返回 `pending`。

未对应到数字引文的独立 `REF` 域也会检查目标书签。书签丢失时，`fields.missing_bookmark` 返回 `issue`，`can_fix` 为 `false`。例如 `fields.missing_bookmark:p120:4` 表示第 120 段的第 4 个独立 `REF` 域。即使该域当前显示为空，Word 打印时仍可能显示引用错误。整段没有可见内容时，`locations[].text` 为空字符串，`blocks` 中没有对应的文字段落。

`fields[]` 的 `start` 和 `end` 以 `block.text` 为基准。`basis` 取 `bookmark`、`mismatch`、`missing_bookmark`、`unnumbered_target`、`result_mismatch` 或 `field`。能定位文末条目时返回 `source_id`。

若显示编号与目标不符，且刷新域还会出错，`basis` 为 `mismatch`，`refresh_issue` 补充 `unnumbered_target` 或 `result_mismatch`。例如显示为 `[5]` 的域指向手写的 `[4]`，却要求 Word 读取段落自动编号，刷新后会得到 0。

下面的 `见[11-13]` 中，第一个域断链，第二个域指向了编号不符的条目。

```json
{
  "start": 1, "end": 8, "kind": "invalid", "basis": "mismatch", "source_id": "p35",
  "fields": [
    {"start": 2, "end": 4, "basis": "missing_bookmark"},
    {"start": 5, "end": 7, "basis": "mismatch", "source_id": "p35"}
  ]
}
```

## 排版结果 `result.layout`

仅论文启用 `--render` 时出现。

| 字段 | 类型 | 含义 |
| --- | --- | --- |
| `available` | boolean | 本次是否完成排版 |
| `reason` | string | `available=false` 时的原因 |
| `engine` | string | 成功时使用的排版程序 |
| `cached_pictures` | integer，可选 | 排版时使用文档内图片副本的外链图片数。原有图片与链接保留在修改稿中 |
| `table_widths` | object，可选 | 经 Word 试排核实的内表列宽，按内表中的段落 ID 索引。`before_twips` 和 `after_twips` 为原宽度和目标宽度，单位为 1/20 磅。`applied` 表示该次操作是否已写入 |
| `unverified_tables` | string[]，可选 | 未取得完整打印结果的内表段落 ID。对应检查项为 `pending`、`unavailable`，保留原宽度 |
| `pages` | integer | 实际总页数 |
| `empty_pages` | integer[] | 未定位到正文内容的物理页码。按 `layout.empty_pages` 提示复核 |
| `paragraphs` | object | 段落 ID → 页码和位置。`physical` 为首个可见内容所在的物理页，`adjusted` 为分节页码的数值 |
| `paragraph_map` | object，可选 | 自动目录增删条目后，记录发生变化的原稿段落 ID 和对应的修改稿 ID。`null` 表示原条目已删除 |
| `paragraphs.<id>.last_physical` | integer，可选 | 段落跨页时，末尾内容所在的物理页 |
| `paragraphs.<id>.page_label` | string 或 null，可选 | 按分节设置及当前页脚 PAGE 域推算的显示编号，如 `"IV"` 或 `"4"`。复杂域或锁定域无法确认时为 `null` |
| `paragraphs.<id>.center_offset_cm` | number，可选 | Word 实测公式中心相对版心中心的水平偏移量，单位为厘米。负值偏左，正值偏右 |
| `paragraphs.<id>.image_clip_cm` | object，可选 | Word 打印时图片被纸边裁去的宽度。`left` 和 `right` 分别为左右两侧的厘米数 |
| `paragraphs.<id>.right_gap_cm` | number，可选 | Word 实测公式编号距版心右边界的厘米数，负值表示超出右边界 |
| `tables` | object[] | 按文档顺序记录表格的 `first`、`last` 物理页码 |
| `toc_count` | integer | 识别的自动目录数量 |
| `toc_last_page` | integer，可选 | 最后一个自动目录结束的物理页 |
| `toc_updated` | boolean | 自动目录内容是否发生变化 |
| `toc_stale` | boolean，可选 | `check` 确认自动目录与正文或实际页码不符时为 `true` |
| `toc_page_updates` | integer，可选 | 新增或修改的页码数，包括清除页码域前的多余数字。仅调整标题或跳转目标时为 `0` |
| `toc_outline_updates` | object，可选 | 补全大纲级别的段落及级别，如 `{"p165": 3}`。对应的修改记录为 `toc.outline:p165` |
| `toc_preserved` | boolean，可选 | 保留已有自动目录时为 `true` |
| `toc_preserved_reason` | string，可选 | 无法安全更新自动目录的原因。页码取自保留稿 |
| `published` | boolean，可选 | 目录更新是否已通过内容检查并写回本次工作副本 |

`check --render` 报告原稿目录和原稿页码。`fix --render` 重新测量修改稿，目录有变化且通过核对后才返回 `published=true`。目录原本正确时，`toc_preserved=true` 且没有 `toc_preserved_reason`。目录增删条目后，按修改稿的段落 ID 读取页码。

例如 `"paragraph_map": {"p12": null, "p13": "p12", "p14": "p13"}` 表示原稿第 12 段被删除，第 13、14 段各前移一段。给定原稿段落 `pid`，用 `layout.get("paragraph_map", {}).get(pid, pid)` 取得修改稿中的位置。新增条目只在修改稿中查找。

| 检查项 | 判定依据 |
| --- | --- |
| `layout.cover` | 封面起始段与末尾字段或日期所在的物理页 |
| `layout.abstract_zh` | 中文题名、摘要至关键词是否在同一页 |
| `layout.abstract_en` | 英文摘要的起止页。跨页时返回 `pending`，由人工核对 |
| `layout.abstract_padding` | 英文摘要另起一节，放大题名行距时收紧题名前多余的空段 |
| `objects.width` | 嵌入型图片宽于本节版心。`actual` 列出两者宽度，按 `pending` 和 `manual` 处理 |
| `tables.nested_width` | 固定列宽的内表宽于所在单元格。Word 确认误用整张外表宽度时返回 `issue` 和 `can_fix=true`，其余为 `pending` 和 `manual` |
| `heading.evidence` | 封面、大纲、编号深度与目录层级的冲突位置 |
| `heading.sequence` | 同级编号重复、跳号或缺少上级标题 |
| `toc.headings` | 逐项比对目录和正文中的层级、编号、文字与顺序 |
| `toc.links` | 核对目录跳转目标和页码域。书签缺失、目标不符或冲突时为 `issue`，归属未明时为 `pending` |
| `toc.page_fields` | 手填数字与 `PAGEREF` 域相连。手填 `2` 后接显示 `3` 的域，刷新到第 10 页时会显示 `210` |
| `toc.stale` | `check --render` 确认自动目录存在过期条目、链接或页码 |
| `toc.refresh` | 自动目录受保护或更新结果未通过核对，保留原目录并提示人工核对 |
| `toc.page_numbers` | 以 `page_label` 为准，未提供该字段时用 `adjusted`。值为 `null` 的条目计入未核验项 |
| `equations.align` | 公式主体偏离版心中心的距离 |
| `equations.number_position` | 公式编号与版心右边界的距离 |
| `equations.leader` | 编号制表位是否带引导线 |

公式中心与编号右端各允许 0.2 厘米偏差。Word 按打印版面测量独立公式，按公式与编号的范围分别测量带制表位的公式。无法定位时省略相应距离。未启用 Word 时，按公式对齐方式、段落缩进、制表位和版心宽度判断。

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
