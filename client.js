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

    function Page() {
      const [data, setData] = useState(null)
      const [draft, setDraft] = useState(null)
      const [busy, setBusy] = useState(false)
      const [saving, setSaving] = useState(false)
      const [err, setErr] = useState('')
      const [msg, setMsg] = useState('')

      const load = useCallback(async () => {
        setBusy(true)
        setErr('')
        setMsg('')
        try {
          const json = await getJson('/progress-nudge/api')
          setData(json)
          setDraft({ enabled: json.settings.enabled, prompt: json.settings.prompt })
        } catch (e) {
          setErr(String((e && e.message) || e))
        } finally {
          setBusy(false)
        }
      }, [])

      useEffect(() => { load() }, [load])

      const dirty = !!(data && draft && (draft.enabled !== data.settings.enabled || draft.prompt !== data.settings.prompt))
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
            body: JSON.stringify({ settings: { enabled: draft.enabled, prompt: draft.prompt } }),
          })
          setData((prev) => (prev ? Object.assign({}, prev, { settings: json.settings }) : prev))
          setDraft({ enabled: json.settings.enabled, prompt: json.settings.prompt })
          setMsg('已保存。新会话会直接使用新提示词；当前会话会在下一步收到系统提示词更新。')
        } catch (e) {
          setErr(String((e && e.message) || e))
        } finally {
          setSaving(false)
        }
      }, [draft, saving, tooLong, emptyWhenEnabled])

      const reset = useCallback(() => {
        if (!data || !data.defaults) return
        setDraft((prev) => (prev ? Object.assign({}, prev, { prompt: data.defaults.prompt }) : prev))
        setMsg('已恢复默认提示词，点击“保存”后生效。')
        setErr('')
      }, [data])

      const discard = useCallback(() => {
        if (!data) return
        setDraft({ enabled: data.settings.enabled, prompt: data.settings.prompt })
        setMsg('')
        setErr('')
      }, [data])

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
          h('div', { 'data-pn-title': '' }, '进度汇报提示'),
          h('div', { 'data-pn-sub': '' }, '系统提示词 · behavior:progress-updates · 顺序 100'),
          h('div', { 'data-pn-spacer': '' }),
          h('button', {
            'data-pn-btn': '',
            onClick: load,
            disabled: busy || saving || dirty,
            title: dirty ? '有未保存的修改，请先保存或放弃修改再刷新' : '重新读取当前配置',
          }, busy ? '刷新中…' : '刷新')),
        h('div', { 'data-pn-hint': '' }, '这段文字会固定注入系统提示词，位于人设前缀之后、工具说明之前。文本不随轮次变化，不会破坏前缀缓存。'),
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
            h('span', {}, '启用进度汇报提示')),
          h('div', { 'data-pn-hint': '', id: 'pn-enabled-help' }, draft.enabled ? '已启用：模型会在动手前和每次调用工具前汇报。' : '已停用：不会注入这段系统提示词。停用时提示词可以留空，重新启用会回退默认提示词。')),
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
          { name: 'settings.section', id: 'progress-nudge', order: 38, label: '进度汇报' },
          () => h(Page)))
      },
    }
  },
})
