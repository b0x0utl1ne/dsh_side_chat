window.__ModuleLoader__.load({
  id: 'dsh-side-chat',
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })
    const React = require('react')
    const h = React.createElement

    const NS = 'sideChat'
    const TAB_ID = 'dsh-side-chat'
    const TAB_KIND = 'sidechat-launcher'
    const SUBAGENT_CHAT_KIND = 'subagentchat'
    const ADDRESS_PREFIX = 'dsh-resource://subagentchat/session/'
    const HEADER = { 'x-dsh-side-chat': '1' }

    const zh = {
      action: '侧边对话',
      actionTitle: '侧边对话：默认空白；需要时再完整继承上下文',
      tabTitle: '侧边对话',
      guideTitle: '侧边对话',
      guideDescription: '默认空白省 token；需要时再完整继承上下文',
      heading: '侧边对话',
      badge: '临时',
      intro: '默认创建空白侧聊，不继承主会话历史；需要上下文时切换到“完整继承”。',
      model: '模型',
      effort: '推理',
      followModel: '跟随主会话',
      chooseModel: '选择模型',
      effortDefault: '默认',
      effortNone: '无推理等级',
      modelsLoading: '读取模型…',
      modelsFailed: '模型列表读取失败',
      modelsEmpty: '没有可用模型；将跟随主会话',
      context: '上下文',
      contextBlank: '空白（省 token）',
      contextFull: '完整继承',
      contextBlankHint: '不继承主会话历史，首轮最便宜。',
      contextFullHint: '会复制主会话最近完成的历史；长会话可能产生高额输入 token。',
      contextEstimate: '预计复制约 {tokens} tokens',
      modelSelectFailed: '模型切换失败',
      placeholder: '问一个不会打断主任务的问题…',
      send: '开始对话',
      starting: '正在创建侧边对话…',
      enterHint: 'Enter 发送 · Shift+Enter 换行',
      note: '只读约束在隐藏 system prompt 中；关闭标签会停止并归档。默认空白侧聊不继承主会话历史。',
      startFailed: '创建侧边对话失败',
      openFailed: '子会话已创建，但原生聊天页无法打开；已在后台停止它。',
      metaFailed: '无法读取插件版本',
    }

    const en = {
      action: 'Side chat',
      actionTitle: 'Side chat: blank by default, with optional full context inheritance',
      tabTitle: 'Side chat',
      guideTitle: 'Side chat',
      guideDescription: 'Blank by default to save tokens; inherit context only when needed',
      heading: 'Side chat',
      badge: 'Temporary',
      intro: 'Creates a blank side chat by default. Switch to full inheritance when it needs the main conversation context.',
      model: 'Model',
      effort: 'Reasoning',
      followModel: 'Follow main session',
      chooseModel: 'Select model',
      effortDefault: 'Default',
      effortNone: 'No reasoning levels',
      modelsLoading: 'Loading models…',
      modelsFailed: 'Could not load models',
      modelsEmpty: 'No models available; the main-session model will be used',
      context: 'Context',
      contextBlank: 'Blank (save tokens)',
      contextFull: 'Full inheritance',
      contextBlankHint: 'Inherits no main-conversation history; cheapest first turn.',
      contextFullHint: 'Copies the main conversation history; long sessions can cost significantly more input tokens.',
      contextEstimate: 'About {tokens} tokens will be copied',
      modelSelectFailed: 'Could not switch model',
      placeholder: 'Ask a question without interrupting the main task…',
      send: 'Start chat',
      starting: 'Creating side chat…',
      enterHint: 'Enter to send · Shift+Enter for a new line',
      note: 'Read-only policy lives in a hidden system prompt; closing the tab stops and archives. Blank side chats inherit no main-conversation history.',
      startFailed: 'Could not start the side chat',
      openFailed: 'The child session was created, but its native chat tab could not open; it was stopped.',
      metaFailed: 'Could not read the plugin version',
    }

    let cachedInfo
    let cachedModels
    let modelsPromise

    function buildSideChatAddress(parentSessionId, childSessionId) {
      const query = new URLSearchParams({
        parent: parentSessionId,
        mode: 'continuable',
        sidechat: '1',
      })
      return `${ADDRESS_PREFIX}${encodeURIComponent(childSessionId)}?${query}`
    }

    function parseSideChatAddress(value) {
      if (typeof value !== 'string') return undefined
      let url
      try {
        url = new URL(value)
      } catch {
        return undefined
      }
      if (url.protocol !== 'dsh-resource:' || url.hostname.toLowerCase() !== 'subagentchat') {
        return undefined
      }
      const parts = url.pathname.split('/').filter(Boolean)
      if (parts.length !== 2 || parts[0] !== 'session') return undefined
      if (url.searchParams.get('sidechat') !== '1') return undefined
      const parentSessionId = url.searchParams.get('parent')
      const mode = url.searchParams.get('mode')
      if (parentSessionId === null || parentSessionId === '' || mode !== 'continuable') {
        return undefined
      }
      let childSessionId
      try {
        childSessionId = decodeURIComponent(parts[1])
      } catch {
        return undefined
      }
      if (childSessionId === '') return undefined
      return { parentSessionId, childSessionId, mode }
    }

    async function request(path, body) {
      const response = await fetch('/side-chat' + path, {
        method: 'POST',
        headers: { ...HEADER, 'content-type': 'application/json' },
        body: JSON.stringify(body ?? {}),
      })
      const text = await response.text()
      let data
      try {
        data = JSON.parse(text)
      } catch {
        data = { error: text }
      }
      if (!response.ok) {
        throw new Error(data?.error ?? '侧边对话请求失败')
      }
      return data
    }

    async function beginSideChat({ parentSessionId, prompt, tab, selection, contextMode }) {
      if (tab === undefined) throw new Error('侧边栏标签信息不可用')
      const started = await request('/start', {
        parentSessionId,
        prompt,
        contextMode: contextMode ?? 'blank',
        ...(selection === null || selection === undefined ? {} : { selection }),
      })
      const childId = String(started.childId)
      try {
        tab.actions.openResource(buildSideChatAddress(parentSessionId, childId), {
          replaceTab: true,
        })
      } catch (reason) {
        await request('/end', { parentSessionId, childSessionId: childId }).catch(() => {})
        const error = new Error(String(reason?.message ?? reason))
        error.childId = childId
        throw error
      }
      // Replacing the launcher already removed it; a reveal of an existing tab
      // leaves it in place, so closing here is a no-op in one case and cleanup
      // in the other. A close failure must not stop a visible child.
      try {
        tab.actions.close()
      } catch {}
      return started
    }

    async function loadActive(parentSessionId) {
      const query = new URLSearchParams({ parentSessionId })
      const response = await fetch('/side-chat/active?' + query, { headers: HEADER })
      if (!response.ok) throw new Error('side-chat active request failed')
      const value = await response.json()
      return typeof value?.childId === 'string' && value.childId !== '' ? value.childId : null
    }

    async function loadInfo() {
      if (cachedInfo !== undefined) return cachedInfo
      const response = await fetch('/side-chat/info', { headers: HEADER })
      if (!response.ok) throw new Error('side-chat info request failed')
      cachedInfo = await response.json()
      return cachedInfo
    }

    async function loadModels() {
      if (cachedModels !== undefined) return cachedModels
      if (modelsPromise !== undefined) return modelsPromise
      modelsPromise = fetch('/side-chat/models', { headers: HEADER })
        .then(async (response) => {
          if (!response.ok) throw new Error('side-chat models request failed')
          const value = await response.json()
          if (!Array.isArray(value?.providers)) throw new Error('side-chat models response is invalid')
          cachedModels = value
          return value
        })
        .catch((error) => {
          modelsPromise = undefined
          throw error
        })
      return modelsPromise
    }

    function encodeModel(provider, model) {
      return JSON.stringify([provider, model])
    }

    function decodeModel(value) {
      try {
        const parsed = JSON.parse(value)
        if (
          Array.isArray(parsed) &&
          parsed.length === 2 &&
          typeof parsed[0] === 'string' &&
          typeof parsed[1] === 'string'
        ) {
          return { provider: parsed[0], model: parsed[1] }
        }
      } catch {}
      return null
    }

    function findModel(catalog, selection) {
      if (selection == null || catalog === undefined) return undefined
      const provider = catalog.providers.find((item) => item.id === selection.provider)
      return provider?.models.find((item) => item.id === selection.model)
    }

    function SideChatIcon({ size = 16, className } = {}) {
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 16 16',
          fill: 'none',
          className,
          'aria-hidden': 'true',
          focusable: 'false',
        },
        h('path', {
          d: 'M3.2 3h9.6c.99 0 1.8.81 1.8 1.8v5.4c0 .99-.81 1.8-1.8 1.8H7.6L4.1 14.4V12H3.2c-.99 0-1.8-.81-1.8-1.8V4.8C1.4 3.81 2.21 3 3.2 3Z',
          stroke: 'currentColor',
          strokeWidth: 1.25,
          strokeLinejoin: 'round',
        }),
        h('rect', {
          x: 9.3,
          y: 4.7,
          width: 3.4,
          height: 5,
          rx: 0.8,
          fill: 'currentColor',
          opacity: 0.22,
        }),
        h('path', {
          d: 'M9.1 4.5v5.5',
          stroke: 'currentColor',
          strokeWidth: 1,
          strokeLinecap: 'round',
          opacity: 0.55,
        }),
        h('circle', { cx: 4.15, cy: 7.35, r: 0.62, fill: 'currentColor' }),
        h('circle', { cx: 5.85, cy: 7.35, r: 0.62, fill: 'currentColor' }),
        h('circle', { cx: 7.55, cy: 7.35, r: 0.62, fill: 'currentColor' }),
      )
    }

    function HeaderAction({ sessionId }) {
      if (!sessionId) return null
      const open = () => {
        try {
          ctxRef.sidebarRight.openTab(TAB_KIND, { preferNewPane: false })
        } catch (error) {
          console.error('[dsh-side-chat] cannot open launcher', error)
        }
      }
      return h(
        'button',
        {
          type: 'button',
          className: 'dsh-side-chat-action',
          title: tRef('actionTitle'),
          'aria-label': tRef('action'),
          onClick: open,
        },
        h(SideChatIcon),
      )
    }

    // Components close over the plugin context and translator. Both are set
    // during apply, before any slot factory can render.
    let ctxRef
    let tRef = (key) => key

    function ModelPicker({ catalog, selection, allowInherit, compact, disabled, onSelect }) {
      const providers = catalog?.providers ?? []
      const current = selection == null ? '' : encodeModel(selection.provider, selection.model)
      const selectedModel = findModel(catalog, selection)
      const efforts = selectedModel?.efforts ?? []
      const defaultEffort = selectedModel?.defaultEffort
      const defaultName = efforts.find((effort) => effort.id === defaultEffort)?.name
      const effortValue =
        selection?.reasoningEffort !== undefined &&
        efforts.some((effort) => effort.id === selection.reasoningEffort)
          ? selection.reasoningEffort
          : ''

      const pickModel = (event) => {
        const decoded = decodeModel(event.target.value)
        onSelect(decoded === null ? null : { provider: decoded.provider, model: decoded.model })
      }
      const pickEffort = (event) => {
        if (selection == null) return
        const reasoningEffort = event.target.value
        onSelect({
          provider: selection.provider,
          model: selection.model,
          ...(reasoningEffort === '' ? {} : { reasoningEffort }),
        })
      }

      return h(
        'div',
        {
          className: `dsh-side-chat-model-controls${compact ? ' compact' : ''}`,
        },
        h(
          'select',
          {
            className: 'dsh-side-chat-select',
            value: current,
            disabled,
            'aria-label': tRef('model'),
            onChange: pickModel,
          },
          h(
            'option',
            { value: '' },
            allowInherit ? tRef('followModel') : tRef('chooseModel'),
          ),
          providers.map((provider) =>
            h(
              'optgroup',
              { key: provider.id, label: provider.name },
              provider.models.map((model) =>
                h(
                  'option',
                  { key: `${provider.id}\u0000${model.id}`, value: encodeModel(provider.id, model.id) },
                  model.name,
                ),
              ),
            ),
          ),
        ),
        h(
          'select',
          {
            className: 'dsh-side-chat-select effort',
            value: effortValue,
            disabled: disabled || selection == null || efforts.length === 0,
            'aria-label': tRef('effort'),
            onChange: pickEffort,
          },
          h(
            'option',
            { value: '' },
            defaultName === undefined
              ? tRef('effortDefault')
              : `${tRef('effortDefault')} · ${defaultName}`,
          ),
          efforts.map((effort) => h('option', { key: effort.id, value: effort.id }, effort.name)),
        ),
      )
    }

    function Launcher({ sessionId, useTabInfo, useProjection }) {
      const info = typeof useTabInfo === 'function' ? useTabInfo() : undefined
      const [draft, setDraft] = React.useState('')
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState(null)
      const [meta, setMeta] = React.useState(undefined)
      const [catalog, setCatalog] = React.useState(undefined)
      const [modelsError, setModelsError] = React.useState(null)
      const [choice, setChoice] = React.useState(null)
      const [inheritContext, setInheritContext] = React.useState(false)
      const inputRef = React.useRef(null)
      const aliveRef = React.useRef(true)
      const timeline = typeof useProjection === 'function'
        ? useProjection('contextTimeline')
        : undefined
      const inheritedTokens =
        typeof timeline?.requests?.at(-1)?.prompt === 'number'
          ? timeline.requests.at(-1).prompt
          : null

      React.useEffect(() => {
        inputRef.current?.focus?.()
        return () => {
          aliveRef.current = false
        }
      }, [])

      React.useEffect(() => {
        let cancelled = false
        loadInfo()
          .then((value) => {
            if (!cancelled && aliveRef.current) setMeta(value)
          })
          .catch(() => {})
        return () => {
          cancelled = true
        }
      }, [])

      React.useEffect(() => {
        let cancelled = false
        loadModels()
          .then((value) => {
            if (!cancelled && aliveRef.current) setCatalog(value)
          })
          .catch((reason) => {
            if (!cancelled && aliveRef.current) {
              setModelsError(String(reason?.message ?? reason))
            }
          })
        return () => {
          cancelled = true
        }
      }, [])

      React.useEffect(() => {
        if (!sessionId) return undefined
        let cancelled = false
        loadActive(sessionId)
          .then((childId) => {
            if (cancelled || childId === null || !aliveRef.current) return
            const tab = info?.tab
            if (tab === undefined) return
            tab.actions.openResource(buildSideChatAddress(sessionId, childId), {
              replaceTab: true,
            })
            tab.actions.close()
          })
          .catch(() => {})
        return () => {
          cancelled = true
        }
      }, [sessionId])

      const start = async () => {
        const prompt = draft.trim()
        if (prompt === '' || busy || !sessionId) return
        setBusy(true)
        setError(null)
        try {
          await beginSideChat({
            parentSessionId: sessionId,
            prompt,
            tab: info?.tab,
            selection: choice,
            contextMode: inheritContext ? 'full' : 'blank',
          })
        } catch (reason) {
          if (aliveRef.current) {
            setBusy(false)
            const prefix = reason?.childId === undefined ? 'startFailed' : 'openFailed'
            setError(`${tRef(prefix)}：${String(reason?.message ?? reason)}`)
          }
        }
      }

      const onKeyDown = (event) => {
        if (event.key !== 'Enter' || event.shiftKey) return
        if (event.nativeEvent?.isComposing === true) return
        event.preventDefault()
        void start()
      }

      const version = meta?.version
      const commit = meta?.commit
      const versionText = version === undefined ? null : `v${version}${commit ? ` · ${commit}` : ''}`

      return h(
        'div',
        { className: 'dsh-side-chat-launcher' },
        h(
          'div',
          { className: 'dsh-side-chat-heading' },
          h('span', { className: 'dsh-side-chat-mark' }, h(SideChatIcon)),
          h('h2', { className: 'dsh-side-chat-title' }, tRef('heading')),
          h('span', { className: 'dsh-side-chat-badge' }, tRef('badge')),
        ),
        h('p', { className: 'dsh-side-chat-intro' }, tRef('intro')),
        h(
          'div',
          { className: 'dsh-side-chat-context-section' },
          h(
            'div',
            { className: 'dsh-side-chat-model-heading' },
            h('span', null, tRef('context')),
          ),
          h(
            'div',
            { className: 'dsh-side-chat-context-options' },
            h(
              'label',
              null,
              h('input', {
                type: 'radio',
                name: 'dsh-side-chat-context',
                checked: !inheritContext,
                onChange: () => setInheritContext(false),
              }),
              h('span', null, tRef('contextBlank')),
            ),
            h(
              'label',
              null,
              h('input', {
                type: 'radio',
                name: 'dsh-side-chat-context',
                checked: inheritContext,
                onChange: () => setInheritContext(true),
              }),
              h('span', null, tRef('contextFull')),
            ),
          ),
          h(
            'p',
            {
              className: `dsh-side-chat-context-hint${inheritContext ? ' warning' : ''}`,
            },
            inheritContext ? tRef('contextFullHint') : tRef('contextBlankHint'),
          ),
          inheritContext && inheritedTokens !== null
            ? h(
                'p',
                { className: 'dsh-side-chat-context-estimate' },
                tRef('contextEstimate').replace('{tokens}', inheritedTokens.toLocaleString()),
              )
            : null,
        ),
        h(
          'div',
          { className: 'dsh-side-chat-model-section' },
          h(
            'div',
            { className: 'dsh-side-chat-model-heading' },
            h('span', null, tRef('model')),
            h('span', { className: 'dsh-side-chat-model-effort-label' }, tRef('effort')),
          ),
          h(ModelPicker, {
            catalog,
            selection: choice,
            allowInherit: true,
            compact: false,
            disabled: busy || catalog === undefined,
            onSelect: setChoice,
          }),
          catalog === undefined && modelsError === null
            ? h('span', { className: 'dsh-side-chat-model-status' }, tRef('modelsLoading'))
            : null,
          catalog !== undefined && catalog.providers.length === 0
            ? h('span', { className: 'dsh-side-chat-model-status' }, tRef('modelsEmpty'))
            : null,
          modelsError === null
            ? null
            : h(
                'span',
                { className: 'dsh-side-chat-model-error', title: modelsError },
                tRef('modelsFailed'),
              ),
        ),
        h(
          'div',
          { className: 'dsh-side-chat-editor' },
          h('textarea', {
            ref: inputRef,
            className: 'dsh-side-chat-input',
            value: draft,
            maxLength: 32000,
            placeholder: tRef('placeholder'),
            onChange: (event) => setDraft(event.target.value),
            onKeyDown,
            disabled: busy,
          }),
          h(
            'div',
            { className: 'dsh-side-chat-actions' },
            h('span', { className: 'dsh-side-chat-hint' }, tRef('enterHint')),
            h(
              'button',
              {
                type: 'button',
                className: 'dsh-side-chat-primary',
                disabled: busy || draft.trim() === '' || !sessionId,
                onClick: () => void start(),
              },
              busy ? tRef('starting') : tRef('send'),
            ),
          ),
        ),
        error === null ? null : h('div', { className: 'dsh-side-chat-error', role: 'alert' }, error),
        h(
          'div',
          { className: 'dsh-side-chat-footer' },
          h('p', null, tRef('note')),
          versionText === null ? null : h('span', { className: 'dsh-side-chat-version' }, versionText),
        ),
      )
    }

    function SideChatModelControl({ sessionId, useSession, useSessions, useProjection }) {
      const subagent = useSession((snapshot) => snapshot.subagent)
      const label = useSessions(
        (state) => state.byId[sessionId]?.projectionValues?.subagent?.label,
      )
      const projected = useProjection('modelSelection')
      const isSideChat =
        subagent !== null &&
        subagent !== undefined &&
        subagent.address.mode === 'continuable' &&
        label === '侧边对话'
      const [catalog, setCatalog] = React.useState(undefined)
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState(null)
      const [local, setLocal] = React.useState(null)

      React.useEffect(() => {
        if (!isSideChat) return undefined
        let cancelled = false
        loadModels()
          .then((value) => {
            if (!cancelled) setCatalog(value)
          })
          .catch((reason) => {
            if (!cancelled) setError(String(reason?.message ?? reason))
          })
        return () => {
          cancelled = true
        }
      }, [isSideChat])

      const projectedSelection = projected?.next ?? projected?.lastUsed ?? null
      const current = local ?? projectedSelection

      const sameSelection = (left, right) =>
        left != null &&
        right != null &&
        left.provider === right.provider &&
        left.model === right.model &&
        (left.reasoningEffort ?? '') === (right.reasoningEffort ?? '')

      React.useEffect(() => {
        if (local !== null && sameSelection(local, projectedSelection)) setLocal(null)
      }, [projectedSelection, local])

      const change = async (selection) => {
        if (subagent === null || subagent === undefined || selection === null) return
        const previous = local
        setLocal(selection)
        setBusy(true)
        setError(null)
        try {
          await request('/select-model', {
            parentSessionId: subagent.address.parentSessionId,
            childSessionId: sessionId,
            selection,
          })
        } catch (reason) {
          setLocal(previous)
          setError(String(reason?.message ?? reason))
        } finally {
          setBusy(false)
        }
      }

      if (!isSideChat) return null
      return h(
        'div',
        { className: 'dsh-side-chat-composer-model' },
        h(ModelPicker, {
          catalog,
          selection: current,
          allowInherit: false,
          compact: true,
          disabled: busy || catalog === undefined,
          onSelect: (selection) => {
            if (selection !== null) void change(selection)
          },
        }),
        error === null
          ? null
          : h(
              'span',
              {
                className: 'dsh-side-chat-composer-model-error',
                title: error,
                role: 'status',
              },
              '!',
            ),
      )
    }

    function Title() {
      return h(
        'span',
        { className: 'dsh-side-chat-tab-title' },
        h(SideChatIcon, { size: 13 }),
        tRef('tabTitle'),
      )
    }

    const STYLE_ID = 'dsh-side-chat-style'

    function installStyles() {
      if (typeof document === 'undefined') return () => {}
      if (document.querySelector(`style[data-plugin="${STYLE_ID}"]`) !== null) return () => {}
      const style = document.createElement('style')
      style.dataset.plugin = STYLE_ID
      style.textContent = `
.dsh-side-chat-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
  font: inherit;
}
.dsh-side-chat-action:hover {
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-primary);
}
.dsh-side-chat-action:focus-visible,
.dsh-side-chat-primary:focus-visible,
.dsh-side-chat-input:focus-visible,
.dsh-side-chat-select:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 2px;
}
.dsh-side-chat-launcher {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 12px;
  height: 100%;
  min-height: 0;
  padding: 16px;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
  font-size: 13px;
}
.dsh-side-chat-heading {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}
.dsh-side-chat-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 7px;
  color: var(--dsw-alias-brand-primary);
  background: var(--dsw-alias-bg-layer-1);
}
.dsh-side-chat-tab-title {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}
.dsh-side-chat-tab-title svg {
  flex: none;
}
.dsh-side-chat-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.3;
}
.dsh-side-chat-badge {
  padding: 1px 6px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 999px;
  color: var(--dsw-alias-label-secondary);
  font-size: 10.5px;
  line-height: 1.5;
}
.dsh-side-chat-intro {
  margin: 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 1.55;
  flex: none;
}
.dsh-side-chat-context-section {
  display: flex;
  flex-direction: column;
  gap: 5px;
  flex: none;
}
.dsh-side-chat-context-options {
  display: flex;
  gap: 14px;
  flex-wrap: wrap;
  color: var(--dsw-alias-label-primary);
  font-size: 11.5px;
}
.dsh-side-chat-context-options label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
}
.dsh-side-chat-context-options input {
  accent-color: var(--dsw-alias-brand-primary);
}
.dsh-side-chat-context-hint,
.dsh-side-chat-context-estimate {
  margin: 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 10.5px;
  line-height: 1.45;
}
.dsh-side-chat-context-hint.warning {
  color: var(--dsw-alias-state-warn-primary);
}
.dsh-side-chat-context-estimate {
  color: var(--dsw-alias-state-warn-primary);
  font-variant-numeric: tabular-nums;
}
.dsh-side-chat-model-section {
  display: flex;
  flex-direction: column;
  gap: 5px;
  flex: none;
}
.dsh-side-chat-model-heading {
  display: flex;
  align-items: baseline;
  gap: 12px;
  color: var(--dsw-alias-label-secondary);
  font-size: 10.5px;
}
.dsh-side-chat-model-controls {
  display: flex;
  gap: 6px;
  min-width: 0;
}
.dsh-side-chat-select {
  box-sizing: border-box;
  flex: 1 1 0;
  min-width: 0;
  height: 28px;
  padding: 0 6px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 11px;
}
.dsh-side-chat-select.effort {
  flex: 0 1 96px;
}
.dsh-side-chat-select:disabled {
  opacity: 0.55;
}
.dsh-side-chat-model-status,
.dsh-side-chat-model-error {
  color: var(--dsw-alias-label-secondary);
  font-size: 10.5px;
  line-height: 1.4;
}
.dsh-side-chat-model-error {
  color: var(--dsw-alias-state-error-primary);
}
.dsh-side-chat-composer-model {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  max-width: 230px;
}
.dsh-side-chat-composer-model .dsh-side-chat-model-controls {
  gap: 4px;
}
.dsh-side-chat-composer-model .dsh-side-chat-select {
  height: 22px;
  padding: 0 4px;
  font-size: 10.5px;
}
.dsh-side-chat-composer-model .dsh-side-chat-select.effort {
  flex-basis: 76px;
}
.dsh-side-chat-composer-model-error {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 15px;
  height: 15px;
  border: 1px solid var(--dsw-alias-state-error-primary);
  border-radius: 999px;
  color: var(--dsw-alias-state-error-primary);
  font-size: 10px;
  font-weight: 700;
  flex: none;
  cursor: help;
}
.dsh-side-chat-editor {
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex: 1;
  min-height: 0;
}
.dsh-side-chat-input {
  box-sizing: border-box;
  flex: 1;
  min-height: 120px;
  resize: none;
  padding: 10px 11px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  line-height: 1.55;
}
.dsh-side-chat-input::placeholder {
  color: var(--dsw-alias-label-secondary);
}
.dsh-side-chat-input:disabled {
  opacity: 0.65;
}
.dsh-side-chat-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex: none;
}
.dsh-side-chat-hint {
  color: var(--dsw-alias-label-secondary);
  font-size: 10.5px;
}
.dsh-side-chat-primary {
  flex: none;
  padding: 5px 12px;
  border: 1px solid var(--dsw-alias-brand-primary);
  border-radius: 7px;
  background: transparent;
  color: var(--dsw-alias-brand-primary);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.dsh-side-chat-primary:hover:enabled {
  background: var(--dsw-alias-bg-layer-2);
}
.dsh-side-chat-primary:disabled {
  opacity: 0.45;
  cursor: default;
}
.dsh-side-chat-error {
  padding: 8px 10px;
  border: 1px solid var(--dsw-alias-state-error-primary);
  border-radius: 7px;
  color: var(--dsw-alias-state-error-primary);
  font-size: 12px;
  line-height: 1.5;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  flex: none;
}
.dsh-side-chat-footer {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  margin-top: auto;
  padding-top: 10px;
  border-top: 1px solid var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-secondary);
  font-size: 10.5px;
  line-height: 1.5;
  flex: none;
}
.dsh-side-chat-footer p {
  margin: 0;
}
.dsh-side-chat-version {
  flex: none;
  color: var(--dsw-alias-label-secondary);
  font-variant-numeric: tabular-nums;
}
`
      document.head.appendChild(style)
      return () => {
        style.remove()
      }
    }

    function registerCloseHandler(ctx) {
      try {
        return ctx.sidebarRight.registerCloseHandler(SUBAGENT_CHAT_KIND, (_sessionId, tab) => {
          const address = parseSideChatAddress(tab?.contentId)
          if (address === undefined) return
          void request('/end', {
            parentSessionId: address.parentSessionId,
            childSessionId: address.childSessionId,
          }).catch((error) => {
            console.warn('[dsh-side-chat] failed to stop side chat', error)
          })
        })
      } catch (error) {
        // shortcut: one handler per kind; revisit when DSH exposes a per-tab close hook.
        console.warn('[dsh-side-chat] native subagent chat already owns its close handler', error)
        return () => {}
      }
    }

    function apply(ctx) {
      ctxRef = ctx
      const t = ctx.locale.bind(NS)
      tRef = t

      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-side-chat: dictionaries')
      ctx.effect(installStyles, 'dsh-side-chat: styles')

      ctx.effect(
        () =>
          ctx.sidebarRightTabs.register({
            id: TAB_ID,
            kind: TAB_KIND,
            priority: 'extension',
            title: () => t('tabTitle'),
            guide: [
              {
                id: 'side-chat',
                order: 40,
                title: () => t('guideTitle'),
                description: () => t('guideDescription'),
                icon: SideChatIcon,
              },
            ],
          }),
        'dsh-side-chat: tab type',
      )

      ctx.effect(
        () =>
          ctx.slots.inject('sidebar.right.pane.tab', () =>
            ctx.slots.register(
              { name: 'sidebar.right.pane.tab', key: TAB_ID },
              Launcher,
            ),
          ),
        'dsh-side-chat: tab body',
      )

      ctx.effect(
        () =>
          ctx.slots.inject('sidebar.right.pane.tab.title', () =>
            ctx.slots.register(
              { name: 'sidebar.right.pane.tab.title', key: TAB_ID },
              Title,
            ),
          ),
        'dsh-side-chat: tab title',
      )

      ctx.effect(
        () =>
          ctx.slots.inject('conversation.session.header.actions', () =>
            ctx.slots.register(
              {
                name: 'conversation.session.header.actions',
                id: 'side-chat',
                order: 5,
              },
              HeaderAction,
            ),
          ),
        'dsh-side-chat: header action',
      )

      ctx.effect(
        () =>
          ctx.slots.inject('conversation.input.left', () =>
            ctx.slots.register(
              {
                name: 'conversation.input.left',
                id: 'side-chat-model',
                order: 20,
              },
              SideChatModelControl,
            ),
          ),
        'dsh-side-chat: composer model control',
      )

      ctx.effect(() => registerCloseHandler(ctx), 'dsh-side-chat: close handler')
    }

    const inject = ['slots', 'sidebarRightTabs', 'sidebarRight', 'locale']

    exports.apply = apply
    exports.inject = inject
    exports.__test = {
      beginSideChat,
      buildSideChatAddress,
      parseSideChatAddress,
      loadActive,
      Launcher,
      ModelPicker,
      SideChatModelControl,
      TAB_ID,
      TAB_KIND,
      SUBAGENT_CHAT_KIND,
    }
    return module.exports
  },
})
