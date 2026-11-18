# DSH 侧边对话插件计划

状态：M6 代码完成，Host 重启与 UI 人工验收待执行

项目版本：0.4.0

最后更新：2026-11-18

## 1. 目标

在 DSH Web GUI 右侧栏提供 Codex `/side` 式的临时对话：

- 主会话不被侧边对话的消息、工具结果和完成通知污染。
- 默认创建空白侧聊，不继承主会话历史；需要时切换到完整继承，复制最近一次完成轮次之前的上下文。
- 主任务运行中也能打开。
- 首条消息发出后进入原生会话界面，后续发送、停止、工具视图和图片查看继续复用 DSH 原生能力。
- 启动器可选空白/完整继承、provider/model/推理等级；进入侧边会话后可在输入框工具行切换模型和推理等级。
- 提供可检查的计划、版本、测试和回退路径。

本轮验收的最小用户路径：

1. 打开任一已有会话。
2. 点会话标题栏的“侧边对话”按钮，或右侧栏引导页的“侧边对话”卡片。
3. 在右侧栏输入问题并发送。
4. 右侧栏切换成该子会话的原生聊天界面，主会话继续运行。
5. 关闭该侧边对话标签后，子会话的当前活动被停止并归档；DSH 不删除持久记录。

## 2. Codex 参考与 DSH 映射

### Codex 官方行为

来源：

- Codex TUI 官方 tooltip：`/side` 是“temporary fork without polluting the main thread”
  <https://cdn.jsdelivr.net/gh/openai/codex@rust-v0.146.0/codex-rs/tui/tooltips.txt>
- Codex PR #18190 的实现
  <https://github.com/openai/codex/pull/18190>

官方实现中可确认的事实：

- `/side` 使用 ephemeral fork。
- 同一时间只允许一个侧边对话。
- 继承 fork 时的会话历史；隐藏的 developer instructions 要求把继承历史当作只读参考。
- 侧边对话中默认禁用 MCP、应用连接器和动态外部工具，未明确要求时禁止修改工作区。
- 离开侧边对话时丢弃该临时线程，不写入主线程列表。

### DSH 可用的原语

| 需求 | DSH 原语 | 结论 |
|---|---|---|
| 继承已完成上下文 | `dsh-subagent-fork-in-process` 的 seed 是父会话最近完成轮次前缀 | 采用 |
| 主线程不收到完成通知 | `startActivation({ delivery: 'caller' })` | 采用 |
| 原生聊天界面与后续消息 | `@deepseek-ai/dsh-client-ui-subagent` 的 `subagentchat` 资源页 | 复用 |
| 临时、不进入主会话列表 | 子代理会话默认不出现在普通会话列表 | 近似 |
| 离开即删除 | DSH 没有 ephemeral fork/删除原语 | 无法等价；关闭标签时停止、释放 Activation 并归档，持久记录仍在磁盘 |
| 硬性禁写、禁外部工具 | 需要独立 preset 或工具 guard | 本轮不做；把只读约束移入隐藏 system prompt，仍是提示级 |

### 明确的差异

- 每个父会话只允许一个活动侧边对话，对齐 Codex；启动器发现已有侧聊会自动切回。
- 侧边子会话仍有正常工具权限，隐藏 system prompt 中的只读约束不能替代沙箱强制。
- 关闭标签停止当前活动、释放常驻 Activation 并归档；DSH 不删除持久会话记录。
- 不支持图片与文件上传专门入口、独立 preset、任意 effort 输入。

## 3. 用户界面

### 入口

1. `conversation.session.header.actions`：图标按钮，`aria-label=侧边对话`。
2. `sidebar.right.tab.guide`：卡片“侧边对话”，说明“默认空白省 token，需要时完整继承”。
3. 启动器标签标题固定为“侧边对话”。

### 启动器

右侧栏标签页，内容：

- 标题与“临时”徽标。
- 一行说明：默认创建空白侧聊；完整继承需要手动切换。
- 多行输入框，Enter 发送，Shift+Enter 换行；输入法组合期间不发送。
- 主按钮“开始对话”；空输入、启动中禁用。
- 错误条：父会话不活跃、子代理启动失败、原生聊天页不可用。
- 页脚：关闭即停止并归档；插件版本和 git 短哈希。

