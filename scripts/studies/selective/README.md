# 第 54 轮复算 · 逐条降权、整端隔离与直接检索

[登记设计](../../../docs/study-54-plan.md) · [实验报告](../../../docs/selective-study-54.md) · [公开输入清单及哈希](./inputs.json)

## 仅用仓库内文件

从仓库根目录运行，保持 Python 断言开启。评分和验证只用标准库，开发环境为 Python 3.12 和 Node 24。

```sh
python -B scripts/studies/selective/bounds.py
node scripts/studies/selective/verify.mjs --blind
python -B scripts/studies/selective/grade.py
node scripts/studies/selective/verify.mjs
python -B scripts/studies/selective/figure.py
```

前两步不打开测试标签。Python 将所有可能的类别贡献合并，JavaScript 对每题逐个枚举可选类别并检查相同答案的约束。开封后 Python 先按预测列聚合，JavaScript 另行逐状态、逐偏移评分。两者核对每库所有整数和、分算法与分情景效用、符号检验和校正。配对重抽区间由 Python 复算。

## 从上游重建

采用 [UCR 时间序列分类档案](https://www.cs.ucr.edu/~eamonn/time_series_data_2018/) 的原始划分，从 [Time Series Classification](https://www.timeseriesclassification.com/dataset.php) 逐库取得公开 .ts 文件。原始序列不随仓库提交。保留标签的整数编码、抽样索引、预测、选择和校验摘要。每库的 URL、TRAIN 和 TEST 哈希以及类别词表见 inputs.json。

```sh
python -B scripts/studies/selective/panel.py --fetch
node scripts/studies/selective/direct.mjs
```

panel.py 需要 NumPy（原环境为 2.4.6），仅显式 --fetch 才下载缺失材料。也可将列出的 24 库各自的 NAME_TRAIN.ts 与 NAME_TEST.ts 放在 .work/study54 再省略 --fetch。程序验证全部清单，含因容量不足排除的 PowerCons。direct.mjs 从分组后的向量和 TRAIN 类别开始，重新计算每个发送端、全部冲突标记、每条检索与候选预测。它不使用 Python 分类程序、AEN 存储或 TEST 类别。特征准备共用同一个程序。上述两种实现来自同一个项目，尚未取得独立团队的复现。

## 经由本地 AEN

先按仓库说明构建 dist，再运行 panel.py 和以下命令。已有回执会被复用，如需重新交付所有包请使用全新检出。每个包写入独立的临时数据库，不读默认经验库。重新运行时核对正文、发送摘要和有序读回内容，临时库回执摘要可能变化。--record、--freeze 和 --release 仅创建登记文件，复算时不使用。

```sh
python -B scripts/studies/selective/propose.py
node scripts/studies/selective/exchange.mjs
python -B scripts/studies/selective/forecast.py
```

## 布局和单位

* messages.gz 解压后为 JSON，每条包括发送端、训练位置、首猜与核验值。routes.json 保存历史迟到时的纠正数以及各算法对当前记录的预测。卡片含两版标签，延迟在评测层模拟，当前视图只暴露方案允许的字段。
* pred.gz 解压后为无符号字节。按 inputs.json 的合格库顺序，依次为算法、题、125 个候选。第 0 列是 P，第 1 列是 T。当前迟到者为 c、上一批为 h 时，K 用 2+c，W 用 5+c，Q 用 8+3c+h，G 用 17+12(3c+h)。M 精确平均从 G 的列开始连续 12 列各自的效用。所有索引从零开始。
* labels.gz 依次为每库去重后的 TEST 类别，所有算法及干预共用。未开封的 limits.json 含每库的最小差、最大差、两种策略答案不同的加权数量，均除以 scale 后使用。
* results.json 中 n 为某库题数。metrics 各字段除以 1152n，initial 除以 4n。单算法除以 288n。stay 与 switch 分别除以 864n、288n。value 单位为每千次效用，其他字段为比例。因每库题数不同，先在库内按上述方式归一化，最后对 23 库取简单平均。
