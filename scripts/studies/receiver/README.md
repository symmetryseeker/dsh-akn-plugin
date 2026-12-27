# 在 SWE-bench Verified 执行记录上复算验收与选邻

[事前方案](../../../docs/study-25-26-plan.md) · [结果与边界](../../../docs/receiver-study-25-26.md) · [汇总](./summary.json) · [逐题决策](./decisions.csv) · [事后敏感性](./robustness.json)

## 不联网复算

在仓库根目录，使用 Node.js 24 和 Python 3.10 以上，保留 Python 断言。下面不需要安装 npm 或 pip 依赖，不调用模型，不执行候选代码。

```sh
node scripts/studies/receiver/replay.mjs
python -B scripts/studies/receiver/audit.py
node scripts/studies/receiver/robustness.mjs
python -B scripts/studies/receiver/figure.py
```

- `panel.csv` 共 2,000 行数据。`rank` 为按题目 ID 加盐散列排序后的零基顺序，前 100 题只在第 26 轮用于学习。`task` 是公开实例 ID 的 SHA-256。MQ、OQ、MC、OC 依次为 mini-SWE-agent 与 OpenHands 的 Qwen3-Coder 两份以及 Sonnet 4 两份。`present` 是存档存在标志。`applied` 和 `official` 为应用状态及原档解决标志，问号代表未知。
- `fix` 和 `reg` 分别为修复与回归测试的状态串，按事前固定的测试名散列顺序排列。加号表示归档通过，减号表示归档失败，问号表示缺报或冲突。`extra` 与 `conflict` 为清单外及相互冲突的记录数。复算只用清单内的精确匹配。数据表未包含代码、补丁、测试名、题面或对话。
- `design.mjs` 分开提供可见信号、历史计数和留出评分。`replay.mjs` 根据客户端函数锁定动作，检查翻转 400 道评测题的全部留出结果与官方标记不会影响决策。`decisions.csv` 的 `source` 是预定来源，只有 `query=1` 才读取该来源的信号。`use` 是最终采用的来源。`checks` 为计费的测试位。`global` 是第 26 轮全局固定来源。`peer` 为短横线时没有发起查询。
- `audit.py` 仅用标准库和有理数重建信号、历史、3,600 次主决策、所有对照得分、分层、成本及逐仓库剔除。`robustness.mjs` 在固定状态表内，按紧凑 JSON 数组 `["aen25/check",seed,task,kind,k]` 的 SHA-256 重新排序，种子 0–39，类别 fix 或 reg，k 是原状态串的零基位置。另做仅回归检查对照。这两项均为事后诊断。`--write` 只用于首次写入新的数据和结果，已有文件拒绝覆盖。绘图可重复生成。
- `summary.json` 中 `results` 对应两轮主比较。`layers` 是第 25 轮分层，`history` 是第 26 轮唯一传入的跨题统计，`sensitivity` 列出建历史的附加费用。`byRepo.without` 按既有逐题决策扣除该评测仓库的贡献，未重训历史。`officialCorrect` 只在决策后按归档解决标志复核，和可见检查有重叠。

## 重建原始输入

需要 Python 包 `requests` 和 `pyarrow` 及对 Hugging Face、GitHub 和 SWE-bench 公开 S3 存档的访问。仅下载官方评测清单所在的固定版本 Parquet、已解决问题索引和 1,996 份 JSON 报告。原始文件只进入被忽略的 `.work/study25`，不运行仓库代码或测试补丁。没有重建官方容器。

```sh
python -B scripts/studies/receiver/fetch.py
python -B scripts/studies/receiver/prepare.py
```

复核源数据集摘要、固定任务清单、每份提交的已解决实例、原始报告集合摘要和最终状态表。`pins.json` 的 `reports` 对每个来源按历史顺序将实例 ID、基础提交、报告字节 SHA-256 或 null 的三元组序列化为紧凑 JSON，计算 SHA-256。原始 S3 存档可能变化，若内容不一致应单独调查，不允许重新写入既有摘要来消除差异。

## 数据与署名

任务来自 [SWE-bench Verified](https://huggingface.co/datasets/SWE-bench/SWE-bench_Verified/tree/78f471bf655a3137b2e8a75af1501690ec009ec3)，参考 [SWE-bench 官方说明](https://www.swebench.com/verified.html)。派生状态表根据下列团队公开的执行报告排序、拆分和精简，不包含原始模型回答。提交记录固定在 [SWE-bench/experiments](https://github.com/SWE-bench/experiments/tree/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified)。

- [MQ · mini-SWE-agent 与 Qwen3-Coder](https://github.com/SWE-bench/experiments/tree/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified/20250802_mini-v1.0.0_qwen3-coder-480b-a35b-instruct)
- [OQ · OpenHands 与 Qwen3-Coder](https://github.com/SWE-bench/experiments/tree/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified/20250805_openhands-Qwen3-Coder-480B-A35B-Instruct)
- [MC · mini-SWE-agent 与 Claude Sonnet 4](https://github.com/SWE-bench/experiments/tree/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified/20250726_mini-v1.0.0_claude-sonnet-4-20250514)
- [OC · OpenHands 与 Claude Sonnet 4](https://github.com/SWE-bench/experiments/tree/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/verified/20250524_openhands_claude_4_sonnet)
