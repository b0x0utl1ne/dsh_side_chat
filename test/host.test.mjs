import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildSideChatPrompt,
  createSideChatApi,
  MAX_PROMPT_CHARS,
} from '../lib/index.js'

function harness() {
  const calls = []
  const parent = { session: { id: 'parent-1' } }
  const agents = {
    get(id) {
      return id === 'parent-1' ? parent : undefined
    },
  }
  const subagents = {
    async startActivation(spec) {
      calls.push({ kind: 'start', spec })
      return {
        childId: 'child-1',
        messageId: 'message-1',
        result: Promise.resolve({ stopReason: 'completed' }),
      }
    },
    interrupt(childId, authority) {
      calls.push({ kind: 'interrupt', childId, authority })
    },
    async drainChildren(owner, childIds) {
      calls.push({ kind: 'drain', owner, childIds })
    },
  }
  const api = createSideChatApi({ agents, subagents })
  return { api, calls, parent }
}

test('start validates input and parent liveness', async () => {
  const { api } = harness()
  await assert.rejects(() => api('/start', {}), (error) => error.status === 400)
  await assert.rejects(
    () => api('/start', { parentSessionId: 'parent-1', prompt: '   ' }),
    (error) => error.status === 400,
  )
  await assert.rejects(
    () => api('/start', { parentSessionId: 'missing', prompt: 'hello' }),
    (error) => error.status === 404,
  )
  await assert.rejects(
    () => api('/start', { parentSessionId: 'parent-1', prompt: 'x'.repeat(MAX_PROMPT_CHARS + 1) }),
    (error) => error.status === 413,
  )
})

test('start creates a caller-delivery fork with the read-only policy', async () => {
  const { api, calls, parent } = harness()
  const result = await api('/start', { parentSessionId: 'parent-1', prompt: '为什么这里用队列？' })
  assert.deepEqual(result, { ok: true, parentSessionId: 'parent-1', childId: 'child-1' })
  assert.equal(calls.length, 1)
  const { spec } = calls[0]
  assert.equal(spec.provider, 'fork')
  assert.equal(spec.delivery, 'caller')
  assert.equal(spec.label, '侧边对话')
  assert.equal(spec.request.parent, parent)
  assert.equal(spec.request.prompt.length, 1)
  assert.equal(spec.request.prompt[0].type, 'text')
  assert.match(spec.request.prompt[0].text, /只读参考/)
  assert.match(spec.request.prompt[0].text, /为什么这里用队列/)
  assert.equal(spec.signal.aborted, false)
})

test('end interrupts and drains the exact child', async () => {
  const { api, calls, parent } = harness()
  const result = await api('/end', { parentSessionId: 'parent-1', childSessionId: 'child-1' })
  assert.deepEqual(result, { ok: true, drained: true })
  assert.deepEqual(calls[0], {
    kind: 'interrupt',
    childId: 'child-1',
    authority: { kind: 'user', parentSessionId: 'parent-1' },
  })
  assert.deepEqual(calls[1], { kind: 'drain', owner: parent, childIds: ['child-1'] })
})

test('end is best effort when the parent is no longer live', async () => {
  const { api, calls } = harness()
  const result = await api('/end', { parentSessionId: 'missing', childSessionId: 'child-1' })
  assert.deepEqual(result, { ok: true, drained: false })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].kind, 'interrupt')
})

test('prompt builder keeps the policy out of the user text shape', () => {
  const text = buildSideChatPrompt('  hello  ')
  assert.match(text, /^\[侧边对话\]/)
  assert.match(text, /hello/)
  assert.match(text, /不要请求扩大权限/)
})

test('info reads the package version and tolerates a missing git tag', async () => {
  const { api } = harness()
  const info = await api('/info')
  assert.equal(info.version, '0.1.0')
  assert.ok(info.commit === null || typeof info.commit === 'string')
  assert.equal(typeof info.dirty, 'boolean')
})
