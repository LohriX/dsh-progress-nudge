# dsh-progress-nudge · 阶段检查点

给 DeepSeek Harness 加一段可编辑的**阶段交付检查点**规则：官方 `@deepseek-ai/dsh-progress-updates` 负责“动手前和过程中的 1–2 句进度播报”，本插件负责在**可验证的小目标完成、遇到阻塞/风险、长任务收尾**时给出“已完成 / 已验证 / 下一步”的检查点，并可按开关联动你的本地插件 `dsh-frugal`、`dsh-memo`、`dsh-token-ledger`。

## 它做什么

插件在系统提示词顺序 `110` 处注册独立段落 `lohrix:checkpoint-protocol`（**不再使用**官方的 `behavior:progress-updates` 段名）。因此在 `standard` / `ptc` / `cordis` 预设下不会被官方同名段覆盖，也不会和官方文本重复：官方讲过程播报，本段讲阶段交付点。

默认注入的核心提示词（可在设置页修改）：

```text
## 阶段交付检查点（dsh-progress-nudge）
官方进度更新（behavior:progress-updates）已要求你在动手前和自然检查点用 1–2 句说明进展；若当前没有这条规则，也请这样做。本段只补充**阶段交付点**，不重复过程播报。
在这些时点先给用户一个检查点，再继续调用工具：
1. 一个可验证的小目标刚完成（改了文件、跑完测试、查清资料）；
2. 遇到失败、阻塞、需要用户拍板，或准备执行有风险/不可逆的操作；
3. 长任务收尾或准备交接；如果已连续两次工具调用没有向用户汇报，也立即补一个。
检查点格式（1–3 句，按需删减）：已完成什么 / 验证了什么（命令或路径:行号）/ 下一步做什么；有阻塞就问清需要用户确认什么。
只讲结论、动作与下一步，不展开内部思考，不写客套话；引用证据时给路径或命令输出，不要只说结论句。
```

0.2.x 的旧默认提示词会被自动迁移到新默认文本（只匹配旧默认全文；你自己改过的提示词保持不变），避免旧文本和新段一起出现、重复要求模型汇报。

## 工具参数损坏自动重试

模型偶尔会在长工具调用里把 `arguments` 的 JSON 截断或写坏，却仍以 `stop` 结束本次请求；DSH 严格解析失败后会报 `invalid arguments: "arguments" must be an object`，浪费一步。插件额外监听两个 DSH 事件，和 `dsh-frugal` 的钩子互不干扰：

- `agent/assistant-stream`：收集每次尝试里 `tool-call` 块结束时的参数。
- `agent/request-finish`：若结束原因是 `stop` 且任一参数不是合法 JSON 对象，返回 `{ kind: 'retry' }`，循环在写入日志、执行工具之前丢弃这次尝试并重发同一请求。

每个 `turn:step` 最多重试 `maxRetriesPerStep` 次（默认 2，硬上限 5）；预算用完或参数合法时交回 DSH 原有的报错自纠流程。重试不重跑 `agent/pre-step`，也不会产生 `tool/result` 报错记录。该功能独立于阶段检查点开关，可在设置页或配置里单独关闭。

## 与本地插件联动
设置页的“与本地插件联动”有三项开关，勾选后会在核心提示词末尾追加对应规则；**只有对应工具真的注册在当前作用域时才注入**，没安装或停用时不追加、不报错：

| 开关 | 关联插件 / 工具 | 注入的联动规则 |
|---|---|---|
| `memo`（默认开） | `dsh-memo` / `memo` | 要记录的决定、约束或未完成项，用 memo 工具记到本会话便签（默认 scope=session，不写便签墙）并在检查点里说明；普通进度不写便签。 |
| `frugal`（默认开） | `dsh-frugal` / `project_context` | 折叠过的输出只引用摘要与落盘路径，确需细节按行读取；项目结构/依赖结论先看 Project Context Cache，改动后重新校验。 |
| `cost`（默认关） | `dsh-token-ledger` / `token_ledger` | 长任务跨多个阶段或用户关心花费时，可在阶段检查点查询一次至今用量并概述，不要每次进度都调用。 |

设置页还会只读探测这三个插件的现有接口并显示状态（`/frugal/api`、`/memo/api`、`/token-ledger/api?days=1&summary=1`），未启用时显示“未检测到”，不影响本插件保存。探测只读，不写它们的数据。

## 设置页

安装后在 **设置 → 阶段检查点** 里可以：

- **启用阶段检查点**：关闭后不再注入这段系统提示词。
- **提示词内容**：编辑核心检查点规则，最多 8000 字符。
- **与本地插件联动**：勾选 `memo` / `frugal` / `cost` 三项，并查看联动插件的实时状态摘要。
- **工具参数损坏自动重试**：单独开关并设置每步最多重试次数（0–5），默认开启、每步 2 次。
- **保存**：经 DSH 的 `configEditor` 写入当前 profile 的插件配置，不手改 `cordis.patch.yml`；新会话直接生效。
- **恢复默认提示词**：只把文本框恢复为默认核心提示词，不改启用状态；点击保存后生效。
- **放弃修改 / 刷新**：丢弃未保存编辑或重新读取当前配置。

## 与 DSH 官方进度更新的关系

DSH 0.4 在 `standard`、`PTC`、`cordis` 预设中挂了 `@deepseek-ai/dsh-progress-updates`，注册同名段 `behavior:progress-updates`、顺序 `100`，内容是：

> Send the user a 1–2 sentence update before starting and at natural checkpoints so they can follow along. Say what you just found or finished, and what you're doing next.

官方规则是“同名段由最近作用域覆盖”，所以 0.2.x 用同名段会被预设覆盖、实际不生效。0.3.0 起：

- 改用独立段名 `lohrix:checkpoint-protocol`、顺序 `110`，与官方段并存；
- 文本不再重复“每次调用工具前汇报”，而是补充官方没有定义的**阶段交付检查点**；
- 不引用轮次时间戳等易变内容，避免破坏前缀缓存。

## 安装

Desktop：在插件管理里添加本目录，或执行：

```sh
dsh plugin --profile <profile> add /path/to/dsh-progress-nudge
```

也可以从 GitHub 安装（发布新版本后）：

```sh
dsh plugin --profile <profile> add github:LohriX/dsh-progress-nudge
```

安装后确认插件行 `progress-nudge` 处于启用状态，刷新页面后进入 **设置 → 阶段检查点**。

## 配置项

插件配置保存在 profile 的 `cordis.patch.yml` 中，通常不需要手动编辑：

```yaml
- id: progress-nudge
  name: dsh-progress-nudge
  config:
    enabled: true
    prompt: |
      ## 阶段交付检查点（dsh-progress-nudge）
      ...
    integrations:
      memo: true
      frugal: true
      cost: false
    toolArgRetry:
      enabled: true
      maxRetriesPerStep: 2
```

`enabled` 为 `false` 时不注册系统提示词段；启用状态下 `prompt` 为空会回退默认提示词，重新启用时使用新默认文本。`integrations` 省略时使用 `{ memo: true, frugal: true, cost: false }`。`toolArgRetry` 省略时使用 `{ enabled: true, maxRetriesPerStep: 2 }`。

## 关闭

在设置页取消勾选“启用阶段检查点”并保存，或在插件管理中停用「阶段检查点」。

## 许可

MIT
