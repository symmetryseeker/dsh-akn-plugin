# P1 接收者配额与同源冷却

[本地订阅](./task-subscription.md)决定一次任务是否值得提出建议。多个任务并发时，即使每次最多推荐一条，两个进程仍可能同时看到最后一个名额。现在可在同一台机器的同一份 SQLite 库上显式调用 [reserveTaskSubscription](../packages/client/src/subscription.ts)，让多个进程共用接收者限额。未启用服务、后台监听、消息发送或自动注入。

## 哪些状态占用名额

| 状态 | 名额 | 同源限制 | 转换依据 |
| --- | --- | --- | --- |
| 静默 | 无 | 无 | 控制组、不匹配、已超额、同源或核验未通过。原始分配仍进入 ABS |
| 已预留 `reserved` | 占一个，最晚到任务胶囊到期 | 阻止重叠来源 | 预检通过后在写事务中复查余额和来源，成功才发出本地预览 |
| 已取出 `taken` | 占一个，即使胶囊过期 | 阻止重叠来源 | 重新核权并通过一次性读取。此时送达仍未知 |
| 已送达 `delivered` | 从首次结算起占用 `windowMs` | 从首次结算起冷却 `cooldownMs` | [ABS 本地日志](./recommendation-journal.md)核对通过的送达记录，计划摘要须与预留一致 |
| 未送达 `undelivered` | 释放 | 解除该项限制 | 宿主确认未送达并经日志核对。可在取出前或取出后确认 |

以可信本地时钟计，令 $R$ 为尚未过期的预留数，$T$ 为取出后送达未知数，$D_W$ 为结算时间落在 $(t-W,t]$ 的送达数。剩余名额为

$$
  B(t)=M-R(t)-T(t)-D_W(t).
$$

只有 $B(t)>0$ 且选定判断的来源键与预留、待确认和冷却中来源均无交集时，才可增加一个预留。写事务串行执行，取出将一个预留移到待确认，送达将待确认移到已结算，其他终态或自然到期只会减少占用。因此在同库、固定限制、可信宿主和时钟假设下，任意并发顺序都不会让占用数超过 $M$。冷却时长可以长于或短于配额窗口。即使冷却为零，尚未结算的同源候选仍会互斥。

这是本地记账约束。它不能保证外部消息只到达一次，也不能约束绕开此入口的宿主。送达时刻、读取、注入、采用、验收和模型计费仍需分别记录。

## 如何接入隔离宿主

```ts
const result = reserveTaskSubscription(store, {
  design, opportunityId, arm, capsule, trigger: 'failed_check',
  categories: ['counterexample', 'experience'], localSufficient,
  maxBytes: 8192, estimatedMaxTokens: 2048,
}, { signal, directory, authorizeEvidence }, {
  scopeDigest, receiverDigest, policyDigest,
  maxOffers: 2, windowMs: 60000, cooldownMs: 120000,
})
// 保存全部 assignment 和 decisionDigest，包括 offer 为 null 的任务。
// 仅在确实需要核验时取出。成功返回 { plan, content }。
const material = result.offer?.readOnce()
```

示例数值仅演示接口。可信宿主提供与设计一致的授权域、接收者、策略和预先固定的限制。初次需要查询时建立本地表。以授权域和接收者分区，切换任务分层或策略版本不重置余额。改变已固定的限制会失败。试点尚无在线变更限额的迁移入口。原先从宿主接收余额与近期来源的 `decideTaskSubscription` 仍可用于独立离线决策，不能用它绕过同一试验的配额。

1. 控制组和已知无需建议的任务跳过配额查询。其余任务先取余额与近期来源，再做目录匹配与 L2 预检。宿主回调期间不持有配额写锁。
2. 预检后重新竞争名额。若其他写入者先取得名额或重叠来源，记为 `quota_race` 或 `cooldown_race`。保留已评估的候选、原组别和零推送决策，不再探测下一条。SQLite 写锁超时或存储异常会抛错，须单独记录基础设施失败。
3. `readOnce()` 复核目录权限、证据、预算、到期与取消信号。只有从有效预留成功转为已取出的调用才返回内容。没有送达证明时禁止推断已送达。撤回或取消阻止后续读取，不能证明过去未发生送达。
4. 沿用 `auditStoredRecommendation` 追加实际回执。先将绑定计划按原规则保存到证据库。送达记录引用该计划的摘要，未送达记录无需计划正文。日志验收和配额结算在同一写事务中进行。任一条无效，整批回滚。相同回执重试不会重新扣减或延长冷却。与已有终态冲突的回执会失败。
5. 宿主继续保存冻结的完整名册。预留过的机会 UUID 不能重新申请，进程重启不会产生新的读取凭证。普通静默决策由名册保证不重复。取出后进程崩溃时，需靠真实回执对账。单凭超时就释放可能导致超发，当前选择保留该占用，最坏情况下会一直阻塞该接收者。

## 持久化与边界

[配额表](../packages/local-store/src/subscription-quota.ts)仅保留分区、配置、机会、决策、计划和回执摘要，另存来源键、状态和时间。没有任务原文、判断内容或会话凭据。来源键仍可关联，按本地受限数据管理。没有自动清理终态记录。检测到时钟回拨或配额表只剩一张时拒绝继续。无法防止有人重置整个数据库、篡改时钟或伪造宿主事实。

配额和冷却从回执首次成功结算时开始，延迟回执会保守地推迟恢复。测量延迟仍沿用原 `receivedAt`。身份核实、目录读取和数据库之外的动作不在同一事务内。本文的约束不覆盖多机分发、独立数据库或不同授权域。普通推荐的限额不应阻断撤回与纠错。

## 可复核依据

- [SQLite 事务说明](https://www.sqlite.org/lang_transaction.html)解释了立即取得写事务与写入竞争。复用当前存储的 `BEGIN IMMEDIATE`，在持锁后重新读余额和本地时间。没有引入外部协调服务。
- [NATS JetStream 消费者说明](https://docs.nats.io/learn/jetstream/pull-consumers)及[服务端消费者代码](https://github.com/nats-io/nats-server/blob/main/server/consumer.go)展示了用未确认消息上限控制并发。AEN 另外区分未取出的预留、已取出但结果未知以及已经结算后的同源冷却。
- [Lee 等，SOSP 2015，RIFL](https://www.sigops.org/s/conferences/sosp/2015/current/2015-Monterey/126-lee-online.pdf)讨论请求身份、持久完成记录与重试。这里借鉴稳定机会标识和原子结算，未实现分布式迁移、租约回收或端到端一次交付。

运行 `pnpm typecheck`、`pnpm build` 和 `node --test test/directory.test.mjs`。其中[双进程用例](../test/directory.test.mjs)要求两个子进程都先观察到唯一名额，再同时放行。断言一个预留成功、另一个被拒，随后新连接仍观察到零余额。其他合成用例覆盖同源竞争、接收者隔离、撤回、取消、延迟与冲突回执、时钟回拨和整批回滚。

这些测试仅验证机制。未来的等预算对照需要把竞争失败、等待和拒绝也计入原分配组，并考虑共享名额使同一接收者的任务相互影响。正式计分前要公开分组单位、负载轨迹和分析方法。
