# 第 28、29 轮复算

[预先分析计划](../../../docs/study-28-29-plan.md) · [结果与限制](../../../docs/agreement-study-28-29.md) · [逐题决策](./decisions.csv) · [完整汇总](./summary.json)

## 离线复算

从仓库根目录运行。使用 Node.js 24、Python 3.10 以上，保留 Python 断言。下面只需标准库，无需模型、凭据或下载。测试不会运行外部补丁。

```sh
python -B scripts/studies/agreement/check.py
node --test scripts/studies/agreement/check.mjs
node scripts/studies/agreement/replay.mjs
python -B scripts/studies/agreement/audit.py
python -B scripts/studies/agreement/figure.py
```

- `panel.json` 的 `rows` 每行依次为公开实例 ID 的 SHA-256、仓库名、四个节点的题内等价类编号和四个解决标志。每个节点有文件、函数、原行位置、完整编辑四列。各列独立编号，0 表示未知，仅同一道题同一列的相同正整数可以相互匹配。没有发布补丁、文件名、题面或测试名。`diagnostic.json` 是前轮 85 个有方向位置的单独诊断表，末列为原接收者编号，两个候选依次为本地和同伴。
- `policy.mjs` 只接收等价类编号。提议的因果顺序由 `transfer` 管理，历史计数只在反馈到达后更新，按两倍效用存储整数。`replay.mjs` 检查截断和翻转未来反馈不改变已锁定的选择。`decisions.csv` 的 `own` 和 `peer` 为双方的最高匹配等级。`personal` 与 `borrowed` 为对应等级的本地与另一模型历史分数，乘数均为 2。前 50 题的历史动作留空。`oneReviewer` 是两个单来源配置的等权期望。
- `summary.json` 中 `same` 对应第 28 轮，`next`、`lag21`、`frozen` 对应第 29 轮三种延迟。`perDecision` 指合计 U 除以决策数，表示在该结果上能承受的每次决策总成本。`without` 只扣除相应评测仓库的贡献，保留原先的决策。`audit.py` 以有理数和按时刻重新汇总的历史独立复核全部对照。`--write` 参数仅用于首次写表，已有输入或结果文件不会被覆盖。绘图可重复生成。

## 从源材料重建

以下命令另需 Python `requests`、`pyarrow` 和网络。复建时使用 CPython 3.12。静态解析器随版本可能有差异。缓存位于忽略的 `.work/study25` 和 `.work/study28`。程序固定数据集、提交、原始补丁摘要、基础提交源码摘要以及最终表格。若上游资料变化，应先定位差异，不能直接覆盖固定表。

```sh
python -B scripts/studies/agreement/prepare.py
python -B scripts/studies/agreement/diagnostic.py
```

`prepare.py` 仅从题表提取题号、仓库、基础提交、时间和问题描述。在问题去重后，按基础提交下载候选涉及的既有 Python 生产文件，只使用 `ast.parse` 进行静态解析。修改块计数不完整时不推断缺失行。解析源码失败或范围越界时，函数列标为未知。路径过滤规则与第 27 轮一致。插入使用原文件零基行位置，文件末尾映射到最后一行，函数范围包含装饰器。完整编辑保留新增行的缩进，删除行由原位置与数量标识。

`diagnostic.py` 复用第 27 轮的匿名时间表和第 25 轮的已解决标志，从 400 道旧评测题中找出改动文件集合相同且仅同伴解决的有方向记录。只读这部分旧补丁，不据此为本轮调参。第 27 轮缓存存在时额外逐件核对原始补丁摘要。该诊断的候选已按结果筛选，不能用来估算实际成功率。

## 来源

任务来自 [SWE-bench Lite](https://huggingface.co/datasets/SWE-bench/SWE-bench_Lite/tree/b0dde1093fe417d83b7184254edf8199c1f0dff5) 与 [SWE-bench Verified](https://huggingface.co/datasets/SWE-bench/SWE-bench_Verified/tree/78f471bf655a3137b2e8a75af1501690ec009ec3)。四份公开的模型补丁来自官方存档的 `lite/{提交目录}/all_preds.jsonl`，结果来自下列提交的 `results/results.json`。

- [OH · OpenHands CodeAct 2.1 与 Claude 3.5 Sonnet](https://github.com/SWE-bench/experiments/tree/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/lite/20241025_OpenHands-CodeAct-2.1-sonnet-20241022)
- [AC · Agentless 1.5 与 Claude 3.5 Sonnet](https://github.com/SWE-bench/experiments/tree/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/lite/20241202_agentless-1.5_claude-3.5-sonnet-20241022)
- [AG · Agentless 1.5 与 GPT-4o](https://github.com/SWE-bench/experiments/tree/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/lite/20241028_agentless-1.5_gpt4o)
- [SG · SWE-agent 与 GPT-4o](https://github.com/SWE-bench/experiments/tree/40f164d5b8f1d249bf95a6df8b74b577fd8e519d/evaluation/lite/20240728_sweagent_gpt4o)

旧题单独诊断使用[前轮提交及其公开来源](../receiver/README.md)。公开等价类可以验证选取与计费逻辑。核验上游数据或原始代码结构需要重建原始输入。
