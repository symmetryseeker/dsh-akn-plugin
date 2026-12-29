# 第 52 轮复算 · 让查询与样例来源匹配

[预登记方案](../../../docs/study-52-plan.md) · [实验结论和限制](../../../docs/forests-study-52.md)

## 数据与署名

Jock Blackard (1998), [Covertype](https://doi.org/10.24432/C50K5N), UCI Machine Learning Repository. Copyright © Jock A. Blackard and Colorado State University. [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). [原始档案](https://archive.ics.uci.edu/static/public/31/covertype.zip)内的 covtype.info 给出原训练、验证、测试边界。这里重排并抽取了测试标签，未改变其数值。原始地理特征、整库、卡片和个人配置不随仓库提交。

## 本地复算

在根目录运行，Python 保持断言开启。评分仅使用标准库，本地开发版本为 Python 3.12 与 Node 24。

```sh
python -B scripts/studies/forests/test_balance.py
python -B scripts/studies/forests/grade.py
node scripts/studies/forests/verify.mjs
python -B scripts/studies/forests/figure.py
```

Python 重算全部结果，包括重抽区间。JavaScript 分别对四个循环路由累计收益，复核每个包的使用次数、每个接收者的事后最优固定选择、每个池的效用、分组结果和检验。test_balance.py 在 16 个基矩阵上核验两种平均方式等价、行列可加项抵消，也给出超过均匀对照但落后于固定来源的反例。

## 独立实现与直接拷贝对照

```sh
python -B scripts/studies/forests/split.py --fetch
node scripts/studies/forests/upstream.mjs
```

只有显式 --fetch 才会下载缺失的原文件。离线时可自行把 covtype.data.gz 放入 .work/study52 并省略 --fetch。split.py 检查整库哈希、去重、分组与标签承诺。upstream.mjs 独立从公有文件抽取记录，使用普通数组、整数和显式打破平局的方法，不使用传输层或 Python 模型输出作输入。它按训练数据直接预测，再与冻结结果逐个比较。两个程序在同一项目内编写，不能算跨机构复现。

## 完整本地 AEN 回读

先按仓库说明构建 dist，运行 split.py 后执行以下命令。预测需 NumPy，原环境 2.4.6。若已有有效回执会被复用，完整重发可用新工作副本。每张卡片均经独立临时库草拟、批准、检索及内容比对。重复运行检查有序发送和回读摘要，不要求临时库的回执摘要保持一致。

```sh
node scripts/studies/forests/exchange.mjs
python -B scripts/studies/forests/forecast.py
```

首次登记才会使用 --record、--freeze、--release。复现时省略这些开关。所有压缩数组解压后为无符号字节，固定以下顺序。

* pred.gz 按池、算法、查询区、区内序号、候选排列，形状为 32 × 4 × 4 × 128 × 7。候选依次为 P、第 0 至 3 区的固定包、S、K。类别为 1 到 7。
* nearest.gz 按池、查询区、区内序号、最近的 6 条记录排列。追加位置编码为 6 × 地区号 + 包内位置。只依赖公开特征，同一题可供四个算法共用。D 直接由公开的查询区确定。
* labels.gz 形状为 32 × 4 × 128，按池、查询区、区内序号排列。真值哈希在 inputs.json，冻结承诺在 lock.json。
* results.json 中每个池为 2,048 个判决的效用和，每个算法为 16,384 个，本区与外区分别为 16,384 和 49,152 个。除以相应判决数得每千次效用。B 的小数为四种循环分配的期望，不是计数舍入。
