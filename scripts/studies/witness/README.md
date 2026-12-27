# 第 27 轮 · 仅凭历史文件路径能验收候选吗？

[计分前计划](../../../docs/study-27-plan.md) · [结果与限制](../../../docs/witness-study-27.md) · [四向汇总](./summary.json) · [逐题动作](./decisions.csv) · [事后上界](./ceiling.json)

## 不联网复算

在仓库根目录使用 Node.js 24 和 Python 3.10 以上，保留 Python 的断言。以下命令只用标准库，无需令牌、模型或容器。

```sh
node --test scripts/studies/witness/check.mjs
node scripts/studies/witness/replay.mjs
python -B scripts/studies/witness/audit.py
python -B scripts/studies/witness/figure.py
```

- `inputs.json` 按公开问题创建时间排列。`task` 为公开实例 ID 的 SHA-256，与[第 25 轮状态表](../receiver/panel.csv)关联，只取原档是否已解决。`size` 为题面词集合大小，`edges` 每项记录同仓库更早题号和交集词数，至少两个共有词。`edits` 按 MQ、OQ、MC、OC 顺序保存各自的生产文件编号集合。编号按完整文件路径散列排序，不含源代码。`base` 每项为当前题号、文件编号、基础提交中的存在性。四份提交的名称及编号对应见[前轮材料](../receiver/README.md)。
- `policy.mjs` 只接收时间边界内的历史记录和当前问题的词集合统计。`replay.mjs` 先决定是否请求，触发时再通过回调读取同伴的文件集合。决策锁定后按原档解决标志计分。对序号 300 及之后的结果全量翻转，检查在首次可能收到这些反馈前动作完全相同。集中副本的同条件选择逐例一致。
- `decisions.csv` 用 `next`、`lag21`、`frozen` 区分延迟一期、延迟二十一期和固定前一百题。`source` 是建议文件的历史题号，`file` 是文件编号，`atBase` 是基础提交中是否存在。未提出建议时三者为 −1。`query` 为是否访问同伴，`swap` 为是否替换，`checks` 为计费检查数。`summary.json` 的 `V` 为扣费后效用，`U` 为零价格效用。`matched` 的费用照搬共享方案。该行采用概率期望，未额外发起真实查询。
- `audit.py` 用有理数重算 Jaccard 排序、历史投票、9,600 次决策与全部对照、分仓库贡献、门槛和事后上界。`figure.py` 生成明暗两种 SVG。首次创建输入、摘要、台账与上界可用对应脚本的 `--write` 参数，已有文件拒绝覆盖。

## 从公开存档重建

需要 Python `requests` 和 `pyarrow`。首次运行会访问 Hugging Face、SWE-bench 的公开 S3 存档和 GitHub。原始资料的缓存只写入被忽略的 `.work/study25` 与 `.work/study27`。不运行候选代码，不下载轨迹。重建过程不修改已提交的输入表。

```sh
python -B scripts/studies/witness/fetch.py
python -B scripts/studies/witness/prepare.py
```

使用 [SWE-bench Verified 固定任务版本](https://huggingface.co/datasets/SWE-bench/SWE-bench_Verified/tree/78f471bf655a3137b2e8a75af1501690ec009ec3) 和 [mini-SWE-agent 与 OpenHands 的四份提交](https://github.com/SWE-bench/experiments/tree/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified)。依据[官方评测器](https://github.com/SWE-bench/SWE-bench/blob/main/swebench/harness/run_evaluation.py)的日志格式，读取有报告的 `logs/{实例}/patch.diff`。只保留模型补丁的摘要和符合事前规则的旧文件路径，不提取官方参考改动。按原始仓库的基础提交，用字节范围请求核实相关文件。HTTP 200 或 206 算存在，404 算不存在，其余错误重试后中止。只确认存在，不判断内容是否正确。

`pins.json` 锁定原始题表、按任务和节点排序的补丁摘要集合、按散列排序的文件字典和最终匿名表。S3 对象或仓库可用性变化可能导致无法重新获取相同材料，应先核实上游差异，不直接重写固定摘要。公开表可离线复算策略，不能单靠该表独立认证上游的补丁和文件内容。
