# AEN 12 · BANKING77 原猜与核对反馈

[结果和限制](../../../docs/intent-study-12.md) · [实验方案](../../../docs/study-12-plan.md)

在仓库根目录使用 Node.js 24 和 Python 3.10+。离线核对无需访问模型、下载数据或安装项目依赖。

```sh
node scripts/studies/intent/replay.mjs
python -B scripts/studies/intent/analyse.py
node scripts/studies/linked.mjs
```

`evidence/support.json` 记录 770 条训练行号、所属节点、原猜和核对标签。`receipts.json` 保存 40 个隔离 MCP 经验包的读回记录。`plan.json` 在测试推理前冻结。`routes.json` 是 308 个配对目标的路由。`scores.csv` 是模型实测，`retrieval.csv` 是单独的 3,080 题近邻回放。两个表的行号均指官方测试集。训练行号单独编号。空 ID 表示无命中，−1 表示无效输出。

`replay.mjs` 检查预测与读回内容、请求摘要、数据表和逐题得分。`analyse.py` 重新计算主检验、网络流向、对照与用量，并验证文件摘要。`linked.mjs` 独立重建两轮共用历史的关系，复核接收者的风险决策。`python -B scripts/studies/intent/figure.py` 从统计结果重新绘图。

## 重建全部查询

安装 Python `pyarrow` 并允许读取[原始语料的固定版本](https://huggingface.co/datasets/PolyAI/banking77/tree/1846984189f2bc0ac51c6fc3a600fa9e1714e0c6)。以下命令不调用模型。

```sh
python -B scripts/studies/intent/prepare.py
node scripts/studies/intent/replay.mjs --rebuild
```

重新下载或使用 `.work/study12` 本地缓存，验证两个 Parquet 的 SHA-256，恢复抽样和标签，重新运行 BM25、单分片与同数据集中检索对照。删除所有测试标签后重复生成请求，要求与推理前公开的摘要完全一致。公开回放能检查记录的一致性，无法对远端服务身份作独立认证。

`run.mjs`、`seal.mjs` 和 `route.mjs` 记录本地采集与冻结过程，依赖已授权的模型服务、宿主 CLI 和隔离库。`--full` 额外核对本地原始台账。`--pack`、`--write` 会生成派生材料，仅限明确重建时使用。

数据由 PolyAI 提供，见[论文](https://arxiv.org/abs/2003.04807)。行号与类别的划分、提取及整理遵循 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。不随仓库分发原始客户文本。
