# 第十五、十六轮 · 动态来源的双实现重放

[分析计划](../../../docs/study-15-16-plan.md) · [结论与局限](../../../docs/drift-study-15-16.md) · [统计结果](./results.json)

在仓库根目录使用 Node.js 24 和 Python 3.10+。标准离线重放不需要密钥、网络或安装依赖，Python 需保留断言。

```sh
node scripts/studies/drift/replay.mjs
python -B scripts/studies/drift/verify.py
python -B scripts/studies/drift/figure.py
```

- `bank.csv`、`digits.csv` 各行记录时期、角色、官方数据行号、接收者、判分类别，以及每节点累计库与本期库的第一名。`probe` 为训练行，`test` 为官方测试行。候选历史行一律指训练集，−1 表示无正分候选。分数为 BM25 乘十亿后的整数，或 20,000 减去欧氏距离平方。分数相同时按训练行号字符串升序。
- `policy.mjs` 每期先锁定来源，判定本期请求，最后才给各节点送达本期探针结果。测试标签只供评分。`replay.mjs` 核验来源承诺、盲化不变性、反馈延迟和输出摘要。`verify.py` 独立重写路由与评分逻辑，使用相同的候选表，比较完整策略输出序列、探针反馈及分期统计。这个复核不独立验证原语料的真实性。
- `results.json` 的 `timeline` 各数组按根字段 `arms` 或 `pairs` 顺序给出逐期均值。`hashes` 保存各个排列的计数和完整序列摘要。`advance` 仅表示达到预先固定的下一轮试验标准。
- 固定随机源为 SHA-256。随机邻居使用 `aen15/{dataset}/peer/{testID}` 前四字节大端整数模三，映射到升序排列的另外三个节点。噪声使用 `aen15/{dataset}/noise/{seed}/{trainingID}`，前四字节整数除以 2³² 低于 0.6 时触发，后四字节模类别数减一再加一，得到循环偏移。seed 为 0 至 39。固定与轮换使用同样的错标映射。
- `figure.py` 根据结果 JSON 生成深浅两套 SVG。`--write` 只在明确重建统计结果时使用。实际重放不访问任何模型。

## 从原始数据恢复检索候选

首次需要 Python `pyarrow` 和上游语料，已有缓存时只检查文件摘要。输入保存在被忽略的 `.work` 下。

```sh
python -B scripts/studies/intent/prepare.py
python -B scripts/studies/drift/prepare.py
node scripts/studies/drift/rank.mjs
```

两项任务各使用 3,584 个互不重复训练样本，即 3,072 个历史记录和 512 个探针，测试行不进入训练。项目重新排列了时期和来源、抽取类别与行号、计算最近邻和评分，未发布原文或原始图像特征。

数据来源为 [PolyAI BANKING77](https://huggingface.co/datasets/PolyAI/banking77/tree/1846984189f2bc0ac51c6fc3a600fa9e1714e0c6) 与 E. Alpaydin、C. Kaynak（1998）的 [Optical Recognition of Handwritten Digits, UCI Machine Learning Repository](https://doi.org/10.24432/C50P49)。数据衍生表依原始语料的 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 署名。
