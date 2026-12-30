window.__ModuleLoader__.load({
  id: 'dsh-progress-nudge',
  factory: (require) => {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useCallback } = React

    const CSS = `
[data-pn-page]{display:flex;flex-direction:column;gap:14px;padding:2px 2px 16px;max-width:980px;font-size:13px;color:var(--dsw-alias-label-primary,inherit)}
[data-pn-head]{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
[data-pn-title]{font-size:14px;font-weight:600}
[data-pn-sub]{font-size:12px;color:var(--dsw-alias-label-secondary,currentColor)}
[data-pn-spacer]{flex:1}
[data-pn-btn]{font-size:12.5px;padding:5px 12px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.35));background:var(--dsw-alias-bg-layer-1,transparent);color:var(--dsw-alias-label-primary,inherit);cursor:pointer}
[data-pn-btn]:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-layer-1,transparent))}
[data-pn-btn]:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-brand-primary,#4b6bfb));outline-offset:1px}
[data-pn-btn]:disabled{opacity:.45;cursor:not-allowed}
[data-pn-btn][data-primary]{background:var(--dsw-alias-button-primary-fill,var(--dsw-alias-brand-primary,#4b6bfb));border-color:transparent;color:var(--dsw-alias-brand-text,#fff)}
[data-pn-box]{border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.22));border-radius:10px;padding:12px 14px;display:flex;flex-direction:column;gap:10px;background:var(--dsw-alias-bg-layer-1,transparent)}
[data-pn-box-title]{font-size:13px;font-weight:600}
[data-pn-row]{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
[data-pn-hint]{font-size:11.5px;color:var(--dsw-alias-label-tertiary,currentColor);line-height:1.65}
[data-pn-count]{font-size:11.5px;color:var(--dsw-alias-label-tertiary,currentColor);font-variant-numeric:tabular-nums}
[data-pn-count][data-over]{color:var(--dsw-alias-state-error-primary,#c05555)}
[data-pn-check]{display:flex;align-items:center;gap:8px;cursor:pointer;font-size:12.5px}
[data-pn-check] input{margin:0;accent-color:var(--dsw-alias-brand-primary,#4b6bfb);cursor:pointer}
[data-pn-link-row]{display:flex;flex-direction:column;gap:4px}
[data-pn-textarea]{width:100%;box-sizing:border-box;min-height:190px;resize:vertical;font-family:inherit;font-size:12.5px;line-height:1.75;padding:10px 12px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.35));background:var(--dsw-alias-bg-base,transparent);color:var(--dsw-alias-label-primary,inherit)}
[data-pn-textarea]:disabled{opacity:.55;cursor:not-allowed}
[data-pn-textarea]:focus{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-brand-primary,#4b6bfb));outline-offset:1px}
[data-pn-textarea][aria-invalid="true"]{border-color:var(--dsw-alias-state-error-primary,#c05555)}
[data-pn-actions]{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
[data-pn-dirty]{font-size:11.5px;color:var(--dsw-alias-label-secondary,currentColor)}
[data-pn-msg]{font-size:12px;color:var(--dsw-alias-state-success-primary,#2f9e6b);line-height:1.6}
[data-pn-err]{font-size:12px;color:var(--dsw-alias-state-error-primary,#c05555);line-height:1.6}
`

    async function getJson(url, init) {
      const res = await fetch(url, Object.assign({ credentials: 'same-origin' }, init))
      const json = await res.json().catch(() => null)
      if (!res.ok || !json || json.ok === false) {
        throw new Error((json && json.message) || ('HTTP ' + res.status))
      }
      return json
    }

    const DEFAULT_INTEGRATIONS = { memo: true, frugal: true, cost: false }
    const normalizeIntegrations = (value) => Object.assign(
      {},
      DEFAULT_INTEGRATIONS,
      value && typeof value === 'object' && !Array.isArray(value) ? value : {},
    )
    const DEFAULT_TOOL_ARG_RETRY = { enabled: true, maxRetriesPerStep: 2 }
    const normalizeToolArgRetry = (value) => {
      const input = value && typeof value === 'object' && !Array.isArray(value) ? value : {}
      const n = Number(input.maxRetriesPerStep)
      return {
        enabled: input.enabled !== false,
        maxRetriesPerStep: Number.isFinite(n) && n >= 0 ? Math.min(5, Math.floor(n)) : DEFAULT_TOOL_ARG_RETRY.maxRetriesPerStep,
      }
    }

    function Page() {
      const [data, setData] = useState(null)
      const [draft, setDraft] = useState(null)
      const [links, setLinks] = useState(null)
      const [busy, setBusy] = useState(false)
      const [saving, setSaving] = useState(false)
      const [err, setErr] = useState('')
      const [msg, setMsg] = useState('')

      // 只读探测本地插件的现有接口，用来提示联动是否真的可用；不写它们的数据。
      const loadLinks = useCallback(async () => {
        const next = {}
        try {
          const json = await getJson('/frugal/api')
          const session = (json.stats && json.stats.session) || {}
          next.frugal = {
            ok: true,
            mode: (json.settings && json.settings.mode) || '未知',
            savedChars: Number(json.stats && json.stats.savedChars) || 0,
            measuredTokensSaved: Number(session.measuredTokensSaved) || 0,
            layers: json.layers || null,
            cacheHitRate: json.live && Number.isFinite(Number(json.live.cacheHitRate)) ? Number(json.live.cacheHitRate) : null,
            braking: Boolean(json.braking && json.braking.brake),
          }
        } catch {
          next.frugal = { ok: false }
        }
        try {
          const json = await getJson('/memo/api')
          const notes = Array.isArray(json.notes) ? json.notes.filter((note) => note && note.deletedAt === undefined) : []
          const wall = notes.filter((note) => note.scope === 'wall')
          const session = notes.filter((note) => note.scope === 'session')
          next.memo = {
            ok: true, count: wall.length, sessionCount: session.length,
            pinned: notes.filter((note) => note.pinned === true).length,
          }
        } catch {
          next.memo = { ok: false }
        }
        try {
          const json = await getJson('/token-ledger/api?days=1&summary=1')
          const turns = Array.isArray(json.bySession)
            ? json.bySession.reduce((sum, item) => sum + (Number(item && item.turns) || 0), 0)
            : 0
          next.ledger = { ok: true, cost: Number(json.totals && json.totals.cost) || 0, turns }
        } catch {
          next.ledger = { ok: false }
        }
        setLinks(next)
      }, [])

      const load = useCallback(async () => {
        setBusy(true)
        setErr('')
        setMsg('')
        try {
          const json = await getJson('/progress-nudge/api')
          setData(json)
          setDraft({
            enabled: json.settings.enabled,
            prompt: json.settings.prompt,
            integrations: normalizeIntegrations(json.settings.integrations),
            toolArgRetry: normalizeToolArgRetry(json.settings.toolArgRetry),
          })
          void loadLinks()
        } catch (e) {
          setErr(String((e && e.message) || e))
        } finally {
          setBusy(false)
        }
      }, [loadLinks])

      useEffect(() => { load() }, [load])

      const dirty = !!(data && draft && (
        draft.enabled !== data.settings.enabled
        || draft.prompt !== data.settings.prompt
        || JSON.stringify(normalizeIntegrations(draft.integrations)) !== JSON.stringify(normalizeIntegrations(data.settings.integrations))
        || JSON.stringify(normalizeToolArgRetry(draft.toolArgRetry)) !== JSON.stringify(normalizeToolArgRetry(data.settings.toolArgRetry))
      ))
      const canEdit = !!(data && data.canEdit)
      const promptLen = draft ? draft.prompt.length : 0
      const maxChars = (data && data.maxPromptChars) || 8000
      const tooLong = promptLen > maxChars
      const emptyWhenEnabled = !!(draft && draft.enabled && !draft.prompt.trim())
      const fieldError = tooLong
        ? '提示词不能超过 ' + maxChars + ' 个字符（当前 ' + promptLen + '）。'
        : emptyWhenEnabled
          ? '启用时提示词不能为空；要关闭请取消勾选“启用进度汇报提示”。'
          : ''
      const canReset = !!(data && draft && draft.prompt !== data.defaults.prompt)

      useEffect(() => {
        if (!dirty) return undefined
        const onBeforeUnload = (e) => {
          e.preventDefault()
          e.returnValue = ''
        }
        window.addEventListener('beforeunload', onBeforeUnload)
        return () => window.removeEventListener('beforeunload', onBeforeUnload)
      }, [dirty])

      const save = useCallback(async () => {
        if (!draft || saving || tooLong || emptyWhenEnabled) return
        setSaving(true)
        setErr('')
        setMsg('')
        try {
          const json = await getJson('/progress-nudge/api', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              settings: {
                enabled: draft.enabled,
                prompt: draft.prompt,
                integrations: normalizeIntegrations(draft.integrations),
                toolArgRetry: normalizeToolArgRetry(draft.toolArgRetry),
              },
            }),
          })
          const saved = Object.assign({}, json.settings, {
            integrations: normalizeIntegrations(json.settings.integrations),
            toolArgRetry: normalizeToolArgRetry(json.settings.toolArgRetry),
          })
          setData((prev) => (prev ? Object.assign({}, prev, { settings: saved }) : prev))
          setDraft({
            enabled: saved.enabled,
            prompt: saved.prompt,
            integrations: normalizeIntegrations(saved.integrations),
            toolArgRetry: normalizeToolArgRetry(saved.toolArgRetry),
          })
          setMsg('已保存。新会话会直接使用新提示词；当前会话会在下一步收到系统提示词更新。')
          setTimeout(() => { void loadLinks() }, 1500)
        } catch (e) {
          setErr(String((e && e.message) || e))
        } finally {
          setSaving(false)
        }
      }, [draft, saving, tooLong, emptyWhenEnabled, loadLinks])

      const reset = useCallback(() => {
        if (!data || !data.defaults) return
        setDraft((prev) => (prev ? Object.assign({}, prev, { prompt: data.defaults.prompt }) : prev))
        setMsg('已恢复默认提示词，点击“保存”后生效。')
        setErr('')
      }, [data])

      const discard = useCallback(() => {
        if (!data) return
        setDraft({
          enabled: data.settings.enabled,
          prompt: data.settings.prompt,
          integrations: normalizeIntegrations(data.settings.integrations),
          toolArgRetry: normalizeToolArgRetry(data.settings.toolArgRetry),
        })
        setMsg('')
        setErr('')
      }, [data])

      const updateIntegration = (id, value) => {
        setDraft((prev) => (prev ? Object.assign({}, prev, {
          integrations: Object.assign({}, normalizeIntegrations(prev.integrations), { [id]: value }),
        }) : prev))
        setMsg('')
      }

      const updateToolArgRetry = (id, value) => {
        setDraft((prev) => (prev ? Object.assign({}, prev, {
          toolArgRetry: Object.assign({}, normalizeToolArgRetry(prev.toolArgRetry), { [id]: value }),
        }) : prev))
        setMsg('')
      }

      const linkStatus = (id) => {
        if (!links) return '正在检测联动插件…'
        const status = id === 'memo' ? links.memo : id === 'frugal' ? links.frugal : links.ledger
        if (!status || !status.ok) return '未检测到（未安装或未启用）'
        if (id === 'memo') return '已检测到：全局便签 ' + status.count + ' 条，会话便签 ' + (status.sessionCount || 0) + ' 条（置顶 ' + status.pinned + '）'
        if (id === 'frugal') {
          const parts = ['当前档位 ' + status.mode, '累计少送入上下文 ' + status.savedChars + ' 字符']
          if (status.measuredTokensSaved > 0) parts.push('实测估算省 ' + status.measuredTokensSaved + ' token')
          if (status.layers) parts.push('L1/L2/L3 ' + (status.layers.l1?.count || 0) + '/' + (status.layers.l2?.count || 0) + '/' + (status.layers.l3?.count || 0))
          if (status.cacheHitRate != null) parts.push('缓存命中 ' + Math.round(status.cacheHitRate * 100) + '%')
          if (status.braking) parts.push('物理刹车已触发')
          return '已检测到：' + parts.join('，')
        }
        return '已检测到：今日约 ¥' + status.cost.toFixed(2) + '，' + status.turns + ' 轮'
      }

      if (busy && !data) {
        return h('div', { 'data-pn-page': '' },
          h('div', { 'data-pn-hint': '', role: 'status', 'aria-live': 'polite' }, '读取中…'))
      }
      if (err && !data) {
        return h('div', { 'data-pn-page': '' },
          h('div', { 'data-pn-err': '', role: 'alert' }, err),
          h('button', { 'data-pn-btn': '', onClick: load }, '重试'))
      }
      if (!data || !draft) return null

      return h('div', { 'data-pn-page': '' },
        h('div', { 'data-pn-head': '' },
          h('div', { 'data-pn-title': '' }, '阶段检查点'),
          h('div', { 'data-pn-sub': '' }, '系统提示词 · lohrix:checkpoint-protocol · 顺序 110'),
          h('div', { 'data-pn-spacer': '' }),
          h('button', {
            'data-pn-btn': '',
            onClick: load,
            disabled: busy || saving || dirty,
            title: dirty ? '有未保存的修改，请先保存或放弃修改再刷新' : '重新读取当前配置',
          }, busy ? '刷新中…' : '刷新')),
        h('div', { 'data-pn-hint': '' }, '这是独立的系统提示词段，不会覆盖官方 behavior:progress-updates：官方负责过程播报，本段负责阶段交付检查点（已完成 / 已验证 / 下一步）。文本不随轮次变化，不会破坏前缀缓存；联动规则按下方开关追加。'),
        h('div', { 'data-pn-box': '' },
          h('label', { 'data-pn-check': '' },
            h('input', {
              type: 'checkbox',
              checked: draft.enabled,
              disabled: !canEdit || saving,
              'aria-describedby': 'pn-enabled-help',
              onChange: (e) => {
                setDraft(Object.assign({}, draft, { enabled: e.target.checked }))
                setMsg('')
              },
            }),
            h('span', {}, '启用阶段检查点')),
          h('div', { 'data-pn-hint': '', id: 'pn-enabled-help' }, draft.enabled ? '已启用：模型会在阶段交付点给出检查点。' : '已停用：不会注入这段系统提示词。停用时提示词可以留空，重新启用会回退默认提示词。')),
        h('div', { 'data-pn-box': '' },
          h('div', { 'data-pn-box-title': '' }, '工具参数损坏自动重试'),
          h('label', { 'data-pn-check': '' },
            h('input', {
              type: 'checkbox',
              checked: draft.toolArgRetry.enabled,
              disabled: !canEdit || saving,
              'aria-describedby': 'pn-retry-help',
              onChange: (e) => updateToolArgRetry('enabled', e.target.checked),
            }),
            h('span', {}, '启用工具参数损坏自动重试')),
          h('div', { 'data-pn-row': '' },
            h('span', { 'data-pn-hint': '' }, '每步最多重试次数'),
            h('input', {
              type: 'number',
              min: 0,
              max: 5,
              step: 1,
              value: draft.toolArgRetry.maxRetriesPerStep,
              disabled: !canEdit || saving || !draft.toolArgRetry.enabled,
              'aria-label': '每步最多重试次数',
              style: { width: '56px' },
              onChange: (e) => {
                const n = Number(e.target.value)
                updateToolArgRetry('maxRetriesPerStep', Number.isFinite(n) && n >= 0 ? Math.min(5, Math.floor(n)) : 0)
              },
            })),
          h('div', { 'data-pn-hint': '', id: 'pn-retry-help' }, draft.toolArgRetry.enabled ? '模型把工具参数截断/写坏却仍以 stop 结束时，丢弃该次尝试并自动重发同一请求；预算用完或参数合法时交回 DSH 原有流程。重试发生在工具执行前，不会产生报错日志。' : '已停用：参数损坏仍由 DSH 报错后交回模型自行纠正。')),
        h('div', { 'data-pn-box': '' },
          h('div', { 'data-pn-row': '' },
            h('div', { 'data-pn-box-title': '' }, '提示词内容'),
            h('div', { 'data-pn-spacer': '' }),
            h('div', { 'data-pn-count': '', 'data-over': tooLong ? '' : undefined }, promptLen + ' / ' + maxChars)),
          h('textarea', {
            'data-pn-textarea': '',
            'aria-label': '进度汇报提示词',
            'aria-invalid': fieldError ? 'true' : 'false',
            'aria-describedby': fieldError ? 'pn-prompt-help pn-prompt-error' : 'pn-prompt-help',
            value: draft.prompt,
            rows: 10,
            spellCheck: false,
            disabled: !canEdit || saving,
            onChange: (e) => {
              setDraft(Object.assign({}, draft, { prompt: e.target.value }))
              setMsg('')
            },
          }),
          fieldError ? h('div', { 'data-pn-err': '', id: 'pn-prompt-error', role: 'alert' }, fieldError) : null,
          h('div', { 'data-pn-hint': '', id: 'pn-prompt-help' }, '只写希望模型遵守的汇报规则；不要在这里放密钥或隐私信息。')),
        h('div', { 'data-pn-box': '' },
          h('div', { 'data-pn-box-title': '' }, '与本地插件联动'),
          h('div', { 'data-pn-hint': '' }, '勾选后会在检查点规则里追加对应的联动句；仅在对应工具真正可用时注入，未安装或停用时自动不追加。'),
          [
            { id: 'memo', label: 'dsh-memo：决定、约束与未完成项写入本会话便签（默认，不写便签墙）' },
            { id: 'frugal', label: 'dsh-frugal：折叠输出只引摘要与落盘路径，项目结论先看 project_context' },
            { id: 'cost', label: 'dsh-token-ledger：阶段检查点按需附上至今用量（默认关闭，避免多一次工具调用）' },
          ].map((item) => h('div', { key: item.id, 'data-pn-link-row': '' },
            h('label', { 'data-pn-check': '' },
              h('input', {
                type: 'checkbox',
                checked: draft.integrations ? draft.integrations[item.id] === true : false,
                disabled: !canEdit || saving,
                onChange: (e) => updateIntegration(item.id, e.target.checked),
              }),
              h('span', {}, item.label)),
            h('div', { 'data-pn-hint': '' }, linkStatus(item.id))))),
        h('div', { 'data-pn-actions': '' },
          h('button', {
            'data-pn-btn': '',
            'data-primary': '',
            onClick: save,
            disabled: !canEdit || saving || !dirty || tooLong || emptyWhenEnabled,
          }, saving ? '保存中…' : '保存'),
          h('button', { 'data-pn-btn': '', onClick: reset, disabled: !canEdit || saving || !canReset }, '恢复默认提示词'),
          h('button', { 'data-pn-btn': '', onClick: discard, disabled: !canEdit || saving || !dirty }, '放弃修改'),
          dirty ? h('span', { 'data-pn-dirty': '' }, '有未保存的修改') : null),
        !canEdit ? h('div', { 'data-pn-err': '', role: 'alert' }, '当前 profile 没有可用的配置编辑服务，只能改 cordis.patch.yml。') : null,
        err ? h('div', { 'data-pn-err': '', role: 'alert' }, err) : null,
        msg ? h('div', { 'data-pn-msg': '', role: 'status', 'aria-live': 'polite' }, msg) : null,
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        const style = document.createElement('style')
        style.setAttribute('data-plugin-css', 'dsh-progress-nudge')
        style.textContent = CSS
        document.head.appendChild(style)
        try { ctx.effect(() => () => style.remove(), 'dsh-progress-nudge: styles') } catch { /* ignore */ }
        const slots = (typeof ctx.get === 'function' ? ctx.get('slots') : undefined) || ctx.slots
        if (!slots) return
        slots.inject('settings.section', () => slots.register(
          { name: 'settings.section', id: 'progress-nudge', order: 38, label: '阶段检查点' },
          () => h(Page)))
      },
    }
  },
})
