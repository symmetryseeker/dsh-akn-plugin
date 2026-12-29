# P0 · 推荐记录的持久化与复算

[本地使用记录](./recommendation-lifecycle.md) · [核对入口](../packages/client/src/journal.ts) · [SQLite 存储](../packages/local-store/src/recommendation-log.ts) · [跨进程测试](../test/lifecycle.test.mjs)

**一个迟到的回滚同时涉及两个问题。** 在当时可见的信息下，原评测能否复算？今天重新查看时，审计者是否还有权访问相关记录？首版按已提交的检查点回答第一个问题，每次按当前权限回答第二个问题。推送与按需两组仍使用同一份完整分配名册。

## 一条记录如何写入

1. 宿主在本地冻结评测设计、按原顺序排列的完整名册和匿名窗口 UUID。保存原件，重启后重新提供。推荐日志只保存设计与名册的合并摘要。即使没有收到任何结果，也可以先用空批次固定名册。
2. 在原证据库保存[已绑定的单次推荐计划](./recommendation-lifecycle.md)、注入观察和本地反馈。带测量标识的反馈仍走 `saveFeedback`。计划、注入和反馈在日志里只留摘要指针，展开和确认未送达只记事件。独立验收另记通过状态与成本，允许分别未知。
3. 只有显式追加时才在同一个本地 SQLite 库创建 `local_recommendation_log_v1`。按授权域、接收者和窗口 UUID 分区。同一窗口不能更换策略、增删名册或改变原始分配。日志没有任务正文、判断原文、对话或反馈理由，摘要、计分和时间仍属受限数据。
4. 以 `receivedAt` 记录本地收到事件的时刻，以 `asOf` 固定本批次的截止时刻。截止前尚未提交的回执可追加到新的检查点。新批次须向前推进，不能插进已经封存的历史。查询指定的已提交时刻，未封存时刻不返回近似结果。
5. 历史批次按时间顺序复核，逐批将上一个摘要、本批内容、设计名册摘要、分区与时间关联。相同时间只允许重试完全相同的批次，跨批次重复的相同记录只计一次。重传须保留原接收时间。冲突验收、重复采用和不匹配的修订仍报错。

```ts
// store 是隔离的 LocalEvidenceStore，roster 来自宿主冻结的本地名册。
// 每次调用都由宿主核准当前审计身份、接收者及可读的依赖闭包。
const request = { windowId, design, assignments: roster, asOf: cutoff }
const batch: RecommendationRecord[] = [
  { kind: 'delivered', decisionDigest, receivedAt: deliveryTime, objectDigest: boundPlan.digest },
  { kind: 'grade', decisionDigest, receivedAt: gradeTime, passed: true, cost: null },
]
const saved = auditStoredRecommendation(store, { ...request, append: batch }, currentAccess())
const replay = auditStoredRecommendation(store, request, currentAccess())
assert.deepEqual(replay, saved)
```

示例中有验收结果，仍无实际注入或采用的证据，成本也未知。返回的 `head` 可供宿主留存核对，`result` 包含完整分配评测、阶段计数和需要复核的决策摘要。

## 故障与权限边界

| 情形 | 本地测试要求 |
|---|---|
| 新 Node 进程读取同一数据库 | 已封存检查点的摘要和统计逐项相同 |
| 第二个连接重传旧事件并追加迟到回滚 | 新检查点出现复核标记，旧检查点原样保留，独立验收不变 |
| 批次前半部分有效，最后一条重复计分或缺少所需对象 | 本次日志写入整体回滚，可按原时刻重新提交修正批次 |
| 当前授权域、接收者不符，或胶囊、候选、所引用的证据对象任一失去读取权限 | 历史检查点整体不可读，不以可见子集重新估算净收益。拒绝时不返回阶段计数 |
| 计划正文被本地删除，随后重新导入相同对象 | 删除标记仍阻止该检查点复算。日志不会从副本复原正文 |
| 已存批次在数据库中被意外改写 | 摘要核对失败，停止复算 |

核对器以现有存储的写事务串行化追加和验证。任何检验异常都会回滚本批次的日志写入。此前独立保存的原始证据保持原状。如果在保存证据后、提交日志前退出，采集器需重交原批次，不能把证据存在视为已经送达。

## 借鉴与限制

* [SQLite 事务文档](https://www.sqlite.org/lang_transaction.html)说明立即写事务的锁语义。这里沿用本地存储的 `BEGIN IMMEDIATE`，包括读取历史时的核验。此实现每次从窗口开头重放，适合小规模离线验证。并发吞吐、锁等待和大窗口开销尚未测量。
* [CloudEvents 核心规范](https://github.com/cloudevents/spec/blob/main/cloudevents/spec.md)将事件身份和重复投递区分开。首版在固定分区内按完整规范化记录去重，保留原接收时间。跨宿主或更换时间戳的重试仍需稳定的来源与事件标识。
* [GateMem](https://arxiv.org/html/2606.18829v1)把合法使用、越权与主动遗忘分开考察。本次只验证本地读取拒绝和删除标记。未运行 GateMem，也未证明派生摘要、缓存、备份和模型记忆均已清除。

可信宿主负责检查外部权限、真实的记录时间、完整名册、依赖链与保留期限。核对器不会签发访问凭证。直接控制数据库者仍能改写整段历史，摘要链只能发现部分不一致，不能替代外部签名或独立保存的检查点。删除正文后日志仍留有受限的统计与摘要，尚无自动清理策略。当前只应使用隔离测试库。

## 复核和后续

运行 `pnpm build` 与 `node --test test/lifecycle.test.mjs`。测试在临时目录使用合成对象、真实 SQLite 和独立 Node 进程。没有向真实 Agent 推送，也没有产生模型性能或显著性结论。

[两组检索与费用核对](./lookup-accounting.md)已支持主动检索请求、实际取用和分项成本。[本地只读目录](./local-knowledge-directory.md)已验证共同来源撤回后，对派生判断、目录摘要与缓存的访问随之失效。

对显式使用[接收者配额](./subscription-quota.md)的订阅，追加送达或未送达回执时，在同一事务内结算匹配的预留。读取历史检查点不会重新扣减名额。回执冲突、未取出却声称送达或计划不符会回滚整批写入。

[配对净收益复核](./paired-route.md)从同一截止时点的已封存检查点读取各任务对。登记顺序由任务池和窗口摘要约束，历史重读不会产生新的独立样本。
