# Changelog

## 0.4.1 - 2026-12-02

- 移除会话标题栏的侧边对话按钮，入口只保留右侧栏引导页的“侧边对话”卡片。
- 删除随之无用的 `action` / `actionTitle` 文案和 `.dsh-side-chat-action` 样式。
- Client 测试改为断言标题栏槽位不再注册；单元检查仍为 29 项。

## 0.4.0 - 2026-11-18

- 侧边对话默认改为空白上下文：使用 spawn provider，不复制主会话历史。
- 启动器增加“空白 / 完整继承”选择；完整继承仍使用 fork，并显示预计复制 tokens 与高费用警告。
- `/side-chat/start` 新增 `contextMode: blank|full`，缺失时默认 blank；`/info` 暴露 `defaultContextMode`。
- 空白模式仍携带 system prompt、工具定义和当前问题，不是 0 token。
- 单元检查增至 29 项。

## 0.3.0 - 2026-11-18

- 对齐 Codex 侧聊生命周期：每个父会话只允许一个活动侧聊。
- 关闭侧聊标签时停止并释放子会话，然后归档；`/active` 可用于恢复活动侧聊入口。
- 只读约束从首条可见消息移入隐藏 system prompt；冷启动/恢复时重新注册。
- 启动器打开时若已有活动侧聊，自动切回该侧聊。
- 单元检查增至 27 项。

## 0.2.0 - 2026-11-18

- 启动器增加 provider/model/推理等级选择；`GET /side-chat/models` 返回真实 catalog 与 efforts。
- 侧边会话输入框左侧增加模型/推理控件；`POST /side-chat/select-model` 写入 durable `model/selection`。
- 启动选择通过预留 childId + `agent/created` 在首条 prompt 前应用，避免 fork seed 的父模型选择覆盖。
- 空闲子会话切换模型时短暂 resume 后释放，下一次 follow-up cold-resume 到新选择。
- 单元检查增至 23 项；实测首条 request header 为 `reasoningEffort=low`，cold 会话切换到 `glm-5.3/high` 成功。

## 0.1.0 - 2026-11-18

- 初始计划与版本基线。
- 实现右侧栏侧边对话启动器、会话标题栏入口和引导页卡片。
- 首条消息通过 fork 子代理继承父会话已完成轮次；使用 caller delivery 避免污染主线程。
- 启动后复用原生 `subagentchat` 标签；关闭标签中断并释放子会话活动。
- 增加 `/side-chat/start`、`/side-chat/end`、`/side-chat/info` Host 路由。
- 增加 Host/Client 单元检查，`npm run verify` 15 项通过。
- 增加无浏览器的启动流程测试：校验 `/start` 参数、原生标签 `replaceTab`、打开失败回收子会话，以及启动器无 DOM 渲染。
- 增加 `scripts/acceptance.mjs`；`npm run acceptance:live` 会创建/停止真实侧聊并动态生成 [ACCEPTANCE.md](ACCEPTANCE.md)。
- 真实验收：子会话 `186c9ff7-e321-4bc2-afcb-59821a88f897` 继承 940 个事件，侧聊轮次回复 `OK`，`/side-chat/end` 返回 `drained: true`。
- 修正启动器打开原生聊天页时 `tab.actions.openResource` 的 `replaceTab: true` 参数。
- 在 web profile 安装并完成真实子会话创建/运行/停止冒烟测试；视觉未验证。
