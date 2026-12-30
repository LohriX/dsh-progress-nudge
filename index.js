/** 阶段交付检查点提示：补足官方进度提示的过程播报，并对接本地插件。 */
import { readJsonBody, sendJson, urlOf } from './lib/kit.js'
import { createToolArgRetryGuard, DEFAULT_TOOL_ARG_RETRY, normalizeToolArgRetry } from './lib/tool-arg-retry.js'

export { DEFAULT_TOOL_ARG_RETRY }

export const name = 'progress-nudge'
export const inject = ['systemPrompt', 'webServer']

/** 与官方 behavior:progress-updates 区分：独立段名，避免被预设中的同名段覆盖。 */
export const SECTION_NAME = 'lohrix:checkpoint-protocol'
export const SECTION_ORDER = 110

export const DEFAULT_PROMPT = [
  '## 阶段交付检查点（dsh-progress-nudge）',
  '官方进度更新（behavior:progress-updates）已要求你在动手前和自然检查点用 1–2 句说明进展；若当前没有这条规则，也请这样做。本段只补充**阶段交付点**，不重复过程播报。',
  '在这些时点先给用户一个检查点，再继续调用工具：',
  '1. 一个可验证的小目标刚完成（改了文件、跑完测试、查清资料）；',
  '2. 遇到失败、阻塞、需要用户拍板，或准备执行有风险/不可逆的操作；',
  '3. 长任务收尾或准备交接；如果已连续两次工具调用没有向用户汇报，也立即补一个。',
  '检查点格式（1–3 句，按需删减）：已完成什么 / 验证了什么（命令或路径:行号）/ 下一步做什么；有阻塞就问清需要用户确认什么。',
  '只讲结论、动作与下一步，不展开内部思考，不写客套话；引用证据时给路径或命令输出，不要只说结论句。',
].join('\n')

/** 0.2.x 的旧默认文本：与官方段内容接近，升级后自动迁移，避免和新段一起重复注入。 */
export const LEGACY_DEFAULT_PROMPT = [
  '## 进度汇报（必须执行）',
  '开始动手前，以及之后每次调用工具前，先用 1–2 句话向用户汇报：刚刚发现了什么或完成了什么，接下来准备做什么。用用户当前使用的语言。',
  '例如：“已确认问题出在配置加载顺序，接下来我会修改插件入口并跑一遍验证。”',
  '如果已经连续两步没有对用户说话，下一步调用工具前必须先补一句进度，再继续。',
  '汇报只讲结论、动作和下一步，不展开内部思考，不写客套话。',
].join('\n')

/** 兼容旧版本导出名。 */
export const PROGRESS_PROMPT = DEFAULT_PROMPT

export const MAX_PROMPT_CHARS = 8000

export const DEFAULT_INTEGRATIONS = Object.freeze({ memo: true, frugal: true, cost: false })

/** 联动规则按“本地工具是否真的可用”决定是否追加，避免引用不存在的工具。 */
export const INTEGRATION_TOOLS = Object.freeze({
  memo: 'memo',
  frugal: ['project_context', 'frugal_context', 'frugal_fold'],
  cost: 'token_ledger',
})

export const INTEGRATION_LINES = Object.freeze({
  memo: '- 需要记录的决定、用户约束或未完成事项：用 memo 工具记到本会话便签（add 默认 scope=session，不要写入便签墙；只有用户明确要求时才传 scope=wall），并在检查点里说明已记录；普通进度不要写便签。',
  frugal: '- 工具输出被折叠时：检查点只引用摘要与落盘路径，确需细节用 frugal_context 按 seq/行/列回读，不要复述全文；涉及项目结构或依赖的结论，先参考 project_context 的缓存并在文件改动后重新校验；需要合并旧阶段时用 frugal_fold。',
  cost: '- 长任务跨多个阶段或用户明确关心花费时：可在阶段检查点用 token_ledger 查询一次至今用量并概述；不要每次进度都调用。',
})

function normalizeIntegrations(raw) {
  const input = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  return {
    memo: typeof input.memo === 'boolean' ? input.memo : DEFAULT_INTEGRATIONS.memo,
    frugal: typeof input.frugal === 'boolean' ? input.frugal : DEFAULT_INTEGRATIONS.frugal,
    cost: typeof input.cost === 'boolean' ? input.cost : DEFAULT_INTEGRATIONS.cost,
  }
}

export function resolveConfig(raw) {
  const input = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const enabled = input.enabled !== false
  let prompt = typeof input.prompt === 'string' && input.prompt.trim() ? input.prompt : DEFAULT_PROMPT
  // 旧版默认提示词与官方段内容相近；升级后自动换用新的“阶段交付检查点”，避免复读。
  if (prompt.trim() === LEGACY_DEFAULT_PROMPT.trim()) prompt = DEFAULT_PROMPT
  return {
    enabled,
    prompt,
    integrations: normalizeIntegrations(input.integrations),
    toolArgRetry: normalizeToolArgRetry(input.toolArgRetry),
  }
}

export function plainConfig(config) {
  return {
    enabled: config.enabled,
    prompt: config.prompt,
    integrations: { ...config.integrations },
    toolArgRetry: { ...config.toolArgRetry },
  }
}

/** 拼出最终注入文本：核心提示词 + 按开关与工具可用性筛选出的联动规则。 */
export function composeSectionText(config, toolAvailable = () => true) {
  const lines = []
  for (const id of ['memo', 'frugal', 'cost']) {
    if (!config.integrations || config.integrations[id] !== true) continue
    if (!toolAvailable(id)) continue
    lines.push(INTEGRATION_LINES[id])
  }
  if (lines.length === 0) return config.prompt
  return [config.prompt, '', '本地插件联动：', ...lines].join('\n')
}

