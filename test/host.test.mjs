import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import {
  buildSideChatPrompt,
  createSideChatApi,
  MAX_PROMPT_CHARS,
} from '../lib/index.js'

function harness() {
  const calls = []
  const parent = { session: { id: 'parent-1' } }
  const child = {
    session: {
      header: { parentSession: 'parent-1', origin: 'subagent' },
    },
    model: {
      select(selection) {
        calls.push({ kind: 'select', selection })
      },
    },
  }
  const created = []
  const agents = {
    get(id) {
      if (id === 'parent-1') return parent
      if (id === 'child-1') return child
      return undefined
    },
    async resume({ resumeSessionId, parentAgent, agentOptions }) {
      if (resumeSessionId !== 'cold-child') throw new Error('unexpected resume')
      calls.push({ kind: 'resume', resumeSessionId, parentAgent, agentOptions })
      return {
        agent: {
          session: {
            header: { parentSession: 'parent-1', origin: 'subagent' },
          },
          model: {
            select(selection) {
              calls.push({ kind: 'select', selection })
            },
          },
        },
        async dispose() {
          calls.push({ kind: 'dispose' })
        },
      }
    },
  }
  const subagents = {
    async startActivation(spec) {
      calls.push({ kind: 'start', spec })
      const childId = spec.childId ?? 'child-1'
      if (spec.childId !== undefined) {
        for (const listener of created) {
          listener({
            agent: {
              id: spec.childId,
              model: {
                select(selection) {
                  calls.push({ kind: 'early-select', selection })
                },
              },
            },
          })
        }
      }
      return {
        childId,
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
  const llm = {
    listProviders: () => [{ id: 'provider-1', name: 'Provider One' }],
    async listModels() {
      return [{ id: 'model-1', name: 'Model One' }]
    },
    async resolveModelInfo() {
      return {
        reasoning: {
          efforts: [
            { id: 'low', name: 'Low' },
            { id: 'high', name: 'High' },
          ],
          defaultEffort: 'low',
        },
      }
    },
    async resolveCallConfig(selection) {
      if (selection.provider === 'bad') throw new Error('bad route')
      calls.push({ kind: 'validate', selection })
      return selection
    },
  }
  const on = (event, listener) => {
    if (event === 'agent/created') created.push(listener)
    return () => {
      const index = created.indexOf(listener)
      if (index >= 0) created.splice(index, 1)
    }
  }
  const ctx = { agents, subagents, llm, on }
  const api = createSideChatApi(ctx)
  return { api, calls, parent, child, created }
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
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(info.version, manifest.version)
  assert.ok(info.commit === null || typeof info.commit === 'string')
  assert.equal(typeof info.dirty, 'boolean')
})

test('start passes an explicit model selection as agentOptions', async () => {
  const { api, calls } = harness()
  const selection = { provider: 'provider-1', model: 'model-1', reasoningEffort: 'high' }
  const result = await api('/start', {
    parentSessionId: 'parent-1',
    prompt: 'hello',
    selection,
  })
  assert.deepEqual(result.selection, selection)
  const start = calls.find((call) => call.kind === 'start')
  assert.deepEqual(start.spec.request.agentOptions, selection)
  assert.deepEqual(calls.find((call) => call.kind === 'early-select'), {
    kind: 'early-select',
    selection,
  })
})

test('start rejects an invalid model selection before creating a child', async () => {
  const { api, calls } = harness()
  await assert.rejects(
    () =>
      api('/start', {
        parentSessionId: 'parent-1',
        prompt: 'hello',
        selection: { provider: 'bad', model: 'model-1' },
      }),
    (error) => error.status === 400 && /bad route/.test(error.message),
  )
  assert.equal(calls.some((call) => call.kind === 'start'), false)
})

test('models route returns provider groups and reasoning efforts', async () => {
  const { api } = harness()
  const value = await api('/models')
  assert.deepEqual(value, {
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
    failures: [],
  })
})

test('select-model validates the child and records the selection', async () => {
  const { api, calls } = harness()
  const selection = { provider: 'provider-1', model: 'model-1', reasoningEffort: 'low' }
  const result = await api('/select-model', {
    parentSessionId: 'parent-1',
    childSessionId: 'child-1',
    selection,
  })
  assert.deepEqual(result, { ok: true, selection, resumed: false })
  assert.deepEqual(calls.find((call) => call.kind === 'select'), { kind: 'select', selection })
})

test('select-model rejects a non-child target', async () => {
  const { api, calls } = harness()
  await assert.rejects(
    () =>
      api('/select-model', {
        parentSessionId: 'parent-1',
        childSessionId: 'other-child',
        selection: { provider: 'provider-1', model: 'model-1' },
      }),
    (error) => error.status === 409,
  )
  assert.equal(calls.some((call) => call.kind === 'select'), false)
})

test('select-model resumes a cold child, records the choice, and disposes it', async () => {
  const { api, calls } = harness()
  const selection = { provider: 'provider-1', model: 'model-1', reasoningEffort: 'low' }
  const result = await api('/select-model', {
    parentSessionId: 'parent-1',
    childSessionId: 'cold-child',
    selection,
  })
  assert.deepEqual(result, { ok: true, selection, resumed: true })
  assert.deepEqual(calls.find((call) => call.kind === 'resume'), {
    kind: 'resume',
    resumeSessionId: 'cold-child',
    parentAgent: calls.find((call) => call.kind === 'resume').parentAgent,
    agentOptions: selection,
  })
  assert.deepEqual(calls.find((call) => call.kind === 'select'), { kind: 'select', selection })
  assert.deepEqual(calls.at(-1), { kind: 'dispose' })
})