### 上下文模式

- 默认 `blank`：使用 spawn provider，子会话不复制父会话历史；首轮仍包含 system prompt、工具定义和当前问题，不是 0 token。
- 可选 `full`：使用 fork provider，复制父会话最近完成轮次前缀；长主会话会产生大额输入 token。
- 启动器显示“空白（省 token）/ 完整继承”；选择完整继承时显示主会话上次请求的 prompt token 估算和警告。
- `contextMode` 由 Host `/start` 校验；缺失或 `blank` 走 spawn，`full` 走 fork。

### 模型与推理等级

- 启动器增加模型选择与推理等级选择。默认“跟随主会话”；选中模型后，推理等级来自该模型的真实 catalog。
- 进入侧边会话后，`conversation.input.left` 中出现仅对该侧边子会话可见的紧凑模型/推理控件。
- 首条消息的模型选择通过 Host `/side-chat/start` 的 `selection` 传递，并在子 Agent 创建后、首条 prompt 落盘前用 `agent/created` 监听器写入 `model/selection`，避免 fork seed 中的父模型选择覆盖它。
- 会话内切换通过 `/side-chat/select-model` 写入子会话的 durable `model/selection`；子会话已结束时，Host 短暂 resume 子会话写入选择后释放，下一次原生 follow-up 会 cold-resume 到新选择。
- 模型切换作用于下一个模型 step；当前正在执行的 step 保持原选择。切换路由可能降低 prompt cache 命中。

**限制**：不提供 arbitrary effort；只显示模型 catalog 的 efforts。模型选择仅对当前侧边子会话生效，不影响主会话。

### 启动后的标签

用原生 `subagentchat` 资源地址替换启动器标签，避免多开一个临时页：

```text
dsh-resource://subagentchat/session/<childId>?parent=<parentId>&mode=continuable&sidechat=1
```

`sidechat=1` 只用于让本插件识别“这是侧边对话”，原生解析器会忽略未知查询参数。

## 4. 架构

### Host 插件

文件：`lib/index.js`

职责：

- 注册 `/side-chat/*` 路由。
- 校验请求来源并限制请求体大小。
- 从当前父会话的 live Agent 启动空白 spawn 或完整 fork 子代理，支持启动时模型/推理选择。
- 提供模型 catalog、会话内模型切换、单活检查和归档；关闭标签时中断、释放并归档。
- 提供版本信息（package version + git 描述）。

依赖服务：`webServer`、`agents`、`subagents`。

### Client 插件

文件：`lib/client.js`

职责：

- 注册启动器标签类型、标签正文、标签标题。
- 注册会话标题栏按钮。
- 注册右侧栏引导卡片。
- 启动成功后构造原生 subagentchat 地址，并替换当前启动器标签。
- 监听 `subagentchat` 标签关闭；只处理带 `sidechat=1` 的地址。
- 展示版本信息。

### 状态转换

```text
空闲
  └─ 打开启动器 -> 编辑中
       └─ 提交 -> 启动中
            ├─ 成功 -> 打开原生子会话标签 -> 对话中
            │                            └─ 关闭标签 -> 停止、释放并归档
            └─ 失败 -> 编辑中（显示错误，保留草稿）
```

## 5. Host API

所有请求要求：

- 来源 socket 为回环地址。
- 请求头 `x-dsh-side-chat: 1`。

### `POST /side-chat/start`

请求：

```json
{
  "parentSessionId": "<session-id>",
  "prompt": "用户问题"
}
```

行为：

1. 校验 `prompt` 非空、不超过 32000 字符。
2. 通过 `ctx.agents.get(parentSessionId)` 取得 live 父 Agent。
3. 调用：

```js
ctx.subagents.startActivation({
  provider, // blank => spawn; full => fork
  label: '侧边对话',
  request: {
    parent,
    prompt: [{ type: 'text', text: policy + prompt }],
  },
  signal: new AbortController().signal,
  delivery: 'caller',
})
```

启动完成后不保留超时信号：同一个 signal 在发布后触发会取消子会话的进行中轮次，因此本轮用永不过期的 controller，路由只等待启动调用返回。

