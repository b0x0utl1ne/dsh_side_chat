import assert from 'node:assert/strict'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

let entry
globalThis.window = {
  __ModuleLoader__: {
    load(value) {
      entry = value
    },
  },
}

await import(pathToFileURL(new URL('../lib/client.js', import.meta.url).pathname).href + '?check=1')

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

test('apply registers the launcher type, body, title, guide, header action and close handler', () => {
  const { loaded, registered } = mount()
  assert.deepEqual(loaded.inject, ['slots', 'sidebarRightTabs', 'sidebarRight', 'locale'])

  const type = registered.get('type:dsh-side-chat')
  assert.equal(type.kind, 'sidechat-launcher')
  assert.equal(type.priority, 'extension')
  assert.equal(type.guide.length, 1)
  assert.equal(type.guide[0].id, 'side-chat')

  assert.equal(typeof registered.get('sidebar.right.pane.tab:dsh-side-chat'), 'function')
  assert.equal(typeof registered.get('sidebar.right.pane.tab.title:dsh-side-chat'), 'function')
  assert.equal(typeof registered.get('conversation.session.header.actions:side-chat'), 'function')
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