/** 判断联动所需的本地工具是否可用；无法判断时保留规则（宁可不隐藏）。 */
function makeToolChecker(ctx) {
  return (id) => {
    const tool = INTEGRATION_TOOLS[id]
    if (!tool) return true
    const names = Array.isArray(tool) ? tool : [tool]
    try {
      const tools = typeof ctx.get === 'function' ? (ctx.get('tools') || ctx.tools) : ctx.tools
      if (!tools) return true
      if (typeof tools.get === 'function' && names.some((name) => tools.get(name))) return true
      if (typeof tools.getAll === 'function') {
        const all = tools.getAll()
        if (Array.isArray(all) && all.length > 0) return all.some((item) => item && names.includes(item.name))
      }
      return true
    } catch {
      return true
    }
  }
}

export function apply(ctx, rawConfig) {
  const config = resolveConfig(rawConfig)
  const configEditor = ctx.get('configEditor')
  const entry = ctx.fiber?.entry
  const available = makeToolChecker(ctx)

  if (config.enabled) {
    ctx.effect(() => ctx.systemPrompt.section({
      name: SECTION_NAME,
      order: SECTION_ORDER,
      text: () => composeSectionText(config, available),
    }), 'progress-nudge: checkpoint protocol section')
  }

  // 工具参数损坏自动重试：独立于上面的进度提示开关，由 toolArgRetry.enabled 控制。
  if (config.toolArgRetry.enabled && typeof ctx.on === 'function') {
    const guard = createToolArgRetryGuard(config.toolArgRetry)
    ctx.on('agent/assistant-stream', guard.onStream)
    ctx.on('agent/request-finish', guard.onFinish)
  }

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: '/progress-nudge',
    auth: 'required',
    handler: async (req, res) => {
      let url
      try {
        url = urlOf(req)
      } catch {
        sendJson(res, 400, { ok: false, message: 'bad url' })
        return
      }
      if (url.pathname !== '/progress-nudge/api') {
        sendJson(res, 404, { ok: false, message: 'not found' })
        return
      }

      if (req.method === 'GET') {
        sendJson(res, 200, {
          ok: true,
          settings: plainConfig(config),
          defaults: {
            enabled: true,
            prompt: DEFAULT_PROMPT,
            integrations: { ...DEFAULT_INTEGRATIONS },
            toolArgRetry: { ...DEFAULT_TOOL_ARG_RETRY },
          },
          maxPromptChars: MAX_PROMPT_CHARS,
          section: { name: SECTION_NAME, order: SECTION_ORDER },
          canEdit: Boolean(configEditor && entry),
        })
        return
      }

      if (req.method === 'POST') {
        if (!configEditor || !entry) {
          sendJson(res, 409, { ok: false, message: '当前 profile 没有可用的配置编辑服务，请直接改 cordis.patch.yml' })
          return
        }
        let body
        try {
          body = await readJsonBody(req, 64 * 1024)
        } catch (error) {
          sendJson(res, 400, { ok: false, message: String(error?.message || error) })
          return
        }
        const incoming = body && typeof body.settings === 'object' && !Array.isArray(body.settings) ? body.settings : {}
        const nextEnabled = typeof incoming.enabled === 'boolean' ? incoming.enabled : config.enabled
        const nextPrompt = typeof incoming.prompt === 'string' ? incoming.prompt : config.prompt
        const incomingIntegrations = incoming.integrations && typeof incoming.integrations === 'object' && !Array.isArray(incoming.integrations)
          ? incoming.integrations
          : {}
        const nextIntegrations = {
          memo: typeof incomingIntegrations.memo === 'boolean' ? incomingIntegrations.memo : config.integrations.memo,
          frugal: typeof incomingIntegrations.frugal === 'boolean' ? incomingIntegrations.frugal : config.integrations.frugal,
          cost: typeof incomingIntegrations.cost === 'boolean' ? incomingIntegrations.cost : config.integrations.cost,
        }
        // 设置页不提交 toolArgRetry 时保留 profile 里配置的值，避免保存提示词把重试配置冲掉。
        const incomingRetry = incoming.toolArgRetry && typeof incoming.toolArgRetry === 'object' && !Array.isArray(incoming.toolArgRetry)
          ? incoming.toolArgRetry
          : null
        const nextToolArgRetry = incomingRetry ? normalizeToolArgRetry(incomingRetry) : { ...config.toolArgRetry }
        if (nextEnabled && !nextPrompt.trim()) {
          sendJson(res, 400, { ok: false, message: '启用时提示词不能为空；要关闭请取消勾选“启用进度汇报提示”。' })
          return
        }
        if (nextPrompt.length > MAX_PROMPT_CHARS) {
          sendJson(res, 400, { ok: false, message: `提示词不能超过 ${MAX_PROMPT_CHARS} 个字符。` })
          return
        }
        const desired = { enabled: nextEnabled, prompt: nextPrompt, integrations: nextIntegrations, toolArgRetry: nextToolArgRetry }
        try {
          await configEditor.edit(entry, (current) => ({ ...current, ...desired }))
          sendJson(res, 200, { ok: true, settings: desired })
        } catch (error) {
          sendJson(res, 500, { ok: false, message: String(error?.message || error) })
        }
        return
      }

      sendJson(res, 405, { ok: false, message: 'method not allowed' })
    },
  }), 'progress-nudge: /progress-nudge/api')
}
