# Changelog

## 0.1.0 - 2026-11-18

- 初始计划与版本基线。
- 实现右侧栏侧边对话启动器、会话标题栏入口和引导页卡片。
- 首条消息通过 fork 子代理继承父会话已完成轮次；使用 caller delivery 避免污染主线程。
- 启动后复用原生 `subagentchat` 标签；关闭标签中断并释放子会话活动。
- 增加 `/side-chat/start`、`/side-chat/end`、`/side-chat/info` Host 路由。
- 增加 Host/Client 单元检查，`npm run verify` 15 项通过。
- 增加无浏览器的启动流程测试：校验 `/start` 参数、原生标签 `replaceTab`、打开失败回收子会话，以及启动器无 DOM 渲染。
- 增加 `scripts/acceptance.mjs`；`npm run acceptance:live` 会创建/停止真实侧聊并动态生成 [ACCEPTANCE.md](ACCEPTANCE.md)。
- 真实验收：子会话 `572198b9-1570-4ae1-a235-ecc2c7f917c0` 继承 940 个事件，侧聊轮次回复 `OK`，`/side-chat/end` 返回 `drained: true`。
- 修正启动器打开原生聊天页时 `tab.actions.openResource` 的 `replaceTab: true` 参数。
- 在 web profile 安装并完成真实子会话创建/运行/停止冒烟测试；视觉未验证。
