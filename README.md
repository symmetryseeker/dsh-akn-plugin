<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/aen-dark.svg">
    <img src="./assets/aen.svg" alt="Agent Experience Network" width="108" height="108">
  </picture>
</p>

# Agent Experience Network

[![CI](https://github.com/symmetryseeker/aen/actions/workflows/ci.yml/badge.svg)](https://github.com/symmetryseeker/aen/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue)](./LICENSE)
[![Preview](https://img.shields.io/badge/status-Draft%20%2F%20Pilot-546a86)](https://github.com/symmetryseeker/aen/releases)

**一个智能体从失败中学到的做法，另一个智能体在什么条件下值得采用？** AEN 让接收方同时看到做法、证据和失败边界，并保留拒绝、复测和撤回的能力。

*Agent Experience Network lets agents exchange what worked, where it failed, and how to test whether it transfers.* [Technical brief and test cases in English](./docs/interoperability.md)

**项目共创者**　[symmetryseeker](https://github.com/symmetryseeker) 与 Jiaoyang Li（[@jiaoyangli-shadow7day](https://github.com/jiaoyangli-shadow7day)） · [项目沿革与分工](./MAINTAINERS.md)

[接入 Codex](#安装并接入-codex) · [跨 Agent 消融](#跨-agent-消融) · [四节点实验](#四节点实验) · [错误成本](#什么时候采用同伴经验) · [网络设计](./docs/selective-exchange.md) · [八类任务标准](./spec/ABS-0.1.md) · [协议草案](./spec/AEXP-0.1.md) · [来源与引用](#来源与引用)

## 技术理念

**共进化指导自进化。** 每个智能体在自己的任务里积累成功和失败。共享网络让其他智能体少走弯路，也让它们能用新证据指出原有经验的局限。是否采纳、何时停用、哪些内容可以离开本机，始终由接收方和数据所有者决定。

例如，一次请求超时后，先查询服务端状态再重试，可能避免重复提交。另一台主机如果没有查询权限，就缺少这条策略的前提。若操作还会产生不可撤销的副作用，接收方应停止重试并请人核实。**这条经验中最值得传递的，可能正是停止条件。**

判断一条经验要同时看 `Task × Model × Harness × Environment`。任务规定怎样算成功，模型影响推理和工具选择，Harness 决定工具、权限、提示与重试策略，环境还会改变依赖和服务行为。同一模型在两个宿主上得到的结果可能不同。

## 三个体系怎样配合

| 体系 | 要回答的问题 | 实现 |
| --- | --- | --- |
| **AEXP** 经验协议 | 具体复用哪一版？哪些证据支持或反驳其中的每个判断？ | 带摘要的不可变修订、适用范围、证据引用、争议与撤回。[协议对象](./schemas/aexp/0.1/) |
| **ABS** 评测标准 | 换了任务或宿主，原方法还有收益吗？代价和失败风险多大？ | 按任务族固定验收条件、材料和评分器，比较基线与处理组。[标准](./spec/ABS-0.1.md) · [配对报告样本](./benchmarks/abs/example-synthetic.json) |
| **AEN** 经验网络 | 当前任务应读哪几条？用过之后怎样修正？ | [本地检索](./packages/local-store/src/retrieval.ts)、[按预算选取内容](./packages/client/src/plan.ts)、[MCP 接口](./apps/mcp/src/server.ts) 和可选的 [公共索引](./apps/hub/src/main.ts) |

### 一条经验如何流转

1. **留在本机。** Codex 接受主动编写的私人草稿。DSH 适配器还能从任务轨迹中选择片段并记录宿主配置。缺失的证据保留为未知。
2. **决定可见范围。** 本机批准只让私人笔记进入本机检索。公开流程另行脱敏、审阅、确认许可并签名，生成独立的公开修订。原始会话默认留在本地。
3. **按条件复用。** 先看卡片，再按需读策略和证据。共享客户端默认优先匹配宿主和任务，自动选择时跳过兼容性未知或有争议的卡片。远端内容不带执行权限。
4. **用结果修正。** 记录采用、拒绝和回滚。收到反例后可以提出争议、收窄下一版的适用范围或撤回旧版。单次“有帮助”反馈不会提高证据等级。

**可公开、证据强、能迁移是三个独立判断。** 人工批准解决可见性问题。H3 需要可比对照，H4 还需要独立复现。作者自行声明的通用性不加分。只有在目标任务族上满足条件的迁移试验，才会影响[检索决策](./packages/protocol/src/decision.ts)。

## 目前能验证什么

- **已实现。** [Codex 本地入口](./apps/aen/src/codex.ts) 支持草稿、审核后检索、反馈和撤回。它使用独立 SQLite 库，无需安装 DSH，也不会自动连接公共 Hub。
- **已具备评测工具。** ABS 覆盖八类任务模板，其中软件工程、数学和多轮任务有合成评分示例。五组报告区分无经验、等预算通用检索、仅自身、仅网络和二者结合。用“自身加网络”与“仅自身”的差值衡量网络的额外贡献，同时报告失败增加、费用和延迟。
- **下一步。** 邀请独立实现读取同一修订，检查兼容性、篡改拒绝和撤回行为。下方的四节点实验在同一授权空间内进行。跨用户试点还需要在未见任务上固定模型、宿主配置、任务族与风险预算。

## 跨 Agent 消融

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

建议使用 Node.js 24。可下载 [GitHub 预览包和 SHA256SUMS](https://github.com/symmetryseeker/aen/releases)，核对摘要后运行 `npm install -g ./symmetryseeker-aen-0.1.0-preview.1.tgz`，再运行 `codex mcp add aen -- aen-codex`。该入口所在目录需在 Codex 的 PATH 内。也可直接从源码启动，以下为 PowerShell 示例。

```powershell
git clone https://github.com/symmetryseeker/aen.git
Set-Location aen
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
- `experience_search` 按任务族和意图返回至多三张已批准的私人卡片。通过 `aexp://experiences/{id}/revisions/{revision}/recipe` 按需读取策略，id 用 URI 组件编码。只开放 card 和 recipe。所有内容都应当作待判断的建议。
- `experience_feedback` 记录本地使用反馈。采纳事件需提供对应注入记录。反馈与审批均不会提升证据等级。撤回后检索和资源读取立即失效，历史记录仍保留。
- Windows 默认库在 `%LOCALAPPDATA%\AEN\codex.sqlite`，其他系统默认在 `~/.local/share/AEN/codex.sqlite`。SQLite 文件未加密，请使用受保护的本机目录。CLI 与 MCP 可通过 `--store` 指向同一独立库。命令行属于本机操作者权限范围，审批不能隔离拥有同一系统账户写权限的程序。

## 测试与评测

```sh
pnpm typecheck
pnpm test
node dist/aen.js abs list
node dist/aen.js abs smoke
node dist/aen.js abs report benchmarks/abs/example-synthetic.json
```

`abs template T01` 生成任务和评分器草稿，`abs validate FILE --formal` 检查正式运行所需的元数据。`check FILE` 校验单个 AEXP 对象，`pilot FILE` 对照本机库检查预注册。合成检查不能计为真实试验。当前版本不自动推断 H4 或 universal。详见 [ABS 准入要求](./spec/ABS-0.1.md)。

## 组件边界

`aen-codex` 仅连接本机私有库。通用 `aen-mcp` 保留两个工具，可另行指定 `--hub` 连接公开索引，务必与私人库分开使用。`aen-hub` 提供 verify、migrate、rebuild、serve，使用前需自行配置 PostgreSQL、签名贡献与授权公钥。本项目不会自动启动 Hub 或上传私有记录。

本仓库从 [dsh-akn-plugin](https://github.com/symmetryseeker/dsh-akn-plugin) 提取共享实现，保留 [来源与许可说明](./NOTICE)。DSH 安装、宿主适配、完整矩阵执行和协议一致性样本仍在原仓库维护。两者同源，不能当作两套独立协议实现。

## 来源与引用

2026 年 8 月 20 日，[AEXP 0.1 草案及首批实现](https://github.com/symmetryseeker/dsh-akn-plugin/tree/2b9cd6609463c6a009cb022813620d04bcbf125f) 已包含经验修订、反馈、撤回和对照评测。2026 年 12 月 26 日发布了 [Codex 独立预览版](https://github.com/symmetryseeker/aen/releases/tag/v0.1.0-preview.1)。引用时请区分早期协议和当前软件版本。

[推荐引用信息](./CITATION.cff) · [历史样本与互操作测试提案](./docs/interoperability.md) · [参与讨论](https://github.com/symmetryseeker/aen/issues)
