# 第十八至二十一轮复算

[事前方案](../../../docs/study-18-21-plan.md) · [分析报告](../../../docs/audit-study-18-21.md) · [完整汇总](./summary.json) · [种子级台账](./traces.csv)

在仓库根目录用 Node.js 24 和 Python 3.10 以上运行。以下命令不联网，无需模型、令牌或 npm 依赖。请保留 Python 的断言。

```sh
node scripts/studies/audit/replay.mjs
python -B scripts/studies/audit/audit.py
node scripts/studies/audit/diagnose.mjs
python -B scripts/studies/audit/figure.py
```

- `bank.csv` 和 `letter.csv` 为检索候选表。每行含发生期、用途、原始行号、接收者、真值、四个分片首选的行号与分值及原始标签、四种单邻居范围与全库的集中首选。自身列为本地范围，行号 −1 表示无匹配。银行分数放大十亿倍取整，字母分数为 4,000 减平方欧氏距离。相同分值按行号字符串升序。程序核对两种精度下的胜者。
- `inputs.mjs` 复原外发错标及环境。`policy.mjs` 生成不同的可见反馈，选邻函数只接收各策略可见的得分和到达时间。`replay.mjs` 在计分前锁定动作，额外验证替换全部目标真值或修改未来反馈不会改变相应决策。首次生成候选、逐种子记录、汇总和分解使用 `--write`，已有文件拒绝覆盖。
- `traces.csv` 每行对应一个任务、情景、种子和延迟。`decisions` 是按发生期、接收者、表头策略顺序排列的动作数组摘要，−1 为预定随机同伴，4 为全库。`feedback` 对应每期每节点的抖动时延和五组四个候选得分的两倍，均以紧凑 JSON 做 SHA-256。其余列为 U。`audit.py` 只用 Python 标准库独立复原全部选择和得分。`diagnose.mjs` 仅用于事后分解，不参与选邻。
- `summary.json` 的 `grid` 键依次为任务、干净或固定或轮换情景、延迟。`stats` 含准确率、无匹配次数、纠正、退步、查询、探针、U 和假设访问单价 0.01 的净值。`contrasts` 逐种子配对后再取均值。`gates` 是四项共同预注册的主检验。

| 组别 | 规则 |
|---|---|
| local / random / pooled | 本地、逐目标随机同伴、同步全库 |
| biased / bounded | 偏好前四的实得分、同一反馈的缺失下界 |
| mix / ipw / uniform | 混合不加权、混合加权、均匀四条加权 |
| arrival / ttl / prefix | 混合加权按到达取两份、按两个日历期限时、全部已到达历史 |
| adaptive | 用最近四份已到达探针评价当时锁定的五种选择 |

## 从原始数据复核候选

首次需网络和 Python `pyarrow`，缓存位于忽略目录 `.work`。下列过程复建排除清单，两份面板和集中检索结果。无需启动推理。

```sh
python -B scripts/studies/intent/prepare.py
python -B -c "import sys; sys.path.insert(0,'scripts/studies/drift'); import prepare; prepare.bank()"
python -B scripts/studies/partial/prepare.py
python -B scripts/studies/audit/prepare.py
node scripts/studies/audit/rank.mjs
```

数据归属为 [PolyAI BANKING77](https://huggingface.co/datasets/PolyAI/banking77/tree/1846984189f2bc0ac51c6fc3a600fa9e1714e0c6) 及 [D. Slate (1991), Letter Recognition, UCI Machine Learning Repository](https://doi.org/10.24432/C5ZP40)。两份派生候选表依原始数据的 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 许可署名。处理包括去重、重新抽取与排序、数字标签编码和计算检索结果。原始文本和特征不随仓库分发。
