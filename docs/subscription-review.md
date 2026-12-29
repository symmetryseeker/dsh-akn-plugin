# P1 已取出建议的本地停用清单

同一条建议可能已经被接收端取出，送达回执还在路上，此时原始依据被撤回。只从目录删除该项，接收方仍可能继续使用旧副本。反过来，把撤回直接记成未送达，会篡改评测分母和传播记录。

[reviewTaskSubscriptions](../packages/client/src/subscription-review.ts) 允许隔离宿主复查已经取出的建议，返回需要停用的决策标识。宿主可在重新连接、收到治理变更或准备复用旧材料时调用。停用核对不占用推荐名额，不依赖同源冷却是否结束。只覆盖使用[本地配额](./subscription-quota.md)的任务。没有部署监听器或向真实 Agent 发送消息。

## 一次撤回与迟到回执

假设修订 D 同时引用 B、C，两者都引用 A。接收方只列出了 D。另一条建议 E 与 A 无关。

| 顺序 | 发生的事 | 复查结果 | ABS 与额度 |
| --- | --- | --- | --- |
| 1 | 接收端取出 D，尚无送达凭证 | 来源和权限仍有效，无新增提醒 | 送达未知，占用一个名额 |
| 2 | A 撤回 | D 进入停用清单，生成一条提醒。E 不受影响 | 送达仍未知 |
| 3 | 接收方确认已处理该提醒 | 不再重复提醒，D 仍停用 | 不释放额度，不补记回滚 |
| 4 | D 的送达凭证随后通过 ABS 核对 | 下一次复查生成新提醒，之前的确认不能覆盖它 | 按原送达记录结算，不推断采用或任务成败 |

如果 A 先撤回、D 尚未取出，[读取入口](./directory-evidence.md)会重新检查依赖。仅预留、已确认未送达且从未进入停用清单的项，以及各类静默决策不会新增停用提醒。已记录的停用不会因为恢复审批、权限回升或收到未送达记录自动清除。再次使用需要新的独立决策。

## 权限与处理方式

```ts
const result = reviewTaskSubscriptions(store, {
  design, assignments, acknowledge: handledNoticeDigests,
}, {
  scopeDigest, receiverDigest, reviewable: allowedDecisionDigests,
  directory: currentDirectoryGrant,
})
```

- `assignments` 来自同一设计下宿主保存的名册。对每项重新计算决策摘要，选中的订阅须与同一授权域和接收者的预留记录匹配。宿主负责提供完整的待查名册，接口不枚举其他任务。不同设计分批复查。
- `reviewable` 是宿主当前允许核对和确认的决策摘要集合，独立于读取材料的权限。缺少任一选中项的控制权限，整批失败。传入 `directory: null` 明确表示已失去正文权限。临时查询故障应先隔离旧副本并重试，不要伪装成权限撤销。
- 有目录权限时，宿主应提供本批完整授权，包含允许列出的修订和可读依赖。禁止用分页结果代替完整授权。L2 降级、策略版本改变、上游不可读、修订到期、撤回、证据删除、未决争议及目录已识别的冲突均会触发保守停用。跨授权域或接收者的请求直接拒绝。
- `suspended` 是本批必须隔离的决策摘要，包含已确认过的项。`pending` 仅含待处理的 `decisionDigest`、`noticeDigest`。没有材料原文、来源身份、修订标识、争议细节或单独授权原因。摘要仍是受限本地数据。
- 宿主先阻止继续使用旧材料，定位依赖它的本地工作，再将实际处理过的通知摘要放入下次 `acknowledge`。同阶段可重复确认。未知、重复列入同一批或已过期的通知标识会使事务回滚。遇到错误时先隔离，再用空确认列表重新核对。确认仅表示处理了该条提醒，不能充当删除、回滚或事实更正的证明。

## 一致性与限制

[停用记录](../packages/local-store/src/subscription-stops.ts)在现有预留表按需增加一个可空状态列。当前配额状态、已授权依赖图和停用更新使用同一个 SQLite 写事务。重连后重新核对当前状态，未确认的提醒保持相同标识。通知标识同时绑定原决策和取出或送达阶段。普通推荐额度为零时也能复查。[ABS 日志](./recommendation-journal.md)仍独立保留送达、注入、采用、外部验收和成本。

当前能力有明确边界。发现延迟取决于宿主复查频率。两次复查间出现又消失的短暂异常可能漏掉。目录有效也不等于当前任务适用，更不能替代计划级授权。历史任务胶囊到期阻止新读取，不能据此认定当时的知识失效。外部权限、宿主的实际隔离动作和 SQLite 不在同一事务内。无法强制召回已交付的副本，无法发现没有登记的复制关系。

## 借鉴与复核

- [W3C PROV-DM](https://www.w3.org/TR/prov-dm/#term-Invalidation)把实体失效与此前的使用区分开。这里沿 AEXP 已声明的依赖追踪派生修订，保留历史使用记录。没有新建一套线协议。
- [Kubernetes API 的历史版本失效处理](https://kubernetes.io/docs/reference/using-api/api-concepts/#efficient-detection-of-changes)与 [client-go Reflector](https://github.com/kubernetes/client-go/blob/master/tools/cache/reflector.go)提供了重新列举当前状态的实现参考。这里从已授权名册重新核对，没有实现远端事件流或历史重放服务。
- [Pang 等，Zanzibar，USENIX ATC 2019](https://www.usenix.org/system/files/atc19-pang.pdf)讨论内容更新与权限更新之间的顺序。本试点只在单份本地数据库中串行核对，不能声称具有分布式外部一致性。

执行 `pnpm typecheck`、`pnpm build` 和 `node --test test/directory.test.mjs` 可复核[合成用例](../test/directory.test.mjs)。测试使用临时 SQLite、独立连接及受控时钟，覆盖共同来源撤回、迟到送达、确认重试、权限收缩、到期边界、缺失治理记录和整批回滚。未在新基准上计分，不能由此推断多智能体任务收益。
