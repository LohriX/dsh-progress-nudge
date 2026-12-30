import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import {
  apply,
  composeSectionText,
  DEFAULT_INTEGRATIONS,
  DEFAULT_PROMPT,
  DEFAULT_TOOL_ARG_RETRY,
  INTEGRATION_LINES,
  INTEGRATION_TOOLS,
  LEGACY_DEFAULT_PROMPT,
  MAX_PROMPT_CHARS,
  plainConfig,
  resolveConfig,
  SECTION_NAME,
  SECTION_ORDER,
} from '../index.js'
import { isValidToolArguments, malformedToolCalls, MAX_RETRIES_LIMIT, normalizeToolArgRetry } from '../lib/tool-arg-retry.js'

const root = dirname(dirname(fileURLToPath(import.meta.url)))

function fakeResponse() {
  return {
    code: 0,
    body: '',
    writeHead(code) { this.code = code },
    end(body) { this.body = body },
  }
}

function fakeRequest(method, url, body) {
  const req = body === undefined
    ? Readable.from([])
    : Readable.from([Buffer.from(JSON.stringify(body), 'utf8')])
  req.method = method
  req.url = url
  req.headers = { host: '127.0.0.1' }
  return req
}

function fakeContext(editor) {
  const sections = []
  const routes = []
  const events = {}
  const ctx = {
    get(name) { return name === 'configEditor' ? editor : undefined },
    fiber: { entry: { id: 'progress-nudge' } },
    effect(fn) { fn() },
    on(event, listener) {
      (events[event] ||= []).push(listener)
      return () => {}
    },
    systemPrompt: {
      section(section) {
        sections.push(section)
        return () => {}
      },
    },
    webServer: {
      register(route) {
        routes.push(route)
        return () => {}
      },
    },
  }
  return { ctx, sections, routes, events }
}

test('resolveConfig uses defaults and preserves custom prompt and integrations', () => {
  assert.deepEqual(resolveConfig({}), { enabled: true, prompt: DEFAULT_PROMPT, integrations: { ...DEFAULT_INTEGRATIONS }, toolArgRetry: { ...DEFAULT_TOOL_ARG_RETRY } })
  assert.deepEqual(resolveConfig({ enabled: false, prompt: '  自定义  ' }), { enabled: false, prompt: '  自定义  ', integrations: { ...DEFAULT_INTEGRATIONS }, toolArgRetry: { ...DEFAULT_TOOL_ARG_RETRY } })
  assert.deepEqual(resolveConfig({ prompt: '   ' }), { enabled: true, prompt: DEFAULT_PROMPT, integrations: { ...DEFAULT_INTEGRATIONS }, toolArgRetry: { ...DEFAULT_TOOL_ARG_RETRY } })
  assert.deepEqual(resolveConfig({ integrations: { memo: false, cost: true, bogus: true } }).integrations, { memo: false, frugal: true, cost: true })
  assert.deepEqual(plainConfig(resolveConfig({})), { enabled: true, prompt: DEFAULT_PROMPT, integrations: { ...DEFAULT_INTEGRATIONS }, toolArgRetry: { ...DEFAULT_TOOL_ARG_RETRY } })
})

test('legacy default prompt migrates to the stage-checkpoint contract', () => {
  const config = resolveConfig({ prompt: LEGACY_DEFAULT_PROMPT })
  assert.equal(config.prompt, DEFAULT_PROMPT)
  assert.ok(!config.prompt.includes('每次调用工具前'))
})

test('composeSectionText appends only enabled and available integrations', () => {
  const config = resolveConfig({ integrations: { memo: true, frugal: true, cost: false } })
  const text = composeSectionText(config)
  assert.ok(text.startsWith(DEFAULT_PROMPT))
  assert.ok(text.includes('本地插件联动：'))
  assert.ok(text.includes(INTEGRATION_LINES.memo))
  assert.ok(text.includes(INTEGRATION_LINES.frugal))
  assert.ok(!text.includes(INTEGRATION_LINES.cost))
  const onlyMemo = composeSectionText(config, (id) => id === 'memo')
  assert.ok(onlyMemo.includes(INTEGRATION_LINES.memo))
  assert.ok(!onlyMemo.includes(INTEGRATION_LINES.frugal))
  assert.equal(composeSectionText(config, () => false), DEFAULT_PROMPT)
})

