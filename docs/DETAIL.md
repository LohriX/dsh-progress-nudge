# 阶段检查点（dsh-progress-nudge）实现细节

## 定位

本插件只做一件事：在系统提示词中加入一段可编辑的**阶段交付检查点**规则，和官方 `@deepseek-ai/dsh-progress-updates` 分工：

- 官方 `behavior:progress-updates`（顺序 `100`）：动手前和自然检查点的 1–2 句过程播报。
- 本插件 `lohrix:checkpoint-protocol`（顺序 `110`）：阶段交付检查点，要求说明**已完成什么 / 验证了什么 / 下一步做什么**，并覆盖阻塞、风险操作、交接和连续两步沉默等触发点。

0.2.x 曾使用同名的 `behavior:progress-updates` 段。DSH 0.4 在 `standard`、`ptc`、`cordis` 预设中挂载官方同名段，而系统提示词由最近作用域覆盖同名段，导致旧版在常用预设下不生效。0.3.0 改用独立段名，注册后两者同时存在，互不覆盖。

## 注入内容

段落的最终文本由两部分组成：

1. `prompt`：设置页可编辑的核心检查点规则（默认见 `DEFAULT_PROMPT`，上限 8000 字符）。
2. 联动规则：按 `integrations.memo`、`integrations.frugal`、`integrations.cost` 三个开关和对应工具是否可用筛选后，追加在 `本地插件联动：` 标题下：
   - `memo` → 检查 `memo` 工具；规则要求把需要记录的决定/约束/未完成项用 memo 工具记到本会话便签（默认 scope=session，不写入便签墙，只有用户明确要求才传 scope=wall），普通进度不写便签。
   - `frugal` → 检查 `project_context` 工具；规则要求折叠输出只引摘要与落盘路径、项目结构/依赖结论先看 Project Context Cache 并在改动后重新校验。
   - `cost` → 检查 `token_ledger` 工具；规则要求长任务跨阶段或用户关心花费时，可在阶段检查点查询一次至今用量并概述，不要每次调用。

工具可用性通过 `ctx.get('tools')`（回退 `ctx.tools`）的 `get(name)` / `getAll()` 做最佳努力判断：确认缺失才省略规则，无法判断时保留规则，避免错误隐藏。核心提示词本身不随轮次变化，联动文本只随配置和工具注册变化，不写时间戳等易变内容，保持前缀缓存稳定。

旧默认提示词（`LEGACY_DEFAULT_PROMPT`）在 `resolveConfig` 中自动迁移为新默认文本；用户自定义过的提示词不替换。升级后不会同时注入旧、新两段官方式文本。

## 设置页与 HTTP 接口

`GET /progress-nudge/api` 返回：

- `settings: { enabled, prompt, integrations }`
- `defaults: { enabled: true, prompt, integrations }`
- `maxPromptChars: 8000`
- `section: { name: 'lohrix:checkpoint-protocol', order: 110 }`
- `canEdit`

`POST /progress-nudge/api` 接收 `{ settings: { enabled?, prompt?, integrations? } }`，经 `configEditor.edit` 合并写入当前 profile；`integrations` 只接受布尔值，缺省沿用当前值。启用时空提示词或超长提示词返回 400，缺少配置编辑服务返回 409。

设置页还会在客户端只读探测联动插件并显示状态：

- `GET /frugal/api` → 当前档位与累计少送入上下文字符数；
- `GET /memo/api` → 全局便签墙与会话便签各自的未删除条数，以及置顶数；
- `GET /token-ledger/api?days=1&summary=1` → 今日费用估算与轮数。

探测失败只显示“未检测到（未安装或未启用）”，不影响本插件配置读写。客户端不写入这些插件的任何数据。

## 前缀缓存与适用范围

插件安装在当前 DSH profile 中，对所有使用该 profile 的会话生效。核心提示词是稳定文本，放在系统提示词中；保存后由 DSH 的配置重载机制生效，新会话直接带上，当前会话在下一步收到系统提示词更新。官方过程播报是否启用仍由 preset 决定，本插件的规则在两种情况下都有效。

## 关闭方式

在设置页取消勾选“启用阶段检查点”并保存，或在插件管理中停用「阶段检查点」。
