/**
 * 工具参数损坏自动重试（配合 DSH 的 agent/request-finish 钩子）。
 *
 * 某些模型会在长工具调用中把 arguments 的 JSON 截断或写畸形，却仍以 `stop`
 * 结束本次请求。严格 JSON.parse 失败后参数会以原始字符串进入校验，产生
 * `invalid arguments: "arguments" must be an object`，白白浪费一步。
 *
 * 这里在 request-finish 阶段检查本次尝试里每个 tool-call 的参数：只要有一个
 * 参数不是合法的 JSON 对象，就返回 `{ kind: 'retry' }`，让循环丢弃这次尝试并
 * 重发同一请求。每个 turn:step 最多重试 maxRetriesPerStep 次；超出后放行，回到
 * DSH 原本的“工具报错交回模型自纠”流程，避免死循环。
 */

export const DEFAULT_TOOL_ARG_RETRY = Object.freeze({ enabled: true, maxRetriesPerStep: 2 })

/** maxRetriesPerStep 的硬上限，避免配置成无限重试。 */
export const MAX_RETRIES_LIMIT = 5

const MAX_TRACKED_ATTEMPTS = 16
const MAX_TRACKED_STEPS = 64

export function normalizeToolArgRetry(raw) {
  const input = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const enabled = input.enabled !== false
  const n = Number(input.maxRetriesPerStep)
  const maxRetriesPerStep = Number.isFinite(n) && n >= 0
    ? Math.min(MAX_RETRIES_LIMIT, Math.floor(n))
    : DEFAULT_TOOL_ARG_RETRY.maxRetriesPerStep
  return { enabled, maxRetriesPerStep }
}

/**
 * 与网关插件 parseToolArguments 的契约对齐：空串由 DSH 解析成 `{}`；
 * 合法 JSON 对象可用；解析失败或解析成非对象（数组/字符串/数字/null）都会
 * 以原始字符串进入 dsh-tools 校验并触发 `INVALID_ARGS`。
 */
export function isValidToolArguments(raw) {
  if (typeof raw !== 'string') return true
  const text = raw.trim()
  if (text === '') return true
  try {
    const parsed = JSON.parse(text)
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
  } catch {
    return false
  }
}

export function malformedToolCalls(blocks) {
  if (!Array.isArray(blocks)) return []
  return blocks.filter((block) => block && block.type === 'tool-call' && !isValidToolArguments(block.arguments))
}

/**
 * 每个 agent 一份弱引用状态：记录各次尝试的 tool-call 块与各步已重试次数。
 * 不监听 session/event、不注册工具，和 dsh-frugal 的钩子互不干涉。
 */
export function createToolArgRetryGuard(config) {
  const max = config.maxRetriesPerStep
  const states = new WeakMap()

  const stateFor = (agent) => {
    let state = states.get(agent)
    if (!state) {
      state = { attempts: new Map(), retries: new Map() }
      states.set(agent, state)
    }
    return state
  }

  const onStream = (payload) => {
    const agent = payload && payload.agent
    const frame = payload && payload.frame
    if (!agent || !frame || frame.type !== 'chunk') return
    const chunk = frame.chunk
    if (!chunk || chunk.type !== 'block-end') return
    const block = chunk.block
    if (!block || block.type !== 'tool-call') return
    const state = stateFor(agent)
    let list = state.attempts.get(frame.attemptId)
    if (!list) {
      list = []
      state.attempts.set(frame.attemptId, list)
      while (state.attempts.size > MAX_TRACKED_ATTEMPTS) {
        state.attempts.delete(state.attempts.keys().next().value)
      }
    }
    list.push(block)
  }

  const onFinish = async (payload, next) => {
    const agent = payload && payload.agent
    const reason = payload && payload.reason
    if (!agent || !reason || reason.kind !== 'stop') return next()
    const state = stateFor(agent)
    const bad = malformedToolCalls(state.attempts.get(payload.attemptId))
    if (bad.length === 0) return next()
    const key = `${payload.turn}:${payload.step}`
    const used = state.retries.get(key) || 0
    if (used >= max) return next()
    state.retries.delete(key)
    state.retries.set(key, used + 1)
    while (state.retries.size > MAX_TRACKED_STEPS) {
      state.retries.delete(state.retries.keys().next().value)
    }
    return { kind: 'retry' }
  }

  return {
    onStream,
    onFinish,
    attemptsOf: (agent) => stateFor(agent).attempts,
    retriesOf: (agent) => stateFor(agent).retries,
  }
}
