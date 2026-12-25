# dsh-progress-nudge · 进度汇报提示

给 DeepSeek Harness 加一段可编辑的进度汇报规则，缓解 DeepSeek 在多步工具任务中长时间不向用户汇报、闷头“雷霆大思考”的问题。

## 它做什么

插件在系统提示词顺序 `100` 处注册 `behavior:progress-updates` 段，紧跟人设前缀之后、工具说明之前。文本固定，不随轮次变化，不会破坏前缀缓存。

默认注入的提示词：

```text
## 进度汇报（必须执行）
开始动手前，以及之后每次调用工具前，先用 1–2 句话向用户汇报：刚刚发现了什么或完成了什么，接下来准备做什么。用用户当前使用的语言。
例如：“已确认问题出在配置加载顺序，接下来我会修改插件入口并跑一遍验证。”
如果已经连续两步没有对用户说话，下一步调用工具前必须先补一句进度，再继续。
汇报只讲结论、动作和下一步，不展开内部思考，不写客套话。
```

## 设置页

安装后在 **设置 → 进度汇报** 里可以直接看到并调整：

- **启用进度汇报提示**：关闭后不再注入这段系统提示词。
- **提示词内容**：多行文本框，可直接修改措辞、示例和汇报时机，最多 8000 字符。
- **保存**：写入当前 profile 的插件配置，新会话直接生效；当前会话会在下一步收到系统提示词更新。
- **恢复默认提示词**：只把文本框恢复为默认提示词，不会改变启用状态；点击保存后生效。
- **放弃修改**：丢弃尚未保存的编辑。

设置页通过 `/progress-nudge/api` 读写配置，复用 DSH 的 `configEditor`，不会手改 profile 的 `cordis.patch.yml`。

## 与 DSH 4.0 的关系

DSH 4.0 新增了 `@deepseek-ai/dsh-progress-updates`，在 standard、PTC 和 cordis 预设中紧跟 persona 挂载，注入的是一句英文提示：

> Send the user a 1–2 sentence update before starting and at natural checkpoints so they can follow along. Say what you just found or finished, and what you're doing next.

本插件沿用它的位置（顺序 `100`）和“刚发现/完成什么 + 接下来做什么”的结构，但把时机加强为“每次调用工具前”，并补上中文示例和连续两步沉默后的自检，更针对默认 flash 上不爱开口的情况。

## 安装

Desktop：在插件管理里添加本目录，或执行：

```sh
dsh plugin --profile <profile> add /path/to/dsh-progress-nudge
```

也可以从 GitHub 安装：

```sh
dsh plugin --profile <profile> add github:LohriX/dsh-progress-nudge
```

安装后确认插件行 `progress-nudge` 处于启用状态，刷新页面后进入 **设置 → 进度汇报**。新会话会直接带上系统提示词段 `behavior:progress-updates`。

## 配置项

插件配置保存在 profile 的 `cordis.patch.yml` 中，通常不需要手动编辑：

```yaml
- id: progress-nudge
  name: dsh-progress-nudge
  config:
    enabled: true
    prompt: |
      ## 进度汇报（必须执行）
      ...
```

`enabled` 为 `false` 时不注册系统提示词段；启用状态下 `prompt` 为空会被拒绝，停用状态下可以留空，重新启用时回退到默认提示词。

## 关闭

在设置页取消勾选“启用进度汇报提示”并保存，或在插件管理中停用「进度汇报提示」。

## 许可

MIT
