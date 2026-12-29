# 第 55 轮复算 · 把六次核验分给三个来源

[登记设计](../../../docs/study-55-plan.md) · [完整报告](../../../docs/recheck-study-55.md) · [数据承诺](./inputs.json)

## 离线评分

从仓库根目录运行。保持 Python 断言开启。以下检查只用标准库，开发环境为 Python 3.12 和 Node 24。

```sh
python -B scripts/studies/recheck/test_limits.py
python -B scripts/studies/recheck/bounds.py
node scripts/studies/recheck/verify.mjs --blind
python -B scripts/studies/recheck/grade.py
node scripts/studies/recheck/verify.mjs
python -B scripts/studies/recheck/summary.py
python -B scripts/studies/recheck/figure.py
```

单元测试穷举单个迟到端的 12 个位置全部错标模式。前两种上限程序不打开评估标签。Python 按类别合并效用差的系数，JavaScript 逐个枚举可选真值，并对所有可见交付值重建核验请求。评分时 Python 枚举九种交付状态，JavaScript 直接算当前来源的边际权重。两套程序核对各池、接收算法、持续与换端、符号检验、交并检验与两组 Holm 校正。配对重抽区间由 Python 重算。

## 从上游特征开始

```sh
python -B scripts/studies/recheck/panel.py --fetch
node scripts/studies/recheck/direct.mjs
```

panel.py 使用 NumPy（原环境 2.4.6），解压 Shuttle 的 .Z 需 7z 或支持该格式的 gzip。只有显式 --fetch 才下载缺失的上游 ZIP。也可将下列压缩文件按顺序保存为 .work/study55 下的 bean.zip、drive.zip 和 shuttle.zip 并去掉 --fetch。哈希和特征矩阵摘要见 inputs.json。direct.mjs 从同一分组矩阵和训练类别开始，绕过传输层重算发送者预测、接收端初判和全部候选。它使用已由 verify.mjs 复核的请求清单，不能代替对原始划分或独立组织的复现。

* [Dry Bean 原始包](https://archive.ics.uci.edu/static/public/602/dry+bean+dataset.zip)，[数据说明](https://doi.org/10.24432/C50S4B)。原研究为 Köklü 和 Özkan（2020），[Multiclass Classification of Dry Beans Using Computer Vision and Machine Learning Techniques](https://doi.org/10.1016/j.compag.2020.105507)。
* [Sensorless Drive Diagnosis 原始包](https://archive.ics.uci.edu/static/public/325/dataset+for+sensorless+drive+diagnosis.zip)，[M. Bator，2013](https://doi.org/10.24432/C5VP5F)。
* [Statlog Shuttle 原始包](https://archive.ics.uci.edu/static/public/148/statlog+shuttle.zip)，[数据说明](https://doi.org/10.24432/C5WS31)。

三库均来自 UCI Machine Learning Repository，以 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 发布。这里重排和抽取记录，将标签编码为整数，并发布派生预测。不提交完整特征库。

## 本地 AEN 复算

先按仓库说明构建 dist。运行数据准备后，在根目录执行以下命令。

```sh
python -B scripts/studies/recheck/send.py
node scripts/studies/recheck/exchange.mjs
python -B scripts/studies/recheck/forecast.py
```

每个包承载同库同发送端四个相邻池的 18 对首猜与核验类，解码后各池独立决策。逐包在单独临时数据库中草拟、批准、检索并核对。有效回执会被复用，若要完整重发请使用新工作副本。临时库的回执摘要可能不同，核验发送摘要、有序内容、卡片数、字节和记录数。首次创建文件用的 --record、--freeze 和 --release 均非复算参数。

## 文件布局和单位

* 统一库序为 bean、drive、shuttle。messages.gz 和 requests.gz 解压为 JSON。前者按池、发送端、追加位置给出首猜及核验值。后者按池、接收算法提供当前 36 条的本地预测与三种交付状态的核验位置。编号是 12 × 端号 + 端内位置。D 前三项是第一轮，其余三项是第二轮。核验次数按唯一位置计，重复使用第一轮结果不重复计价。
* pred.gz 是无符号字节，按库、池、接收算法、题和候选排列。24 列中第 0、1、2 列为 P、T、F。当前迟到者为 c、上一窗为 h 时，K、B、R、D、H 分别用 3+c、6+c、9+c、12+c、15+3c+h。labels.gz 是按库、池、题排列的评估标签，SHA-256 在首次登记时锁定。
* limits.json 每池的 low、high、flips 除以 6,144，fixed 除以 96，triggers 除以 12。results.json 每库 counts 除以 393,216，单池除以 6,144，单算法除以 98,304，stay、switch 分别除以 294,912 和 98,304，initial 除以 16,384。效用为每千次值，其余计数归一化为概率。
