import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
const LIVE = process.argv.includes('--live')
const BASE_URL = (process.env.DSH_WEB_URL || 'http://127.0.0.1:3080').replace(/\/+$/, '')
const PROFILE = process.env.DSH_PROFILE || 'unknown'
const HEADER = { 'x-dsh-side-chat': '1' }
const DSH_HOME = process.env.DSH_HOME || join(homedir(), '.dsh')
const REPORT_PATH = join(ROOT, 'ACCEPTANCE.md')

const checks = []
const manual = [
  '在第二个浏览器标签页打开同一 URL，当前页保持打开。',
  '选一个已有完成轮次的会话，点击右侧栏引导页的“侧边对话”卡片（会话标题栏不再有入口按钮）。',
  '输入“只回复 OK”并发送，确认右侧栏切换为原生子会话聊天页。',
  '在启动器选择模型和推理等级后发送，确认子会话使用所选 route。',
  '在侧边会话输入框左侧切换模型和推理等级，确认控件立即显示新选择且下一轮使用它。',
  '启动器默认选中“空白（省 token）”；切到“完整继承”应显示预计 tokens 和高费用警告。',
  '已有活动侧聊时再次点入口，应回到原侧聊，不创建第二个。',
  '关闭侧聊标签后，旧侧聊应归档；再次点入口应能创建新的侧聊。',
  '首条用户消息不包含旧的可见 [侧边对话] 前缀。',
  '确认主会话没有出现子会话完成通知，左侧普通会话列表没有新增该子会话。',
  '关闭侧边标签，确认子会话停止当前活动。',
  '切换浅色/深色主题，并缩小窗口检查启动器布局。',
]

function record(name, status, detail) {
  checks.push({ name, status, detail: String(detail ?? '') })
  const mark = status === 'pass' ? 'PASS' : status === 'fail' ? 'FAIL' : 'PENDING'
  console.log(`[${mark}] ${name}${detail ? ` — ${detail}` : ''}`)
}

function packageVersion() {
  return JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version
}

function git(args) {
  try {
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim()
  } catch {
    return null
  }
}

