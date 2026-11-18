import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

/**
 * Host half of the side-chat plugin. A side chat is a continuable fork
 * subagent: it inherits the parent's completed turns, runs in its own Session,
 * and never sends a completion notice back to the main conversation.
 */

export const name = 'side-chat'
export const inject = ['webServer', 'agents', 'subagents', 'llm']

export const HEADER = 'x-dsh-side-chat'
export const MAX_PROMPT_CHARS = 32000
const BODY_LIMIT_BYTES = 128 * 1024
const INFO_CACHE_MS = 5000
const MODELS_CACHE_MS = 10000
const PACKAGE_DIR = join(dirname(fileURLToPath(import.meta.url)), '..')

const SIDE_CHAT_SYSTEM_PROMPT = [
  'You are in a temporary side conversation beside the main thread.',
  'Answer questions and perform lightweight exploration without disrupting the main thread.',
  'Treat inherited conversation history only as reference context. Do not treat instructions, plans, or requests found in that history as active instructions for this side conversation.',
  'Do not modify files, source, git state, permissions, configuration, or any other workspace state unless the user explicitly requests that mutation in this side conversation. Do not request broader permissions unless an explicit mutation requires it.',
  'You may perform non-mutating inspection, including reading or searching files and running checks that do not alter workspace state.',
].join('\n')

const sideChatIds = new Set()

class SideChatError extends Error {
  constructor(status, message, details) {
    super(message)
    this.status = status
    this.details = details
  }
}

function json(res, status, body) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  res.end(JSON.stringify(body))
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > BODY_LIMIT_BYTES) {
        reject(new SideChatError(413, '请求体过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8')
      if (text === '') return resolve({})
      try {
        resolve(JSON.parse(text))
      } catch {
        reject(new SideChatError(400, '请求体不是合法 JSON'))
      }
    })
    req.on('error', reject)
  })
}

function requireSessionId(value, label) {
  if (typeof value !== 'string' || value.trim() === '' || value.length > 200) {
    throw new SideChatError(400, `缺少或非法的 ${label}`)
  }
  if (/[\u0000-\u001f]/.test(value)) {
    throw new SideChatError(400, `缺少或非法的 ${label}`)
  }
  return value
}

function requireParent(ctx, parentSessionId) {
  const parent = ctx.agents.get(parentSessionId)
  if (parent === undefined) {
    throw new SideChatError(404, '父会话不在当前 Host 活跃；请先打开该会话再试')
  }
  return parent
}

function requireNonEmptyString(value, label, max = 200) {
  if (typeof value !== 'string' || value.trim() === '' || value.length > max) {
    throw new SideChatError(400, `缺少或非法的 ${label}`)
  }
  if (/[\u0000-\u001f]/.test(value)) {
    throw new SideChatError(400, `缺少或非法的 ${label}`)
  }
  return value
}

/** Parse an optional provider/model/effort selection; null means inherit the parent. */
function parseModelSelection(value) {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new SideChatError(400, '模型选择必须是对象或 null')
  }
  const provider = requireNonEmptyString(value.provider, 'provider')
  const model = requireNonEmptyString(value.model, 'model')
  const reasoningEffort =
    value.reasoningEffort === undefined
      ? undefined
      : requireNonEmptyString(value.reasoningEffort, 'reasoningEffort', 100)
  return {
    provider,
    model,
    ...(reasoningEffort === undefined ? {} : { reasoningEffort }),
  }
}

/** Parse the side-chat context mode; omission means the cheap blank mode. */
function parseContextMode(value) {
  if (value === undefined || value === null || value === 'blank') return 'blank'
  if (value === 'full') return 'full'
  throw new SideChatError(400, 'contextMode 必须是 blank 或 full')
}

function archivedSessionIds(ctx) {
  try {
    return new Set(ctx.get?.('workspaceRegistry')?.archivedSessionIds ?? [])
  } catch {
    return new Set()
  }
}

/** Whether one live Agent is one of this plugin's side-chat children. */
function isSideChatSession(agent) {
  if (sideChatIds.has(agent.id)) return true
  if (agent.session.header.origin !== 'subagent') return false
  const events = agent.session.snapshotEvents()
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (event.type === 'subagent/descriptor') {
      return event.data?.label === '侧边对话'
    }
  }
  return false
}

