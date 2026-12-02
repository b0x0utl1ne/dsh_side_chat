# dsh-side-chat

DSH Web GUI 的右侧栏临时侧边对话插件，目标行为对齐 Codex `/side`。

当前状态：M6 完成，29/29 测试和 live 空白侧聊验收通过；浏览器 UI 人工验收待执行。完整设计见 [PLAN.md](PLAN.md)，当前证据见 [ACCEPTANCE.md](ACCEPTANCE.md)。

## 行为

- 入口只有右侧栏引导页的“侧边对话”卡片，打开右侧栏启动器；会话标题栏不放入口按钮。
- 默认创建空白 spawn 子会话，不继承主会话历史；需要上下文时在启动器选择“完整继承”，此时使用 fork 并复制最近完成轮次前缀。
- 启动器可选模型与推理等级；进入侧聊后输入框左侧可继续切换当前子会话模型。
- 右侧栏随后切换到该子会话的原生聊天页，后续发送、停止和工具视图复用 DSH 原生界面。
- 每个父会话只允许一个活动侧边对话；关闭标签会中断、释放并归档，DSH 不删除持久记录。
- 完整继承会把主会话历史复制到侧聊；长主会话首轮可能产生高额输入 token，启动器显示估算和警告。
- 启动器页脚显示插件版本和当前 git 短标识（来自 `git describe`）。

## 已知差异

- DSH 没有 ephemeral fork 原语，无法像 Codex 一样真正删除临时线程。
- 只读约束在隐藏 system prompt 中，仍是提示级，不是工具级沙箱；侧边对话仍有正常工具权限。
- 空白侧聊仍携带 system prompt、工具定义和当前问题，不是 0 token。
- 模型切换只作用于下一个 step；子会话已结束时 Host 会短暂 resume 写入选择后释放。
- 关闭标签归档而不是物理删除；DSH 没有 ephemeral/delete 原语。
- 只显示 provider catalog 的 reasoning efforts，不接受任意 effort。
- 不支持专门的图片/文件上传入口、独立 preset 或侧边对话管理列表。

## 运行状态

- Host 已加载 0.4.0；`/side-chat/info` 返回 `"defaultContextMode":"blank"`。
- 旧活动侧聊 `5e4201c2-…` 已归档；当前 `/side-chat/active` 返回 `childId: null`，可以直接创建空白侧聊。

## 开发

```bash
npm run check   # node --check
npm test        # Host 路由与 Client 注册
npm run verify  # 以上两项
```

## 验证

2026-11-18 在 web profile 实测：

- `npm run verify`：29/29 通过。
- 0.4.0 的 live 验收已运行：空白 child `ac14e83f-...`，`turns=1`、`seeded=false`、`inheritedEvents=0`，回复 `OK` 后归档。
- 手工空白对照 child `77acf679-...`：prompt 23,551 tokens、cost-meter ¥0.01536；同一主会话完整继承的旧侧聊 `5e4201c2-...`：prompt 505,790 tokens、¥1.0139。
- `plugin_manager install_bundle`：`application: applied`，无 warning。
- 活跃 Client 槽位能看到 `dsh-side-chat` 标签正文、标签标题、标题栏 `side-chat` 按钮和输入框 `side-chat-model`。
- 旧测试子会话归档后 `/active` 返回下一个；活动侧聊存在时 `/start` 返回 409；`/end` 返回 `archived: true`。
- `/side-chat/info` 带请求头返回 `200`（含 `defaultContextMode: blank`），无请求头返回 `403`；`/side-chat/models` 返回 4 个 provider、19 个模型、78 个 efforts。
- Host 单测确认默认 `spawn/blank`，`contextMode=full` 走 `fork`；当前已有活动侧聊 `5e4201c2-...`，未再发起空白 live 会话。
- 以当前 live 会话为父会话真实创建了子会话 `186c9ff7-e321-4bc2-afcb-59821a88f897`；该子会话 `seeded=true`，继承 940 个事件、共 3 个 turn，侧聊轮次回复 `OK`；`/side-chat/end` 返回 `drained: true`。
- 启动时选择 `magpie/deepseek-codex/deepseek-flash`、`low`，child `765a0c3e-...` 的首条 request header 为 `reasoningEffort=low`；会话内 `/select-model` 切到 `glm-5.3/high` 返回 `200` 且写入 `model/selection`。

完整自动验收可运行：

```bash
npm run acceptance       # 不创建新会话，生成 ACCEPTANCE.md
npm run acceptance:live  # 额外创建并停止一个真实侧边子会话
```

未验证：浏览器内真实点击、标签替换后的原生聊天页、关闭标签的真实归档、深色/浅色主题。安装后修正过 Client 代码；本地 bundle 为链接安装，刷新页面后加载最新 Client 文件。

### 怎么测试而不关当前页面

1. 自动化测试不经过浏览器：`npm run verify`。
2. Host 路由用 shell 请求当前 Host：`/side-chat/info`、输入校验、真实子会话创建/停止。
3. UI 验收开**第二个标签页**访问同一 URL，在另一个会话里点击“侧边对话”；当前标签页保持打开。
4. 需要完全隔离时，另起测试 profile 和独立端口；本轮没有启动第二个 Host。
5. 没有浏览器控制时，真实点击与主题检查只能人工执行或标注未验证。

## 安装（本地 bundle）

由 `plugin_manager` 安装本目录为 bundle，或在 DSH GUI 的 Plugins 页添加本地插件目录。安装后属于当前 profile，影响该 profile 的所有会话。本地文件修改后刷新页面以加载新的 Client bundle；Host 路由通常随 HMR 生效。

## 移除与回退

在 Settings → Plugins 停用或移除 `dsh-side-chat`。移除不会删除已产生的子会话历史，也不会修改业务仓库。

## 版本

- `VERSION` 与 `package.json` 当前为 `0.4.1`。
- 按里程碑手动提交；不自动 commit/tag/push。
- 插件页脚动态显示 `git describe`，提交后自动反映新短标识。
