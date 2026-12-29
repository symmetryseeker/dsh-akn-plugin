# P1 任务订阅与零推送记录

接收端在一次任务机会中最多提出一条供核验的建议。默认行为保持不变。隔离宿主可显式调用 [decideTaskSubscription](../packages/client/src/subscription.ts) 或使用[带配额的订阅入口](./subscription-quota.md)产生决策。此入口不运行后台监听、不向 Agent 发消息、不执行经验，也不把建议写入提示词。

## 如何作出一次决策

宿主在看到结果前固定 [ABS 窗口](./knowledge-attribution.md) 的接收者、授权域、策略、分层、验收者、收益权重和分配概率。每次机会提供唯一的小写 UUID、已分配的组别、任务胶囊和触发事件。事件可为任务启动、检查失败、环境变化、新修订。当前只记录触发类型，四种事件使用同一套规则。宿主另行提供按优先级排列的知识类型、私人信息是否已足够、剩余额度、近期来源和本次的字节及估算 token 上限。

| 依次检查 | 返回的本地状态 | 解释 |
| --- | --- | --- |
| 分组 | `control` | 按需检索组不读取推荐目录，两组都保留[自行检索](./lookup-accounting.md) |
| 取消、到期、本地充分、额度与预算 | `cancelled`、`expired`、`local_sufficient`、`quota`、`budget` | 已知无需继续时跳过查询 |
| 目录与任务 | `unavailable`、`no_match` | 授权域、接收者、策略和阅读深度必须符合要求。仅在当前可见集合中检查类型及任务族 |
| 争议与来源 | `conflict`、`cooldown` | 排除直接或继承的争议。去重后没有可用的新来源时保持静默 |
| 单项取证预检 | `unavailable`、`budget`、`cancelled`、`expired` | 需要当前授权、环境适配及完整材料。核权失败不披露具体缺失项 |
| 通过预检 | `recommended` | 返回与决策绑定的单修订核验计划，以及正文摘要值、字节数、估算 token 数和显式读取入口 |

调用格式如下，所需上下文由可信本地宿主提供。完整的合成数据与断言见[目录测试](../test/directory.test.mjs)。

```ts
const { assignment, decisionDigest, offer } = decideTaskSubscription(store, {
  design, opportunityId, arm, capsule, trigger: 'failed_check',
  categories: ['counterexample', 'experience'], localSufficient,
  remainingOffers, recentSourceKeys, maxBytes: 8192, estimatedMaxTokens: 2048,
}, { signal, directory, authorizeEvidence })
```

即使 `offer === null` 也要保留 `assignment` 和 `decisionDigest`。宿主先固定名单，再单独记录真实回执。返回对象不会自动落盘。调用方应复用已保存的决策处理重试，重新调用会重新取时和核权。

## 去重、读取与拒绝

1. 在[只读目录](./local-knowledge-directory.md)中，任务族须同时出现在胶囊、判断和修订的适用范围。优先考虑订阅者指定的类型，同类优先选来源键较少的项，最后按判断引用的规范 JSON 顺序打破并列。H0–H4 不赋予读取或执行权限。这个固定排序偏向依赖少的材料，尚未验证其收益。
2. 沿已声明的依赖图收集修订、观察和轨迹会话摘要。在授权域及接收者范围内计算来源键。按顺序保留来源不重叠的候选，再选首个与近期送达来源无交集的候选。共同祖先和同一会话的多次引述不能占据多个位置。隐去或错误标注的同源关系仍可能漏判。摘要可被关联，仍需按本地受限数据管理。
3. 只为该候选预检一次，不遍历其他候选寻找能通过授权或预算的替代项。这样限制了探测次数，也可能错过更合适的材料。计划仅供核验，保留必要反例和适用限制，禁止截断正文以适应预算。字节和 token 约束针对序列化的内容区段，不能代替真实推理费用与端到端耗时核算。
4. `offer.preview.read()` 再次查询当前目录，并独立请求精确到计划、判断和区段的 L2 授权。使用两者可读集合的交集，再检查依赖、争议、到期、预算和内容摘要。授权收缩、撤回共同来源或取消订阅后，可返回 `null`。详见 [L2 取证边界](./directory-evidence.md)。已读取的材料无法追溯收回。

## 归因与证据边界

[归因记录](../packages/client/src/attribution.ts)新增可选的 `assignment.subscription`，将触发事件、状态、设置摘要及按候选顺序排列的来源键组绑定到决策摘要。设置摘要包含去重排序后的近期来源，不能单靠摘要复现输入。宿主负责保留可复算的受限配置。候选表只包含通过可见性、类型、任务族、冲突与同源过滤后的引用。未匹配不说明其他授权域是否存在知识。

静默任务仍保留在原分配组。预检、实际送达、阅读、注入、采用和独立验收分别核对。仅有核验计划无法证明采用。通过[生命周期](./recommendation-lifecycle.md)与[本地日志](./recommendation-journal.md)校验绑定、重复回执和名单改变。程序不证明随机化真实发生，也不从缺失验收或未知费用推断收益。

本入口仍由宿主提供剩余额度与近期来源。多进程试点可改用[接收者配额与同源冷却](./subscription-quota.md)，从同一 SQLite 库取得余额并原子预留。竞争失败会保留候选并记录 `quota_race` 或 `cooldown_race`。预留只占用可用名额，已确认送达才进入滚动计数。每次决策的计算开销仍需计入实验。

## 参考与检验方式

- [NATS 客户端协议](https://docs.nats.io/reference/protocols/client)的取消订阅与消息数限制提供了接口参考。这里使用本地取消信号和外部额度。未接入消息代理，也没有持久订阅的交付保证。
- [Proactive Agent / ProactiveBench](https://arxiv.org/abs/2410.12361)用接受或拒绝标注主动建议。这里把接收行为和任务验收拆开，防止把好评直接算成纠错。
- [PRISM](https://arxiv.org/abs/2602.01532)研究在不确定性下权衡干预收益和负担。这里先验证可拒绝的固定规则。后续应预先登记等预算强检索对照，再独立比较固定与自适应干预。当前没有复现该论文或训练门控模型。

执行 `pnpm typecheck`、`pnpm build` 和 `node --test test/directory.test.mjs` 可复核本地行为。合成用例涵盖控制组零查询、同源去重、冷却、必要反例、预算拒绝、撤回及静默分母。它们不构成公开基准上的效果检验。本阶段没有运行真实 Agent 或对新实验计分。