4. 返回 `{ ok: true, childId, parentSessionId }`。

失败状态：

- `400` 输入不合法。
- `404` 父会话不在当前 Host 活跃。
- `409` 子代理启动被拒绝。
- `500` 其他启动失败。

### `POST /side-chat/end`

请求：

```json
{
  "parentSessionId": "<session-id>",
  "childSessionId": "<session-id>"
}
```

行为：

1. `ctx.subagents.interrupt(childSessionId, { kind: 'user', parentSessionId })`。
2. 父 Agent 仍活跃时调用 `ctx.subagents.drainChildren(parent, [childSessionId])`。
3. 返回 `{ ok: true }`。

结束是尽力而为：子会话已经结束时也返回成功。

### `GET /side-chat/models`

返回已注册 provider 的可用模型和每个模型的 reasoning efforts。模型列表缓存 10 秒；选择写入前仍由 `/select-model` 或 `/start` 用 `llm.resolveCallConfig` 二次校验。

### `POST /side-chat/select-model`

请求：

```json
{
  "parentSessionId": "<session-id>",
  "childSessionId": "<child-id>",
  "selection": { "provider": "magpie", "model": "deepseek-codex/glm-5.3", "reasoningEffort": "high" }
}
```

校验父/子关系与 LLM 路由后，向子会话写入 durable `model/selection`。子会话已经 cold 时，Host 短暂 `agents.resume`、写入、`dispose`，返回 `{ ok: true, selection, resumed: true }`。

### `GET /side-chat/info`

返回：

```json
{
  "version": "0.4.0",
  "commit": "abc1234",
  "dirty": false
}
```

`commit` 来自 `git describe --tags --always --dirty --abbrev=7`；没有 git 元数据时返回 `null`。

## 6. 关键决策

### 为什么用子代理 fork，而不是普通 fork

普通 fork 会出现在主会话列表，违背“不污染主线程”。子代理会话默认不出现在普通列表，并且 DSH 已提供成熟的 native 侧边聊天页。

### 为什么首条消息才创建子会话

`startActivation` 需要一个初始用户消息。先输入再创建可以：

- 避免空白子会话占用容量。
- 让用户的问题直接成为子会话的第一条消息。
- 失败时保留启动器草稿。

### 上下文边界

`full` 模式使用 fork 后端默认 seed：父会话最近一次完成轮次及之前的完整前缀；主会话当前未完成轮次不进入子会话。`blank` 模式使用 spawn，不复制历史。默认 blank 是为了避免长主会话首轮复制几十万 token；完整继承仍保留给确实需要上下文的场景。

### 只读约束

只读约束注册为子 Agent 的隐藏 system prompt，不写入可见用户消息：

```text
You are in a temporary side conversation...
Treat inherited conversation history only as reference context...
Do not modify files ... unless the user explicitly requests that mutation.
```

这是提示级约束，不是沙箱。`agent/created` 时注册；冷恢复时按 descriptor 重新注册。

## 7. 验收

### 自动化

- `node --check lib/index.js lib/client.js`
- `node --test test/*.test.mjs`
- `npm run acceptance`：Host 路由与鉴权的非破坏性验收，生成 [ACCEPTANCE.md](ACCEPTANCE.md)。
- `npm run acceptance:live`：额外创建并停止一个真实侧边子会话，写入同一份验收记录。
- Host 测试覆盖：空输入、父会话缺失、blank/full provider 选择、单活检查、归档、隐藏策略、模型选择、版本回退。
- Client 测试覆盖：注入项、标签类型、引导卡片、标签正文/标题、标题栏按钮、地址构造与解析、关闭处理注册、活动侧聊查询、上下文模式 payload、启动器打开原生标签的 `replaceTab` 参数、打开失败时回收子会话。

### 运行时

- `plugin_manager install_bundle` 返回 `application: applied`。
- `cordis_inspect_query` 能看到：
  - `sidebar.right.pane.tab` 下 `dsh-side-chat` 的注册；
  - `sidebar.right.pane.tab.title` 下同名注册；
  - `conversation.session.header.actions` 下的 `side-chat`；
  - `Config.listConfigs` 能查到 Host 行。