test('apply registers a distinct prompt section and exposes GET settings', async () => {
  const editor = { edit: async () => {} }
  const { ctx, sections, routes } = fakeContext(editor)
  apply(ctx, { enabled: true, prompt: '自定义提示词', integrations: { memo: false, frugal: false, cost: false } })

  assert.equal(sections.length, 1)
  assert.equal(sections[0].name, SECTION_NAME)
  assert.equal(sections[0].name, 'lohrix:checkpoint-protocol')
  assert.notEqual(sections[0].name, 'behavior:progress-updates')
  assert.equal(sections[0].order, SECTION_ORDER)
  assert.equal(typeof sections[0].text, 'function')
  assert.equal(sections[0].text(), '自定义提示词')
  assert.equal(routes.length, 1)
  assert.equal(routes[0].path, '/progress-nudge')
  assert.equal(routes[0].auth, 'required')

  const res = fakeResponse()
  await routes[0].handler(fakeRequest('GET', '/progress-nudge/api'), res)
  assert.equal(res.code, 200)
  const json = JSON.parse(res.body)
  assert.equal(json.ok, true)
  assert.deepEqual(json.settings, {
    enabled: true,
    prompt: '自定义提示词',
    integrations: { memo: false, frugal: false, cost: false },
    toolArgRetry: { ...DEFAULT_TOOL_ARG_RETRY },
  })
  assert.equal(json.defaults.prompt, DEFAULT_PROMPT)
  assert.deepEqual(json.defaults.integrations, { ...DEFAULT_INTEGRATIONS })
  assert.equal(json.maxPromptChars, MAX_PROMPT_CHARS)
  assert.deepEqual(json.section, { name: 'lohrix:checkpoint-protocol', order: 110 })
  assert.equal(json.canEdit, true)
})

test('apply omits integration rules when the local tool registry lacks that tool', async () => {
  const { ctx, sections } = fakeContext({ edit: async () => {} })
  ctx.tools = {
    get(name) { return name === 'memo' ? { name: 'memo' } : undefined },
    getAll() { return [{ name: 'memo' }] },
  }
  apply(ctx, { enabled: true, prompt: '自定义提示词' })
  const text = sections[0].text()
  assert.ok(text.includes(INTEGRATION_LINES.memo))
  assert.ok(!text.includes(INTEGRATION_LINES.frugal))
  assert.ok(!text.includes(INTEGRATION_LINES.cost))
})

test('apply defaults to the full new contract and includes integration guidance', async () => {
  const { ctx, sections } = fakeContext({ edit: async () => {} })
  apply(ctx, {})
  const text = sections[0].text()
  assert.ok(text.startsWith(DEFAULT_PROMPT))
  assert.ok(!text.includes('每次调用工具前'))
  assert.ok(text.includes('本地插件联动：'))
  assert.ok(text.includes('memo 工具'))
  assert.ok(text.includes('project_context'))
  assert.ok(!text.includes('token_ledger'))
})

test('apply skips the section when disabled but keeps the settings route', async () => {
  const { ctx, sections, routes } = fakeContext({ edit: async () => {} })
  apply(ctx, { enabled: false, prompt: '保留的提示词' })
  assert.equal(sections.length, 0)
  assert.equal(routes.length, 1)

  const res = fakeResponse()
  await routes[0].handler(fakeRequest('GET', '/progress-nudge/api'), res)
  const json = JSON.parse(res.body)
  assert.equal(json.settings.enabled, false)
  assert.equal(json.settings.prompt, '保留的提示词')
})

test('POST saves enabled and prompt through configEditor', async () => {
  let saved
  const editor = {
    async edit(entry, updater) {
      assert.equal(entry.id, 'progress-nudge')
      saved = updater({ enabled: true, prompt: '旧提示词' })
    },
  }
  const { ctx, routes } = fakeContext(editor)
  apply(ctx, { enabled: true, prompt: '旧提示词' })

  const res = fakeResponse()
  await routes[0].handler(fakeRequest('POST', '/progress-nudge/api', {
    settings: { enabled: false, prompt: '新提示词' },
  }), res)
  assert.equal(res.code, 200)
  assert.deepEqual(saved, { enabled: false, prompt: '新提示词', integrations: { ...DEFAULT_INTEGRATIONS }, toolArgRetry: { ...DEFAULT_TOOL_ARG_RETRY } })
  assert.deepEqual(JSON.parse(res.body).settings, { enabled: false, prompt: '新提示词', integrations: { ...DEFAULT_INTEGRATIONS }, toolArgRetry: { ...DEFAULT_TOOL_ARG_RETRY } })
})

