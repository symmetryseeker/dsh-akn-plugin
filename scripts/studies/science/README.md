# AEN 10 · 科学选择题跨 Agent 消融

[报告](../../../docs/science-study-10.md) · [冻结计划](../../../docs/study-10-plan.md) · [追加检查](../../../docs/study-10-extra.md) · [公开逐题数据](./evidence/)

## 无密钥复算

在仓库根目录使用 Node.js 24 和 Python 3.12 标准库。

```sh
node scripts/studies/science/replay.mjs
node scripts/studies/science/ablate.mjs
node scripts/studies/science/check-single.mjs
python -B scripts/studies/science/analyse.py
python -B scripts/studies/science/figure.py
```

- `rows.json` 每行保留公开编号、数据划分、批次、正确字母和各条件下四个独立答复。节点顺序为 DSH × Qwen2.5-14B、Claude Code × Qwen3-8B、Codex CLI × Qwen3-32B、Codex CLI × GPT-6.2-Sol。`-` 表示格式无效。`single.json` 只在原计划允许切换的节点上有额外预测。未重新调用的条件不得视为额外样本。
- `lock.json` 是初次验证后冻结的选择，`notes.json` 为隔离库回读的经验，`usage.json` 与 `single-usage.json` 为服务端上报的输入输出及会话记录。`scores.csv` 和 `single-scores.csv` 是按接收者展开的逐题分派。所有分析对同题回答保留配对。`results.json` 含分层汇总、主比较与探索性对照，`ablation.json` 包括去掉部分治理规则和交集检查。
- `none` 为无经验，`self` 为自身，`peer` 为固定邻居，`governed` 在历史验证通过时采用 peer。`vote` 为普通投票，`expert` 固定取验证最强节点，`team` 要求投票与最强节点一致且通过验证。后缀 3 表示去掉 Sol 并用三个 Qwen 节点重新校准，Sol 行留空。`agreementOnly` 和 `gateOnly` 是额外的单因素对照。
- 统计脚本对每个主试验批次内的所有节点整体翻转符号，使用整数动态规划计算完整分布。每套基准抽回 16 个整批，重复 10,000 次，使用 2.5% 和 97.5% 分位次序统计量。不得把重复的同题判断当作独立题。`--write` 只用于明确重建派生结果。

## 直接对照官方标签

需安装 Python 的 `pyarrow` 并允许从 AI2 的 Hugging Face 仓库下载两个数据集。原始题面保留在被忽略的 `.work/study10`。准备脚本核对六个 Parquet 文件的 SHA-256 和固定输入面板。此步骤不调用模型。

```sh
python -B scripts/studies/science/extra.py
python -B scripts/studies/science/labels.py
```

## 使用治理接口

运行 `pnpm install --frozen-lockfile` 和 `pnpm build`。客户端入口为 `dist/client.js`。已有的 `injectContextPlan` 继续可用。要启用新约束，可使用 `injectGovernedRevision`。接口仅处理一个修订，默认要求两份不同上游的可信回执。调用者提供已鉴别的见证者和上游身份、范围、过期时间及独立验证结果。回执中的 content 必须匹配选定 sections 的完整规范 JSON。不要从待采用的消息自行构造见证回执。

```js
import { governanceKey, injectGovernedRevision, RevisionBudget } from './dist/client.js'

// Create once per budget domain. All children share the same ledger.
const ledger = new RevisionBudget(20)
const key = governanceKey(scope, ref)
ledger.register(key, parentKeys)
await injectGovernedRevision(input, {
  scope, ledger, exposureId, maximumLoss: 3,
  values: { correction: 1, regression: 3 },
  lookup: async key => await trustedEvidenceStore.latest(key),
})
// Once the verifier supplies an outcome, reconcile the corresponding reservation.
ledger.settle(exposureId, observedLoss, failed)
```

`lookup` 按键返回 `{receipts, blocks}`，每个验证块含独立分组 ID、纠正数、回归数、额外成本和严重失败标志。验证总增益与去掉贡献最大分组后的增益都须为正。风险额度以整数单位记录。仅在实际注入前扣留最坏损失。已预留但交付状态不确定的调用保留预留，待核实后再结算。撤回可用 `ledger.revoke(key)`，返回应冻结的派生键。此实现限单进程，不提供分布式锁、身份鉴别或远端撤回投递。[完整用例](../../../test/governance.test.mjs)

实验本身测量低风险提示迁移。每条训练提示只有一份隔离库读回回执，实验允许一份 H0 记录进入影子验证。测试中没有实时真值反馈。实际双来源注入、预算耗尽、失败冻结和撤回通过客户端测试单独验证，不计入基准准确率。

## 独立重新推理

以下步骤会使用模型额度。使用单独的工作副本和空的 `.work/study10`，保留已发布的证据目录副本。训练提示与推理有随机性，新的验证结果可能不同。单题追加程序按本次仅一个允许替换的组合设计，独立重跑时若组合改变会中止，须另立追加计划。需要已登录的 Codex CLI、可用的 GPT-6.2-Sol、受保护的 `GPUSTACK_API_KEY`、HTTPS 的 `GPUSTACK_BASE_URL`，以及指向 DSH JavaScript 入口和 Claude Code 可执行文件的 `STUDY_DSH`、`STUDY_CLAUDE`。本次在 Windows 使用 DSH 0.1.0-rc.6、Claude Code 2.1.156、Codex CLI 0.180.0-alpha.5.1。

```powershell
$s = 'scripts/studies/science'
python -B "$s/extra.py"
node "$s/live.mjs" practice $env:GPUSTACK_BASE_URL
node "$s/live.mjs" validate $env:GPUSTACK_BASE_URL
node "$s/lock.mjs"
node "$s/live.mjs" test $env:GPUSTACK_BASE_URL
node "$s/lock.mjs" --full
node "$s/replay.mjs" --write
node "$s/ablate.mjs" --write
node "$s/live.mjs" single $env:GPUSTACK_BASE_URL
node "$s/check-single.mjs" --pack
python -B "$s/analyse.py" --write
```

`STUDY_NODE` 可指定一个节点编号分步运行，完成同一阶段全部节点再运行下一阶段。已完成的记录按请求标识复用。桥接器在回环地址的临时端口终止客户端协议。它安排本地只读工具读取短提示并核对回传内容，只有公开题目和允许的提示会传给 Qwen。宿主自身的系统提示、路径和凭据不转交。原生 Sol 使用受限会话，经验在提示中传入。桥接器辅助请求与 token 预估不计入推理。公开表足以复算得分，无法据此独立验证模型权重或后台服务身份。