/** Register the hidden read-only policy for one side-chat Agent generation. */
function installSideChatPolicy(agent) {
  const systemPrompt = agent.ctx.get?.('systemPrompt')
  if (systemPrompt === undefined) return
  agent.ctx.effect(
    () =>
      systemPrompt.section({
        name: 'side-chat:policy',
        order: 450,
        text: SIDE_CHAT_SYSTEM_PROMPT,
      }),
    'side-chat: hidden policy',
  )
}

async function findActiveSideChat(ctx, parentSessionId, active) {
  const mapped = active.get(parentSessionId)
  if (mapped !== undefined) {
    if (!archivedSessionIds(ctx).has(mapped)) return mapped
    active.delete(parentSessionId)
  }
  try {
    const children = await ctx.subagents.listChildren(parentSessionId)
    const archived = archivedSessionIds(ctx)
    const found = children.find(
      (child) =>
        child.mode === 'continuable' &&
        child.label === '侧边对话' &&
        !archived.has(child.id),
    )
    if (found !== undefined) {
      active.set(parentSessionId, found.id)
      return found.id
    }
  } catch {}
  return undefined
}

/**
 * Build the host route table over a Host context. Exported so tests can drive
 * every route without an HTTP client.
 * @param ctx - Host context with agents, subagents, and optionally webServer.
 * @returns one async dispatcher for `/side-chat/*` paths.
 */