- `GET /side-chat/info` 带正确请求头返回版本 JSON 和 `defaultContextMode: blank`；`GET /side-chat/active` 返回活动侧聊。
- 不带请求头返回 403。

### 手工（本轮可能未执行）

- 实际发一条消息，观察原生侧边聊天流式回复。
- 主会话同时运行工具，确认侧边对话不阻塞它。
- 关闭标签后，子会话停止产生新输出并归档。
- 深色/浅色主题下检查标题栏按钮和启动器。

不能执行时必须在交付中写“未验证”，不能用安装成功代替视觉和对话验证。

### 测试隔离

不需要关闭当前页面做测试：

1. 自动化测试（`npm run verify`）不经过浏览器，不依赖当前页面。
2. Host 路由冒烟测试用当前 Host 的 live 父会话，从 shell 发 HTTP 请求；不关闭页面。
3. UI 验收在**第二个浏览器标签页**打开同一 URL，在另一个会话里点击入口。插件是 profile 级安装，两个标签页看到的是同一个 Host。
4. 当前标签页保持打开，避免测试操作影响正在执行的 Agent 会话。
5. 若需要完全隔离，另起一个测试 profile/Host 和独立端口；本轮未启动第二个 Host，避免占用资源和混淆 profile 配置。
6. 没有浏览器控制能力时，真实点击和主题检查只能由用户执行或标为未验证，不能用 SSR 快照替代。

## 8. 风险与回退

| 风险 | 影响 | 缓解 |
|---|---|---|
| 复用原生 `subagentchat` 地址属于跨包约定 | DSH 升级可能改地址或标签接口 | 地址构造/解析集中在一个 helper 并有测试；失败时启动器保留错误信息 |
| 关闭处理器注册在整个 `subagentchat` kind 上 | 未来若原生包也注册关闭处理器会冲突 | 只处理 `sidechat=1` 标签；升级时优先改用逐标签关闭钩子 |
| 隐藏 system prompt 仍是提示 | 侧边对话可能修改工作区 | 计划后续做工具 guard / 只读 preset；本轮在 README 和计划中明确 |
| `startActivation` 失败或挂起 | 子会话未创建或请求长时间不返回 | 启动器保留草稿；关闭处理器清理已创建的子会话；路由不设置会误杀子会话的启动超时 |
| 无浏览器控制 | 无法验证真实视觉效果 | 只报告安装、槽位注册和路由检查；明确视觉未验证 |

回退：

- 在 Settings → Plugins 停用或移除 `dsh-side-chat`。
- 移除不会删除已产生的子会话历史。
- 本插件不修改用户仓库文件，除自身安装依赖和 profile 配置外无副作用。

## 9. 里程碑与 git

| 里程碑 | 内容 | 提交信息 | 状态 |
|---|---|---|---|
| M0 | 计划、版本基线、包骨架 | `docs: 添加侧边对话插件计划` | 完成 |
| M1 | Host 路由 + Client 启动器 + 原生子会话跳转 | `feat: 实现侧边对话 MVP` | 完成 |
| M2 | 安装验证、运行时检查、文档收尾 | `docs: 记录侧边对话验证结果` | 完成 |
| M2.1 | 补启动流程的无浏览器测试 | `test: 覆盖侧边对话启动流程` | 完成 |
| M3 | 可复现验收脚本与动态验收记录 | `test: 增加可复现验收脚本` | 完成 |
| M4 | 模型与推理等级选择（启动与会话内） | `feat: 增加侧边对话模型选择` | 完成 |
| M5 | Codex 对齐：单活、关闭归档、隐藏策略、活动恢复 | `feat: 对齐侧边对话生命周期` | 完成 |
| M6 | 默认空白上下文，完整继承可选 | `feat: 默认空白侧聊` | 完成 |

版本策略：

- 采用语义化版本；当前 `0.4.0`。
- 只按里程碑手动提交，不自动 commit/tag/push。
- 插件页脚动态显示 `git describe`，提交后哈希自动变化；版本号由人工决定何时递增。
- 每次提交前展示 `git status` / `git diff --stat` 摘要。

## 10. 本轮不做

