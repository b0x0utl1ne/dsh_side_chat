import assert from 'node:assert/strict'
import test from 'node:test'

let entry
globalThis.window = {
  __ModuleLoader__: {
    load(value) {
      entry = value
    },
  },
}

await import(new URL('../lib/client.js', import.meta.url).href + '?check=1')

test('bundle registers the expected factory id', () => {
  assert.equal(entry.id, 'dsh-side-chat')
  assert.equal(typeof entry.factory, 'function')
})

function mount() {
  const registered = new Map()
  const ctx = {
    effect(fn) {
      fn()
    },
    locale: {
      register: (ns, dicts) => {
        registered.set(`locale:${ns}`, dicts)
        return () => {}
      },
      bind: () => (key) => key,
    },
    slots: {
      inject(_name, fn) {
        return fn()
      },
      register(registration, component) {
        registered.set(`${registration.name}:${registration.key ?? registration.id}`, component)
        return () => {}
      },
    },
    sidebarRightTabs: {
      register(definition) {
        registered.set(`type:${definition.id}`, definition)
        return () => {}
      },
    },
    sidebarRight: {
      registerCloseHandler(kind, handler) {
        registered.set(`close:${kind}`, handler)
        return () => {}
      },
    },
  }
  const loaded = entry.factory((name) => {
    if (name === 'react') {
      return {
        createElement: (type, props, ...children) => ({ type, props, children }),
        useState: (value) => [value, () => {}],
        useEffect: () => {},
        useRef: (value) => ({ current: value }),
        Fragment: 'Fragment',
      }
    }
    throw new Error(`unexpected require: ${name}`)
  })
  loaded.apply(ctx)
  return { loaded, registered }
}

test('apply registers the launcher type, body, title, guide and close handler', () => {
  const { loaded, registered } = mount()
  assert.deepEqual(loaded.inject, ['slots', 'sidebarRightTabs', 'sidebarRight', 'locale'])

  const type = registered.get('type:dsh-side-chat')
  assert.equal(type.kind, 'sidechat-launcher')
  assert.equal(type.priority, 'extension')
  assert.equal(type.guide.length, 1)
  assert.equal(type.guide[0].id, 'side-chat')
  assert.equal(typeof type.guide[0].icon, 'function')
  const guideIcon = type.guide[0].icon({ size: 16 })
  assert.equal(guideIcon.type, 'svg')
  assert.equal(guideIcon.props.width, 16)

  assert.equal(typeof registered.get('sidebar.right.pane.tab:dsh-side-chat'), 'function')
  assert.equal(typeof registered.get('sidebar.right.pane.tab.title:dsh-side-chat'), 'function')
  assert.equal(typeof registered.get('conversation.input.left:side-chat-model'), 'function')
  // The title-bar entry was removed on purpose: the right sidebar guide card is the only entry.
  assert.equal(registered.has('conversation.session.header.actions:side-chat'), false)
  assert.equal(typeof registered.get('close:subagentchat'), 'function')
})

