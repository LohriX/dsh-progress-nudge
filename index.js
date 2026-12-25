/** 进度汇报提示：让模型在多步工具任务中先汇报再动手。 */
import { readJsonBody, sendJson, urlOf } from './lib/kit.js'

export const name = 'progress-nudge'
export const inject = ['systemPrompt', 'webServer']

export const DEFAULT_PROMPT = [
  '## 进度汇报（必须执行）',
  '开始动手前，以及之后每次调用工具前，先用 1–2 句话向用户汇报：刚刚发现了什么或完成了什么，接下来准备做什么。用用户当前使用的语言。',
  '例如：“已确认问题出在配置加载顺序，接下来我会修改插件入口并跑一遍验证。”',
  '如果已经连续两步没有对用户说话，下一步调用工具前必须先补一句进度，再继续。',
  '汇报只讲结论、动作和下一步，不展开内部思考，不写客套话。',
].join('\n')

/** 兼容旧版本导出名。 */
export const PROGRESS_PROMPT = DEFAULT_PROMPT

export const MAX_PROMPT_CHARS = 8000

export function resolveConfig(raw) {
  const input = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const enabled = input.enabled !== false
  const prompt = typeof input.prompt === 'string' && input.prompt.trim() ? input.prompt : DEFAULT_PROMPT
  return { enabled, prompt }
}

export function plainConfig(config) {
  return { enabled: config.enabled, prompt: config.prompt }
}

export function apply(ctx, rawConfig) {
  const config = resolveConfig(rawConfig)
  const configEditor = ctx.get('configEditor')
  const entry = ctx.fiber?.entry

  if (config.enabled) {
    ctx.effect(() => ctx.systemPrompt.section({
      name: 'behavior:progress-updates',
      order: 100,
      text: config.prompt,
    }), 'progress-nudge: progress updates section')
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
          defaults: { enabled: true, prompt: DEFAULT_PROMPT },
          maxPromptChars: MAX_PROMPT_CHARS,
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
        if (nextEnabled && !nextPrompt.trim()) {
          sendJson(res, 400, { ok: false, message: '启用时提示词不能为空；要关闭请取消勾选“启用进度汇报提示”。' })
          return
        }
        if (nextPrompt.length > MAX_PROMPT_CHARS) {
          sendJson(res, 400, { ok: false, message: `提示词不能超过 ${MAX_PROMPT_CHARS} 个字符。` })
          return
        }
        const desired = { enabled: nextEnabled, prompt: nextPrompt }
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