- 真正的 ephemeral 删除。
- 工具级只读沙箱或独立只读 preset。
- 真正的 durable Session 删除。
- 同时只允许一个侧边对话。
- 多 pane 布局、侧边对话列表、命名、归档管理。
- 独立 preset、任意 effort 输入。
- 图片与文件上传专门 UI。
- 自动提交、自动打 tag、自动 push。

## 11. 验收记录（2026-11-18）

可复现记录见 [ACCEPTANCE.md](ACCEPTANCE.md)，由 `npm run acceptance` / `--live` 生成。当前报告仍是 0.3.0；0.4.0 需 Host 重启后重新生成。关键历史证据：

| 检查 | 方式 | 结果 |
|---|---|---|
| 无浏览器测试 | `npm run verify` | 29/29 通过，0 失败 |
| 安装 | `plugin_manager install_bundle` | `application: applied`，`warnings: []` |
| Client 槽位 | `cordis_inspect_query` | 标签正文、标签标题、标题栏 `side-chat`、输入框 `side-chat-model` 均 active |
| 单活/归档 | `/active`、`/start`、`/end` | 旧测试子会话归档后 `/active` 切换到下一个；`/start` 对活动侧聊返回 409；`/end` 返回 `archived: true` |
| 隐藏策略接线 | `apply` + `agent/created` 单测 | 注册 `side-chat:policy`，覆盖 descriptor 识别与冷恢复路径 |
| 隐藏策略 | `installSideChatPolicy` 单测 | 注册 `side-chat:policy`，不写入用户消息 |
| 版本/鉴权 | `/side-chat/info` | 带请求头 `200`，含 `defaultContextMode: blank`；无请求头 `403` |
| 输入/方法校验 | `/side-chat/start` | 空输入 `400`；缺失父会话 `404`；PUT `405` |
| 模型 catalog | `GET /side-chat/models` | 4 个 provider、19 个模型、78 个 efforts |
| 启动时模型/推理 | `/start` 带 selection，child `765a0c3e-...` | 首条 request header `reasoningEffort=low`；子会话回复 `OK` |
| 会话内切换 | `/select-model` 到 glm-5.3/high | `200`，`resumed=true`，子会话日志写入 `model/selection` |
| 真实侧聊启动 | 父会话为当前 live Session | child `186c9ff7-e321-4bc2-afcb-59821a88f897` |
| 上下文模式 | Host 单测 | 默认 `spawn/blank`；`contextMode=full` 走 `fork` |
| 完整继承（历史） | 读 child projection | `seeded=true`，`inheritedEventCount=940`，共 3 个 turn |
| 侧聊实际运行 | 同一个 child | 侧聊轮次回复 `OK`，未调用工具 |
| 停止与释放 | `POST /side-chat/end` | `{"ok":true,"drained":true}` |

这次真实子会话创建发生在主会话当前轮次进行中，且继承了非空父历史。它证明了：

- fork 子代理可在主任务运行时启动；
- 父会话的已完成轮次进入子会话；
- 侧聊轮次可实际调用模型并完成；
- `/end` 能中断并释放常驻 Activation。

### 未验证

- 浏览器中的实际视觉与点击：无法控制当前页面，没有截图或真实点击。
- 启动器替换标签后的原生 `subagentchat` 页面显示。
- 浏览器关闭标签时触发 `/end` 的真实路径；只有 Client 单测覆盖。
- 深色/浅色主题、窄宽度布局。
- 主会话是否出现完成通知：设计上使用 caller delivery，但未在浏览器 UI 中观察确认。

### 测试隔离

不需要关闭当前页面做测试：

1. 自动化测试（`npm run verify`）不经过浏览器。
2. Host 路由冒烟测试从 shell 请求当前 Host，不关闭页面。
3. UI 验收在第二个浏览器标签页执行；当前页保持打开。
4. 需要完全隔离时另起测试 profile/Host 和端口；本轮没有启动第二个 Host。
5. 没有浏览器控制时，真实点击和主题检查只能人工执行或标为未验证。

### 已知安装状态

本地 bundle 是链接安装。安装后修正过 Client 代码，刷新页面后加载最新 Client 文件；槽位注册结构未变。