function runVerify() {
  const result = spawnSync('npm', ['run', 'verify'], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 180000,
  })
  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`
  const pass = /ℹ pass (\d+)/.exec(output)?.[1]
  const fail = /ℹ fail (\d+)/.exec(output)?.[1]
  const ok = result.status === 0 && fail === '0'
  record(
    'npm run verify',
    ok ? 'pass' : 'fail',
    `exit=${result.status}, pass=${pass ?? '?'}, fail=${fail ?? '?'}`,
  )
  return ok
}

async function http(path, init = {}) {
  const response = await fetch(BASE_URL + path, {
    ...init,
    headers: { ...HEADER, ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(30000),
  })
  const text = await response.text()
  let json
  try {
    json = JSON.parse(text)
  } catch {
    json = null
  }
  return { status: response.status, text, json }
}

function stopChild(parentSessionId, childSessionId) {
  return http('/side-chat/end', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ parentSessionId, childSessionId }),
  })
}

function readChildTurn(childId) {
  const path = join(DSH_HOME, 'storages', 'session_projcache', 'sessions', `${childId}.json`)
  if (!existsSync(path)) return null
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'))
    const record = parsed?.record
    const turns = record?.rows?.turnOutline?.val?.turns ?? []
    const sideTurn = turns.at(-1)
    if (typeof sideTurn?.response !== 'string' || sideTurn.response.trim() === '') return null
    return {
      reply: sideTurn.response,
      turns: turns.length,
      inheritedEventCount: record?.identity?.inheritedEventCount ?? null,
      isSeeded: record?.identity?.isSeeded ?? null,
    }
  } catch {
    return null
  }
}

async function waitForChildTurn(childId) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const turn = readChildTurn(childId)
    if (turn !== null) return turn
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  return null
}

async function runLive() {
  const parentSessionId = process.env.DSH_SESSION_ID
  if (parentSessionId === undefined || parentSessionId === '') {
    record('live start/end', 'fail', 'DSH_SESSION_ID is not set')
    return
  }

  let started
  try {
    const response = await http('/side-chat/start', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        parentSessionId,
        prompt: '只回复两个字符：OK。不要调用任何工具。',
      }),
    })
    started = response
    record(
      'live start',
      response.status === 200 && typeof response.json?.childId === 'string' ? 'pass' : 'fail',
      `HTTP ${response.status}, child=${response.json?.childId ?? 'none'}, mode=${response.json?.contextMode ?? '?'}`,
    )
  } catch (error) {
    record('live start', 'fail', String(error?.message ?? error))
    return
  }

  const childId = started.json?.childId
  if (typeof childId !== 'string' || childId === '') return
  record(
    'live default context',
    started.json?.contextMode === 'blank' ? 'pass' : 'fail',
    `contextMode=${started.json?.contextMode ?? 'missing'}`,
  )

  const turn = await waitForChildTurn(childId)
  record(
    'live child turn',
    turn === null ? 'pending' : 'pass',
    turn === null
      ? 'no side-chat turn response observed in 30s'
      : `reply=${turn.reply.slice(0, 120).replaceAll('\n', ' ')}, turns=${turn.turns}, seeded=${turn.isSeeded}, inheritedEvents=${turn.inheritedEventCount}`,
  )

  record(
    'live blank seed',
    turn !== null && turn.isSeeded === false && turn.inheritedEventCount === 0 ? 'pass' : 'fail',
    turn === null
      ? 'no child projection'
      : `seeded=${turn.isSeeded}, inheritedEvents=${turn.inheritedEventCount}`,
  )

  try {
    const ended = await stopChild(parentSessionId, childId)
    record(
      'live end',
      ended.status === 200 && ended.json?.ok === true ? 'pass' : 'fail',
      `HTTP ${ended.status}, ${ended.text.slice(0, 160)}`,
    )
  } catch (error) {
    record('live end', 'fail', String(error?.message ?? error))
  }
}

async function main() {
  const verifyOk = runVerify()
  const version = packageVersion()
  const commit = git(['rev-parse', '--short=7', 'HEAD'])
  const porcelain = git(['status', '--porcelain']) ?? ''
  const dirty = porcelain
    .split('\n')
    .some((line) => line !== '' && !line.endsWith(' ACCEPTANCE.md'))

  try {
    const info = await http('/side-chat/info')
    const infoCommit = info.json?.commit?.replace(/-dirty$/, '')
    const ok =
      info.status === 200 &&
      info.json?.version === version &&
      info.json?.defaultContextMode === 'blank' &&
      (commit === null || infoCommit === commit) &&
      info.json?.dirty === dirty
    record(
      '/side-chat/info',
      ok ? 'pass' : 'fail',
      `HTTP ${info.status}, ${info.text.slice(0, 160)}`,
    )
  } catch (error) {
    record('/side-chat/info', 'fail', String(error?.message ?? error))
  }

  try {
    const response = await fetch(`${BASE_URL}/side-chat/info`, {
      signal: AbortSignal.timeout(10000),
    })
    record('info without header', response.status === 403 ? 'pass' : 'fail', `HTTP ${response.status}`)
  } catch (error) {
    record('info without header', 'fail', String(error?.message ?? error))
  }

  try {
    const parentSessionId = process.env.DSH_SESSION_ID
    if (parentSessionId === undefined || parentSessionId === '') {
      record('/side-chat/active', 'pending', 'DSH_SESSION_ID is not set')
    } else {
      const response = await http(
        `/side-chat/active?parentSessionId=${encodeURIComponent(parentSessionId)}`,
      )
      record(
        '/side-chat/active',
        response.status === 200 && 'childId' in (response.json ?? {}) ? 'pass' : 'fail',
        `HTTP ${response.status}, child=${response.json?.childId == null ? 'none' : 'set'}`,
      )
    }
  } catch (error) {
    record('/side-chat/active', 'fail', String(error?.message ?? error))
  }

  try {
    const response = await http('/side-chat/models')
    const providers = response.json?.providers
    const modelCount = Array.isArray(providers)
      ? providers.reduce((count, provider) => count + (provider.models?.length ?? 0), 0)
      : 0
    const effortCount = Array.isArray(providers)
      ? providers.reduce(
          (count, provider) =>
            count +
            (provider.models ?? []).reduce(
              (inner, model) => inner + (model.efforts?.length ?? 0),
              0,
            ),
          0,
        )
      : 0
    record(
      '/side-chat/models',
      response.status === 200 && modelCount > 0 ? 'pass' : 'fail',
      `HTTP ${response.status}, providers=${providers?.length ?? '?'}, models=${modelCount}, efforts=${effortCount}`,
    )
  } catch (error) {
    record('/side-chat/models', 'fail', String(error?.message ?? error))
  }

  try {
    const response = await http('/side-chat/start', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    })
    record('start input validation', response.status === 400 ? 'pass' : 'fail', `HTTP ${response.status}`)
  } catch (error) {
    record('start input validation', 'fail', String(error?.message ?? error))
  }

  try {
    const response = await http('/side-chat/start', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ parentSessionId: 'missing-parent', prompt: 'hello' }),
    })
    record('missing parent', response.status === 404 ? 'pass' : 'fail', `HTTP ${response.status}`)
  } catch (error) {
    record('missing parent', 'fail', String(error?.message ?? error))
  }

  try {
    const response = await http('/side-chat/start', { method: 'PUT' })
    record('method guard', response.status === 405 ? 'pass' : 'fail', `HTTP ${response.status}`)
  } catch (error) {
    record('method guard', 'fail', String(error?.message ?? error))
  }

  if (LIVE) await runLive()
  else record('live start/end', 'pending', 'run with --live')

  const failed = checks.filter((check) => check.status === 'fail')
  const pending = checks.filter((check) => check.status === 'pending')
  const overall =
    failed.length > 0
      ? '失败'
      : pending.length > 0
        ? `自动化通过，含 ${pending.length} 项未完成；UI 人工验收待执行`
        : '自动化通过；UI 人工验收待执行'
  const generatedAt = new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })
  const rows = checks
    .map((check) => `| ${check.name} | ${check.status} | ${check.detail.replaceAll('|', '\\|').replaceAll('\n', ' ')} |`)
    .join('\n')
  const manualRows = manual.map((item) => `- [ ] ${item}`).join('\n')
  const report = `# 验收记录

> 本文件由 \`node scripts/acceptance.mjs\` 生成；\`--live\` 会额外创建并停止一个真实侧边子会话。

- 生成时间：${generatedAt}
- 版本：${version}
- Git HEAD：${commit ?? 'unavailable'}${dirty ? '（工作树有未提交改动）' : ''}
- Profile：${PROFILE}
- Host：${BASE_URL}
- 总体结果：**${overall}**

## 自动检查

| 检查 | 结果 | 证据 |
|---|---|---|
${rows}

## UI 人工验收

以下项目无法由 Node 脚本验证，必须在浏览器中执行：

${manualRows}

## 说明

- 未点击真实浏览器时，不能把槽位注册当成视觉验收。
- 真实子会话测试产生的子会话保留在子代理目录；\`/side-chat/end\` 只停止活动，不删除持久记录。
- 只读约束在隐藏 system prompt 中，是提示级约束，不是工具级沙箱。
- 生成时只忽略本文件自身的未提交状态；本文件提交后，HEAD 可能前移一个 docs 提交。
`
  writeFileSync(REPORT_PATH, report)
  console.log(`report: ${REPORT_PATH}`)
  process.exitCode = verifyOk && failed.length === 0 ? 0 : 1
}

await main()
