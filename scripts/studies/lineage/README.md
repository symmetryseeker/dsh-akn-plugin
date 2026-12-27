# 第十四轮离线复算

[预先分析计划](../../../docs/study-14-plan.md) · [理论、数值和局限](../../../docs/lineage-study-14.md)

从仓库根目录使用 Node.js 24，不需要模型、密钥或账户。

```sh
node scripts/studies/lineage/replay.mjs
node scripts/studies/lineage/availability.mjs
```

第一条按[第十二轮的训练历史](../intent/evidence/support.json)和[官方测试行号、标签](../intent/evidence/retrieval.csv)，重放 3 种错标强度、40 个固定排列、每组 3,080 道题。第二条单独复算看过结果后提出的分取策略和链路故障敏感性分析。二者验证公开 JSON，不更新结果。`--write` 只在显式重建派生文件时使用。用 `python -B scripts/studies/lineage/figure.py` 重绘 README 的浅色和深色图。

- `ranks.csv` 每行对应一个官方测试行。每个节点 n 的第一、第二名各有训练行号和整数权重，空格位表示无正分候选。权重为 BM25 分数乘以十亿后取整。零行号有效。
- `network.mjs` 构造定长逻辑帧，分离接收者与两条不同转发路径。`inputs.mjs` 校验公开索引、原始错判和固定任务顺序。第 0 至 3 期保留错标，第 4 至 7 期向有撤回机制的组提供完整撤回清单。
- `results.json` 的 `scenarios` 依次对应 0、39、116 条错标。`stats` 为策略的覆盖和正确数，`pairs` 为对照差值、范围和分期得失，`seeds` 每行按根字段 `seedColumns` 排列。`postResidual` 统计撤回时点后仍至少使用一个错标修订的请求数。`downstreamPerSource` 是每条错标接触的其他节点请求数，按请求和原始修订去重。
- `availability.json` 的 `direct` 和 `split` 按位掩码列出所有链路状态对应的 40 个排列正确数之和。最低两位是 R 到 A、B，直连第三位是 R 到 C，两跳第三、四位是 A、B 到 C。`grid` 对给定独立故障率计算精确条件期望，`diagnostic` 记录事后分半的结果。故障率是设定参数。

## 重建检索排序

需 Python `pyarrow` 和 [PolyAI BANKING77](https://huggingface.co/datasets/PolyAI/banking77/tree/1846984189f2bc0ac51c6fc3a600fa9e1714e0c6) 的固定版本。文本仅缓存于 `.work/study12`。

```sh
python -B scripts/studies/intent/prepare.py
node scripts/studies/lineage/rank.mjs
```

逐题重新计算四个分片的前两名，核对本地及全网第一名与第十二轮的记录完全一致。行号和排序为项目重建的衍生数据，原语料来自 PolyAI，按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 署名。