test('POST persists integration toggles with the prompt', async () => {
  let saved
  const editor = {
    async edit(entry, updater) {
      saved = updater({ enabled: true, prompt: '旧提示词', integrations: { memo: true, frugal: true, cost: false } })
    },
  }
  const { ctx, routes } = fakeContext(editor)
  apply(ctx, { enabled: true, prompt: '旧提示词' })

  const res = fakeResponse()
  await routes[0].handler(fakeRequest('POST', '/progress-nudge/api', {
    settings: { enabled: true, prompt: '旧提示词', integrations: { memo: false, cost: true } },
  }), res)
  assert.equal(res.code, 200)
  assert.deepEqual(saved.integrations, { memo: false, frugal: true, cost: true })
  assert.deepEqual(JSON.parse(res.body).settings.integrations, { memo: false, frugal: true, cost: true })
})

test('POST allows an empty prompt when disabled and falls back to default on re-enable', async () => {
  let saved
  const editor = {
    async edit(entry, updater) {
      saved = updater({ enabled: true, prompt: '旧提示词' })
    },
  }
  const { ctx, routes } = fakeContext(editor)
  apply(ctx, { enabled: true, prompt: '旧提示词' })

  const res = fakeResponse()
  await routes[0].handler(fakeRequest('POST', '/progress-nudge/api', {
    settings: { enabled: false, prompt: '' },
  }), res)
  assert.equal(res.code, 200)
  assert.deepEqual(saved, { enabled: false, prompt: '', integrations: { ...DEFAULT_INTEGRATIONS }, toolArgRetry: { ...DEFAULT_TOOL_ARG_RETRY } })
  assert.deepEqual(resolveConfig(saved), { enabled: false, prompt: DEFAULT_PROMPT, integrations: { ...DEFAULT_INTEGRATIONS }, toolArgRetry: { ...DEFAULT_TOOL_ARG_RETRY } })
})

test('POST rejects empty or oversized prompts and missing editor', async () => {
  const { ctx, routes } = fakeContext({ edit: async () => {} })
  apply(ctx, {})

  let res = fakeResponse()
  await routes[0].handler(fakeRequest('POST', '/progress-nudge/api', {
    settings: { enabled: true, prompt: '   ' },
  }), res)
  assert.equal(res.code, 400)
  assert.match(JSON.parse(res.body).message, /不能为空/)

  res = fakeResponse()
  await routes[0].handler(fakeRequest('POST', '/progress-nudge/api', {
    settings: { enabled: true, prompt: 'x'.repeat(MAX_PROMPT_CHARS + 1) },
  }), res)
  assert.equal(res.code, 400)
  assert.match(JSON.parse(res.body).message, /不能超过/)

  const noEditor = fakeContext(undefined)
  apply(noEditor.ctx, {})
  res = fakeResponse()
  await noEditor.routes[0].handler(fakeRequest('POST', '/progress-nudge/api', {
    settings: { enabled: true, prompt: 'ok' },
  }), res)
  assert.equal(res.code, 409)
})

test('client module registers the settings.section slot', async () => {
  const source = await readFile(join(root, 'client.js'), 'utf8')
  let loaded
  globalThis.window = {
    __ModuleLoader__: {
      load(definition) { loaded = definition },
    },
  }
  new Function(source)()
  assert.equal(loaded.id, 'dsh-progress-nudge')

  const plugin = loaded.factory(() => ({ createElement: () => null }))
  assert.deepEqual(plugin.inject, ['slots'])

  const registered = []
  const slots = {
    inject(name, fn) { fn() },
    register(options, component) { registered.push({ options, component }) },
  }
  const style = { setAttribute() {}, textContent: '', remove() {} }
  const ctx = {
    get(name) { return name === 'slots' ? slots : undefined },
    effect(fn) { fn() },
  }
  globalThis.document = {
    createElement() { return style },
    head: { appendChild() {} },
  }
  plugin.apply(ctx)
  assert.equal(registered.length, 1)
  assert.equal(registered[0].options.name, 'settings.section')
  assert.equal(registered[0].options.id, 'progress-nudge')
  assert.equal(registered[0].options.order, 38)
  assert.equal(registered[0].options.label, '阶段检查点')
  assert.equal(typeof registered[0].component, 'function')
})