test('side-chat address round-trips and carries the marker', () => {
  const { loaded } = mount()
  const address = loaded.__test.buildSideChatAddress('parent-1', 'child/1')
  assert.match(address, /^dsh-resource:\/\/subagentchat\/session\//)
  assert.match(address, /sidechat=1/)
  assert.deepEqual(loaded.__test.parseSideChatAddress(address), {
    parentSessionId: 'parent-1',
    childSessionId: 'child/1',
    mode: 'continuable',
  })
})

test('native subagent addresses without the marker are rejected', () => {
  const { loaded } = mount()
  const native = 'dsh-resource://subagentchat/session/child-1?parent=parent-1&mode=continuable'
  assert.equal(loaded.__test.parseSideChatAddress(native), undefined)
  assert.equal(loaded.__test.parseSideChatAddress('dsh-resource://other/session/x?sidechat=1'), undefined)
  assert.equal(loaded.__test.parseSideChatAddress('not a url'), undefined)
})

test('close handler ignores native subagent chat tabs', async () => {
  const { registered } = mount()
  const close = registered.get('close:subagentchat')
  let stopped = false
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => {
    stopped = true
    return { ok: true, text: async () => '{"ok":true}' }
  }
  try {
    await close('parent-1', {
      contentId: 'dsh-resource://subagentchat/session/child-1?parent=parent-1&mode=continuable',
    })
    assert.equal(stopped, false)
    await close('parent-1', {
      contentId: 'dsh-resource://subagentchat/session/child-1?parent=parent-1&mode=continuable&sidechat=1',
    })
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(stopped, true)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('beginSideChat starts, opens the native tab with replaceTab, and closes the launcher', async () => {
  const { loaded } = mount()
  const calls = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) })
    return { ok: true, text: async () => JSON.stringify({ ok: true, childId: 'child-9' }) }
  }
  const opened = []
  let closed = 0
  try {
    const result = await loaded.__test.beginSideChat({
      parentSessionId: 'parent-9',
      prompt: '为什么？',
      contextMode: 'blank',
      tab: {
        actions: {
          openResource: (address, options) => opened.push({ address, options }),
          close: () => {
            closed += 1
          },
        },
      },
    })
    assert.equal(result.childId, 'child-9')
    assert.deepEqual(calls, [
      {
        url: '/side-chat/start',
        body: { parentSessionId: 'parent-9', prompt: '为什么？', contextMode: 'blank' },
      },
    ])
    assert.equal(opened.length, 1)
    assert.deepEqual(opened[0].options, { replaceTab: true })
    assert.deepEqual(loaded.__test.parseSideChatAddress(opened[0].address), {
      parentSessionId: 'parent-9',
      childSessionId: 'child-9',
      mode: 'continuable',
    })
    assert.equal(closed, 1)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('beginSideChat ends a created child when the native tab cannot open', async () => {
  const { loaded } = mount()
  const calls = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) })
    return { ok: true, text: async () => JSON.stringify({ ok: true, childId: 'child-10' }) }
  }
  try {
    await assert.rejects(
      () =>
        loaded.__test.beginSideChat({
          parentSessionId: 'parent-10',
          prompt: 'test',
          tab: {
            actions: {
              openResource: () => {
                throw new Error('no native tab')
              },
              close: () => {},
            },
          },
        }),
      (error) => error.childId === 'child-10' && /no native tab/.test(error.message),
    )
    assert.deepEqual(calls.map((call) => call.url), ['/side-chat/start', '/side-chat/end'])
    assert.deepEqual(calls[1].body, {
      parentSessionId: 'parent-10',
      childSessionId: 'child-10',
    })
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('beginSideChat does not create a child without tab information', async () => {
  const { loaded } = mount()
  const originalFetch = globalThis.fetch
  let fetched = false
  globalThis.fetch = async () => {
    fetched = true
    throw new Error('should not fetch')
  }
  try {
    await assert.rejects(
      () =>
        loaded.__test.beginSideChat({
          parentSessionId: 'parent-11',
          prompt: 'test',
          tab: undefined,
        }),
      /侧边栏标签信息不可用/,
    )
    assert.equal(fetched, false)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Launcher renders its editor without touching a browser DOM', () => {
  const fakeReact = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
    useRef: (initial) => ({ current: initial }),
    Fragment: 'Fragment',
  }
  const registered = new Map()
  const ctx = {
    effect(fn) {
      fn()
    },
    locale: {
      register: () => () => {},
      bind: () => (key) => key,
    },
    slots: {
      inject(_name, fn) {
        return fn()
      },
      register: (registration) => {
        registered.set(registration.name, true)
        return () => {}
      },
    },
    sidebarRightTabs: { register: () => () => {} },
    sidebarRight: { registerCloseHandler: () => () => {} },
  }
  const loaded = entry.factory((name) => {
    if (name === 'react') return fakeReact
    throw new Error(`unexpected require: ${name}`)
  })
  loaded.apply(ctx)
  const tree = loaded.__test.Launcher({
    sessionId: 'parent-render',
    useTabInfo: () => ({
      tab: { id: 'tab-1', actions: { openResource: () => {}, close: () => {} } },
      panel: { id: 'pane-1' },
    }),
  })
  assert.equal(tree.props.className, 'dsh-side-chat-launcher')
  const flat = []
  const visit = (node) => {
    if (node === null || node === undefined) return
    if (typeof node === 'string') {
      flat.push(node)
      return
    }
    if (Array.isArray(node)) {
      for (const child of node) visit(child)
      return
    }
    flat.push(node.type)
    for (const child of node.children ?? []) visit(child)
  }
  visit(tree)
  assert.ok(flat.includes('textarea'))
  assert.ok(flat.includes('button'))
  assert.ok(flat.includes('heading'))
})

test('beginSideChat sends an explicit model selection', async () => {
  const { loaded } = mount()
  const calls = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) })
    return { ok: true, text: async () => JSON.stringify({ ok: true, childId: 'child-12' }) }
  }
  try {
    await loaded.__test.beginSideChat({
      parentSessionId: 'parent-12',
      prompt: 'hello',
      contextMode: 'full',
      selection: { provider: 'provider-1', model: 'model-1', reasoningEffort: 'high' },
      tab: {
        actions: { openResource: () => {}, close: () => {} },
      },
    })
    assert.deepEqual(calls[0].body, {
      parentSessionId: 'parent-12',
      prompt: 'hello',
      contextMode: 'full',
      selection: { provider: 'provider-1', model: 'model-1', reasoningEffort: 'high' },
    })
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('ModelPicker renders model groups and reasoning efforts', () => {
  const { loaded } = mount()
  const tree = loaded.__test.ModelPicker({
    catalog: {
      providers: [
        {
          id: 'provider-1',
          name: 'Provider One',
          models: [
            {
              id: 'model-1',
              name: 'Model One',
              efforts: [
                { id: 'low', name: 'Low' },
                { id: 'high', name: 'High' },
              ],
              defaultEffort: 'low',
            },
          ],
        },
      ],
    },
    selection: { provider: 'provider-1', model: 'model-1', reasoningEffort: 'high' },
    allowInherit: true,
    compact: false,
    disabled: false,
    onSelect: () => {},
  })
  const nodesOf = (node, type, out = []) => {
    if (node === null || node === undefined) return out
    if (Array.isArray(node)) {
      for (const child of node) nodesOf(child, type, out)
      return out
    }
    if (node.type === type) out.push(node)
    for (const child of node.children ?? []) nodesOf(child, type, out)
    return out
  }
  const selects = nodesOf(tree, 'select')
  assert.equal(selects.length, 2)
  assert.equal(selects[0].props.value, JSON.stringify(['provider-1', 'model-1']))
  const groups = nodesOf(selects[0], 'optgroup')
  assert.equal(groups.length, 1)
  assert.equal(groups[0].props.label, 'Provider One')
  assert.equal(nodesOf(groups[0], 'option')[0].children[0], 'Model One')
  assert.equal(selects[1].props.value, 'high')
  assert.equal(nodesOf(selects[1], 'option').length, 3)
})

test('loadActive returns an existing child id and null when none is active', async () => {
  const { loaded } = mount()
  const originalFetch = globalThis.fetch
  try {
    globalThis.fetch = async (url) => {
      assert.match(String(url), /\/side-chat\/active\?parentSessionId=parent-13/)
      return { ok: true, json: async () => ({ ok: true, childId: 'child-13' }) }
    }
    assert.equal(await loaded.__test.loadActive('parent-13'), 'child-13')
    globalThis.fetch = async () => ({ ok: true, json: async () => ({ ok: true, childId: null }) })
    assert.equal(await loaded.__test.loadActive('parent-13'), null)
  } finally {
    globalThis.fetch = originalFetch
  }
})
