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
  INTEGRATION_LINES,
  INTEGRATION_TOOLS,
  LEGACY_DEFAULT_PROMPT,
  MAX_PROMPT_CHARS,
  plainConfig,
  resolveConfig,
  SECTION_NAME,
  SECTION_ORDER,
} from '../index.js'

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
  const ctx = {
    get(name) { return name === 'configEditor' ? editor : undefined },
    fiber: { entry: { id: 'progress-nudge' } },
    effect(fn) { fn() },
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
  return { ctx, sections, routes }
}

test('resolveConfig uses defaults and preserves custom prompt and integrations', () => {
  assert.deepEqual(resolveConfig({}), { enabled: true, prompt: DEFAULT_PROMPT, integrations: { ...DEFAULT_INTEGRATIONS } })
  assert.deepEqual(resolveConfig({ enabled: false, prompt: '  自定义  ' }), { enabled: false, prompt: '  自定义  ', integrations: { ...DEFAULT_INTEGRATIONS } })
  assert.deepEqual(resolveConfig({ prompt: '   ' }), { enabled: true, prompt: DEFAULT_PROMPT, integrations: { ...DEFAULT_INTEGRATIONS } })
  assert.deepEqual(resolveConfig({ integrations: { memo: false, cost: true, bogus: true } }).integrations, { memo: false, frugal: true, cost: true })
  assert.deepEqual(plainConfig(resolveConfig({})), { enabled: true, prompt: DEFAULT_PROMPT, integrations: { ...DEFAULT_INTEGRATIONS } })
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
  assert.deepEqual(saved, { enabled: false, prompt: '新提示词', integrations: { ...DEFAULT_INTEGRATIONS } })
  assert.deepEqual(JSON.parse(res.body).settings, { enabled: false, prompt: '新提示词', integrations: { ...DEFAULT_INTEGRATIONS } })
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
  assert.deepEqual(saved, { enabled: false, prompt: '', integrations: { ...DEFAULT_INTEGRATIONS } })
  assert.deepEqual(resolveConfig(saved), { enabled: false, prompt: DEFAULT_PROMPT, integrations: { ...DEFAULT_INTEGRATIONS } })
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