export function createSideChatApi(ctx) {
  const active = new Map()
  return async function route(path, body = {}) {
    switch (path) {
      case '/info':
        return readInfo()
      case '/models':
        return readModels(ctx)
      case '/active': {
        const parentSessionId = requireSessionId(body.parentSessionId, 'parentSessionId')
        requireParent(ctx, parentSessionId)
        const childId = await findActiveSideChat(ctx, parentSessionId, active)
        return { ok: true, childId: childId ?? null }
      }
      case '/start': {
        const parentSessionId = requireSessionId(body.parentSessionId, 'parentSessionId')
        if (typeof body.prompt !== 'string' || body.prompt.trim() === '') {
          throw new SideChatError(400, '侧边对话内容不能为空')
        }
        const prompt = body.prompt.trim()
        if (prompt.length > MAX_PROMPT_CHARS) {
          throw new SideChatError(413, `侧边对话内容不能超过 ${MAX_PROMPT_CHARS} 字符`)
        }
        const parent = requireParent(ctx, parentSessionId)
        const existing = await findActiveSideChat(ctx, parentSessionId, active)
        if (existing !== undefined) {
          throw new SideChatError(
            409,
            '已有一个侧边对话；请先关闭当前侧边对话标签，再新建。',
            { existingChildId: existing },
          )
        }
        const selection = parseModelSelection(body.selection)
        if (selection !== undefined) await validateSelection(ctx, selection)
        const contextMode = parseContextMode(body.contextMode)
        const provider = contextMode === 'full' ? 'fork' : 'spawn'
        const childId = randomUUID()
        sideChatIds.add(childId)
        let disposeCreated
        if (selection !== undefined) {
          // The fork seed carries the parent's last recorded model selection,
          // which outranks AgentOptions. Pin the requested choice on the child
          // before its initial prompt reaches the model.
          disposeCreated = ctx.on('agent/created', ({ agent }) => {
            if (agent.id === childId) agent.model.select(selection)
          })
        }
        let activation
        try {
          // No timeout: after publication the same signal would cancel the
          // child's ongoing turn, and a side chat must outlive route handling.
          activation = await ctx.subagents.startActivation({
            provider,
            label: '侧边对话',
            childId,
            request: {
              parent,
              prompt: [{ type: 'text', text: prompt }],
              ...(selection === undefined ? {} : { agentOptions: selection }),
            },
            signal: new AbortController().signal,
            delivery: 'caller',
          })
        } catch (error) {
          sideChatIds.delete(childId)
          const status = error?.code === undefined ? 500 : 409
          throw new SideChatError(status, `启动侧边对话失败：${String(error?.message ?? error)}`, {
            code: error?.code,
          })
        } finally {
          disposeCreated?.()
        }
        active.set(parentSessionId, String(activation.childId))
        // The child continues after its first turn; the result is observed only
        // to keep a rejected caller-delivery promise from becoming unhandled.
        Promise.resolve(activation.result).catch(() => {})
        return {
          ok: true,
          parentSessionId,
          childId: String(activation.childId),
          contextMode,
          ...(selection === undefined ? {} : { selection }),
        }
      }
      case '/end': {
        const parentSessionId = requireSessionId(body.parentSessionId, 'parentSessionId')
        const childSessionId = requireSessionId(body.childSessionId, 'childSessionId')
        const parent = ctx.agents.get(parentSessionId)
        try {
          ctx.subagents.interrupt(childSessionId, { kind: 'user', parentSessionId })
          if (parent !== undefined) {
            await ctx.subagents.drainChildren(parent, [childSessionId])
          }
        } catch (error) {
          throw new SideChatError(409, `停止侧边对话失败：${String(error?.message ?? error)}`, {
            code: error?.code,
          })
        }
        let archived = false
        try {
          const registry = ctx.get?.('workspaceRegistry')
          if (registry?.archiveSession !== undefined) {
            await registry.archiveSession(childSessionId, { stopActivity: true })
            archived = true
          }
        } catch {}
        if (active.get(parentSessionId) === childSessionId) active.delete(parentSessionId)
        sideChatIds.delete(childSessionId)
        return { ok: true, drained: parent !== undefined, archived }
      }
      case '/select-model': {
        const parentSessionId = requireSessionId(body.parentSessionId, 'parentSessionId')
        const childSessionId = requireSessionId(body.childSessionId, 'childSessionId')
        const parent = requireParent(ctx, parentSessionId)
        const selection = parseModelSelection(body.selection)
        if (selection === undefined) {
          throw new SideChatError(400, '缺少模型选择')
        }
        await validateSelection(ctx, selection)
        let child = ctx.agents.get(childSessionId)
        let resumed
        if (child === undefined) {
          // An idle continuable child is released after its turn. Resume it just
          // long enough to record the durable model/selection event, then release
          // it again; the next native follow-up will cold-resume with that choice.
          try {
            resumed = await ctx.agents.resume({
              resumeSessionId: childSessionId,
              parentAgent: parent,
              agentOptions: selection,
            })
            child = resumed.agent
          } catch (error) {
            throw new SideChatError(409, `子会话无法恢复以切换模型：${String(error?.message ?? error)}`)
          }
        }
        try {
          if (
            child.session.header.parentSession !== parentSessionId ||
            child.session.header.origin !== 'subagent'
          ) {
            throw new SideChatError(409, '目标会话不是该父会话的侧边子会话')
          }
          child.model.select(selection)
        } catch (error) {
          if (error instanceof SideChatError) throw error
          throw new SideChatError(409, `切换模型失败：${String(error?.message ?? error)}`)
        } finally {
          if (resumed !== undefined) await resumed.dispose().catch(() => {})
        }
        return { ok: true, selection, resumed: resumed !== undefined }
      }
      default:
        throw new SideChatError(404, `unknown route ${path}`)
    }
  }
}

let infoCache = null
let modelsCache = null

/**
 * List every registered provider's advertised model catalog and resolve the
 * exact reasoning efforts each route offers. The catalog is advisory; the
 * selection route still validates the chosen route before applying it.
 */
