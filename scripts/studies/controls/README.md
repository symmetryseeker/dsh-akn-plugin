# 第二十二至二十四轮 · 同访问量与集中检索对照

[计分前的计划](../../../docs/study-22-24-plan.md) · [报告](../../../docs/controls-study-22-24.md) · [全部汇总](./summary.json) · [逐种子台账](./traces.csv)

在仓库根目录用 Node.js 24 和 Python 3.10 以上运行。前三条使用已提交的候选表和标准库即可，无需推理或网络。

```sh
node scripts/studies/controls/replay.mjs
python -B scripts/studies/controls/audit.py
python -B scripts/studies/controls/figure.py
```

从源文件重建候选及验证摘要时另需 NumPy。原始文件缺失时，脚本从 UCI 获取并核对固定 SHA-256。两种复算均需要启用 Python 断言。

```sh
python -B scripts/studies/controls/prepare.py
```

`sat.csv` 和 `pen.csv` 每条记录给出发生期、用途、接收者、原始文件行号、目标类别和每个分片的前三个命中。每个命中由训练行号、平方距离及原始类别组成。训练和测试文件分别从零计数。探针来自训练集，永不入库。前三名之外的记录在任何保留该分片的合并范围中都无法进入前三名。原始特征仅留在本地缓存。候选表及汇总生成参数 `--write` 只供首次写入，拒绝覆盖已有文件。

`traces.csv` 各行包含数据集、情景、种子、动作摘要与九个 V。动作按发生期、节点排列，先列选择的节点，再列保留自身和所有正分来源的有序编号，用紧凑 JSON 计算 SHA-256。`audit.py` 独立重建错标、核对样本、反馈到达顺序、选择、得分、配对差与三个门槛。`summary.json` 的 `grid` 按任务与注错情景列出结果。`rotate60` 为主情景，其余均为敏感性分析。`zeroPrice` 为 U 差，`freeCopy` 额外免去集中策略的探针费，保留网络方案的花费。比较和门槛按未汇总的配对记录计算。浮点差绝对值不超过 10⁻⁹ 按平局处理。

| 代号 | 可见范围和决策 |
|---|---|
| local / local3 | 本地最近邻 / 本地三近邻 |
| bounded | 反馈下界严格为正时加入最高分同伴，合并取最近邻 |
| matched | 保留 bounded 的接入位置，未接入位置沿用自身，接入位置取三种随机同伴结果的等概率期望 |
| volume | 保留总访问量，等概率选择目标和同伴的条件期望 |
| full / full3 | 同步全部分片的最近邻 / 三近邻 |
| screened3 | 同步自身与全部下界为正的来源，取三近邻 |
| copy | 同步与 bounded 完全相同的范围，取最近邻 |

数据来自 UCI Machine Learning Repository，分别为 [A. Srinivasan (1993), Statlog (Landsat Satellite)](https://doi.org/10.24432/C55887) 和 [E. Alpaydin & F. Alimoglu (1996), Pen-Based Recognition of Handwritten Digits](https://doi.org/10.24432/C5MG6K)。派生表依 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 署名，处理包括类别重编码、抽样与排序、分片及计算近邻距离和行号。