test('client page links to local memo, frugal and token-ledger APIs', async () => {
  const source = await readFile(join(root, 'client.js'), 'utf8')
  assert.ok(source.includes('/frugal/api'))
  assert.ok(source.includes('/memo/api'))
  assert.ok(source.includes('/token-ledger/api?days=1&summary=1'))
  assert.ok(source.includes('与本地插件联动'))
})

test('frugal 联动覆盖 project_context、frugal_context 与 frugal_fold', () => {
  assert.deepEqual(INTEGRATION_TOOLS.frugal, ['project_context', 'frugal_context', 'frugal_fold'])
  assert.ok(INTEGRATION_LINES.frugal.includes('frugal_context'))
  assert.ok(INTEGRATION_LINES.frugal.includes('frugal_fold'))
})

test('client 读取 frugal 新字段：实测节省、分层、缓存命中与物理刹车', async () => {
  const source = await readFile(join(root, 'client.js'), 'utf8')
  assert.ok(source.includes('measuredTokensSaved'))
  assert.ok(source.includes('layers'))
  assert.ok(source.includes('cacheHitRate'))
  assert.ok(source.includes('braking'))
})

test('工具参数损坏自动重试：默认开启、参数校验与上限钳制', () => {
  assert.deepEqual(DEFAULT_TOOL_ARG_RETRY, { enabled: true, maxRetriesPerStep: 2 })
  assert.deepEqual(normalizeToolArgRetry(undefined), { enabled: true, maxRetriesPerStep: 2 })
  assert.deepEqual(normalizeToolArgRetry({ enabled: false, maxRetriesPerStep: 1 }), { enabled: false, maxRetriesPerStep: 1 })
  assert.equal(normalizeToolArgRetry({ maxRetriesPerStep: 999 }).maxRetriesPerStep, MAX_RETRIES_LIMIT)
  assert.equal(normalizeToolArgRetry({ maxRetriesPerStep: -1 }).maxRetriesPerStep, 2)
  assert.equal(normalizeToolArgRetry({ maxRetriesPerStep: 0 }).maxRetriesPerStep, 0)
  assert.equal(isValidToolArguments(''), true)
  assert.equal(isValidToolArguments('{}'), true)
  assert.equal(isValidToolArguments('{"command":"echo hi"}'), true)
  assert.equal(isValidToolArguments('{"command":"Get-ChildItem'), false)
  assert.equal(isValidToolArguments('[]'), false)
  assert.equal(isValidToolArguments('"text"'), false)
  assert.equal(isValidToolArguments('null'), false)
  assert.equal(malformedToolCalls([
    { type: 'text', text: 'x' },
    { type: 'tool-call', id: 'ok', name: 'pwsh', arguments: '{"command":"echo hi"}' },
    { type: 'tool-call', id: 'bad', name: 'pwsh', arguments: '{"command":' },
  ]).length, 1)
})

