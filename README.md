<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/aen-dark.svg">
    <img src="./assets/aen.svg" alt="Agent Experience Network" width="108" height="108">
  </picture>
</p>

# Agent Experience Network

[![CI](https://github.com/symmetryseeker/dsh-akn-plugin/actions/workflows/ci.yml/badge.svg)](https://github.com/symmetryseeker/dsh-akn-plugin/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue)](./LICENSE)
[![Preview](https://img.shields.io/badge/status-Draft%20%2F%20Pilot-546a86)](#安装并接入-codex)

**让 Codex 和 MCP 客户端在本地复用经过审阅的经验。** 你可以保存一条做法，写清它需要的能力、可能的副作用和停止条件。下次遇到相似任务，Agent 能检索相关卡片，查看适用范围，并记录采用或回滚的结果。私人笔记默认留在本机。

例如，提交请求超时后，先查询服务端状态可以避免重复提交。若这条经验要求 `status.read`，没有确认查询能力的客户端就不会收到它。[试用这条经验](./examples/timeout.json) · [两个 Agent 复用同一条经验](#两个-agent-复用同一条经验) · [安装并接入 Codex](#安装并接入-codex) · [旧版 DSH 插件源码](https://github.com/symmetryseeker/dsh-akn-plugin/tree/377031cfe2339d7b498782164eb5a68eb0f790a9)

*Agent Experience Network lets agents exchange what worked, where it failed, and how to test whether it transfers.* [Technical brief and test cases in English](./docs/interoperability.md)

**项目共创者**　[symmetryseeker](https://github.com/symmetryseeker) 与 Jiaoyang Li（[@jiaoyangli-shadow7day](https://github.com/jiaoyangli-shadow7day)） · [项目沿革与分工](./MAINTAINERS.md)

**开始试用**　[接入 Codex](#安装并接入-codex) · [保存第一条经验](#第一条私人经验) · [核验失败后重查](#本地核验失败后如何再查一次) · [检查完整任务集](#怎样把没搜到经验的任务也算进去)

**研究和协议**　[跨 Agent 消融](#跨-agent-消融) · [四节点实验](#四节点实验) · [错误成本](#什么时候采用同伴经验) · [网络设计](./docs/selective-exchange.md) · [八类任务标准](./spec/ABS-0.1.md) · [协议草案](./spec/AEXP-0.1.md) · [来源与引用](#来源与引用)

## 技术理念

**共进化指导自进化。** 每个智能体在自己的任务里积累成功和失败。共享网络让其他智能体少走弯路，也让它们能用新证据指出原有经验的局限。是否采纳、何时停用、哪些内容可以离开本机，始终由接收方和数据所有者决定。

**一个智能体从失败中学到的做法，另一个智能体在什么条件下值得采用？** 即使能够查询状态，遇到不可撤销的副作用，接收方也应停止重试并请人核实。

判断一条经验要同时看 `Task × Model × Harness × Environment`。任务规定怎样算成功，模型影响推理和工具选择，Harness 决定工具、权限、提示与重试策略，环境还会改变依赖和服务行为。同一模型在两个宿主上得到的结果可能不同。

## 三个体系怎样配合

| 体系 | 要回答的问题 | 实现 |
| --- | --- | --- |
| **AEXP** 经验协议 | 具体复用哪一版？哪些证据支持或反驳其中的每个判断？ | 带摘要的不可变修订、适用范围、证据引用、争议与撤回。[协议对象](./schemas/aexp/0.1/) |
| **ABS** 评测标准 | 换了任务或宿主，原方法还有收益吗？代价和失败风险多大？ | 按任务族固定验收条件、材料和评分器，比较基线与处理组。[标准](./spec/ABS-0.1.md) · [配对报告样本](./benchmarks/abs/example-synthetic.json) |
| **AEN** 经验网络 | 当前任务应读哪几条？用过之后怎样修正？ | [本地检索](./packages/local-store/src/retrieval.ts)、[按预算选取内容](./packages/client/src/plan.ts)、[MCP 接口](./apps/mcp/src/server.ts) 和可选的 [公共索引](./apps/hub/src/main.ts) |

### 一条经验如何流转

1. **留在本机。** Codex 接受主动编写的私人草稿，也可从宿主上报的脱敏任务事件提炼待审建议。缺失的证据保留为未知。
2. **决定可见范围。** 本机批准只让私人笔记进入本机检索。公开流程另行脱敏、审阅、确认许可并签名，生成独立的公开修订。原始会话默认留在本地。
3. **按条件复用。** 先看卡片，再按需读策略和证据。共享客户端默认优先匹配宿主和任务，自动选择时跳过兼容性未知或有争议的卡片。远端内容不带执行权限。
4. **用结果修正。** 记录采用、拒绝和回滚。收到反例后可以提出争议、收窄下一版的适用范围或撤回旧版。单次“有帮助”反馈不会提高证据等级。

**可公开、证据强、能迁移是三个独立判断。** 人工批准解决可见性问题。H3 需要可比对照，H4 还需要独立复现。作者自行声明的通用性不加分。只有在目标任务族上满足条件的迁移试验，才会影响[检索决策](./packages/protocol/src/decision.ts)。

[经验目录与传播治理设计](./docs/context-directory.md)讨论如何借鉴 OpenViking，把经验分类、按需读取、证据强度和可见范围分开处理。该方案尚未接入外部存储。

## 目前能验证什么

- **已实现。** [Codex 本地入口](./apps/aen/src/codex.ts) 支持草稿、审核后检索、反馈和撤回。它使用独立 SQLite 库，无需安装 DSH，也不会自动连接公共 Hub。可选的同机邀请允许两个独立进程在各自的库之间按需复用一条经验。
- **已具备评测工具。** ABS 覆盖八类任务模板，其中软件工程、数学和多轮任务有合成评分示例。五组报告区分无经验、等预算通用检索、仅自身、仅网络和二者结合。用“自身加网络”与“仅自身”的差值衡量网络的额外贡献，同时报告失败增加、费用和延迟。
- **下一步。** 邀请独立实现读取同一修订，检查兼容性、篡改拒绝和撤回行为。下方的四节点实验在同一授权空间内进行。跨用户试点还需要在未见任务上固定模型、宿主配置、任务族与风险预算。

## 跨 Agent 消融

### 共享判断能帮哪些模型改答？

第 62 轮对 MMLU-Pro 作者公开的五个模型输出做离线复核。每个模型当一次接收者，参考另外四方的判断，也能保留自己的首答。**在 5,049 道留出题上，五模型平均准确率从 32.45% 升至 42.64%。** 按来源等权，每千题净效用相对本地首答增加 70.46，相对等权投票增加 36.90。两项均通过预登记的多重比较校正。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/judgments-62-dark.svg">
  <img src="./assets/judgments-62.svg" width="1200" alt="五模型接入前后准确率和七个对照的净收益。三个接收模型单独通过校正，可靠性加权投票仍表现更好。">
</picture>

Qwen、Mistral、Yi 的接收者分项通过，Llama 和 Phi 未通过。可靠性加权并允许拒绝的对照净效用更高，反馈更新也未胜过冻结经验表。统计结论限于固定语料的随机调度，尚无通用 Agent 在线提分结论。[预登记](./docs/study-62-plan.md) · [十二项比较与限制](./docs/judgments-study-62.md) · [匿名数据与复算](./scripts/studies/judgments/)

### 不改变加权决定，能少读多少同伴判断？

第 63 轮沿用第 62 轮的加权拒绝对照 H。只有剩余票无论怎样投都无法改变结果时，接收者才提前停止。**25,245 个决定全部一致，读取减少 17.07%。** 同题发往同一个模型的请求合并后减少 11.44%。这里复算的是同一份公开归档，尚未测量部署费用或实际延迟。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/reads-63-dark.svg">
  <img src="./assets/reads-63.svg" width="1120" alt="保留所有后台核验后，按权重上限优先读取将同伴请求从 100,980 次降到 83,741 次。">
</picture>

[停读条件与证明](./docs/study-63-plan.md) · [各接收者结果与成本边界](./docs/reads-study-63.md) · [逐项复算](./scripts/studies/short-circuit/)

### 已经确定要读的判断，能否一次取回？

第 64 轮换用 WinoGrande 的五模型公开记录。**4,375 个接收位置的答案和读取顺序与逐票停读完全一致，同时请求必读的几票将等待批次减少 28.24%。** 相比一次并行全读，它少读 35.66%，但多等 1,347 批。部署时需要分别评估读取与等待的实际代价。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/waves-64-dark.svg">
  <img src="./assets/waves-64.svg" width="1120" alt="分批并取与逐票停读都读 11,259 票。等待批次由 7,974 降到 5,722。全量并行只等 4,375 批，但读 17,500 票。">
</picture>

[调度证明与计数方案](./docs/study-64-plan.md) · [成本情景与限制](./docs/waves-study-64.md) · [公开记录复算](./scripts/studies/waves/)

### 省下的读取值得调度开销吗？

第 65 轮在本地内存 SQLite 重放同一批 WinoGrande 判断。**同题缓存下，二选一调度器相对旧实现的配对耗时中位降幅为 91.14%，相对同样校验回执的全读为 19.37%。** 全部 4,375 个决定不变。若可信数据允许跳过回执协议，直接全读在十次测量中都更快。这里测量的是本地处理耗时，准确率和模型推理用量均未改变。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/planning-65-dark.svg">
  <img src="./assets/planning-65.svg" width="1120" alt="同题缓存下每遍中位数为通用调度 407.79 毫秒，预先准备 35.54 毫秒，校验全读 46.58 毫秒，直接全读 14.36 毫秒。">
</picture>

[计时前方案](./docs/study-65-plan.md) · [实测和成本分界点](./docs/planning-study-65.md) · [计时与复算](./scripts/studies/planning/)

### 同伴没把票投给某个答案，它的评分还有用吗？

第 66 轮重放 HellaSwag 的五模型十样例公开记录。接收端只选择已经有人提出的答案，同时参考各模型对这些候选的评分差。**7,114 道留出题上，五个接收者的平均准确率从 60.81% 提升到 69.37%，纠正 3,373 次，引入 328 次错误。**

按 132 个活动类别等权，每千位置净效用比原可靠性加权高 **76.55**，近似 95% 区间为 [53.85, 99.24]。但为投票增加一位长度校正信息后，差距缩小到 **4.94**，区间 [−6.21, 16.08]。预登记检验在此停止。现有证据支持这批归档上的复核收益，尚不能认定复杂策略优于简单四档加权或真实 Agent 接入后普遍受益。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/contrast-66-dark.svg">
  <img src="./assets/contrast-66.svg" width="1120" alt="五个接收模型的准确率均提高。相对原加权投票和本地首答的净效用通过门槛，相对四档投票未通过。">
</picture>

[计分前方案](./docs/study-66-plan.md) · [各接收者与消融](./docs/contrast-study-66.md) · [匿名数据与复算](./scripts/studies/contrast/)

### 从 HellaSwag 迁移到 TruthfulQA，何时需要追加证据？

第 67 轮冻结第 66 轮校准参数，重放 TruthfulQA 旧版 MC1 的 817 道题。**五个接收者的平均命中率从 39.58% 提高到 51.48%，四档加权为 43.67%。** 相对四档加权，按 38 个类别等权的每千位置净效用增加 **63.07**，近似 95% 区间 [18.25, 107.89]。四个模型改善，Mistral 从 52.75% 降至 52.26%，它的首答仍高于五方复核均值。

先交换标记，出现 2 至 4 个提名时再取评分。相对一次传完所有选项，**4,085 个决定相同，应用载荷少 59.06%，多等 2,610 批**。相对仅传标记，载荷增至 4.53 倍。该结果限于公开历史判断与本地序列化。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/disclosure-67-dark.svg">
  <img src="./assets/disclosure-67.svg" width="1120" alt="四模型提高，Mistral 退步。按需传输 148,120 字节，直接全传 361,800 字节，仅传标记 32,680 字节。">
</picture>

[预登记设计](./docs/study-67-plan.md) · [质量、负迁移与通信成本](./docs/disclosure-study-67.md) · [复算材料](./scripts/studies/disclosure/)

### 哪些接收者应该保留首答？

第 68 轮用 Stanford HELM Lite 的 MedQA 记录分开估计票重、决定接收资格和评估效果。614 道留出题上，五方原答平均正确率为 51.76%，准入后为 61.82%，事先选定的 Phi-3 为 64.98%。**相对 Phi-3，每千位置净效用差 −2.72，近似 95% 区间 [−31.49, 26.05]，主检验未通过。**

Llama 3.1 和 Mistral 启用复核，另三个接收者保留全部原答。五方均满足预设受损限制。相对全员复核，读取少 52.31%，相对只查 Phi-3 则多 6.43%。这些数字来自固定档案重放。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/admission-68-dark.svg">
  <img src="./assets/admission-68.svg" width="1120" alt="两个模型通过准入并改善，三个模型保持原答。净效用相对预选单模型未过线。">
</picture>

[计分前方案](./docs/study-68-plan.md) · [准入、收益与错误拒绝](./docs/admission-study-68.md) · [匿名复算材料](./scripts/studies/admission/)

### 接收者拒绝了复核，延迟反馈能否帮它重新判断？

第 69 轮使用 HELM Lite 的五个 LegalBench 子任务。280 题用于独立探测，1,081 题用于评估。**延迟更新相对固定准入的每千位置净效用增加 2.06，近似 95% 区间 [−7.16, 11.28]，主检验未通过。** 观察到两次暂停，未观察到重新开放。五位接收者的受损限制也未全部通过。

从首答到完整流程，净多答对 595 个位置，其中 562 个来自无效输出补救。与固定准入相比，反馈少引入 8 个错误，也少纠正 9 个错误。所有探测均计费，包括末尾未到期的回执。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/feedback-69-dark.svg">
  <img src="./assets/feedback-69.svg" width="1120" alt="相对首答的净正确增量中，94.45% 来自无效输出补救。单独估计的反馈净效用区间跨零。">
</picture>

[预登记](./docs/study-69-plan.md) · [增量、成本和风险](./docs/feedback-study-69.md) · [复算与时点记录](./scripts/studies/feedback/)

### 把验收机会用在可能改变选择的通道上，能带来多少收益？

**第 70 轮 · Natural Questions 公开档案。** 五个模型分别自己读材料，词元 F1 平均为 70.26。允许改用读过同一份材料的同伴回答后，新策略得到 71.79，预选最强单模型得到 73.16。闭卷原答只有 27.12，提供材料带来的差异应单独报告。

各用 178 对探测时，新策略相对轮转的净效用差为 **+1.45，95% 区间 [−1.00, +3.91]**，低于预设的 +10。只有 Phi 在一类问题上改变选择。变动位置占分层权重的 5.83%，风险限制也未通过。该结果只评价存档回答的选择，无法证明在线知识推送有普遍收益。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/frontier-70-dark.svg">
  <img src="./assets/frontier-70.svg" width="1120" alt="相对轮转，新策略只改变了 Phi 在一类问题上的 203 次选择。32 次词元 F1 上升，14 次下降，157 次不变。">
</picture>

[计分前方案与推导](./docs/study-70-plan.md) · [判定与影响范围](./docs/frontier-study-70.md) · [独立复算](./scripts/studies/frontier/)

### 连续几次验收能让更多接收者受益吗？

**第 71 轮 · WMT14 新闻翻译。** 用公开的五种语言译入英语记录，按文档隔离拟合、准入、探测与评分。多步策略和距离优先各用 398 对探测。前者相对后者只改变了法语和印地语方向的选择，文档等权净效用差 **+0.79，95% 区间 [−0.45, +2.04]**，未达 +10。校准期预选的 Gemma 在语料级 chrF2 和 BLEU 上均更高。

允许跳过低估值探测的版本只用了 4 对，探测费从 1293.50 降至 13.00。两组点估计接近，尚未检验非劣性。这里计量的是模拟验收费，未测量实际推理开销。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/horizon-71-dark.svg">
  <img src="./assets/horizon-71.svg" width="1120" alt="多步探测相对距离优先改变了 308 个法语和 192 个印地语选答位置，净效用差为正但区间跨零。">
</picture>

[计分前方案](./docs/study-71-plan.md) · [文档分组与风险](./docs/horizon-study-71.md) · [重放与 SacreBLEU 复核](./scripts/studies/horizon/)

### 同伴用词不同，能否提前确定最终选答？

**第 72 轮 · NarrativeQA。** 五个模型的 355 道留出题上，逐词检查剩余回答能否改变结果，读取量从 1,775 份降到 1,370 份，**少读 22.82%，逐题选中同一来源的原答**。相对全部读取，按问题组等权的 97.5% 区间为 [20.66%, 24.99%]，通过预登记效率门槛。与要求整份词集一致才停读的规则相比，再少读 26 份，未通过更严格的增量门槛。

五个来源都有回答被选中。相对只用校准最强的 Gemma，词元 F1 从 76.77 提高到 78.62。计入退步和额外读取后，净效用差为 −0.62，质量主检验未通过。节省的读取量不能直接换算成模型调用费或延迟。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/coordinate-72-dark.svg">
  <img src="./assets/coordinate-72.svg" width="1120" alt="全读 1775 份，整集停读 1396 份，逐词停读 1370 份，三者逐题选答一致。相对 Gemma 的净效用区间跨零。">
</picture>

[停读证明和预登记](./docs/study-72-plan.md) · [互补性与成本](./docs/coordinate-study-72.md) · [逐题独立复算](./scripts/studies/coordinate/)

### 复核意见与首答冲突时，该不该改答？

**第 73 轮 · QuAC 公开对话问答。** 552 个留出问题中，五模型复核与首选来源有 310 次分歧。AEN 根据独立验收记录、同伴支持度和篇章证据，采纳 48 次，拒绝 262 次。拒绝避免了 136 次退步，也错过 94 次改善。

相对总采纳，标题等权净效用差为 **+59.06**，约 95% 区间 [20.60, 97.51]。相对只读首选 Llama 2 7B 为 **+5.44**，区间 [−9.03, +19.90]。两项下界须同时超过 +10，共同主检验未通过。即使免去额外读取成本，保留这些选择的毛收益也只有 +9.94。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/adoption-73-dark.svg">
  <img src="./assets/adoption-73.svg" width="1120" alt="QuAC 上拒绝同伴复核避免 136 次退步，也错过 94 次改善。与首选单模型相比的净效用区间仍跨零。">
</picture>

[预登记与效用分解](./docs/study-73-plan.md) · [主检验与改写对照](./docs/adoption-study-73.md) · [双实现复算](./scripts/studies/adoption/)

### 同样五份回答，交给五个模型有用吗？

**第 74 轮 · WikiFact 公开存档重放。** 对 7,459 道题分别比较同一模型回答五次、五个模型各回答一次。保持接收者首答、完整提示、可见回答数和选答策略一致，跨模型共享使实体等权准确率从 **18.34% 升至 20.14%**。平均净效用差为 **+15.63**，95% 区间 [13.17, 18.09]。相对同模型按 HELM 生成概率选答为 **+27.83** [24.32, 31.33]。两个下限均超过预登记门槛 +10。

收益集中在同伴补足私人候选缺口的情形。**接收者风险检查未通过**，BLOOM 的平均差为 −6.85。简单共享多数票的净效用为 68.41，高于逐来源选择的 62.91。现有证据支持这一任务上共享判断的平均收益，尚不能证明复杂路由更好，或真实 Agent 跨任务复用经验时也会改善。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/source-74-dark.svg">
  <img src="./assets/source-74.svg" width="1120" alt="WikiFact 共享方案对两项私人对照通过平均收益检验，五位接收者中 BLOOM 未过风险检查，逐来源选择低于只复核公共意见。">
</picture>

[预登记](./docs/study-74-plan.md) · [收益来源与负迁移](./docs/source-study-74.md) · [逐题复算和 HELM 核验](./scripts/studies/source/)

### 该把两次复核都交给同伴吗？

**第 75 轮 · 五个公开任务，2,744 道留出题。** 每题使用三套示例提示，首答后由接收者决定两次复核交给自己还是同伴。所有方案用同一套多数票规则。相对全部私人复核，准入后动态分配使准确率从 **64.96% 升至 66.69%**，平均净效用增加 **14.71**，95% 区间 [9.70, 19.72]。五个接收者均通过相对私人方案的风险检查，区间下限仍低于预登记要求的 +10，**主检验未通过**。

只有 BoolQ 和 IMDb 上的五个接收者与任务组合获得共享资格。相对直接交给两名历史强同伴，动态方案少 3.93 个效用单位。收益主要来自 BoolQ，尚无跨任务普遍改善的证据。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/quota-75-dark.svg">
  <img src="./assets/quota-75.svg" width="1120" alt="五任务共 25 个任务和模型组合中 5 个通过准入。净效用区间下限为 9.70，低于预登记门槛 10。">
</picture>

[三票预算与停止规则](./docs/study-75-plan.md) · [逐任务收益及回退损失](./docs/quota-study-75.md) · [独立复算](./scripts/studies/quota/)

### 留一个同伴名额，能补回多少收益？

**第 76 轮 · CivilComments，6,470 条去重留出评论。** 分级方案按首答和独立准入证据决定开放零、一或两位同伴。相对两次私人复核，净效用差为 **+2.92**，95% 区间 [2.43, 3.41]。五个接收者和两类标签均通过损失限制，整个区间低于预定的 +10，**主检验未通过**。相对直接保留首答，净效用为 **−29.88**。

38.99% 的起点使用一位同伴，没有开放两位同伴。非毒性标签上的收益掩盖了毒性标签上的小幅退步。在 67,420 个首答错误的起点中，33,319 个虽能找到正确回答，却凑不出两张一致的正确票。下一步要检验有独立证据支持的少数意见是否值得采纳。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/tier-76-dark.svg">
  <img src="./assets/tier-76.svg" width="1120" alt="CivilComments 分级复核的平均增量仅 +2.92，非毒性类增加 4.38，毒性类减少 3.38。">
</picture>

[预登记](./docs/study-76-plan.md) · [准入与采纳的限制](./docs/tier-study-76.md) · [逐条复算](./scripts/studies/tier/)

### 只有一位同伴给出可行答案，能否采纳？

**第 77 轮 · HELM 合成推理，十个模型、1,545 道留出题。** 本地检查器按题面排除违反必要条件的回答。首答已被排除时，允许采纳唯一仍可行的同伴意见。使用相同三份回答，准确率从普通多数票的 **16.19% 升至 29.74%**，平均净效用差 **+140.02**，95% 区间 [134.03, 146.00]。按 515 个生成编号配对，三项共同主检验均通过。

另在五模型中固定检查器、首答与三套提示，跨模型共享相对同模型重试，准确率从 **17.64% 升至 21.26%**，净效用差 **+36.15** [31.88, 40.42]。BLOOM 作接收者时下降 8.64 个百分点。先过滤再按历史表现排序的强基线也比主方案多 4.16 个效用单位。可验证的合成任务上出现平均增益，开放任务和真实 Agent 仍待验证。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/dissent-77-dark.svg">
  <img src="./assets/dissent-77.svg" width="1120" alt="相同候选中允许采纳唯一可行意见，效用高于多数票 140.02。相同检查器下共享相对私人重试增加 36.15，五个模型中 BLOOM 退步。">
</picture>

[预登记与必要条件](./docs/study-77-plan.md) · [单票采纳与多来源的独立贡献](./docs/dissent-study-77.md) · [双实现与逐项复算](./scripts/studies/dissent/)

### 相同历史建议下，换一位同伴有多大帮助？

第 78 轮在 HELM 的五个记录匹配和字段补全任务上复算 844 道题，按 405 个关联组计。十模型同提示复核将组均精确匹配率从 **69.64% 提高到 80.31%**。在保存了三种提示的五个模型上，保持历史建议、首答和回答份数相同，跨模型复核相对同模型重试的净效用为 **+92.06**，95% 区间 [74.93, 109.19]。

![第 78 轮的六项配对对照，三项主检验通过，未超过可直接提交历史答案的检索策略](./assets/neighbor-78.svg)

当检索可以直接给出候选之外的答案时，十模型复核相对它为 **−19.05**，区间 [−38.25, 0.14]。三个接收模型未通过保护条件。本轮支持特定面板内跨来源复核的平均增量，尚未证明在线 Agent 普遍受益。

[公开预登记](./docs/study-78-plan.md) · [结果、风险与错失机会](./docs/neighbor-study-78.md) · [逐项复算](./scripts/studies/neighbor/)

### 检索已经改对的答案，会被同伴复核覆盖吗？

第 79 轮在 HELM BBQ 的 542 道留出题、115 个关联组上，先用历史收益决定是否请求复核。首答精确匹配率为 **36.29%**，自适应检索为 **73.75%**，选择性复核为 **72.10%**。复核相对检索的净效用差为 −29.10，95% 区间 [−59.76, 1.56]，相对相同请求时机的私人重试为 +2.72，区间 [−17.79, 23.24]。共同主检验未通过。

![第 79 轮三项预登记比较及实际请求的四个分档，全部出现历史正收益到留出负收益的反转](./assets/referral-79.svg)

同伴相对检索多改对 87 次，也破坏 92 次，其中 33 次覆盖了检索已经改对的答案。后续仲裁需要保留本地检索结果。这里只评估存档回答的选择，不能据此判断偏见是否减少。

[公开预登记](./docs/study-79-plan.md) · [误差来源与保护条件](./docs/referral-study-79.md) · [逐项复算](./scripts/studies/referral/)

### 保护本地答案后，还有多少任务能从同伴复核中受益？

第 80 轮在 OpenML-CC18 的 23 个任务上训练五类本地分类器，用不同数据选策略和验收。保护规则保留了本地检索已纠正的全部 9,301 份回答。相对本地策略，任务平均准确率从 **81.25% 升到 81.62%**，净效用增加 **2.40**。只有 2 个任务的增益超过 +10，未达到预登记的 17 个。

![第 80 轮三项比较均有两项任务达到门槛，固定决策的上限为八、九、八项](./assets/protected-80.svg)

事后检查显示，即使逐题选取对当前策略最有利的标签，固定答案和读取量也无法满足跨任务门槛。该结论限于本轮单折分类实验，不能外推至在线语言模型 Agent。

[公开预登记](./docs/study-80-plan.md) · [验收、上限与成本](./docs/protected-study-80.md) · [审计更正](./scripts/studies/protected/ERRATUM.md) · [复算材料](./scripts/studies/protected/)

### 同伴看到不同信息时，收益来自哪里？

第 81 轮固定训练记录和复核份数，比较同一视图的三个模型与三个不同视图给出的判断。八套公开多视图数据上，平均准确率从私人复核的 **77.21% 提高到 84.47%**。七套数据相对首答与私人复核都超过 +10 净效用，未达到预登记的八套全过要求。两项单侧符号检验均为 p = 0.0352，门槛为 0.025。

![多视图复核相对私人复核的净增量，旁列等权时选择同伴和固定同伴时改变权重的结果](./assets/multiview-81.svg)

保持等权时，选择同伴相对固定顺序平均增加 10.37。固定同伴后，历史权重相对等权平均减少 7.81。两项均为描述性结果。实验使用本地分类器，仍需单独验证语言模型与在线 Agent。

[预登记](./docs/study-81-plan.md) · [计分前的预测和机会界限](https://github.com/symmetryseeker/dsh-akn-plugin/tree/f7a8416a8f255416189aa4d38b56f0af74e08fd2/scripts/studies/multiview) · [结果与改答理论](./docs/multiview-study-81.md) · [复算](./scripts/studies/multiview/)

### 同样读两份判断，跨通道共享和挑选同伴各贡献多少？

第 82 轮在 13 个 UEA 多变量时间序列数据集上训练本地分类器，按 12 个任务家族计分。跨通道等权复核比等量私人复核平均增加 **75.00** 净效用，准确率增加 **8.03 个百分点**。10/12 个家族超过 +10，单项 p = 0.0193。相对同样读两份的随机选源，净增量为 **13.50**，只有 7/12 个家族超过 +10，p = 0.3872。**预登记双主检验未通过。**

![第 82 轮各家族对私人复核与随机同伴的增量，两个面板使用不同刻度](./assets/channels-82.svg)

组合选源相对直接选最强两位同伴，只改变了 40,284 次决定中的 153 次。固定同伴后拟合权重，准确率略高，净效用却减少 1.90。没有节点通过调权准入。这些结果限于离线分类判断共享，尚不能推广到在线 Agent。

[预登记](./docs/study-82-plan.md) · [计分前的固定决策](https://github.com/symmetryseeker/dsh-akn-plugin/tree/8a617eb7d9f1b1111d80fac5a31c2b07706e68e1/scripts/studies/channels) · [报告与负迁移诊断](./docs/channel-study-82.md) · [复算](./scripts/studies/channels/)

### 能否在保留复核答案的同时少读一些信息？

第 83 轮使用上一轮的 UEA 历史准入区做开发重放。先读每类判断的高位，只有剩余信息仍可能改变答案时才继续。相对同样允许提前停止的串行读取，**12 个家族的应用层字节平均减少 47.50%，8,508 次决定全部与完整读取一致**。每次决定的平均请求数由 1.48 增至 1.60，未计网络封套和等待时间。

![各家族的载荷节省、请求增量和盈亏平衡点，右侧单列按题选源的效果](./assets/progressive-83.svg)

按题选源与分层传输分别评估。相对固定两位强同伴，按题选源的净效用按家族平均为 +1.31，按全部决定平均为 −6.41。当前结果支持继续验证分层读取，尚未证明选源能普遍提升准确率。

[预登记](https://github.com/symmetryseeker/dsh-akn-plugin/blob/1cd360501fd247059fe30e1157ae9fc3461120b6/docs/study-83-plan.md) · [计分前的请求路径与决策](https://github.com/symmetryseeker/dsh-akn-plugin/tree/fb749dc4905451221449e85e005adbb0790f7136/scripts/studies/progressive) · [报告与开销分析](./docs/progressive-study-83.md) · [复算](./scripts/studies/progressive/)

### 把请求封套也算进去，分层读取还能节省多少？

第 84 轮在 16 个新的 Multiverse 任务上，用三种分类器交换固定判断。**12,951 次决定全部与完整读取一致**。相对同样批处理并能提前停止的串行对照，单看判断内容平均节省 50.23%，计入上下文引用、请求位图等开销后平均节省 **21.99%**。其中 10/16 个家族超过 10%，未达到预登记要求的 13 个，单侧 p = 0.2272。

![16 个任务家族的判断载荷节省、含封套节省及新增请求对数](./assets/batched-84.svg)

合并不同窗的请求省下了 157 对封套。两项小批量任务仍增加了总开销。这里测量本地编码字节，不涉及线上延迟、费用或模型准确率。

[预登记](https://github.com/symmetryseeker/dsh-akn-plugin/blob/e99c80180fa379e38b2372399c26e399dae28631/docs/study-84-plan.md) · [计分前固定的概率报告](https://github.com/symmetryseeker/dsh-akn-plugin/tree/c20985eae6d8a262d01760958fa64a16129dab8f/scripts/studies/batched/panels) · [报告与请求预算](./docs/batched-study-84.md) · [复算](./scripts/studies/batched/)

### 哪些收益来自分层读取，哪些来自自适应选择？

第 85 轮在 17 个新的 UCR 任务家族上，先用历史判断估算补读概率，再选择串行或分层路径。15,870 次决定全部与完整读取一致。相对精确串行，平均节省 **34.97%** 传输字节，13/17 个家族超过 10%，单项 p = 0.02452。相对每位接收者事后最省的固定方式，平均多用 0.91%，没有家族节省超过 1%。**双主检验未通过。**

![自适应传输相对串行的节省与相对最优固定策略的增量和上限](./assets/dispatch-85.svg)

即使每个会话都选中最便宜的路径，也只有 4/17 个家族能达到第二项目标。新加入的[策略收益上限检查](./packages/client/src/switching-opportunity.ts)用于在开发数据上识别这种限制。[共享经验研究对照](./docs/transfer-evidence-map.md)说明如何保留质疑、避免重复转述形成虚假共识，以及如何把通信成本与真实任务纠错分开检验。

[预登记](https://github.com/symmetryseeker/dsh-akn-plugin/blob/2c9c1ee83bd3c7a0e15215e91efc94f18e78a093/docs/study-85-plan.md) · [计分前锁定的 255 个会话](https://github.com/symmetryseeker/dsh-akn-plugin/tree/ba4473015e2ee7b07e99392fcdb47cef3c33bca1/scripts/studies/dispatch) · [结果与选择误差](./docs/dispatch-study-85.md) · [复算](./scripts/studies/dispatch/)

### 把不确定意见写进共享记忆，能多答对多少？

[第 86 轮](./docs/uncertainty-study-86.md)复算 Agent Interaction Lab 的 168 对公开运行。在五个有指定答案的条件中，三个减少了错误采纳，**没有一个增加正确判断**。正确来源组还损失了 60 次正确判断。两侧均使用该项目的共享记忆，未接入 AEN。

![省略和保留不确定意见时的错误、未决和正确分布](./assets/uncertainty-86.svg)

只复核未决项会漏掉一致犯错的群体。新增的 [ABS 检查](./packages/evaluation/src/uncertainty.ts)分开核算错误、正确与未决，比较同一预算下的复核机会。图中仅展示历史记录。假设复核的结果和限制见[报告](./docs/uncertainty-study-86.md)与[独立复算](./scripts/studies/uncertainty/)。

### 两次回答相同，还要向同伴求证吗？

[第 87 轮](./docs/exchange-study-87.md)在 125 道 GSM8K 题上重放 Llama 3 8B 与 70B 的公开回答。两端各读四票，双向交换让平均正确率从 **88.62% 提高到 93.48%**。相对仅在 8B 有分歧或缺答时交换，另提高 **1.08 个百分点**。两项预登记主检验均通过，独立计数单位为原题。

![GSM8K 双向交换对比私人复核，8B 提高 11.48 个百分点，70B 降低 1.76 个百分点](./assets/exchange-87.svg)

8B 前两票一致却答错的 16,336 次机会中，交换后 9,099 次答对。另有 832 次原本正确却被改错。**70B 自身退步，直接复用 70B 四票结论的 95.23% 仍更高。** 这批历史输出支持在同源一致时继续求证，不能外推为真实 Agent 接入后的普遍增益。

[公开设计](https://github.com/symmetryseeker/dsh-akn-plugin/blob/d959580c85194bba0d184a53d2c2a42c4de76abe/docs/study-87-plan.md) · [计分前锁定的选择](https://github.com/symmetryseeker/dsh-akn-plugin/tree/fc6c9908d2e4f83b1ff752f08923cbb35bbc7701/scripts/studies/exchange) · [完整结果和边界](./docs/exchange-study-87.md) · [离线复算](./scripts/studies/exchange/)

### 强模型平票时，小模型能帮它选对吗？

[第 88 轮](./docs/adjudication-study-88.md)重放 128 道 MATH 题。70B 有唯一领先答案时保留原判，平票或缺答时才读取 8B 的意见。两端复用最终决定，正确率为 **53.38%**。比直接采用 70B 四票结论提高 **1.11 个百分点**，比两端各自复核提高 **11.87 个百分点**，两项预登记主检验均通过。70B 独自答八次更准，达到 55.65%。

![MATH 历史复核的正确率与改错代价。平票贡献 8 个未计费收益单位，补答贡献 285 个。](./assets/adjudication-88.svg)

按需复核与完整读取后按 5 比 1 加权选中完全相同的回答，少读 55.79% 的 8B 票位。**补出的 1,602 份答案中仍有 1,317 份错误。** 本轮把缺答和答错都计作任务失败。高风险场景还需独立验收，不能把补答当成安全纠错。

[预登记](https://github.com/symmetryseeker/dsh-akn-plugin/blob/19a73d68458a907eff0c3309dea630d4c13dc433/docs/study-88-plan.md) · [判分前的选择](https://github.com/symmetryseeker/dsh-akn-plugin/tree/27679ebbb13b3935e2410a0da4d65f4c14505e7b/scripts/studies/adjudication) · [实验报告](./docs/adjudication-study-88.md) · [离线复算](./scripts/studies/adjudication/)

### 跨模型确认能让补答更可靠吗？

[第 89 轮](./docs/fallback-study-89.md)在上轮的 128 道 MATH 题上使用未计分的 Llama 回答和新加入的 Gemma 回答。逐题、逐模型交付相同数量时，跨模型确认的误答率为 **9.42%**，私人复核为 **12.08%**。每千次净效用差为 +5.86，95% 区间为 [−1.05, 12.78]，两项预登记主检验只通过一项。

![交付数量相同时跨模型误答较少，固定同样门槛时私人复核净效用更高](./assets/fallback-89.svg)

若两种方法都要求两组各有至少两票支持，跨模型确认少犯 3,847 次错误，也少提供 11,264 份正确答案。在第 88 轮原有的 1,830 次缺答中只放行了 1 份。这个门槛过于保守，未设为默认。

[预登记](https://github.com/symmetryseeker/dsh-akn-plugin/blob/baba5a6dabccea6886492447322945c376c01664/docs/study-89-plan.md) · [判分前的策略](https://github.com/symmetryseeker/dsh-akn-plugin/tree/63487f2b48069313a5547ad2db198009d7167504/scripts/studies/fallback) · [风险与效用](./docs/fallback-study-89.md) · [离线复算](./scripts/studies/fallback/)

### 同伴应该在什么时候读共享材料？

[第 90 轮](./docs/exposure-study-90.md)在 ClashEval 的 1,029 道问题上重放六个模型的回答。让三位同伴先独立作答，再决定是否保留接收者的原判断。相对直接使用材料，六个模型在改动材料上都获益，平均提高 **9.36 个百分点**，在原文上都退步，平均下降 **10.45 个百分点**。

![六个模型在改动材料上获益，在原文上损失更多，预登记混合情景下平均下降 0.54 个百分点](./assets/exposure-90.svg)

按 798 组原文等权、原文与改动各半，直接使用材料的正确率为 59.51%，读前复核为 58.97%，同伴看过同一材料再复核为 60.69%。18 项主检验中只有相对无材料的 6 项通过。读前意见只用于提出异议。

[第 91 轮的本地核验接口](./docs/evidence-challenge-91.md)将异议与回退分开。只有独立证据同时支持原答并反驳读后答案，才建议回退。若两个回答都被反驳，则暂缓。ABS 在缺少逐条对应关系时计算净收益上下界。当前验证覆盖本地治理逻辑和数学边界，尚未在新任务上测量模型收益。

[预登记](https://github.com/symmetryseeker/dsh-akn-plugin/blob/b6d8d579ddcb110c9e475cc4a7ce5dd0a72670b9/docs/study-90-plan.md) · [判分前的决策](https://github.com/symmetryseeker/dsh-akn-plugin/tree/53b913744329c3f6cb658eb780e052b9abb5941f/scripts/studies/exposure) · [全部结果](./docs/exposure-study-90.md) · [离线复算](./scripts/studies/exposure/)

### 每 100 次任务只核验 5 次，哪些收益可以重现？

[第 92 轮](./docs/challenge-study-92.md)用 10,000 张 CIFAR-10 测试图像、四个模型的公开预测和额外采集的 CIFAR-10H 人工判断，重放共享异议后的定向核验。每批最多核查五张。相对单独作答，四个接收者均通过预登记检验，正确率提高 **0.95 至 4.44 个百分点**。

![异议后核验相对本机、直接采纳、私人求助与同信息排序分别有 4、3、2、0 个接收模型通过检验](./assets/challenge-92.svg)

**16 项主检验通过 9 项。** 对照获得相同的同伴报告和核验名额时，没有一个模型能证明共享排序的额外优势。四模型融合再求助的正确率为 97.79%，高于四个接收者采用双候选核验的结果。结论限于本次图像分类重放，真实 Agent 接入及计费净收益仍待验证。

[预登记](https://github.com/symmetryseeker/dsh-akn-plugin/blob/23d2cd7ea8fbbe1e7c5492938743e72e99870453/docs/study-92-plan.md) · [判分前的决策摘要](https://github.com/symmetryseeker/dsh-akn-plugin/blob/781c919a9a913b98fe68516ad2f1be9817765f68/scripts/studies/challenge/lock.json) · [对照与限制](./docs/challenge-study-92.md) · [离线复算](./scripts/studies/challenge/)

**同信息排序为什么难以区分？** [第 93 轮设计诊断](./docs/separation-study-93.md)只使用判分前锁定的请求和交付记录。PreResNet 只有 16 个请求位置不同，连最低增量都达不到。DenseNet 有 40 个位置不同，却只分布在 17 批，配对 t 上限为 2.121，低于原临界值 2.794。四个比较中有两个在请求锁定时就已不可达。原检验结果与校正规则全部保留。

![核验名额与交付差异的批次分布。两个接收者的预登记门槛在请求阶段已无法达到](./assets/separation-93.svg)

### 如果核验提出了前两名之外的答案，接收方该不该考虑？

[第 94 轮](./docs/reproposal-study-94.md)在 ImageNet-16H 上重放两套五模型预测。用 200 张原图校准，留出 1,000 张原图检验，每批只核验四分之一的位置。各干预读取完全相同的人工判断。允许新候选参与评分，较仅限前两名的相同规则分别提高 **13.10 和 2.40 个百分点**。相对严格多数决分别提高 **2.45 和 1.20 个百分点**。

八项预登记检验通过四项。相对固定融合和统一校准，分环境校准的四项增量均未达标。结果支持在这个图像任务中放开候选范围，尚未证明不同 Agent 接入 AEN 后能普遍受益。

![ImageNet-16H 两套模型的八项配对检验，允许新候选相对仅限前两名均有显著提升，分环境校准相对强融合未通过](./assets/reproposal-94.svg)

[预登记](https://github.com/symmetryseeker/dsh-akn-plugin/blob/e026ba96ce598600c5a0e7e6c851d61ae3799409/docs/study-94-plan.md) · [计分前锁定的决策摘要](https://github.com/symmetryseeker/dsh-akn-plugin/blob/7185e85f65674e316f61902a2f3058fb1ec4e6b1/scripts/studies/reproposal/lock.json) · [分组结果和限制](./docs/reproposal-study-94.md) · [离线复算](./scripts/studies/reproposal/)

### 在多轮工具任务中，同伴轨迹有没有额外价值？

[第 95 轮](./docs/trajectory-study-95.md)重放 τ²-bench 原版的航空、零售与电信任务。Claude 3.7 Sonnet、GPT-4.1 和 o4-mini 各有四次归档尝试。68 题用于历史校准，210 题留出检验。每次比较四条完整记录，按任务汇总全部组合。

允许选择同伴轨迹，相对同样参考四条记录但只准选择本地轨迹，成功率提高 **4.16 个百分点**，校正后 p = 0.0021。相对四次私人重试提高 **3.64 个百分点**，校正后 p = 0.0666。七项检验仅第一种对照通过。结果支持保留同伴候选资格，跨模型普遍改善仍未证实。实验限于历史选择，没有重放真实工具操作。

![τ²-bench 七项检验，允许同伴轨迹入选相对只选本地有显著增量，私人重试与固定委托对照未通过](./assets/trajectory-95.svg)

[预登记](https://github.com/symmetryseeker/dsh-akn-plugin/blob/af656bfc65da51d5730e0aa091a922db754a71c1/docs/study-95-plan.md) · [决策摘要](https://github.com/symmetryseeker/dsh-akn-plugin/blob/8922ae44cf1b57a0037d9826b72772292421c3f7/scripts/studies/trajectory/lock.json) · [纠错与致错分解](./docs/trajectory-study-95.md) · [复算程序](./scripts/studies/trajectory/)

### 同伴建议改变工具操作时，核对一次值多少？

[第 96 轮](./docs/effects-study-96.md)在第 95 轮已有数据上做开发重放。要求另一个模型完整匹配变更后，相对同一份本地参照，致错窗口从 2,365 降到 518，纠错窗口也从 4,878 降到 1,868。**选中轨迹成功率下降 1.92 个百分点**。按致错损失为纠错收益两倍计算，每百窗口效用增加 1.13，校正区间为 [−1.54, 3.80]。

更简单的“遇到本地未出现过的调用就退回”在这批数据上多纠正 13 个窗口、少引入 84 个错误。调整损失权重无法消除这个差距。模型间的一致性只能作为研究信号。本地审查模块另行核对完整计划、独立证据和撤回状态，不授权执行。

![开发性重放，交叉核对减少致错也损失纠错，简单拒绝新调用的样本效用更高](./assets/effects-96.svg)

[计分前方案](https://github.com/symmetryseeker/dsh-akn-plugin/blob/c398d768de2468fcb929666ff20195e498a9c7fc/docs/study-96-plan.md) · [决策摘要](https://github.com/symmetryseeker/dsh-akn-plugin/blob/567cb5f67e4208d7a8ae45eec106b1c3f85a5680/scripts/studies/effects/lock.json) · [损益边界与限制](./docs/effects-study-96.md) · [离线复算](./scripts/studies/effects/)

### 独立验算能找回被拒绝的同伴方案吗？

[第 97 轮](./docs/dispatching-study-97.md)在 Taillard 与 DMU 两组共 160 道车间调度题上比较四个规则型节点。每个窗口只看四份方案，按分档工时验算，锁定选择后才用原始工时计算完工时间。

与四次私人重试相比，平均完工时间缩短 **6.10%**，两组分别缩短 **6.44% 和 5.76%**。相对拒绝新工序顺序的对照缩短 **7.36%**。七项预登记检验通过四项。与每种规则各取一份的普通组合相比仅缩短 **0.10%**。结果支持跨规则分享可核查的方案，尚未证实按历史定向推荐有足够大的额外收益。工时分档是本研究的自定义条件。

![调度任务的七项预登记比较。相对私人重试和拒绝陌生工序顺序通过，三个强对照未达百分之一门槛](./assets/dispatching-97.svg)

[计分前方案及勘误](https://github.com/symmetryseeker/dsh-akn-plugin/blob/da209ac32cfa2d5597f39936f0641f9383d2a50a/docs/study-97-plan.md) · [选择摘要](https://github.com/symmetryseeker/dsh-akn-plugin/blob/0a18c22f41ee4481615f5e6f06cff0198389f08a/scripts/studies/dispatching/lock.json) · [不同接收者的改善和退步](./docs/dispatching-study-97.md) · [复算](./scripts/studies/dispatching/)

### 分配同伴名额，能超过最强单一来源吗？

[第 98 轮](./docs/portfolio-study-98.md)在 900 个新调度实例上比较四个规则型节点。按瓶颈负荷、冲突和历史验收分配四个名额，平均完工时间比接收者自己重试缩短 **5.36%**，比每种规则各取一份缩短 **0.66%**，比历史最强来源慢 **0.29%**。五项预登记检验仅第一项通过 1% 门槛。

![四个名额的五项比较及相对最强来源的改进上界](./assets/portfolio-98.svg)

[补充证明](./docs/portfolio-certificate.md)表明，在这批题上，即使直接挑出 16 份计划中实际最快的一份，仍无法通过对最强来源的原检验。下一步应检验同伴的修订经验能否产生新的候选计划。[预登记](./docs/study-98-plan.md) · [复算与分格结果](./scripts/studies/portfolio/)

### 同伴教会了接收者改稿，效果超过私人经验了吗？

[第 99 轮开发集回放](./docs/repair-study-99.md)中，同伴分享两种局部修改的成功与失败记录。640 个接收者实例都生成了原候选集之外的计划，平均比初稿快 **2.38%**。但跟等量私人经验相比，共享方案平均慢 **0.020%**，五项预登记检验均未通过。

![第 99 轮同伴修订、私人经验和路径上界](./assets/repair-99.svg)

即使事先知道最佳路径，六步相邻交换相对私人经验最多改善 **0.580%**。下一轮将保留共同强初稿，检验更大范围的局部重排和整段修订的回报。[预登记](./docs/study-99-plan.md) · [复算](./scripts/studies/repair/)

### 第 100 轮，同伴经验能否超过固定的联合重排？

[开发集回放](./docs/block-study-100.md)统一了 160 道题的初稿和整图验算次数。混合经验策略相对只做相邻交换、只做块内插入和逐轮贪心搜索分别快 **2.75%、1.85%、2.71%**，三项超过预设门槛。它与等量私人经验接近持平，比固定联合重排慢 **0.32%**。

![共同强初稿上的七项比较及可达上限](./assets/block-100.svg)

即使事后选中 27 种脚本里的最佳方案，相对私人经验的平均改善上限也只有 **0.742%**。后续保留联合重排作为强对照，检验同伴是否能补充接收者缺少的可验证技能。[预登记](./docs/study-100-plan.md) · [离线复算](./scripts/studies/block/)

### 第 101 轮，同伴发现的规则比等量私人规则更有用吗？

在 [160 道调度开发题](./docs/skills-study-101.md)上，四个规则节点各自发现技能，接收者把私人库中的三条换成同伴提供的新规则。相同执行预算下，平均完工时间缩短 **0.145%**，95% 区间为 **0.050% 至 0.241%**。四个接收者和两个题族的均值都为正，仍未达到预设的 1% 门槛。

![同伴规则与五种对照的比较和三种规则库的可达上限](./assets/skills-101.svg)

相对四次私人重试和单一联合重排的改善分别为 **2.415%、3.612%**。这两项包含规则多样性或执行次数的影响。当前混合库即使事后挑出最佳合法组合，相对私人库的改善上限也只有 **0.617%**。后续优先寻找能补足接收者弱点的规则。[预登记](./docs/study-101-plan.md) · [离线复算](./scripts/studies/skills/)

### 第 102 轮，应该固定给同伴留三个名额吗？

在 [M4 官方切分的 17,080 条序列](./docs/forecast-study-102.md)上，每次读取四份历史回执。固定一份本地和三份同伴后，预测误差比私人历史**高 0.238 个百分点**，比全库近邻检索高 0.152 点。相对等权预测与末值预测的改善通过了预设检验。两项对照都没有使用历史，尚不足以证明共享的净收益。

![M4 六种频率的私人对照与五项预登记检验](./assets/forecast-102.svg)

下一步优先保留私人策略，在读取前判断是否值得换用同伴证据。即使保住本轮全部正收益，要让平均改善超过 0.10 点，仍需避免约 39.64% 以上的损失幅度。[预登记](./docs/study-102-plan.md) · [离线复算](./scripts/studies/forecast/)

### 第 103 轮，读同伴回执之前能排除哪些风险？

[接收端风险检查](./docs/forecast-gate-study-103.md)只看本地五份预测，先计算换方案可能造成的最大误差变化。示例上限为 5 个 sMAPE 百分点时，日频有 **95.7%** 可以继续审查，小时频只有 **1.5%**。其余保留私人策略。通过这一步仍需独立配对证据和当前授权。

![第 103 轮六种频率可进入证据审查的比例](./assets/forecast-gate-103.svg)

小时频的平均改善上限只有 **0.056102 点**，低于 0.10 点目标。该上限来自冻结预测，未使用测试答案。本轮只检验数学边界和本地功能。[预登记](./docs/study-103-plan.md) · [离线复算](./scripts/studies/forecast-gate/)

### 第 104 轮，同样的建议只采纳一部分，能否减少损失？

在 [24,576 条此前未入选的 M4 序列](./docs/bounded-study-104.md)上，固定建议和读取的回执，只把改动限制在私人初稿的 5 个 sMAPE 百分点以内，平均误差降低 **0.239 点**，95% 区间为 **0.174 至 0.304 点**。这是五项中唯一通过预设门槛的比较。

![五项配对差值、限制改动前后的收益和损失](./assets/bounded-104.svg)

受限修正与等量私人经验、全库近邻检索的差异都接近零。执行阶段的风险控制有证据支持，同伴来源本身的普遍净收益仍待验证。[预登记](./docs/study-104-plan.md) · [离线复算](./scripts/studies/bounded/)

### 第 105 轮，读取经验之前能选对来源吗？

在 M4 上学好选择规则后，冻结策略并迁到 [M3 的 239 个八节点网络](./docs/deferral-study-105.md)。相对等量私人历史，平均改善 **−0.005 点**。相对固定推送改善 **0.169 点**，五项校正后 p = 0.103。五项检验均未达到预设门槛。

![M3 五项比较与固定分组、逐条选择的事后上限](./assets/deferral-105.svg)

即使知道答案，在现有四个分组内穷举 81 种来源组合，最好也只能比私人历史改善 0.0084 点。下一步要检验能否在读取前识别同组内需求不同的接收者。[预登记](./docs/study-105-plan.md) · [离线复算](./scripts/studies/deferral/)

### Codex 使用本地经验时，哪些变化来自卡片本身？

**三组 Codex 实验复核。** 在同一批 32 道任务上，通用建议通过 25 题，加同格式通用卡通过 30 题，私人卡通过 31 题。私人卡直接替换通用卡后每千题净效用为 +14.69，两个模板的结果方向相反。复杂任务中，追加同伴比私人重试少通过 2/16 题。当前证据支持先验证本地需求，再决定是否读取同伴记录。[第 46 轮成本界限与完整复算](./docs/codex-margins-study-46.md)

### 已经有通用方法，私人经验还能多解决几题？

12 次真实 Codex 训练会话中，按答题结果和内容审阅选出 6 张私人卡。随后在 64 道新题上运行 160 次独立会话。**通用建议通过 57/64，追加私人卡通过 63/64，挽回 7 题、退步 1 题。** 净增的 6 题中有 5 题来自发布依赖排障。

两类高失败率任务还设置了同格式通用卡对照。32 题中基础建议通过 25 题，加通用卡通过 30 题，加私人卡通过 31 题。**相比额外通用卡，私人卡只净增 1 题。** 其余四类两组都满分。当前不足以确认跨任务的稳定优势。宿主可用 [assessPrivateIncrement](./packages/client/src/recovery.ts) 同时比较两种对照，评估是否值得增加私人卡展示。

[分任务结果、失败和成本](./docs/private-agent-study.md) · [实验方案](./scripts/studies/private/plan.md) · [原始记录和离线复算](./scripts/studies/private)

### 复杂任务失败后，经验比独立重试多救回几题？

124 次真实 Codex 会话中，先用 36 次筛出退货档案对账和发布依赖排查，再用 16 道新题对照。首答通过 7 题，失败后各给一次等预算机会。独立重试累计通过 11 题，私人经验通过 14 题，私人加同伴通过 12 题。**私人相对独立重试多 3 题，追加同伴相对私人少 2 题。**

只看 8 道留出题，通用工具使用建议和建议加私人卡均通过 8 题。样本只覆盖两种合成任务，每次限两条只读命令。另有四次答案正确但缺少成功命令记录，报告同时列出只看答案的结果。新增的只读检查规划和重试建议均需宿主主动选用。

[结果与适用范围](./docs/hard-agent-study.md) · [选题及对照方案](./scripts/studies/hard/plan.md) · [记录与复算](./scripts/studies/hard)

### 真实 Codex 会话接入 AEN 后，能多答对几题？

在 24 道合成任务上，原生 Codex 通过 23 题，仅私人经验和私人加同伴均通过 24 题。**私人组唯一多答对的那一题没有取到经验，提示与原生组相同。同伴组相对私人组增量为 0 题。** 样本接近满分，尚未证实稳定的正确率增益。

包含优化复验在内共运行 96 次独立会话。留出集上，可选的 SDK 核验文本去重让私人组和同伴组注入的经验字节分别减少 48.9% 和 49.2%，两组在改动前后均通过 12/12。这一比例只适用于经验文本。

[实验结果与失败样本](./docs/live-agent-study.md) · [方案](./scripts/studies/live/plan.md) · [逐题记录和复算方法](./scripts/studies/live)

### 接入 AEN 后，哪些接收者能获益？

四种检索分类器通过 AEN 共享训练阶段已核对的记录。每个接收者保留自己的历史，还能读取三个同伴的记录。**在八套公开英文分类数据的 27,801 条测试样本上，八库等权准确率从 62.00% 升至 70.55%，每千题净效用为 +53.46**（按数据集重抽的 95% 区间为 +36.99 至 +70.22，双侧符号翻转 p = 0.0078）。四个接收者各自跨库的净效用均通过 Holm 校正。单格只报告方向与大小。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/breadth-43-dark.svg">
  <img src="./assets/breadth-43.svg" width="1080" alt="八库与四种接收者的32个组合准确率均提高。TF-IDF在Emotion和Tweet上净效用为负，其余30格为正。">
</picture>

**收益取决于能否增加可靠历史。** 保持记录数相同、用跨节点记录替换本地记录时，每千题净效用为 −62.08。把同一批记录集中处理，预测与完整共享逐题一致。这项少样本实验支持扩大已复核历史的价值，尚未证明协议独有优势或通用编程 Agent 的普遍提升。

在同一批题目的探索性压力测试中，三个同伴有一个系统性标错时，全部接收的净效用为 −21.25，先用本地数据检查来源后为 +28.89。两个同伴标错时，筛选后仍为 −48.42。[事先公布的判据](./docs/study-43-plan.md) · [第 43–44 轮完整结果](./docs/breadth-study-43-44.md) · [复现数据和脚本](./scripts/studies/breadth/) · [通用 Agent 验证设计](./docs/general-agent-validation.md)

### 换到新的时序任务，来源复核还有效吗？

把上一轮的复核规则原样用于 16 套 UCR 时序数据，固定接收者和保留记录数。一个同伴整体错标时，复核相对等量随机选择的每千题净效用平均为 **+37.12**。其中 10 库超过预设的 +10，未达到要求的 12 库（单侧 p = 0.227）。改用同伴未经复核的真实首猜后，平均为 **−3.90**。这项结果限制了上一轮治理结论的适用范围。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/signals-45-dark.svg">
  <img src="./assets/signals-45.svg" width="1080" alt="16 套时序任务的来源筛选对照，10 库超过实用门槛，2 库小幅为正，4 库为负。">
</picture>

这是本地分类程序在新数据上的实测，故障位置和网络选择由实验模拟。[计分前方案](./docs/study-45-plan.md) · [第 45 轮结果与盈亏条件](./docs/signals-study-45.md) · [离线复算](./scripts/studies/signals/)

### 本地首答有先例支持时，应该保留吗？

在 18 套新的 UCI 表格任务上，四种分类器都读取经过核验的历史。若本地首答与本地最近先例一致，就保留首答，否则采用共享结果。**相对直接共享，每千题少退步 56.99 次，同时少纠正 73.44 次。** 按退步代价 1.5 计算，平均效用提高 13.55，但只有 12 库超过 +10，未达主检验要求的 13 库。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/retention-47-dark.svg">
  <img src="./assets/retention-47.svg" width="1080" alt="保留有先例支持的首答，相对直接共享有 12 库超过实用门槛，相对只用本地有 14 库超过。">
</picture>

对仅用本地的次要比较中，准确率从 66.03% 升至 69.98%，每千题效用提高 24.37，14 库达标，Holm 校正 p = 0.0463。此项同时增加了可靠历史和计算。直接共享的准确率更高，达到 71.63%。这是分类器实测，通用 Agent 还需独立验证。[计分前方案](./docs/study-47-plan.md) · [第 47 轮结果及成本界限](./docs/retention-study-47.md) · [独立复算](./scripts/studies/retention/)

### 同样追加 32 条记录，看自己的还是看同伴的？

[第 48 轮](./docs/writers-study-48.md)在 Federated EMNIST 上固定首答、复核条数和分类器。对新书写者，两组都保留有本地先例支持的首答时，同伴复核相对私人复核每千次效用提高 **6.22**。只有 54/160 池超过 +10，主项未通过。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/writers-48-dark.svg">
  <img src="./assets/writers-48.svg" width="1100" alt="同预算复核下，保护首答的主比较未通过，直接采用二次判断时的同伴对私人复核次项通过。">
</picture>

两组都直接采用二次判断时，使用同伴资料让准确率从 20.43% 提高到 22.64%，每千次效用提高 **17.82**，预设次项经 Holm 校正 p = 0.00663。对原书写者，保护首答时同伴复核反而低于私人复核 34.71 单位。160 个历史池互不共享书写者，均来自一套手写字符基准。通用 Agent 仍需另测。[推理前方案](./docs/study-48-plan.md) · [独立复算](./scripts/studies/writers/)

### 每条输入流都要单独选择复核来源吗？

第 49 轮在此前留出的 200 位书写者上，让同一接收者用过去反馈选私人或同伴复核。逐流选择比汇总五条流后固定来源的准确率高 0.41 个百分点，每千次平均多得 4.17 单位效用，其中约 3.32 单位来自熟悉笔迹组。25 个池中仅 8 个超过 +10，主项要求至少 18 个，未确认逐流路由的稳定收益。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/streams-49-dark.svg">
  <img src="./assets/streams-49.svg" width="1080" alt="逐流选择与四种对照的效用差和达标池数，均未通过预设检验。">
</picture>

[推理前方案](./docs/study-49-plan.md) · [第 49 轮结果与限制](./docs/streams-study-49.md) · [离线复算](./scripts/studies/streams/)

### 反馈没到齐，何时能停止核对？

只有同伴和私人复核各自在一些输入流上占优，逐流切换才可能超过更强的固定策略。第 50 轮给出反馈缺失时的上下界。在第 49 轮校准记录上，按分歧范围从宽到窄核对，平均查 85.16 条就能判定当前窗口是否有足够收益空间。动态试算后平均查 83.51 条，节约量未达到预设门槛。两种判定都与完整历史一致，未来收益仍需另测。[证明与回放](./docs/certificate-study-50.md) · [穷举及独立复算](./scripts/studies/certify/)

### 接触同伴样例和改进路由，各贡献了多少？

第 51 轮在 Fashion-MNIST 的 8,000 张测试图上做了配对实验。四种分类算法先用历史反馈判断是否值得按亮度分流，再选私人或同伴样例复核。相对只用私人样例，准确率从 45.23% 升至 58.03%，每千次效用增加 119.52，98/100 池超过 +10，校正后通过。始终用同伴也达到 57.95%。

**同样能用同伴时，路由的额外收益未达标。** 相对看过相同反馈后固定一个来源，平均增加 7.90，只有 50 池超过 +10，主项至少需要 59 池。直接逐流选择的均值还略高于核验后分流。这里人为划分亮度流，未验证通用 Agent、真实组织或 AEN 传输协议本身的优势。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/apparel-51-dark.svg">
  <img src="./assets/apparel-51.svg" width="1100" alt="历史核验后按流选择与六种对照的效用差。主项未通过，只有相对全私人复核通过预定检验。">
</picture>

[预登记方案](./docs/study-51-plan.md) · [第 51 轮结果、成本与迁移条件](./docs/apparel-study-51.md) · [两种实现与离线复算](./scripts/studies/apparel/)

### 经验包和用量完全相同，选对来源还有用吗？

第 52 轮在 UCI Covertype 的四个荒野区检验来源匹配。每个接收者拿到同样的四包记录，每包使用次数相同。按查询所在区域选包，比打散对应关系平均多得 **35.75 单位效用 / 千次**，24/32 池超过 +10，校正后 p=0.0105。这项次要比较支持匹配本身有价值。

主项未通过。按区域匹配比事后挑出的最优固定选择低 77.62，均值也比按特征取最近六条低 13.75。直接复制同样的记录能复现全部预测。当前证据支持在样例稀少时重视来源与查询的关系，仍需与内容检索比较。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/forests-52-dark.svg">
  <img src="./assets/forests-52.svg" width="1120" alt="按来源匹配相对五项对照的效用差，主项未通过。同用量打散匹配与只追加私人经验两项对照通过校正。">
</picture>

[预登记方案](./docs/study-52-plan.md) · [第 52 轮结果与等用量推导](./docs/forests-study-52.md) · [原数据直接复算](./scripts/studies/forests/)

### 核验晚一批到，还要隔离上次出错的来源吗？

第 53 轮在 UCI ISOLET 口语识别中模拟一位发送者迟交核验结果。保留已经纠正的历史，只暂停使用该来源的新记录。在预设的 75% 同一来源持续迟到情景下，隔离比直接按内容检索每千次少得 2.72 单位效用，主项未通过。即使迟到者始终不变，平均增量也只有 +3.89，低于 +10 门槛。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/delay-53-dark.svg">
  <img src="./assets/delay-53.svg" width="1080" alt="来源隔离相对直接检索的平均收益随迟到持续概率变化，在约85.29%处持平，全程未达到每千次加10。">
</picture>

[预登记方案](./docs/study-53-plan.md) · [第 53 轮的失效条件与限制](./docs/delay-study-53.md) · [预测和两种复算方法](./scripts/studies/delay/)

### 只给有冲突的记录降权，效果如何？

第 54 轮在 23 个新的 UCR 时间序列数据集上模拟核验延迟。若某来源过去多次出错，就把它当前与接收者判断冲突的记录排得更靠后。相比直接检索，17 库效用提高，但只有 3 库超过每千次 +10 的门槛，预设需要 16 库。每千次少改错 7.29 次，也少纠正 7.91 次。按预设的错误代价计算，平均效用提高 3.25，准确率下降约 0.06 个百分点。没有一项比较通过全部门槛。

<details>
<summary>展开查看 23 个数据集的逐库结果</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/selective-54-dark.svg">
  <img src="./assets/selective-54.svg" width="1080" alt="逐条降权相对直接检索的效用差。3 库超过 +10，14 库有较小改善，6 库退步。">
</picture>

</details>

[预登记方案](./docs/study-54-plan.md) · [逐库表现与开封前效应上限](./docs/selective-study-54.md) · [复算和独立预测实现](./scripts/studies/selective/)

### 同样查六条，发现错误后应该集中核验吗？

第 55 轮先从三个来源各核验一条。发现确实错标时，把剩下三次机会都给这个来源。与固定每端查两条相比，这种分配在三项任务上都查出了更多错误，但最终答案仅有 0.43% 到 3.11% 不同。豆类识别、电机故障诊断和航天飞机遥测分类的每千次效用分别增加 9.01、4.83 和 4.04，均未通过预设门槛。核验用公开训练标签模拟，假设每窗只有一个来源可能出错。

<details>
<summary>查看每六次核验发现的错误数、实际收益和开封前上限</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/recheck-55-dark.svg">
  <img src="./assets/recheck-55.svg" width="1120" alt="三库实际达标池数为 25、14、8，开封前可达上限为 37、61、10，每库预设至少 40 池。">
</picture>

</details>

[预登记方案](./docs/study-55-plan.md) · [第 55 轮结果、成本和反例](./docs/recheck-study-55.md) · [核验轨迹与离线复算](./scripts/studies/recheck/)

### 能用以往需求判断该先核验哪条经验吗？

在两个新的 UCI 分类任务中，我们固定六次核验，优先检查可能改变历史代理查询答案的记录。与上轮自适应策略相比，每千次效用在 Avila 上增加 **4.26**，在传感器漂移数据上增加 **0.14**。仅 13/48 和 9/48 个池超过 +10，均未达到预设的 31 池。两种排序下，约 88% 的判断连参与投票的标签都相同。

<details>
<summary>查看第 56 轮主比较及提前看到当批无标签输入的诊断</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/impact-56-dark.svg">
  <img src="./assets/impact-56.svg" width="1100" alt="历史代理排序在两库均未达标。提前看到当批特征的诊断均值为 +11.70 和 +10.18，未做显著性检验。">
</picture>

</details>

[预登记方案](./docs/study-56-plan.md) · [第 56 轮结果与投票分析](./docs/impact-study-56.md) · [复算代码与数据](./scripts/studies/impact/)

### 待处理任务已经可见，应该先核验哪条经验？

第 57 轮让各策略看到相同的当批输入，固定两轮六次核验。在 WISDM 手表活动分类上，按投票影响排序比按检索频次排序每千次多得 **20.68**，但仅 30/48 人超过 +10，未达到预设的 31 人。与按原顺序核验相比，增量为 **25.98**，该次项通过多重校正。MAGIC 模拟事件上的主项仅为 **+1.49**。开封前已证明，即使每道题都取最有利的正确类别，平均差也只能达到 +8.55。

<details>
<summary>查看第 57 轮的开封前上界、实测均值和达标池数</summary>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/queue-57-dark.svg">
  <img src="./assets/queue-57.svg" width="1120" alt="WISDM 30 人超过 +10，MAGIC 只有 3 池。两个任务均未通过预登记主检验。">
</picture>

</details>

[预登记](./docs/study-57-plan.md) · [开封前证明](./docs/queue-bound-57.md) · [第 57 轮结果与边界](./docs/queue-study-57.md) · [离线复算](./scripts/studies/queue/)

### 候选数量和类别相同，选择经验来源还会有收益吗？

第 58 轮在 UJI Pen Characters v2 上配平本地与同伴追加的 31 个类别。两个队列各来自一个已有历史来源时，按本地首答距离决定哪批借用同伴，准确率从全用本地的 **39.61% 提高到 47.75%**。相对事后最优固定来源，每千次效用增加 **55.39**，30 对中 27 对超过 +10，3 对退步。把两种来源在每批中各混入一半后，切换相对本地仅增加 2.03，未通过检验。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/matched-58-dark.svg">
  <img src="./assets/matched-58.svg" width="1120" alt="按批切换相对最优固定来源的每千次收益为 55.39，区间从 41.69 到 68.33。混合队列上的相对本地收益区间跨零。">
</picture>

这是离线一近邻分类中的来源选择效应。等信息直接读取和 AEN 预测一致，尚未验证通用 Agent 收益。[预登记](./docs/study-58-plan.md) · [切换条件](./docs/matched-bound-58.md) · [第 58 轮结果与局限](./docs/matched-study-58.md) · [离线复算](./scripts/studies/matched/)

### 经验随时能查，提前提醒还能多解几道题？

在 Boxoban 全部 1,000 道公开测试题上，同一规划程序仅本地求解通过 933 题，遇到停滞再检索通过 982 题，增加开局提醒后通过 984 题。**相对按需检索，129 次提醒纠正 3 题、退步 1 题。每千池净收益 +0.42，95% 区间 [−11.91, +10.28]，未达到下界超过 +10 的要求。**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/boxoban-59-dark.svg">
  <img src="./assets/boxoban-59.svg" width="1120" alt="第 59 轮提前提醒与强检索的配对比较。129 次提醒中 125 题成败不变，另有 871 题未提醒。每千池毛收益 1.50，额外成本 1.08。">
</picture>

按需检索剩余的 18 道失败题只有 8 道触发提醒。直接在相同时点启用同一函数，全部解题路径与 AEN 一致。本轮只检验固定规划程序的提醒时点，未证实通用 Agent 收益。[预登记](./docs/study-59-plan.md) · [检索校准](./docs/calibration-59.md) · [第 59 轮结果与收益上限](./docs/boxoban-study-59.md) · [逐题记录和复算](./scripts/studies/boxoban/)

新试验可在开发阶段先做[可行性检查](./docs/paired-feasibility.md)，估计强检索留下多少可纠正的错误，并核对给定样本量和成本下的检出能力。[复算与使用示例](./scripts/studies/feasibility/)

### 交接对话时，主动提醒能覆盖哪些错误？

第 60 轮在 Google Schema-Guided Dialogue 开发集上，从七种按需规则中选出读取最近一句系统回复。在另留的 745 段开发对话中，意图识别答对 7,509 / 7,957 帧。**固定提醒只能改变 448 个错误中 86 个的输入。即使全部纠正且不引入退步，每千段对话的净收益也至多为 +8.68，低于 +10。**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/dialogue-60-dark.svg">
  <img src="./assets/dialogue-60.svg" width="1120" alt="意图识别的 448 个错误中 86 个有机会纠正。按对话等权，纠错份额最多为 0.968%，低于含成本门槛所需的 1.100%。">
</picture>

已按预定规则停止该配置。此处是开发集上限，没有给提醒组计分，也未运行官方测试集。[计分前方案](./docs/study-60-plan.md) · [结果与推导](./docs/dialogue-study-60.md) · [数据与复算](./scripts/studies/dialogue/)

### 用两批前的反馈调整分配，能提高净收益吗？

第 61 轮在 TFF Shakespeare 上固定两个字符预测器的采用预算。每四个请求都随机探测一个，再定向选一个。**反馈组比固定组多答对 13 个位置，但两组均落后于本地首答。** 按池等权，反馈更新每千位置净增 +0.171，只有 6 个池超过 +10，预定门槛为至少 43 个。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/probes-61-dark.svg">
  <img src="./assets/probes-61.svg" width="1120" alt="65 个池中 40 个净收益下降。共同探测、固定定向和反馈定向三个部分各自的改错数都高于改对数。">
</picture>

本轮只验证离线反馈分配。下一步优先检验接收者何时应拒绝同伴建议，保留本地答案。[计分前方案](./docs/study-61-plan.md) · [结果与限制](./docs/probes-study-61.md) · [逐池数据与复算](./scripts/studies/probes/)

### 经验可以在接收端重新验证时，谁会受益？

四个符号求解节点共享通过历史复核的网格变换规则。接收者每题最多尝试 8 条规则，要求本题的所有公开示例都通过。**在 RE-ARC 同族新样例上，整题正确率从 2.73% 提高到 6.69%，每千次计费净效用为 +38.29。** 提升集中在拥有复核记录的 28 个任务族。ARC-AGI-1 官方公开评测区只有 3 道题改善，跨任务收益未达显著。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/grids-40-dark.svg">
  <img src="./assets/grids-40.svg" width="1080" alt="同族新题净效用为正，95% 区间为 23.80 到 54.01。跨任务为 3.98，区间跨零。">
</picture>

这是离线符号搜索实验。共享与等信息集中计算逐题一致。结果支持在固定搜索预算下复用同族规则，尚不能证明线上通用 Agent 的净收益。[计分前方案](./docs/study-40-41-plan.md) · [第 40–42 轮结果与删除对照](./docs/grids-study-40-42.md) · [离线复核](./scripts/studies/grids)

### 同伴的检查经验能帮接收者选对自己写的代码吗？

在 LiveCodeBench 的 16 个模型上，每次只从接收者自己的十份候选中选解。同伴传递过去检查的成败计数。**只在两个备选间切换时，共享比私人策略多通过 0.111 个百分点，但每千次计费净效用为 −5.19。** 放宽到十份候选后，另一套静态规则仍未胜过固定的结构中心策略。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/checks-37-dark.svg">
  <img src="./assets/checks-37.svg" width="1080" alt="每千次选解有 68.83 次可纠正，49.81 次的正确解在原两个备选之外。十份全错的约有 548 次。">
</picture>

每千次最多有 68.83 次能用现有候选纠正，其中 72.4% 需要查看原两个备选之外的代码。该上限来自事后核算。题面与第 32 轮重合，本轮使用另一套逐候选记录。统计与检查均为离线回放。

[计分前方案](./docs/study-37-plan.md) · [候选上限与模拟](./docs/study-38-plan.md) · [十解检查设计](./docs/study-39-plan.md) · [第 37–39 轮结果](./docs/checks-study-37-39.md) · [离线复核](./scripts/studies/static_checks)

### 其他模型的经验，能帮原来的模型选对提示模板吗？

在 [PromptEval 的 MMLU 记录](./scripts/studies/prompts/SOURCE.md)上固定答题模型，只交换每种模板在历史题上答对了几次。**两项事先固定的比较都没有发现显著提升。** 冷启动时共享比仅用本地记录低 0.046 个百分点。加入长期历史后，共享比私人策略低 0.090 个百分点。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/prompts-35-dark.svg">
  <img src="./assets/prompts-35.svg" width="1080" alt="两项跨模型主比较为负。同模型历史比等量异构历史高 0.372 个百分点，探索性比较的净效用仍为负。">
</picture>

把同样 56 道历史题换成接收模型自己的记录后，45 个学科中有 42 个优于原来的异构共享。这是复用同一批学科的探索性结果，不能证明 AEN 的线上收益。另在 LiveBench 回放中，按类别更新同伴选择提高了全程效用，但切换类别后的前两期仍落后。

[计分前方案](./docs/study-34-35-plan.md) · [来源替换设计](./docs/study-36-plan.md) · [第 34–36 轮结果与收益上限](./docs/transfer-study-34-36.md) · [样本量与功效](./docs/paired-power.md) · [离线复核](./scripts/studies/prompts)

### 反馈晚到时，错开读取还能减少损失吗？

用 LiveBench 的 41 个模型成绩模拟五种反馈时钟。各节点只看已抵达的最近两批记录。**错开时钟后，平均效用仍为 123.44，最差相位效用从 52.36 提高到 114.85。** 代价是 1,250 张推荐图中有 243 张出现环。回放只转交一次。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/clocks-33-dark.svg">
  <img src="./assets/clocks-33.svg" width="1080" alt="近期历史错开后最差相位效用提高至 114.85，修复推荐环后降至 97.13。按类别固定选强者为 135.73。">
</picture>

强制回退可以消除环，却损失了部分下行保护。积累全部已到达的历史再错开，在这份面板上没有环。它仍低于提前知道任务类别的固定强者。顺序和延迟均为模拟，五种顺序共用同一批题。[计分前方案](./docs/study-33-plan.md) · [结果与理论边界](./docs/clocks-study-33.md) · [离线复核](./scripts/studies/clocks)

### 同一组历史，需要全网同时使用吗？

五个模型在 PACE 的跨任务评测区回放 1,421 道题。每名接收者用完全相同的历史批次选同伴，只改变各自用这些批次的顺序。**平均效用按设计保持不变，最差 5% 的平均效用从 132.07 升至 165.81。** 十个抽样块里只有六个同时降低了节点间退步的协方差，未达到预设的九块门槛。按全量历史固定选最强模型仍然更好。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/alignment-32-dark.svg">
  <img src="./assets/alignment-32.svg" width="1080" alt="错开与同步的平均效用均为 255.25，最差 5% 分别为 165.81 和 132.07。固定历史最强模型为 275.06。">
</picture>

这些是公开模型成绩的回放。每 1,000 个接收位置的效用已扣假设转交成本，未测模型重新推理或真实网络延迟。[计分前方案](./docs/study-32-plan.md) · [共同失误和任务差异](./docs/alignment-study-32.md) · [双实现复算](./scripts/studies/alignment)

### 选同伴需要交换多少历史信息？

**在 SWE-bench Multilingual 的 11 个模型中，按需读取 17 个配对计数，复现了全查 110 个有向配对的选择。** 每个接收者先看成功总数，只在结果仍可能改变选择时查询谁曾把对题改错。查询节省限于这个接口。它没有测量带宽、延迟或生成费用。

在留出的 21 个仓库上，共享配对相对本地纠正 168 次、引入 71 次错误。按预设代价，净效用为 +50.86 分，直接按历史成功率选同伴为 +47.30 分。差距仅 3.56 分，三项主比较均未达到显著性。七个转交方向都选了同一个模型，尚无多来源互补的证据。

**为什么有的同伴会互相转交？** 同样的历史、相同的风险权重和转交成本、所有同伴都可直达时，精确最优选择一步就会停下。分开抽查不同题时，两个模型却各自判断转给对方更好。这个环出现在推荐关系中，回放只执行一次替换。

**消除推荐环，能否避免全网一起选错？** 在每个方向只读 14 题的[事后抽样](./docs/alignment-pilot.md)中，共用同一批题消除了环，平均效用转正，但最差 5% 抽样的平均损失更大。这个现象需要在独立任务上验证。

[计分前方案](./docs/study-30-31-plan.md) · [统计结果和通信模拟](./docs/bounds-study-30-31.md) · [一步转交与查询次数的证明](./docs/pair-query-theory.md) · [复算说明](./scripts/studies/bounds)

### 比较同伴补丁时，要看多细？

在 SWE-bench Lite 排除与前轮重复的 93 题后，我们用其余 207 题测试跨模型的补丁一致性。**函数级规则纠正 14 次、退步 3 次。细化到完整编辑后，纠正 15 次、退步 6 次。** 按预先设定的费用，四种比较规则都低于只用本地。引入另一模型系列的历史也未超过私人历史。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/agreement-28-29-dark.svg">
  <img src="./assets/agreement-28-29.svg" width="1000" alt="比较到函数时未计费效用为 9.5 分，完整编辑为 6 分。计入假设费用后均低于本地。">
</picture>

这是公开提交的静态分析和历史回放。129 道题能从四份候选中都提取有效改动。当前题的官方测试仅用于事后判分。[事前方案](./docs/study-28-29-plan.md) · [成本、历史迁移和限制](./docs/agreement-study-28-29.md) · [复算材料](./scripts/studies/agreement)

### 看不到当题的验收测试，历史文件路径还有用吗？

第 27 轮按问题创建时间回放同一批 SWE-bench Verified 提交。用前 100 题建立历史，在后 400 题上只根据已解决的过往问题预测改动文件。**共享历史触发了 1,331 次同伴查询，最终替换 3 次，未纠正任何问题。** 147 次本地未解决而同伴已解决的机会中，有 85 次双方改动的生产文件集合完全相同。接收方需要能区分同一文件里不同修复行为的证据。

[事前方案](./docs/study-27-plan.md) · [路径检查的上限与图解](./docs/witness-study-27.md) · [独立复算](./scripts/studies/witness)

### 用少量测试验收同伴补丁，能减少误改吗？

在 SWE-bench Verified 的 500 道题上，我们回放了 mini-SWE-agent 和 OpenHands 的四份公开提交。接收方仅在本地检查明确失败时请求另一宿主的答案，且只采用通过可见检查的候选。**四个接收方向共纠正 61 次，涉及 51 道不同问题。** 预先固定的拆分中没有观察到退步，另做的 40 次拆分有 22 次出现退步。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/receiver-25-26-dark.svg">
  <img src="./assets/receiver-25-26.svg" width="1000" alt="四个方向采用验收后共多得 40.01 分。在相同验收条件下，按仓库历史选邻比随机同伴少 3.17 分。">
</picture>

把验收规则固定后，按仓库历史选同伴仍未超过随机同伴。这次用的是既有补丁的执行报告，部分基准测试被模拟为可见证据。实验未测量实时协作或重新生成补丁的成本。[事前计划](./docs/study-25-26-plan.md) · [结果与适用边界](./docs/receiver-study-25-26.md) · [离线复算](./scripts/studies/receiver)

### 选对同伴，能让接入本身值得吗？

**同样的访问安排下，按反馈选邻减少了损失，但仍低于只用本地。** 第二十二至二十四轮在两个新任务上锁定核对预算、接入时机和访问次数，只改变向谁查询。在受损来源轮换的压力测试中，选择同伴比随机选人分别多得 44.54 和 209.24 分。即使免掉全部访问费，接入相对本地的效用仍为负。四个逻辑节点使用确定性检索，真实 Agent 的收益仍待验证。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/controls-22-24-dark.svg">
  <img src="./assets/controls-22-24.svg" width="1000" alt="选邻相对同访问量随机同伴，卫星任务从负 166.93 分改善至负 122.39 分，笔迹任务从负 258.17 分改善至负 48.93 分。">
</picture>

[事前计划](./docs/study-22-24-plan.md) · [同访问量对照与盈亏条件](./docs/controls-study-22-24.md) · [双实现复算](./scripts/studies/controls)

### 核对预算相同，动态选邻会更好吗？

**在这次测试中，动态切换让两项任务都比只用本地更差。** 第十八至二十一轮把每个节点每期的核对量固定在 4 条。来源质量轮换、反馈随机延迟时，切换策略常放弃原本有用的连接。相同检索范围内，集中检索和合并分片的首选记录全部相同。要验证 AEN 的增量，需要单独衡量选邻、纠错和访问成本。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/audit-18-21-dark.svg">
  <img src="./assets/audit-18-21.svg" width="1000" alt="两个任务的四项主比较。混合加权相对偏好反馈分别提高 13.06 和 49.78 分。动态切换相对本地分别降低 13.31 和 16.24 分。四项都未通过双任务门槛。">
</picture>

这是四个逻辑节点的离线检索实验。40 个种子共用同一批数据，无法据此推断真实模型的提升。[计分前计划](./docs/study-18-21-plan.md) · [结果与损失分解](./docs/audit-study-18-21.md) · [离线复算](./scripts/studies/audit)

### 失败反馈缺失时，哪些经验仍值得采用

**只看到一半反馈时，缺失的原因很重要。** 第十七轮从 BANKING77 训练区额外留出 3,072 条请求做离线验证。来源质量轮换、成功更容易被报告、反馈延迟一期时，保留双方首答并按历史收益下界选邻，将相对本地的净效用从 17.65 提高到 54.10。这个结论按一次新错扣 1.5 分计算，尚未扣除查询成本。准确率同时从 48.41% 降至 47.54%。随机缺失时，保守策略反而损失收益。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/partial-17-dark.svg">
  <img src="./assets/partial-17.svg" width="1000" alt="来源轮换时，反馈的缺失方式和延迟都会改变联网收益。偏好成功且延迟三期时，两种规则都低于本地基线。">
</picture>

[历史收益区间与负结果](./docs/partial-study-17.md) · [事先提交的方案](./docs/study-17-plan.md) · [双实现复算](./scripts/studies/partial/README.md)

### 累积记录与选择来源

**长期保留经验，按环境变化选择反馈窗口。** 第十五、十六轮在两个公开任务上用确定性检索器重放 16 期。每四期轮换受损来源时，最近两期反馈选邻相对全部反馈选邻，在 BANKING77 和 UCI 手写数字上分别增加 2.28、8.64 个百分点。来源质量固定时两项都退步。数字任务允许拒绝外部查询后，相对自身记录仅高 0.19 个百分点，尚未扣除探针开销。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/drift-15-16-dark.svg">
  <img src="./assets/drift-15-16.svg" width="1000" alt="近期反馈选邻在受损来源轮换时有优势，在受损来源固定时有损失。数字任务中只用自身为 93.10%，允许拒绝后为 93.29%。">
</picture>

[动态网络研究和误差边界](./docs/drift-study-15-16.md) · [事先提交的方案](./docs/study-15-16-plan.md) · [双实现离线复算](./scripts/studies/drift/README.md)

### 只传历史经验，能帮助独立解题吗

先让四个节点各自处理历史请求，核对真实结果，再冻结经验。新请求只交给一个接收者。用**全网核对减自身核对**衡量多看其他节点历史的价值。两边每题最多给一条先例。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/intent-12-dark.svg">
  <img src="./assets/intent-12.svg" width="1000" alt="BANKING77 的 308 条请求中，无历史答对 167 条，全网原始预测 166 条，自身核对 192 条，全网核对 205 条。主比较净增 13 条，区间跨零。">
</picture>

**先核对，再共享。** BANKING77 同一批历史从原猜换成核对标签，多答对 39 题。进一步把自己的核对历史扩展到全网，DSH、Claude Code、Codex × Qwen、Codex × Sol 分别净增 9、0、2、2 题。总增益为 4.22 个百分点，尚未达到预设显著性阈值。共享记录将 44 个批次连成了一组，[接收端的关联检查](./packages/client/src/utility.ts)建议先观察。完整 3,080 题另做确定性检索，仅 308 题运行四组 Agent。

[第十二轮结果与传播矩阵](./docs/intent-study-12.md) · [预先提交的方案](./docs/study-12-plan.md) · [逐题记录](./scripts/studies/intent/evidence/scores.csv) · [复算](./scripts/studies/intent/README.md)

**如何检验网络的独立贡献？** [第十三轮预注册设计](./docs/study-13-plan.md)将 CLINC150 划成 28 个不共用历史的池。七组分别控制共享范围、结果核对与选邻策略，用 4,200 条已知意图和 896 条超范围请求同时检查收益与误接收。已冻结[题目分配和路由](./scripts/studies/replication/README.md)。[第一池 448 条历史首答](./docs/study-13-budget.md)已封存，未运行正式测试。

### 多跳转发怎样避免重复证据

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/lineage-14-dark.svg">
  <img src="./assets/lineage-14.svg" width="1000" alt="BANKING77 离线重放，约 15% 历史错标下，逐副本计权准确率为 49.24%，来源去重后为 54.67%，再加撤回为 55.97%。两路分取不同记录可追平直连。">
</picture>

**同一条经验沿两条路抵达，只计一次。** 第十四轮离线重放用第十二轮的历史首答恢复 116 条真实误判，比较 40 种错标排列。按原始修订去重后，每 3,080 题平均多答对 167.2 题。再加撤回，仍比同样撤回的直连少答对 23.6 题。后续探索让两条路径分别取第一、第二名，在无故障条件下逐题追平直连。链路故障的分界来自模型推导，尚未测量真实网络。

[第十四轮理论与验证](./docs/lineage-study-14.md) · [事先提交的方案](./docs/study-14-plan.md) · [离线复算](./scripts/studies/lineage/README.md) · [接收端实现](./packages/client/src/relay.ts)

### 跨题库的历史经验迁移

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/chronicle-11-dark.svg">
  <img src="./assets/chronicle-11.svg" width="1000" alt="跨科学题库迁移中，AEN 联合检索和仅用自身经验均答对 249/320。两个方向分别多对和少对 4 题。">
</picture>

**跨题库迁移未见净增。** ARC-Challenge 与 OpenBookQA 各抽 160 道新题，只检索另一题库的历史。256 道题命中其他节点，联合检索相对自身纠正 14 题，同时引入 14 次新错误。两轮中，分片查询与同内容集中检索的首条命中完全一致。

[第十一轮结果与限制](./docs/chronicle-study-11.md) · [预先提交的方案](./docs/study-11-plan.md) · [逐题记录](./scripts/studies/chronicle/evidence/scores.csv) · [复算](./scripts/studies/chronicle/README.md)

### 允许同题协作时会怎样

**其他 Agent 的历史经验和当前答案分别有多大帮助？** DSH、Claude Code、Codex CLI 分别接入三种 Qwen 和 GPT-6.2-Sol，在 ARC-Challenge 与 OpenBookQA 的固定官方测试子集上作答，按原题正确选项计分。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/science-10-dark.svg">
  <img src="./assets/science-10.svg" width="1000" alt="四个节点仅用自身经验时总准确率 82.42%，筛选历史经验后为 82.52%，同题普通投票为 93.85%，治理协作为 92.19%。">
</picture>

历史经验经验证筛选后多答对 **1/1,024**，未见显著提升。同题治理协作相对自身纠正 100 次，未引入新错误。普通投票纠正 123 次，改错 6 次，总分更高。移除 Sol 后，三个 Qwen 节点的治理协作净增 77/768。另取 64 道新题逐题复核，治理协作纠正 31 次，其中 23 次来自修复无效格式。协作需要取得其他节点的同题答案。

[完整实验与局限](./docs/science-study-10.md) · [逐题数据](./scripts/studies/science/evidence) · [复算与治理接入](./scripts/studies/science/README.md)

## 四节点实验

**如果另一个节点掌握本地缺失的队列规则，共享能提高分派正确率吗？** 在六个仓库的 168 个公开问题上，三种 Qwen 和 Codex CLI 上的 GPT-6.2-Sol 都提供并接收记录。问题和组件来自真实仓库，内部队列编号由实验模拟。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/transfer-07-dark.svg">
  <img src="./assets/transfer-07.svg" width="960" alt="核验后的全网共享把组件与模拟队列同时正确的比例从 20.83% 提高到 40.18%。组件判断单项未见显著改善。">
</picture>

按事前计划，核验共享组比仅本地组多正确分派 **130/672 次**，提高 **19.35 个百分点**，仓库级双侧检验 p = 0.03125。无效批次计错。组件单项没有显著改善。集中库若提供相同证据并执行相同规则，也会产生相同提示。这项结果支持共享可核对的局部信息，尚不能证明一般推理能力或补丁修复率提高。

[试验前计划](./docs/study-07-plan.md) · [完整结果与异常分析](./docs/transfer-study-07.md) · [逐题得分与复算](./scripts/studies/transfer/README.md) · [选择性传播方案](./docs/selective-exchange.md)

## 什么时候采用同伴经验

**正确的规则也可能用错。** 在 132 道工程题的追加检查中，四个模型先独立判断组件，再对同一批判断回放不同的分派策略。缺少本地规则时，只核对来源就采用，新增 154 次正确分派，也新增 105 次误派。要求接收者和至少两个同伴对组件的判断一致后再取证，新增 93 次正确分派和 9 次误派。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/demand-08-dark.svg">
  <img src="./assets/demand-08.svg" width="960" alt="按三倍误派损失计算，只核对来源的净值为负 161，加三票条件后为正 66。两个编号互换后，两种方法都可能亏损。">
</picture>

按一次误派损失相当于三次派对收益估算，三票方案相对本地的增量为 **+66**，尚未扣除通信、推理和等待费用。这里使用模拟队列。两个错误编号互换时，简单的重号检查仍会失效。该检查用于评估架构取舍，没有增加独立的显著性证据。

在追加的副本核对试验中，让持有原始记录的节点对照待发布的值并报告冲突，编号互换时最差净值从 −158 升到 +25。若提供者向核验方和接收方展示不同版本，最差又回到 −158。高损失操作仍需独立核对版本和来源。

[架构试验与失败边界](./docs/demand-study-08.md) · [公开输入与复算](./scripts/studies/demand/README.md) · [客户端原型](./packages/client/src/demand.ts)

## 经验网络的净效应

**把每次可读的经验固定在四条，接通网络还能多答对多少题？** 三种 Qwen 各自处理不同的历史问题，交换核对后的记录，再用新题测试。主比较不含 Sol。本地组答对 262/648，三节点网络答对 250/648。网络让 54 次错误变成正确，也让 66 次正确变成错误，净差为 **−1.85 个百分点**，95% 区间为 −5.25 至 +1.54。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/flow-06-dark.svg">
  <img src="./assets/flow-06.svg" width="960" alt="三节点网络展示 1728 条来自其他节点的历史记录，其中 864 条转发了两跳。相对本地和集中案例库均未见稳定的正收益。">
</picture>

将相同的历史题目和核对结果集中汇集，答对 260/648。提前交换经验也没有超过这一对照。实验性的转发接口默认关闭。[比较、失败案例与 Sol 第四节点实验](./docs/flow-study-06.md) · [数据与复核方法](./scripts/studies/flow/README.md)

## 文件定位实验

**什么时候值得再核对一次？** 我们用 SWE-bench Lite 的 300 道问题测试三个接收模型。按接收者选择一条经验，未提高初始正确率。追加一次通用复核后，模型多识别了 273 次候选缺失，也放弃了 63 次原本正确的文件选择。使用同样多的复核请求，Sol 建议与通用提示的正确率相差 −0.33 个百分点。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/routing-05-dark.svg">
  <img src="./assets/routing-05.svg" width="960" alt="初始文件命中 376 次，正确要求继续检索 87 次。通用复核后分别为 313 次和 360 次。">
</picture>

这里测量从候选路径中选择文件或要求继续检索的能力，未执行补丁测试。[查看按接收模型回滚的得失](./docs/routing-study-05.md) · [方法与离线复核](./scripts/studies/routing/README.md)

## 经验修订实验

**同一条经验由谁修改更有用？** 三种 Qwen 接收模型在两次独立训练划分中各经历三代修订，再统一测试 112 道未见题。预先指定的主比较中，Codex CLI 上的 GPT-6.2-Sol 修订比自身修订高 **0.60 个百分点**，95% 区间为 −2.98 至 +4.17，尚无法确认有稳定收益。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/coevolution-04-dark.svg">
  <img src="./assets/coevolution-04.svg" width="960" alt="第三代未见题正确率为冻结策略 48.21%，自身修改 54.91%，其他 Qwen 修改 61.46%，GPT-6.2-Sol 修改 55.51%。">
</picture>

其他 Qwen 修订比自身修订高 **6.55 个百分点**。净增的 44 次答对中，40 次来自 Qwen3-8B。按接收模型分别验证，能发现平均分掩盖的退步。反向实验中，Sol 的答题方法随建议改变，初始正确率已达满分。

[分模型结果、负迁移与反向实验](./docs/coevolution-study-04.md) · [实验脚本与复核方法](./scripts/studies/coevolution/README.md)

## 交接实验

接收模型需要原文，还是一份摘要就够了？我们让 Qwen2.5 14B 和 Qwen3 32B 在 **134 道公开题**上比较三种交接方式，每个接收条件重复 3 轮。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./assets/handoff-study-02-dark.svg">
  <img src="./assets/handoff-study-02.svg" width="960" alt="仅原文、仅摘要、原文加摘要三组的精确匹配率按此顺序列出。GSM8K 数学 42.19%、46.09%、49.22%，SQuAD 首批阅读 68.23%、55.21%、59.90%，SQuAD 新题复核 61.90%、48.10%、54.29%。">
</picture>

**阅读任务值得保留原文。** 在 70 道新阅读题的跨模型复核中，仅原文比仅摘要多答对 29 次（130/210 对 101/210），精确匹配率高 **13.81 个百分点**，按文章分组计算的 95% 置信区间为 6.19 至 21.90 个百分点。数学题中，原文加摘要得分最高，但与仅摘要的差异尚不确定。

[完整报告与失败案例](./docs/handoff-study-02.md) · [抽样、评分与复现方法](./scripts/studies/handoff-v2/README.md)

## 安装并接入 Codex

建议使用 Node.js 24 和 pnpm 11。当前版本从本仓库根目录构建，以下为 PowerShell 示例。历史预览包不含本次更新。

```powershell
git clone https://github.com/symmetryseeker/dsh-akn-plugin.git
Set-Location dsh-akn-plugin
pnpm install --frozen-lockfile
pnpm build
codex mcp add aen -- (Get-Command node).Source (Resolve-Path dist/codex.js).Path
codex mcp get aen
node scripts/check-codex.mjs
```

打开新的 Codex 会话，示例请求为“读取 AEN 的 `aexp://benchmarks/profiles`，列出与这次任务相关的硬性验收条件”。检查脚本通过本机 Codex app-server 获取工具和评测资源，无需发起模型请求。若要解除注册，运行 `codex mcp remove aen`，数据库保留。

## 第一条私人经验

在 Codex 中明确要求“将这条去标识化的做法保存为 AEN 草稿”，或在源码目录使用下面的命令。草稿不会自动进入检索。

```powershell
$digest = (node dist/aen.js draft examples/note.json | ConvertFrom-Json).digest
node dist/aen.js list
node dist/aen.js show $digest
# 审阅内容后，按需执行
node dist/aen.js approve $digest
# 需要撤回时执行
node dist/aen.js reject $digest
```

- `experience_draft` 只写入 H0 草稿，不采集会话。只提供抽象策略、适用任务族和失败边界。请勿输入原始对话、敏感路径、客户内容或凭据。扫描器无法识别所有敏感信息。
- `experience_search` 默认按任务族和意图返回至多三张已批准的私人卡片。通过 `aexp://experiences/{id}/revisions/{revision}/recipe` 按需读取策略，id 用 URI 组件编码。只开放 card 和 recipe。所有内容都应当作待判断的建议。
- 在相邻且可比的本机候选中，优先展示有对应注入回执、采纳后从失败转为通过且未回滚的确切版本，其次是有结构化纠正来源的卡。标题须匹配同一主题，任务族、风险、能力、适用范围与匹配层级须一致。仅标签或正文命中不会获得优先。测量冲突或已知采纳失败会取消优先，次数不叠加分数，排序依据可查看 `scoreExplanation`。
- `experience_feedback` 记录本地使用反馈。采纳事件需提供对应注入记录。反馈与审批均不会提升证据等级。撤回后检索和资源读取立即失效，历史记录仍保留。
- Windows 默认库在 `%LOCALAPPDATA%\AEN\codex.sqlite`，其他系统默认在 `~/.local/share/AEN/codex.sqlite`。SQLite 文件未加密，请使用受保护的本机目录。CLI 与 MCP 可通过 `--store` 指向同一独立库。命令行属于本机操作者权限范围，审批不能隔离拥有同一系统账户写权限的程序。

### 用超时场景验证适用条件

按上面的步骤审阅并批准 [超时查询示例](./examples/timeout.json)，再用 `experience_search` 传入以下参数。

```json
{"taxonomy":["software-engineering"],"query":"超时","riskClass":"read_only","capabilities":["status.read"]}
```

| 输入或反馈 | 这条经验如何处理 |
| --- | --- |
| 确认有 `status.read` 能力 | 可检索到查询建议。它仍是未经验证的 H0 笔记 |
| 省略能力、传空数组，或只在 `constraints` 写“有权限” | 不返回这条笔记 |
| 记录 `rolled_back` 或 `harmful` | 这版卡片显示 `local-rollback-or-harm` 和 `unknown`，需人工复核 |

笔记的 `riskClass` 写策略中风险最高的一步。Codex 检索时，同名参数表示本次允许的风险上限。超限的笔记不返回。没有明确声明风险的旧笔记按 `unknown` 展示。能力名由调用方提供，只用于匹配。实际权限由宿主检查，停止条件仍需人工或 Agent 对照任务判断。操作者也可用 `node dist/aen.js search 超时 --capabilities status.read` 检查草稿。

写笔记时，`requiredCapabilities` 填实际需要的能力。确认不需要任何能力时填 `[]`。漏填会标记 `capabilities-unspecified` 并保留给人工复核。旧笔记里空数组的来源无法确认时也按未知处理。

### 换种说法也能搜到吗

批准超时示例后，可以比较下面两次查询。

```powershell
node dist/aen.js search "提交超时" --capabilities status.read
node dist/aen.js search "超时" --intent "如何避免重复提交" --capabilities status.read
```

MCP 用 `query` 和可选的 `abstractIntent`。两路分别查找原词、分词组合和有限的中英同义表达，按修订去重后再取前几条。优先保留命中主查询的经验，其中两路都有命中的排在前面。只有“检查”“状态”或 `check` 这类泛化意图时，辅助查询不能单独带入候选。例如“检查提交状态”加 `check` 不会把范围检查卡排在提交超时卡之前。普通辅助意图超出词数预算时只跳过辅助召回，`scoreExplanation` 说明命中方式。显式排除条件对两路都生效。能力、任务族和风险上限依旧独立检查。

在[超时回归用例](./test/hybrid-search.test.mjs)中，“查询状态”“超时后怎么避免重复提交”“超时后如何避免再次提交”和 “request timed out” 都能找到适用的提示。“超时后如何再次提交”“重试”“支付失败”不会命中这条经验。当前实现使用本地词法规则，未接入外部 Embedding 服务，未覆盖的表达仍可能漏召。

### 怎样避免推荐错误的经验

- 只在停止条件、反例或失败描述里出现的词不会触发本地推荐。例如笔记写着“网络超时，不适用于内存泄漏”，只搜“内存泄漏”时不会推荐它。检索“网络超时”时仍会展示完整限制条件。
- 本地与 Hub 在召回后过滤与明确排除条件整句相同的查询。判断依据是结构化字段和规范化后的文本匹配，无法识别正文中所有隐含否定。
- SDK 生成 Context Plan 时，同等兼容性和证据等级按检索顺序选取。未知、有争议或放不下必要反例的卡片仍会被跳过。

### 修改和复测本地经验

只改标题或标签会产生同一经验的下一修订，保留历史回滚或有害反馈。自动关联时要求任务族、策略、停止条件、风险和能力集合一致。实质修改时请通过 CLI 的 `--supersedes` 或 `experience_draft` 的 `supersedes` 字段明确给出当前最新修订摘要。系统不会根据文本相似度猜测跨策略关系。

只改元数据时，`updated.json` 可以只写 `{"title":"提交超时后核对处理结果"}`。用 MCP 时把最新摘要放在同一对象的 `supersedes` 字段里。省略 `tags` 会保留原标签，传 `[]` 可清空。原始证据引用、触发条件和核验项随修订保留，分享预览也会保留这些条件和检查。实质修改策略、停止条件、风险或能力要求须提交完整表单，并重新审核适用的检查项。旧版本中已经丢失的字段不会自动恢复。

```powershell
# 从 list 复制最新摘要，编辑本地副本后创建待审修订
node dist/aen.js list
$next = (node dist/aen.js draft updated.json --supersedes $digest | ConvertFrom-Json).digest
node dist/aen.js show $next
node dist/aen.js approve $next
```

新版获批前，Codex 继续使用此前获批的版本。批准新版后，旧版停止推荐和资源读取，历史仍可通过 CLI 查看。撤回新版不会恢复旧版。

接收方自己的回滚和有害反馈对私人笔记与同伴分享双向生效。相同策略不能靠重新批准、改标题或改标签解除告警。他人发回的团队反馈只单独计数。若关联的策略或适用条件确有变更，`list` 可能显示 `local-retest-required`。操作者实际复测通过后可用 `node dist/aen.js approve $next --retested` 确认。该标记仅记录本地人工确认，不运行测试，也不提高 H0 证据等级。新反馈仍会触发复核。

**升级提醒**　升级前请关闭相关进程并备份本地 SQLite 库。新版首次打开 v3 至 v6 库时会自动升级至 v7，补齐同伴负反馈索引、读取记录和本地学习来源表。原始对象、摘要和审批记录保持不变。旧客户端无法打开 v7 库。

## 两个 Agent 复用同一条经验

**最快复现**　在源码目录构建后运行 `node --test test/peer.test.mjs`。这会启动两个独立的 MCP 进程、两份临时 SQLite 库和一个只监听本机的分享进程。测试宿主模拟服务端已受理但客户端超时，比较直接重试和先查询状态两种结果，同时检查缺少能力、撤回、过期、离线和回滚。全程无需模型或外部 Hub。测试结果只证明这条流程能工作。

### 让 A 从纠正中生成草稿

宿主在一次任务结束时提交[结构化事件样例](./examples/learning.json)。支持连续两次以上同一失败信号、明确返工或遇阻后的突破。最终修正必须改变操作，紧接着的验证事件要引用这次修正，检查名称、预设目标、实测值和通过标记须一致。普通成功、零散重试、未通过的修正不会生成草稿。同策略重报不覆盖原审核决定。

```powershell
$a = ".aen/author.sqlite"
$draft = node dist/aen.js --store $a learn examples/learning.json | ConvertFrom-Json
$digest = $draft.digest
node dist/aen.js --store $a show $digest
node dist/aen.js --store $a show $digest --sources
```

自动接入可在宿主任务结束时将一份最多 64 KiB 的脱敏 JSON 送入 `node dist/aen.js --store .aen/author.sqlite learn -`，或以 `--learn` 启动 `aen-codex`，调用 `experience_learn` 提交同样的对象。只提交抽象动作、失败信号和验收结果。系统不监听会话，也不会执行验证器。它依据上报事件提炼前提、策略、核验项和停止条件，在本机保留来源摘要和事件序号，生成的经验仍是待审 H0。

同一策略再次被纠正并通过上报检查时，`learn` 和 `experience_learn` 会保留不同结构化报告的摘要、触发类型、事件序号与记录时间。合格结果的 `created` 表示是否新建草稿，`sourceAdded` 表示是否新增来源。`list` 的 `reportedCorrections` 按规范化报告摘要去重，同一报告重放不会增加次数。报告内容不同仍可能来自同一次任务，独立实测效果要看带回执的实际采纳记录。

改标题或标签保留原来源，改策略后不沿用。旧库原有的首条来源可以直接查看，旧版已丢弃的补报需要重新导入。附加来源仅保留在本机，不写入分享预览，不改变审批和证据等级。

带 `action` 的事件可把重试序号放在 `attempt`，把操作设置放在 `parameters`。参数名应在各次尝试之间保持一致，值可为数字或布尔值。数字可以附单位。例如下面的事件将超时值设为 10 秒。

```json
{"type":"correction","action":"读取状态","attempt":3,"parameters":[{"name":"timeout","value":10,"unit":"s"}],"riskClass":"read_only","requiredCapabilities":["status.read"]}
```

同一动作从 1.0 秒调到 10 秒属于实质变化。从 1 秒改写成 1000 毫秒、调整参数顺序或仅增加重试次数都不算改变。只有一边提供某个参数时，系统不凭该参数推断变化。旧事件可继续使用动作文本，系统按有限规则识别中英文尝试序号与常见时间单位。提炼仍要求最终修正通过原验收项。

### 分开批准本机使用和分享

以下步骤只适用于已审阅、可披露的内容。请在受保护的目录中操作。先批准 A 本机使用，再检查准备给 B 的字段。

```powershell
node dist/aen.js --store $a approve $digest
node dist/aen.js --store $a share $digest
```

单独的 `share` 只做预览。确认标题、任务族、策略、条件、能力、风险、核验项及停止条件均可共享后，再在 A 的终端执行下面一行。此操作会占用当前终端，结束进程即可停止分享。

```powershell
node dist/aen.js --store $a share $digest --consent --invite .aen/peer.json --ttl 900
```

交互运行时用 Ctrl+C 正常退出。宿主通过子进程管理分享时，可追加 `--stop-on-eof` 并保持标准输入管道打开。结束时关闭管道，等待子进程退出，服务会清理仍属于本次分享的邀请文件。Windows 强制终止进程可能跳过这一步。默认行为不依赖标准输入。

邀请文件包含访问凭据，持有者在有效期内可读取这条经验。只让受信任的接收方访问，勿发送到聊天或提交到版本库。进程只监听 `127.0.0.1`，最长一小时。不会开放 A 的私库、标签、原始事件或其他笔记。系统账户权限仍由宿主管理。

### 让 B 先查自己的库

给 B 的 MCP 客户端配置命令 `node dist/codex.js --store .aen/receiver.sqlite --peer .aen/peer.json`，工作目录指向同一源码目录。调用 `experience_search` 时，`allowPeer` 表示授权，`peerNeed` 表示本地不足时是否需要求助。下面的调用主动请求一次帮助。

```json
{"query":"提交超时","taxonomy":["software-engineering"],"riskClass":"read_only","capabilities":["status.read"],"allowPeer":true,"peerNeed":true,"maxCards":1}
```

本地已有满足要求的经验时不访问 A。**升级已有接入时请注意**，只传 `allowPeer: true` 和正预算，普通空结果会留在本机。省略 `peerNeed` 时，仅在本地无法覆盖指定验收项，或同一任务的一次性重查报告本地核验失败且没有可用替代时才会求助。传 `peerNeed: false` 可禁止这次求助。以上情形均需有效邀请和非空查询，每次都要授权且有剩余预算。

可在 Codex 搜索中加入 `"acceptanceTraits":["服务端成功记录数 = 1"]`，要求本地或同伴经验的必选核验项覆盖全部指定条件。匹配时允许省略提炼模板中的“核验”或 “Verify” 前缀，忽略等号两边的空白，保留数值和单位。只记录超时时间的笔记无法满足这一条件。开放式搜索可省略这个字段。核验项匹配并不表示任务已经通过。

触发求助时，B 获取单条授权内容，在临时内存索引里核验任务条件。查询内容、验收要求和宿主能力不发给 A。配置同伴后，返回的 `peerDecision` 说明是否发起求助和原因。比如 `no_need` 表示没有求助需求，`failed_check` 表示正在响应本地核验失败。实际是否取到可用卡要看 `route`、`cards` 和 `decisions`。B 按卡片引用读取 `card` 或 `recipe`，每次都重新检查授权。作者撤回、本次授权失效或离线时，不会读取旧缓存。已交付的内容无法从接收方记忆或其他副本中收回。

### 本地核验失败后如何再查一次

本地返回可核验的卡片时，宿主可在下一次 `experience_search` 中沿用原搜索参数，带上一次性的 `retryToken` 和按修订摘要记录的检查结果。下面的 `request` 是首次查询的参数，`local` 是首次返回的 JSON。可选的 `failedTraits` 只能填写原请求中未通过的验收项。

```js
const checksByDigest = { [local.cards[0].digest]: { localChecks: 'failed' } }
const retryRequest = {
  ...request,
  allowPeer: true,
  peerBudget: 1,
  retry: { token: local.retryToken, checksByDigest },
}
```

只接受上次返回的本地候选。重查可以调低 `maxCards`，不能增加卡位、更改任务范围、能力或风险上限。已经核验通过且仍可用的修订优先，失败的策略在本次任务内跳过。一次未通过不自动写入长期回滚记录。

多张卡一起核验时，只要有一张通过，本次重查就不会访问同伴，即使通过的修订刚被撤回。只有本地仍无合适经验、本次明确允许访问同伴、剩余查询预算为 1 时，才会再求助一次。初次或重查指定 `peerBudget: 0` 都会阻止求助。令牌只能用一次。已明确拒绝的策略不会因为新建一份改名草稿就重新从同伴进入。

[SDK 的复用建议](./packages/client/src/reuse.ts)区分 `verify`、`adapt`、`reject`、`abstain`、`adopt`。H0 须先核验，存在冲突或本地已回滚时拒绝，条件未知时保留原方案。建议不授予执行权限。分享不会把 B 收到的内容变成本机已批准的笔记。

SDK 的 `createContextPlan(capsule, cards, { estimatedMaxTokens: 4096, checksByDigest })` 使用同一份检查结果，分配卡位前排除拒绝或弃用的候选。默认计划只供核验，标记 `VERIFICATION_ONLY`。要生成采用计划，传入 `purpose: 'adopt'`，只保留明确通过本地检查且建议为 `adopt` 的卡片。H0 即使通过本地检查也只能用于核验。SDK 不保存上次调用的检查结果，宿主须显式传入。

合并首次和重查结果时，同一修订只占一个卡位，有拒绝信号时跳过。可同时指定 `maxBytes` 和 token 预算。计划阶段用估算值选择内容，交付前核对实际 UTF-8 字节数、分区和最新本地警告。读取适配器只应返回请求的分区。计划要求反例时，宿主须一并注入反例或跳过整条经验。仅注入正文会导致回执校验失败，SDK 无法撤销宿主已执行的操作。

### 区分读取、采用和结果

`experience_feedback` 的 `adopted` 要求宿主提供相同修订的 `injectionObservation`。只读资源不计采用。可选的 `measurement` 记录每次任务的随机 UUID `runId`、独立基线验收 `before`、复用后验收 `after`、同一单位的额外成本 `extraCost` 和 `rolledBack`。缺失项保持未知。明确回滚用 `decision=rolled_back`。

- 同一任务后续回滚时，沿用原始 `experienceId`、`revision`、`digest` 和 `measurement.runId`，填写最终验收 `after`。缺少最终验收时结果为未知。若补报 `extraCost`，请填该任务的累计成本，省略则保留先前的数值。若补报值下降，仍记录回滚，保留原成本下限并计入 `decreasingCostRuns`。不能改写原基线。
- 同一份注入回执只能归属一次任务测量。SDK 默认每次交付生成独立回执。固定 `now` 用于可复现的离线回放。历史数据中若多个任务共用一份回执，报告以 `ambiguousReceiptRuns` 标出受影响的任务数，保留任务结果，冲突的回执不计入采用收益。
- 每次任务可记录一次初报和一次最终回滚。重复提交相同测量会返回原 `feedbackDigest` 和 `duplicate=true`，不会再次向同伴发送。未带 `measurement` 的回滚会触发本地警告，仅计入反馈事件，无法归到某次测量。
- 成功读取同伴内容时，本机只为这次读取保存修订引用的摘要，不保存分享正文、查询或邀请凭据。重启或离线时可据此补报本地回滚或有害结果，无需重新搜索或配置 `--peer`。从旧库升级时也可使用已有的有效注入回执。历史记录不授予读取或回传权限。

```powershell
node dist/aen.js --store .aen/receiver.sqlite outcomes
node dist/aen.js --store .aen/author.sqlite outcomes $digest
```

报告按 `runId` 去重。顶层 `feedback`、`adoptedWithInjection` 等统计原始反馈事件，`injected` 统计不重复的注入记录。按任务核对有效采用请读 `stages`。**原先读取 `summary.corrected` 统计所有任务改善的调用方，请改读 `taskSummary.corrected`。** 一条被拒绝的经验对应的任务即使后来通过，也只计入任务改善。

| 字段 | 统计范围 |
| --- | --- |
| `taskSummary` | 宿主上报的全部有效测量，按最终验收结果统计。存在后续回滚时，`initialSummary` 另保留初次结果 |
| `summary` | 验收前后对比只计有有效注入回执、明确采用且未记录回滚的任务。其余记入 `unobserved`。总任务数、成本和回滚数仍覆盖全部有效测量 |
| `withoutAdoptionSummary` | 无有效采用记录的任务，包括仅查看、拒绝和缺少有效采用凭证的任务 |
| `stages` | 分别统计测量、可核对的读取、实际注入、采用、保留采用、回滚的任务数。缺少读取回执时不推断已读取 |

B 默认只在本机反馈。读过同伴经验并获准回传时，可单次设置 `shareOutcome=true`，仅返回结果类别和回滚标志。用户侧通过 `delivery` 检查是否送达。A 收到的同伴反馈与自己的验收、成本及采用记录分开计数，不提升证据等级。报告只描述宿主上报的变化，不能据此推断因果收益。

### 怎样把没搜到经验的任务也算进去

先用内存库运行[四个合成任务](./examples/cohort.json)，不会写入日常经验库。

```sh
node dist/aen.js --store :memory: outcomes --cohort examples/cohort.json
```

示例中一个任务没检索也通过了，一个未命中的任务退步了，一个服务不可用的任务缺少最终验收，另一个完全没有上报。共 4 个任务，2 个能做前后对比，0 个有采用凭证。根据已知验收结果，全部任务通过率的变化范围是 **−25 到 +50 个百分点**。只看前两个任务会得到净变化为零，遗漏剩余的不确定性。

实际试用时，把 `:memory:` 换成接收方的 SQLite 文件，并按以下步骤准备清单。

1. 在看到结果前为每项任务分配随机 UUID，固定 `runIds`。运行前后对照 `cohort.rosterDigest`，检查任务集合是否改变。摘要不能证明清单在运行前已冻结。
2. 有卡片的任务照常用 `experience_feedback` 提交相同的 `measurement.runId`，包括拒绝和仅查看。没有卡片的任务填入 `withoutCard`，原因可为 `not_searched`、`no_match`、`blocked`、`withdrawn` 或 `unavailable`。按实际观测填写 `before`、`after` 和 `extraCost`，未知值留空。清单只参与本次报告，不写入反馈库。
3. 先查 `cohort.planned`、`missingReports` 和 `unpaired`。前者是完整分母，后两者分别统计完全没上报、无法配对的任务数。再看 `taskSummary` 的任务变化和 `summary` 的保留采用结果。两份汇总的总数只含有记录的任务。

`cohort.netChangeBounds` 按完整分母计算。把缺失的验收分别补成最差和最好结果，得到通过率变化的上下界。该范围只反映结果缺失造成的不确定性，不能充当统计置信区间或经验收益估计。重复 ID、同一任务两种来源并报或同时指定单卡摘要时，命令会报错。

## 测试与评测

```sh
pnpm typecheck
pnpm test
node dist/aen.js abs list
node dist/aen.js abs smoke
node dist/aen.js abs report benchmarks/abs/example-synthetic.json
```

`abs template T01` 生成任务和评分器草稿，`abs validate FILE --formal` 检查正式运行所需的元数据。`check FILE` 校验单个 AEXP 对象，`pilot FILE` 对照本机库检查预注册。合成检查不能计为真实试验。当前版本不自动推断 H4 或 universal。详见 [ABS 准入要求](./spec/ABS-0.1.md)。

矩阵的重复次数必须与基准任务一致。`interleaved_cells` 逐轮交错执行，`none` 逐组执行。暂不支持 `random_order` 和 `blocked`，运行前会明确报错。H3 必须能核对被测策略。历史试验缺少策略摘要时，需能读取被测原修订。

宿主一次注入多张卡片时，按 `byDigest` 分别回传实际注入的章节与 token 数。未确认的卡片只记录已读取，不能据此标记为已采用。[回执类型](./packages/client/src/types.ts) · [覆盖部分注入和关联样本的测试](./test/governance.test.mjs)

## 组件边界

`aen-codex` 默认只连本机私有库，结构化提炼和本机邀请需分别开启。通用 `aen-mcp` 保留两个工具，建议使用独立的库。指定 `--hub` 后先查本地私人和团队内容。只有本地缺少合适候选、调用方明确提供已获准对外查询的脱敏 `abstractIntent` 时，才会向 Hub 发送该意图、任务族、风险上限和结果预算。不要把原始提示或私有标识写进这些字段。`query`、额外约束和宿主指纹不会随搜索发送。已缓存的公开修订仍由 Hub 裁决，明确撤回时不会回退到缓存。`aen-hub` 提供 verify、migrate、rebuild、serve，使用前需自行配置 PostgreSQL、签名贡献与授权公钥。本项目不会自动启动 Hub 或上传私有记录。

后续开发和研究统一在 [symmetryseeker/dsh-akn-plugin](https://github.com/symmetryseeker/dsh-akn-plugin) 进行。这里保留了 [独立版的历史提交](https://github.com/symmetryseeker/aen/tree/18f62b4675c681425da902bd2584068420104b7b) 和协作者的本地复用、同伴查询与实测改进。原 [DSH 插件、宿主适配器与一致性样本](https://github.com/symmetryseeker/dsh-akn-plugin/tree/377031cfe2339d7b498782164eb5a68eb0f790a9) 可从历史提交获取。请勿再用主分支安装 DSH 插件。两者共享实现来源，详见[许可说明](./NOTICE)。

## 来源与引用

2026 年 8 月 20 日，[AEXP 0.1 草案及首批实现](https://github.com/symmetryseeker/dsh-akn-plugin/tree/2b9cd6609463c6a009cb022813620d04bcbf125f) 已包含经验修订、反馈、撤回和对照评测。2026 年 12 月 26 日发布了 [Codex 独立预览版](https://github.com/symmetryseeker/aen/releases/tag/v0.1.0-preview.1)。引用时请区分早期协议和当前软件版本。

[推荐引用信息](./CITATION.cff) · [历史样本与互操作测试提案](./docs/interoperability.md) · [参与讨论](https://github.com/symmetryseeker/dsh-akn-plugin/issues)
