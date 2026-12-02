# 验收记录

> 本文件由 `node scripts/acceptance.mjs` 生成；`--live` 会额外创建并停止一个真实侧边子会话。

- 生成时间：2026/11/18 16:52:13
- 版本：0.4.0
- Git HEAD：c5c34ab（工作树有未提交改动）
- Profile：web
- Host：http://127.0.0.1:3080
- 总体结果：**自动化通过；UI 人工验收待执行**

## 自动检查

| 检查 | 结果 | 证据 |
|---|---|---|
| npm run verify | pass | exit=0, pass=29, fail=0 |
| /side-chat/info | pass | HTTP 200, {"version":"0.4.0","commit":"c5c34ab-dirty","dirty":true,"defaultContextMode":"blank"} |
| info without header | pass | HTTP 403 |
| /side-chat/active | pass | HTTP 200, child=none |
| /side-chat/models | pass | HTTP 200, providers=4, models=19, efforts=78 |
| start input validation | pass | HTTP 400 |
| missing parent | pass | HTTP 404 |
| method guard | pass | HTTP 405 |
| live start | pass | HTTP 200, child=ac14e83f-4f29-42f2-84e6-a2c721425321, mode=blank |
| live default context | pass | contextMode=blank |
| live child turn | pass | reply=OK, turns=1, seeded=false, inheritedEvents=0 |
| live blank seed | pass | seeded=false, inheritedEvents=0 |
| live end | pass | HTTP 200, {"ok":true,"drained":true,"archived":true} |

## UI 人工验收

以下项目无法由 Node 脚本验证，必须在浏览器中执行：

- [ ] 在第二个浏览器标签页打开同一 URL，当前页保持打开。
- [ ] 选一个已有完成轮次的会话，点击右侧栏引导页的“侧边对话”卡片（会话标题栏不再有入口按钮）。
- [ ] 输入“只回复 OK”并发送，确认右侧栏切换为原生子会话聊天页。
- [ ] 在启动器选择模型和推理等级后发送，确认子会话使用所选 route。
- [ ] 在侧边会话输入框左侧切换模型和推理等级，确认控件立即显示新选择且下一轮使用它。
- [ ] 启动器默认选中“空白（省 token）”；切到“完整继承”应显示预计 tokens 和高费用警告。
- [ ] 已有活动侧聊时再次点入口，应回到原侧聊，不创建第二个。
- [ ] 关闭侧聊标签后，旧侧聊应归档；再次点入口应能创建新的侧聊。
- [ ] 首条用户消息不包含旧的可见 [侧边对话] 前缀。
- [ ] 确认主会话没有出现子会话完成通知，左侧普通会话列表没有新增该子会话。
- [ ] 关闭侧边标签，确认子会话停止当前活动。
- [ ] 切换浅色/深色主题，并缩小窗口检查启动器布局。

## 说明

- 未点击真实浏览器时，不能把槽位注册当成视觉验收。
- 真实子会话测试产生的子会话保留在子代理目录；`/side-chat/end` 只停止活动，不删除持久记录。
- 只读约束在隐藏 system prompt 中，是提示级约束，不是工具级沙箱。
- 生成时只忽略本文件自身的未提交状态；本文件提交后，HEAD 可能前移一个 docs 提交。
