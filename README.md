# dsh-side-chat

DSH Web GUI 的右侧栏临时侧边对话插件，目标行为对齐 Codex `/side`。

当前状态：M1 实现完成，M2 安装验证中。完整设计、验收口径和里程碑见 [PLAN.md](PLAN.md)。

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

## 安装（本地 bundle）

由 `plugin_manager` 安装本目录为 bundle，或在 DSH GUI 的 Plugins 页添加本地插件目录。安装后属于当前 profile，影响该 profile 的所有会话。

## 移除与回退

在 Settings → Plugins 停用或移除 `dsh-side-chat`。移除不会删除已产生的子会话历史，也不会修改业务仓库。

## 版本

- `VERSION` 与 `package.json` 当前为 `0.1.0`。
- 按里程碑手动提交；不自动 commit/tag/push。
- 插件页脚动态显示 `git describe`，提交后自动反映新短标识。
