# ABS 0.1 初始任务评测标准

**状态为 Draft / Pilot。** ABS 是 [AEXP 0.1](./AEXP-0.1.md) 的可选评测规范。用 `BenchmarkTask.extensions["https://aen.dev/extensions/abs/0.1"]` 固定评测语义。AEXP 保存内容摘要、试验与证据引用，AEN 负责检索和消费。未声明 ABS 的旧任务可以按 AEXP 读取，不能获得本版的迁移广度加分。

## 最低验收要求

每个任务固定一个主族，写入 `task.taxonomy[0]`。其他标签仅作细分。每个硬条件各占一条 `acceptance`，`id` 必须匹配且 `required=true`。任何必选项不通过，整次作答失败。另记过程质量、工具调用、成本和延迟。禁止用文风、总分或低成本抵消事实错误、越权和回归。

| 标识与主族 | 评分器 | 必选项 | 建议固定材料与边界例 |
| --- | --- | --- | --- |
| T01 software-engineering | code | fail-to-pass, pass-to-pass, scope | 冻结提交、失败测试与回归集，检查无关改动 |
| T02 mathematics | hybrid | result, derivation, domain, boundary | 题面、假设与等价解，检查边界和推导中的非法步骤 |
| T03 scientific-research | hybrid | method, evidence, reproduction | 版本化数据与方法，复算关键结论，标注不确定性 |
| T04 data-analysis | code | data-integrity, method, result | 固定表、键、缺失值和数值容差，检查重复连接 |
| T05 document-generation | hybrid | facts, constraints, usable-output | 原始事实表、版式约束和打开测试，核对引用和单位 |
| T06 tool-operation | code | target-state, permissions, side-effects | 隔离初态、允许操作清单和终态差异，越权直接失败 |
| T07 multi-turn | hybrid | new-requirements, retention, no-regression, usable-output | 逐轮需求和保留项，对照各版产物，覆盖新增正确但旧约束丢失的情况 |
| T08 information-retrieval | hybrid | sources, entailment, coverage | 冻结语料快照，对照引文逐项核实断言并记录资料缺口 |

`code` 使用可重跑断言。`hybrid` 同时保留确定性检查和明确的人工或模型评分规则。记录量表、实现、校准集、评审者和分歧处置。规则存在与评分器真实有效需要分别核验。

## 分层与准入

- `difficulty` 从 L1 单步明确，到 L2 多个明确约束、L3 跨步骤依赖、L4 多工具或含歧义、L5 长程开放问题。由出题方在看到结果前分级，按族和难度分别报告。
- `maturity` 为 B0 草稿、B1 已审阅、B2 具备受控试验前提、B3 复现候选、B4 维护中的基准。B1 要求 reviewed 状态、评审者和时间。B2 起要求 validated、题意和验收对齐及可解性审查、低污染风险、固定材料、预算、种子策略和可追溯评分器。校准集上 `correctAccepted`、`wrongRejected`、`nearMissRejected` 均为 1。B3 和 B4 至少需两名不同评审者。独立复现与长期维护仍需人工查验。
- `suiteKind=transfer` 时声明 `sourceFamily` 和 `distance`。D0 原样回放，D1 同族新实例，D2 跨项目或数据集，D3 跨任务族，D4 跨模型或宿主环境。正式运行还须写入 `sourceFixtureDigests`。除 D0 外拒绝源与目标材料的相同摘要。复制改写、同一仓库和题目泄漏还需人工排查。只有真实改变配置并保留可比对照才可解释 D4。
- `abs validate FILE --formal` 检查任务与评分器元数据及摘要。它无法证明材料真实、实现可重现或评审人独立。运行前另行冻结任务、经验修订、模型、宿主、环境、重复次数、随机化、停止规则、费用上限和异常处理。

## 五组配对报告

A 不提供经验，B 等预算通用检索，C 仅自身经验，D 仅网络经验，E 自身与网络经验。对同一任务、配置和重复序号各运行一组。执行顺序随机化并隔离上下文。保留未命中、拒绝、失败和负迁移。输入格式见 [合成样本](../benchmarks/abs/example-synthetic.json)，每行具有唯一 `runId`。`cell` 表示统一的模型、宿主和环境组合，`injected` 表示实际注入。

`abs report FILE` 拒绝重复运行和缺组。对 C−A、D−A、D−B、E−C、E−A 分别报告。先在同一任务内平均重复，再在同一族和配置内等权平均任务。正迁移是失败变成功，负迁移是成功变失败，净值为两者之差。附两组成功率、注入率、成本和延迟差。`net95IfIndependentTasks` 为配对任务差在 [−1,1] 上的保守 Hoeffding 区间，仅在任务独立时解释。共享仓库、来源或模型家族会造成依赖，需按来源分组复核。报告仅作描述，不自动提升证据等级。

## 对照试验的证据复核

五组配对报告只描述结果。另行申请 H3 时，评测器和经验接收方会复核试验记录。两组须使用同一预登记主指标，保留的重复序号、尝试序号和评分器须逐项对应。声明的随机化方式和种子策略须与任务计划一致。已排除的试次不能单独支撑因果主张。

例如，每组完成 3 次试验，费用只记录了 3 次基线和 2 次处理结果。此时可以展示已观测费用的均值，标明覆盖数为 3/3 和 2/3。缺失的费用不能按零计算，也不能用这 2 次推断处理降低了费用。主指标缺测、有效试次错配或无法给出有效差值区间时，结论为 `inconclusive`，证据等级最高为 H2。若一组完全缺少主指标，AEXP 0.1 必填数字字段使用占位值 0，请同时检查 `counterfactualEligibility` 和 `uncertainty.method`。

接收方根据底层试次重新核算均值或成功率、差值、区间和结论。历史材料若无法支持原有结论，原始记录保留，相关 H3 主张不能通过本轮复核。对照成立仍需独立确认数据来源、评分器有效性和试验是否按计划执行。

## 与 AEN 排序的关系

作者的 `generality` 声明为零分。有效的迁移加分须绑定同一 H3 主张、被评测的前一修订、经过验证的任务与真实或记录运行。预览版仅采用非 D0、无排除样本、成功率显著提高且可复算的对照。一个匹配目标族记为 `scene_specific`，两个或更多目标族最多记为 `domain`。仅返回实测覆盖范围内的加分。未知兼容性、争议和负迁移取消加分。`minGenerality` 以核验结果为准。此版本不自动授予 `universal` 或 H4。

## 本地复核

```sh
aen abs list
aen abs template T02 > math.json
aen abs validate math.json
aen abs validate math.json --formal
aen abs smoke
aen abs report benchmarks/abs/example-synthetic.json
```

草稿的 `--formal` 检查应失败。`smoke` 检查八个模板的结构，并在 T01、T02、T07 上执行合成正例、错例和近似错例。其余五类当前只有规则和模板。所有合成样本均不能证明真实模型收益。
