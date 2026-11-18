# dsh-side-chat

DSH Web GUI 的右侧栏临时侧边对话插件，目标行为对齐 Codex `/side`。

当前状态：M3 完成，自动化与真实侧聊验收通过，浏览器 UI 人工验收待执行。完整设计见 [PLAN.md](PLAN.md)，当前证据见 [ACCEPTANCE.md](ACCEPTANCE.md)。

## 行为

- 会话标题栏的侧边对话按钮，或右侧栏引导页的“侧边对话”卡片，打开右侧栏启动器。
- 首条消息会创建一个继承父会话最近完成轮次的 fork 子代理；主会话不收到完成通知。
- 右侧栏随后切换到该子会话的原生聊天页，后续发送、停止和工具视图复用 DSH 原生界面。
- 关闭侧边对话标签会中断当前活动并释放常驻 Activation；历史保留在子代理目录。
- 启动器页脚显示插件版本和当前 git 短标识（来自 `git describe`）。

## 已知差异

- DSH 没有 ephemeral fork 原语，无法像 Codex 一样真正删除临时线程。
- 只读约束是首条消息中的提示级约束，不是工具级沙箱；侧边对话仍有正常工具权限。
- 当前允许同时打开多个侧边对话；Codex 只允许一个。
- 不支持专门的图片/文件上传入口、独立模型选择或侧边对话管理列表。

## 开发

```bash
npm run check   # node --check
npm test        # Host 路由与 Client 注册
npm run verify  # 以上两项
```

## 验证

2026-11-18 在 web profile 实测：

- `npm run verify`：15/15 通过。
- `plugin_manager install_bundle`：`application: applied`，无 warning。
- 活跃 Client 槽位能看到 `dsh-side-chat` 标签正文、标签标题和标题栏 `side-chat` 按钮。
- `/side-chat/info` 带请求头返回 `200`，无请求头返回 `403`。
- 以当前 live 会话为父会话真实创建了子会话 `572198b9-1570-4ae1-a235-ecc2c7f917c0`；该子会话 `seeded=true`，继承 940 个事件、共 3 个 turn，侧聊轮次回复 `OK`；`/side-chat/end` 返回 `drained: true`。

完整自动验收可运行：

```bash
npm run acceptance       # 不创建新会话，生成 ACCEPTANCE.md
npm run acceptance:live  # 额外创建并停止一个真实侧边子会话
```

未验证：浏览器内真实点击、标签替换后的原生聊天页、关闭标签的真实清理、深色/浅色主题。安装后修正过 Client 代码；本地 bundle 为链接安装，刷新页面后加载最新 Client 文件。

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

- `VERSION` 与 `package.json` 当前为 `0.1.0`。
- 按里程碑手动提交；不自动 commit/tag/push。
- 插件页脚动态显示 `git describe`，提交后自动反映新短标识。
