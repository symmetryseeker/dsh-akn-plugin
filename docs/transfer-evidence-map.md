# 共享经验如何提高任务成功率 · 相关研究与可检验的机制

当前有三件需要分别给证据的事。接收者能否获得原本看不到的有效信息，AEN 能否比强检索更好地决定何时传递，以及学习反馈能否在后续不同任务上继续提高成功率。传输压缩属于系统成本。第 85 轮的字节测试不能回答前三个问题。

## 代码和论文核对

下表区分论文作者的发现、可检查的开源实现和 AEN 尚待检验的假设。仓库链接固定到本轮查看的提交，未在本机调用外部服务或复现这些系统的模型成绩。

|原始工作与核对位置|值得借鉴的机制|AEN 的实现或检验约束|
|---|---|---|
|[Agent KB 论文](https://arxiv.org/abs/2507.06229)及 [GAIA 检索实现](https://github.com/OPPO-PersonalAI/Agent-KB/blob/588d6694e743a981179f2e11b47ca3a668e2f1ac/Agent-KB-GAIA/examples/open_deep_research/agent_kb/agent_kb_retrieval.py#L152-L245)|分字段文本和语义检索，可区分执行前的计划与失败后的反馈|将计划种子和修复建议分臂。同一模型、同一尝试次数、同一报告额度。不能把允许重试的结果和一次作答的差全部归因给经验|
|[XferAgent](https://arxiv.org/abs/2610.19581)|将本地经验图和共享图分开，先判断贡献之间是否相容|保留本地方案，用原始根证据身份去重。需与同快照的图检索直接比较，不能把“已有共享图”当独有创新|
|[EvoMemBench 论文](https://arxiv.org/abs/2605.18421)及 [跨回合 ALFWorld 入口](https://github.com/DSAIL-Memory/EvoMemBench/blob/3efc221fd8d5f4de7c2dc2022357e600d26325c7/Cross-Episode-Execution/Embodied-AI/CROSSEP-EMB/scripts/eval_alfworld_with_memory.py#L229-L298)|区分回合内与跨回合、知识与操作经验，保留长上下文对照。实现区分记忆注入和执行|在任务开始前声明缺口和可读范围，保持同样的历史量及上下文预算。另报查到、注入和真正纠错。不能根据事后答错才定义需要帮助的任务|
|[CrossMemBench 计分器](https://github.com/devesht01/CrossMemBench/blob/757a398c37c94293c1d3e97b4e52dc2c9bec32f1/analyze_results.py#L78-L111)|分开检索命中和最终任务正确性，冲突题还能判断两边是否同时取回|给匹配反例和支持证据分别记账。报告漏取反证、跨域误用和最终验收，单条命中率不足以说明知识被正确利用|
|[CoMemBench](https://arxiv.org/abs/2609.32192)|在有依赖的工作流上同时考察必要交接和不该流动的信息|用同一依赖图做正例交接和隔离挑战。每条记录绑定分支、修订和有效期。拒绝所有共享无法通过必要交接检查|
|[Agent Interaction Lab 数据与说明](https://github.com/SummerAnn/agent-interaction-lab/blob/0059d4fede024aa600f666a31e38347dc01fc7a4/README.md#L41-L88)及[原稿](https://github.com/SummerAnn/agent-interaction-lab/blob/0059d4fede024aa600f666a31e38347dc01fc7a4/paper/paper.pdf)|在特定模型和情境中，保存不确定意见会改变错误意见的传播。作者也报告了继续保持不确定的情况|新规则保留未解决质疑，不让重复转述提高支持数。验收同时计错误采纳、正确完成和拒答，避免用集体拒答掩盖任务失败。该仓库自述为投稿版本|
|[经验依赖行为研究](https://arxiv.org/abs/2505.16067)、[AFTER](https://arxiv.org/abs/2606.23127)、[REM](https://arxiv.org/abs/2610.27377)|历史操作可能错用，跨角色和跨模型适用性不同，注入时机和保留时长都是变量|将建议限定到失败阶段和目标宿主。完整轨迹、抽象步骤、带反例步骤分别比较，禁止同时改变推送次数、生成模型和可读证据|

## 这次落到代码里的两道检查

### 1. 同一判断下保留不同意见

[assessClaimBoundary](../packages/client/src/claim-boundary.ts) 接收同一授权范围、主张和修订下的完整记录。宿主负责认证原始来源、验证证据及声明依赖关系。独立支持来自已核验的根记录，一个来源只能投一次。直接复制、转述和派生摘要不增加独立性。撤回沿依赖链传播，缺失父项、循环引用、同标识不同内容、过期作用域均中止。

两个不同来源支持，只能得到进入后续治理检查的资格。仍有质疑或不确定记录时转入复核，保留警告标识。一个疑问本身不等于反证，不能把转入复核记作答对。未受信任来源可能通过大量质疑拖慢工作流。需要在隔离的拒绝服务压力场景下单独测量复核量和误拒绝率，不能把此规则直接用作全网否决。该接口还不能自动识别未声明的共同上游来源。

[三项功能测试](../test/claim-boundary.test.mjs)覆盖转述、重复、冲突、撤回、身份和循环。通过这些测试不构成任务成功率提高的证据。

### 2. 在开发集上先算选择策略的可实现收益

[auditSwitchingOpportunity](../packages/client/src/switching-opportunity.ts) 要求事先锁定名册和完整两臂配对损失，单位是整数。以净效用为指标时取其负值。每个接收者都允许选择最好的固定方式，避免按全网平均数制造过弱基线。对一个冻结面板定义

- H 为每位接收者事后选择一条固定路径的最小合计损失。
- C 为按事前可观察的上下文分组后，每组各选一条固定路径的最小损失。
- I 为每题事后选最优路径的最小损失。
- A 为所选策略实际损失。

在固定两臂结果且选择不改变其他任务的假设下，I ≤ C ≤ H，实际收益 H−A = (H−I) − (A−I)。按所声明分组作确定性决策时，A ≥ C。如果每条上下文只出现一次，C=I 只是样本内上界，不能估计泛化能力。若有未固定的跨时反馈，必须以轨迹或独立网络副本为比较单位，不能逐步混拼反事实。未观测的另一臂不可以按零损失填充。

令每题两条路径的损失差为 d。对每个接收者，H−I 等于正差总量和负差绝对总量中较小的一个，再将各接收者结果相加即可。只要某一路径一直占优，再精确的选择器也不会提高该接收者的上限。[穷举测试](../test/switching-opportunity.test.mjs)对 625 张四行有符号损失表枚举全部选择。第 85 轮的[补充核算](../scripts/studies/dispatch/accounting.mjs)只复算预登记的 I、H、A，按题量分组的五档各出现一次。该检查不能用于事后剔除低收益的测试家族。

## 下一项以任务成功为核心的验证

先在独立开发区确认可用资料是否包含同题私人回答、等预算共享检索、计划阶段推送、失败后求助、独立验收和总成本。缺一条关键反事实就只能报告范围，不能把不同作者的论文成绩凑成配对实验。公开轨迹若只含固定答案，可以检验可读性、来源、冲突与错误传播，不能据此断言使用记忆会改变真实模型行为。

|待证问题|最强必要对照|关键反例及归因|
|---|---|---|
|共享是否真的改善任务|私人等量经验与同一历史快照上的共享经验|同题近重复、原答案抄录、泄漏测试验收规则。拆分新增正确、原本正确被改错、无答案|
|推送是否优于检索|同预算主动推送与混合检索，双方都能主动求助并选择静默|任务配对无关建议、缺反证的单边信息、只看有推送样本导致的偏差|
|学习是否在后续任务改善|固定推送与只依据已验收旧结果更新的推送，保留同时期静默组|延迟、热门来源挤占、重复来源、撤回及漂移。全量记录分配概率和真实注入|

将原始成功率作为对外可比较指标，净效用衡量损失、成本和退步。正式计分前另行公开冻结样本、任务家族与网络副本、最小有用增量、功效、多重检验和停止规则。对同一数据集的不同提示、模型、回合与随机种子不独立计数。先报告全部任务的意向处理结果，再解释预先声明的异质性。只有同时增加正确处理并控制错误传播，才可把收益归给共享治理。

## 后续证据

[第 86 轮历史复算](./uncertainty-study-86.md)已核验 Agent Interaction Lab 的四项追加实验。结合[选择性分类](https://arxiv.org/abs/1705.08500)和[转交专家](https://proceedings.mlr.press/v119/mozannar20b.html)，[ABS](../packages/evaluation/src/uncertainty.ts)可从分组计数计算纠错人数的上下界，以及相同复核额度下所需的假设质量。当前未训练转交策略，也未观察独立复核的真实正确率。

[第 87 轮](./exchange-study-87.md)结合[同模型自洽](https://arxiv.org/abs/2203.11171)与 [Large Language Monkeys 的多次采样](https://github.com/ScalingIntelligence/large_language_monkeys/tree/ed2bdb06bcfcbda1ed7d9c2bff87c2db10c3ee78)，在同一批历史生成内互换判断。借鉴[模型共错研究](https://github.com/nikhgarg/llm_correlated_errors_public/tree/30a2c0aa88af3f428f1f7034538373d24c209176)，保留重复样本来源身份，并检查强模型优先能否被直接委托解释。两端的收益方向相反。后续需要额外验证能否利用较弱来源的新证据纠正可靠模型的错误。

[第 88 轮](./adjudication-study-88.md)在 [MATH](https://arxiv.org/abs/2103.03874) 上沿用 [Large Language Monkeys 的原始评分](https://github.com/ScalingIntelligence/large_language_monkeys/blob/ed2bdb06bcfcbda1ed7d9c2bff87c2db10c3ee78/llmonk/evaluate/math_datasets.py#L50-L54)，让第二来源只处理平票与缺答。参照[共同失败上限](https://arxiv.org/abs/2606.27288)，将可支持的已有候选和全部缺失后新增的候选分开记账。下一步需要能独立验收补答的对照数据。候选中偶尔出现正确答案并不保证能够识别它。

[第 89 轮](./fallback-study-89.md)参考 [TAPS](https://arxiv.org/abs/2610.16318) 的[等覆盖计分](https://github.com/zhangjunwei0233/TAPS/blob/f0194d464e716da386843dbfc628fc09a88d26d1/taps/metrics.py#L41-L87)，将并列位置按统一纳入比例核算。AEN 在每道题和每个提议模型内匹配回答数，另报相同门槛下的机会成本。没有训练置信度探针。后续可借鉴 [AbstentionBench 的任务分类](https://github.com/facebookresearch/AbstentionBench/tree/e29184174c69bc95139b8c33dcca09aacab9442a)区分信息不足与应当回答的问题。其汇总指标不能替代同题原始回答和单独判分。

[第 90 轮](./exposure-study-90.md)采用 [ClashEval 论文](https://arxiv.org/abs/2404.10198)及[原始模型记录和评分代码](https://github.com/kevinwu23/StanfordClashEval/tree/56e7e0834b8cff17bb53eccd21f04ae916d78254)，参考 [CAGE-CAL](https://arxiv.org/abs/2605.30653)分开记录共享前和共享后的判断。本轮只配对有无材料的归档答案，没有拟合依赖图。六个模型相对无材料的提升不能解释为复核自身的收益。与[检索加权研究](https://github.com/DONGJUSEO/rag-document-weighting/tree/a9bb18923ee39ff4e48dc41ed5930c93aa4e864c)的下一处衔接是逐文档证据质量。需要保持候选库及读取预算一致，避免借助材料改动标签。

[第 91 轮](./evidence-challenge-91.md)从 [FEVER](https://aclanthology.org/N18-1074/) 与[评分器](https://github.com/sheffieldnlp/fever-scorer/blob/4801615100fbf6327f8e99b5dbaefe5dd890e869/src/fever/scorer.py)借鉴三值判定与完整支持集合，从 [Chain-of-Verification](https://arxiv.org/abs/2309.11495)借鉴分开核查，从 [PROV-DM](https://www.w3.org/TR/prov-dm/#term-Primary-source)借鉴原始来源与派生关系。合成测试能核查已声明来源和使用权限，不能担保上游主张真实。下一步需把核查自身的误判与请求成本计入最终结果。

[第 92 轮](./challenge-study-92.md)使用 [CIFAR-10H](https://arxiv.org/abs/1908.07086) 的[原始计数](https://github.com/jcpeterson/cifar-10h/tree/389f22d9d300ec71a4c44735d46f550c94b957ab)与 [Kerrigan 等](https://arxiv.org/abs/2109.14591)的[四模型档案](https://github.com/GavinKerrigan/conf_matrix_and_calibration/tree/3b9cf13df58861a87549fe5d36017c1387aceb08/cifar10h)。本轮不用混淆矩阵学习权重，固定名额后核验候选，不允许把标准标签当人工票传入。图像任务中第三种答案常有帮助，真实语言任务还需独立验证重新提案的可靠性。

[第 93 轮](./separation-study-93.md)借鉴 [Tarone 的可达性分析](https://pubmed.ncbi.nlm.nih.gov/2364136/)和[离散边际分配](https://business.columbia.edu/sites/default/files-efs/pubfiles/4071/federgruen_greedy_procedure.pdf)，用每批正确数差的上限约束单侧配对 t，另以有符号动态规划复算。不做检验筛选，不更改原假设族。适用范围限于等批大小的正确率对比，不能替代多组织随机试验和计费评估。
