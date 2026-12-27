# 第十七轮 · 选择性反馈和延迟

[事前计划](../../../docs/study-17-plan.md) · [报告、理论与限制](../../../docs/partial-study-17.md) · [汇总和逐排列结果](./results.json)

在仓库根目录使用 Node.js 24 和 Python 3.10+。默认复算只需要标准库和已提交的候选表，保留 Python 的断言。

```sh
node scripts/studies/partial/replay.mjs
python -B scripts/studies/partial/audit.py
python -B scripts/studies/partial/figure.py
```

- `targets.csv` 每行包含时期、原始训练行号、接收者、金标和四个来源最优候选的训练行号、整数分数和标签。负一代表无匹配。不能将这里的训练行号当成官方测试集行号。
- `design.mjs` 将模拟环境与选邻决策分开。反馈遮蔽在同一接收者的三个邻居间共享。`replay.mjs` 重放 18 种组合，核对完整探针得分是否落入历史区间、替换测试金标是否改变选邻及完整反馈下与既有策略的一致性。
- `results.json` 使用 `环境/反馈/延迟` 作为单元格键。`arms` 为均值，`primary` 为下界策略减可见反馈加权策略的效用差，`seedTable` 每行保存种子、选邻序列摘要以及按 `names` 顺序排列的五个测试净效用。`probeNonpositive` 指已选邻居事后恢复全部历史探针后效用非正的节点期数。`testNonpositive` 对同一次选择统计后续留出目标上的非正效用。`remoteWithProbes` 包含探针开销。
- `audit.py` 使用上一轮的 Python 候选读取与注错算法，单独实现本轮遮蔽、决策与计分。`diagnostic.json` 为事后分解。`skipEffect` 是放弃查询造成的效用差，`reselectEffect` 是选择不同邻居造成的差，`randomRetentionExpectedUtility` 为按相同数量均匀保留原选择的条件期望。
- `figure.py` 重新生成浅色与深色 SVG。`--write` 只在首次生成文件时使用，已有文件不会被覆盖。

## 原始数据复核

只需 [PolyAI BANKING77](https://huggingface.co/datasets/PolyAI/banking77/tree/1846984189f2bc0ac51c6fc3a600fa9e1714e0c6) 的固定版本和 Python `pyarrow`，首次可按以下顺序获取与准备。使用既有缓存时不需要下载。第二条命令只重建第十五轮的银行任务。

```sh
python -B scripts/studies/intent/prepare.py
python -B -c "import sys; sys.path.insert(0,'scripts/studies/drift'); import prepare; prepare.bank()"
python -B scripts/studies/partial/prepare.py
node scripts/studies/partial/rank.mjs
```

新目标按规范化文本排除官方测试集和两轮既有记录。脚本核对 512 个原探针的分片首选，并对新目标重建 BM25 命中及摘要。原始文本仅保存在被忽略的 `.work`。数据由 PolyAI 提供，按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 署名。本项目对其去重、重新划分、抽取类别并计算检索分数。