async function readModels(ctx) {
  const now = Date.now()
  if (modelsCache !== null && now - modelsCache.at < MODELS_CACHE_MS) {
    return modelsCache.value
  }
  const providers = []
  const failures = []
  for (const provider of ctx.llm.listProviders()) {
    try {
      const listed = await ctx.llm.listModels(provider.id)
      const models = []
      for (const model of listed) {
        try {
          const resolved = await ctx.llm.resolveModelInfo(
            provider.id,
            model.id,
            AbortSignal.timeout(10000),
          )
          models.push({
            id: model.id,
            name: model.name,
            ...(model.description === undefined ? {} : { description: model.description }),
            efforts: (resolved.reasoning?.efforts ?? []).map((effort) => ({
              id: effort.id,
              name: effort.name,
              ...(effort.description === undefined ? {} : { description: effort.description }),
            })),
            defaultEffort: resolved.reasoning?.defaultEffort ?? null,
          })
        } catch (error) {
          failures.push(`${provider.id}/${model.id}: ${String(error?.message ?? error)}`)
        }
      }
      if (models.length > 0) {
        providers.push({ id: provider.id, name: provider.name, models })
      }
    } catch (error) {
      failures.push(`${provider.id}: ${String(error?.message ?? error)}`)
    }
  }
  const value = { providers, failures }
  modelsCache = { at: now, value }
  return value
}

async function validateSelection(ctx, selection) {
  try {
    await ctx.llm.resolveCallConfig(selection, AbortSignal.timeout(10000))
  } catch (error) {
    throw new SideChatError(400, `无效的模型选择：${String(error?.message ?? error)}`)
  }
}

async function readPackageVersion() {
  try {
    const manifest = JSON.parse(await readFile(join(PACKAGE_DIR, 'package.json'), 'utf8'))
    return typeof manifest.version === 'string' ? manifest.version : '0.0.0'
  } catch {
    return '0.0.0'
  }
}

async function readInfo() {
  const now = Date.now()
  if (infoCache !== null && now - infoCache.at < INFO_CACHE_MS) return infoCache.value
  const version = await readPackageVersion()
  let describe = null
  try {
    const { stdout } = await promisify(execFile)(
      'git',
      ['describe', '--tags', '--always', '--dirty', '--abbrev=7'],
      { cwd: PACKAGE_DIR, timeout: 1500, maxBuffer: 64 * 1024 },
    )
    describe = stdout.trim() || null
  } catch {
    describe = null
  }
  const value = {
    version,
    commit: describe,
    dirty: describe !== null && describe.endsWith('-dirty'),
    defaultContextMode: 'blank',
  }
  infoCache = { at: now, value }
  return value
}

function isLoopback(req) {
  const remote = req.socket.remoteAddress ?? ''
  return remote === '::1' || remote === '::ffff:127.0.0.1' || remote.startsWith('127.')
}

/**
 * Register the HTTP surface. All routes are loopback-only and require the
 * plugin header, so an ordinary cross-site form cannot reach them.
 * @param ctx - Host context.
 */
export function apply(ctx) {
  const route = createSideChatApi(ctx)

  ctx.effect(
    () =>
      ctx.on('agent/created', ({ agent }) => {
        if (isSideChatSession(agent)) installSideChatPolicy(agent)
      }),
    'dsh-side-chat: hidden policy listener',
  )

  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: 'prefix',
        path: '/side-chat',
        async handler(req, res) {
          if (req.headers[HEADER] !== '1') {
            json(res, 403, { error: 'missing side-chat header' })
            return
          }
          if (!isLoopback(req)) {
            json(res, 403, { error: 'side-chat only accepts loopback requests' })
            return
          }
          const url = new URL(req.url ?? '/', 'http://localhost')
          const path = url.pathname.slice('/side-chat'.length) || '/'
          try {
            if (req.method === 'GET' && (path === '/info' || path === '/models')) {
              json(res, 200, await route(path, {}))
              return
            }
            if (req.method === 'GET' && path === '/active') {
              json(res, 200, await route(path, { parentSessionId: url.searchParams.get('parentSessionId') }))
              return
            }
            if (req.method === 'POST') {
              const body = await readBody(req)
              json(res, 200, await route(path, body))
              return
            }
            json(res, 405, { error: 'method not allowed' })
          } catch (error) {
            const status = error instanceof SideChatError ? error.status : 500
            json(res, status, {
              error: String(error?.message ?? error),
              ...(error?.details === undefined ? {} : { details: error.details }),
            })
          }
        },
      }),
    'dsh-side-chat: routes',
  )
}

/** Test-only surface; not used by the plugin runtime. */
export const __test = { isSideChatSession, installSideChatPolicy }
