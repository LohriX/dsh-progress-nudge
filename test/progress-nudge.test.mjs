import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { apply, DEFAULT_PROMPT, MAX_PROMPT_CHARS, plainConfig, resolveConfig } from '../index.js'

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

test('resolveConfig uses defaults and preserves custom prompt', () => {
  assert.deepEqual(resolveConfig({}), { enabled: true, prompt: DEFAULT_PROMPT })
  assert.deepEqual(resolveConfig({ enabled: false, prompt: '  自定义  ' }), { enabled: false, prompt: '  自定义  ' })
  assert.deepEqual(resolveConfig({ prompt: '   ' }), { enabled: true, prompt: DEFAULT_PROMPT })
  assert.deepEqual(plainConfig(resolveConfig({})), { enabled: true, prompt: DEFAULT_PROMPT })
})

test('apply registers the prompt section at order 100 and exposes GET settings', async () => {
  const editor = { edit: async () => {} }
  const { ctx, sections, routes } = fakeContext(editor)
  apply(ctx, { enabled: true, prompt: '自定义提示词' })

  assert.equal(sections.length, 1)
  assert.equal(sections[0].name, 'behavior:progress-updates')
  assert.equal(sections[0].order, 100)
  assert.equal(sections[0].text, '自定义提示词')
  assert.equal(routes.length, 1)
  assert.equal(routes[0].path, '/progress-nudge')
  assert.equal(routes[0].auth, 'required')

  const res = fakeResponse()
  await routes[0].handler(fakeRequest('GET', '/progress-nudge/api'), res)
  assert.equal(res.code, 200)
  const json = JSON.parse(res.body)
  assert.equal(json.ok, true)
  assert.deepEqual(json.settings, { enabled: true, prompt: '自定义提示词' })
  assert.equal(json.defaults.prompt, DEFAULT_PROMPT)
  assert.equal(json.maxPromptChars, MAX_PROMPT_CHARS)
  assert.equal(json.canEdit, true)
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
  assert.deepEqual(saved, { enabled: false, prompt: '新提示词' })
  assert.deepEqual(JSON.parse(res.body).settings, { enabled: false, prompt: '新提示词' })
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
  assert.deepEqual(saved, { enabled: false, prompt: '' })
  assert.deepEqual(resolveConfig(saved), { enabled: false, prompt: DEFAULT_PROMPT })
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
  assert.equal(registered[0].options.label, '进度汇报')
  assert.equal(typeof registered[0].component, 'function')
})