test('工具参数截断时在 request-finish 丢弃该次尝试并重试，超限后放行', async () => {
  const { ctx, events } = fakeContext(undefined)
  apply(ctx, { enabled: false, toolArgRetry: { enabled: true, maxRetriesPerStep: 1 } })
  assert.equal(events['agent/assistant-stream']?.length, 1)
  assert.equal(events['agent/request-finish']?.length, 1)
  const onStream = events['agent/assistant-stream'][0]
  const onFinish = events['agent/request-finish'][0]
  const agent = {}
  const sendAttempt = (attemptId, block) => onStream({ agent, frame: { type: 'chunk', attemptId, chunk: { type: 'block-end', index: 0, block } } })
  let nextCalls = 0
  const next = async () => { nextCalls += 1; return undefined }

  // 第一次：参数被截断，finish 却是 stop → 重试，且不调用 next()
  sendAttempt('a1', { type: 'tool-call', id: 't1', name: 'pwsh', arguments: '{"command":"Get-ChildItem' })
  assert.deepEqual(await onFinish({ agent, turn: 1, step: 3, attemptId: 'a1', reason: { kind: 'stop' } }, next), { kind: 'retry' })
  assert.equal(nextCalls, 0)

  // 同一步第二次再坏：重试预算（1）用完，放行给 DSH 原有报错流程
  sendAttempt('a2', { type: 'tool-call', id: 't2', name: 'pwsh', arguments: '{"command":' })
  assert.equal(await onFinish({ agent, turn: 1, step: 3, attemptId: 'a2', reason: { kind: 'stop' } }, next), undefined)
  assert.equal(nextCalls, 1)

  // 新的一步重新获得预算
  sendAttempt('a3', { type: 'tool-call', id: 't3', name: 'pwsh', arguments: '{"command":' })
  assert.deepEqual(await onFinish({ agent, turn: 1, step: 4, attemptId: 'a3', reason: { kind: 'stop' } }, next), { kind: 'retry' })

  // 合法参数直接放行，不消耗预算；error/aborted 不接管
  sendAttempt('a4', { type: 'tool-call', id: 't4', name: 'pwsh', arguments: '{"command":"echo hi"}' })
  assert.equal(await onFinish({ agent, turn: 1, step: 4, attemptId: 'a4', reason: { kind: 'stop' } }, next), undefined)
  assert.equal(nextCalls, 2)
  assert.equal(await onFinish({ agent, turn: 1, step: 4, attemptId: 'a4', reason: { kind: 'error' } }, next), undefined)
  assert.equal(nextCalls, 3)
  sendAttempt('a5', { type: 'tool-call', id: 't5', name: 'pwsh', arguments: '{"command":"echo hi"}' })
  assert.equal(await onFinish({ agent, turn: 1, step: 5, attemptId: 'a5', reason: { kind: 'stop' } }, next), undefined)
})

test('toolArgRetry.enabled=false 时不注册监听；设置页保存提示词不会冲掉重试配置', async () => {
  const plain = fakeContext(undefined)
  apply(plain.ctx, { enabled: false, toolArgRetry: { enabled: false } })
  assert.equal(plain.events['agent/request-finish'], undefined)
  assert.equal(plain.events['agent/assistant-stream'], undefined)

  let saved
  const editor = {
    async edit(entry, updater) {
      saved = updater({
        enabled: true,
        prompt: '旧',
        integrations: { memo: true, frugal: true, cost: false },
        toolArgRetry: { enabled: true, maxRetriesPerStep: 1 },
      })
    },
  }
  const { ctx, routes } = fakeContext(editor)
  apply(ctx, { enabled: false, toolArgRetry: { enabled: true, maxRetriesPerStep: 1 } })

  const res = fakeResponse()
  await routes[0].handler(fakeRequest('POST', '/progress-nudge/api', {
    settings: { enabled: true, prompt: '只改提示词', integrations: { memo: true, frugal: true, cost: false } },
  }), res)
  assert.equal(res.code, 200)
  assert.deepEqual(saved.toolArgRetry, { enabled: true, maxRetriesPerStep: 1 })

  // 显式提交 toolArgRetry 时能改并钳制上限
  const res2 = fakeResponse()
  await routes[0].handler(fakeRequest('POST', '/progress-nudge/api', {
    settings: { toolArgRetry: { enabled: false, maxRetriesPerStep: 99 } },
  }), res2)
  assert.equal(res2.code, 200)
  assert.deepEqual(saved.toolArgRetry, { enabled: false, maxRetriesPerStep: MAX_RETRIES_LIMIT })
})

test('client 设置页包含工具参数重试开关与次数输入', async () => {
  const source = await readFile(join(root, 'client.js'), 'utf8')
  assert.ok(source.includes('updateToolArgRetry'))
  assert.ok(source.includes('pn-retry-help'))
  assert.ok(source.includes("updateToolArgRetry('maxRetriesPerStep'"))
})
