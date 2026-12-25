window.__ModuleLoader__.load({
  id: 'dsh-progress-nudge',
  factory: (require) => {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useCallback } = React

    const CSS = `
[data-pn-page]{display:flex;flex-direction:column;gap:14px;padding:2px 2px 16px;max-width:980px;font-size:13px}
[data-pn-head]{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
[data-pn-title]{font-size:14px;font-weight:600}
[data-pn-sub]{font-size:12px;opacity:.6}
[data-pn-spacer]{flex:1}
[data-pn-btn]{font-size:12.5px;padding:5px 12px;border-radius:8px;border:1px solid rgba(128,128,128,.35);background:transparent;color:inherit;cursor:pointer}
[data-pn-btn]:disabled{opacity:.45;cursor:not-allowed}
[data-pn-btn][data-primary]{background:var(--dsh-accent,#4b6bfb);border-color:transparent;color:#fff}
[data-pn-box]{border:1px solid rgba(128,128,128,.22);border-radius:10px;padding:12px 14px;display:flex;flex-direction:column;gap:10px}
[data-pn-box-title]{font-size:13px;font-weight:600}
[data-pn-row]{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
[data-pn-hint]{font-size:11.5px;opacity:.58;line-height:1.65}
[data-pn-count]{font-size:11.5px;opacity:.55;font-variant-numeric:tabular-nums}
[data-pn-check]{display:flex;align-items:center;gap:8px;cursor:pointer;font-size:12.5px}
[data-pn-check] input{margin:0;accent-color:var(--dsh-accent,#4b6bfb);cursor:pointer}
[data-pn-textarea]{width:100%;box-sizing:border-box;min-height:190px;resize:vertical;font-family:inherit;font-size:12.5px;line-height:1.75;padding:10px 12px;border-radius:8px;border:1px solid rgba(128,128,128,.35);background:transparent;color:inherit}
[data-pn-textarea]:disabled{opacity:.55;cursor:not-allowed}
[data-pn-textarea]:focus{outline:2px solid var(--dsh-accent,#4b6bfb);outline-offset:1px}
[data-pn-actions]{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
[data-pn-dirty]{font-size:11.5px;opacity:.6}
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

      const save = useCallback(async () => {
        if (!draft || saving) return
        if (!draft.prompt.trim()) {
          setErr('提示词不能为空；要关闭请使用启用开关。')
          setMsg('')
          return
        }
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
      }, [draft, saving])

      const reset = useCallback(() => {
        if (!data || !data.defaults) return
        setDraft({ enabled: data.defaults.enabled, prompt: data.defaults.prompt })
        setMsg('已恢复默认内容，点击“保存”后生效。')
        setErr('')
      }, [data])

      const discard = useCallback(() => {
        if (!data) return
        setDraft({ enabled: data.settings.enabled, prompt: data.settings.prompt })
        setMsg('')
        setErr('')
      }, [data])

      if (busy && !data) {
        return h('div', { 'data-pn-page': '' }, h('div', { 'data-pn-hint': '' }, '读取中…'))
      }
      if (err && !data) {
        return h('div', { 'data-pn-page': '' },
          h('div', { 'data-pn-err': '' }, err),
          h('button', { 'data-pn-btn': '', onClick: load }, '重试'))
      }
      if (!data || !draft) return null

      return h('div', { 'data-pn-page': '' },
        h('div', { 'data-pn-head': '' },
          h('div', { 'data-pn-title': '' }, '进度汇报提示'),
          h('div', { 'data-pn-sub': '' }, '系统提示词 · behavior:progress-updates · 顺序 100'),
          h('div', { 'data-pn-spacer': '' }),
          h('button', { 'data-pn-btn': '', onClick: load, disabled: busy || saving }, busy ? '刷新中…' : '刷新')),
        h('div', { 'data-pn-hint': '' }, '这段文字会固定注入系统提示词，位于人设前缀之后、工具说明之前。文本不随轮次变化，不会破坏前缀缓存。'),
        h('div', { 'data-pn-box': '' },
          h('label', { 'data-pn-check': '' },
            h('input', {
              type: 'checkbox',
              checked: draft.enabled,
              disabled: !canEdit || saving,
              onChange: (e) => {
                setDraft(Object.assign({}, draft, { enabled: e.target.checked }))
                setMsg('')
              },
            }),
            h('span', {}, '启用进度汇报提示')),
          h('div', { 'data-pn-hint': '' }, draft.enabled ? '已启用：模型会在动手前和每次调用工具前汇报。' : '已停用：不会注入这段系统提示词。')),
        h('div', { 'data-pn-box': '' },
          h('div', { 'data-pn-row': '' },
            h('div', { 'data-pn-box-title': '' }, '提示词内容'),
            h('div', { 'data-pn-spacer': '' }),
            h('div', { 'data-pn-count': '' }, promptLen + ' / ' + maxChars)),
          h('textarea', {
            'data-pn-textarea': '',
            'aria-label': '进度汇报提示词',
            value: draft.prompt,
            rows: 10,
            spellCheck: false,
            disabled: !canEdit || saving,
            onChange: (e) => {
              setDraft(Object.assign({}, draft, { prompt: e.target.value }))
              setMsg('')
            },
          }),
          h('div', { 'data-pn-hint': '' }, '只写希望模型遵守的汇报规则；不要在这里放密钥或隐私信息。')),
        h('div', { 'data-pn-actions': '' },
          h('button', { 'data-pn-btn': '', 'data-primary': '', onClick: save, disabled: !canEdit || saving || !dirty }, saving ? '保存中…' : '保存'),
          h('button', { 'data-pn-btn': '', onClick: reset, disabled: !canEdit || saving }, '恢复默认'),
          h('button', { 'data-pn-btn': '', onClick: discard, disabled: !canEdit || saving || !dirty }, '放弃修改'),
          dirty ? h('span', { 'data-pn-dirty': '' }, '有未保存的修改') : null),
        !canEdit ? h('div', { 'data-pn-err': '' }, '当前 profile 没有可用的配置编辑服务，只能改 cordis.patch.yml。') : null,
        err ? h('div', { 'data-pn-err': '' }, err) : null,
        msg ? h('div', { 'data-pn-msg': '' }, msg) : null,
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
