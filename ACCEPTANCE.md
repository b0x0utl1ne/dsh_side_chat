# 验收记录

> 本文件由 `node scripts/acceptance.mjs` 生成；`--live` 会额外创建并停止一个真实侧边子会话。

- 生成时间：2026/11/18 15:18:04
- 版本：0.1.0
- Git HEAD：8751f48
- Profile：web
- Host：http://127.0.0.1:3080
- 总体结果：**自动化通过；UI 人工验收待执行**

## 自动检查

| 检查 | 结果 | 证据 |
|---|---|---|
| npm run verify | pass | exit=0, pass=15, fail=0 |
| /side-chat/info | pass | HTTP 200, {"version":"0.1.0","commit":"8751f48","dirty":false} |
| info without header | pass | HTTP 403 |
| start input validation | pass | HTTP 400 |
| missing parent | pass | HTTP 404 |
| method guard | pass | HTTP 405 |
| live start | pass | HTTP 200, child=186c9ff7-e321-4bc2-afcb-59821a88f897 |
| live child turn | pass | reply=OK, turns=3, seeded=true, inheritedEvents=940 |
| live end | pass | HTTP 200, {"ok":true,"drained":true} |

## UI 人工验收

以下项目无法由 Node 脚本验证，必须在浏览器中执行：

- [ ] 在第二个浏览器标签页打开同一 URL，当前页保持打开。
- [ ] 选一个已有完成轮次的会话，点击会话标题栏的侧边对话按钮。
- [ ] 输入“只回复 OK”并发送，确认右侧栏切换为原生子会话聊天页。
- [ ] 确认主会话没有出现子会话完成通知，左侧普通会话列表没有新增该子会话。
- [ ] 关闭侧边标签，确认子会话停止当前活动。
- [ ] 切换浅色/深色主题，并缩小窗口检查启动器布局。

## 说明

- 未点击真实浏览器时，不能把槽位注册当成视觉验收。
- 真实子会话测试产生的子会话保留在子代理目录；`/side-chat/end` 只停止活动，不删除持久记录。
- 只读约束是首条消息中的提示级约束，不是工具级沙箱。
- 生成时只忽略本文件自身的未提交状态；本文件提交后，HEAD 可能前移一个 docs 提交。
