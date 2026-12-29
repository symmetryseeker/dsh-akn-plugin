# 第 53 轮复算 · 迟到核验与短期隔离

[登记方案](../../../docs/study-53-plan.md) · [结果与边界](../../../docs/delay-study-53.md)

数据来自 R. Cole 和 M. Fanty（1991）的 [ISOLET](https://doi.org/10.24432/C51G69)，UCI Machine Learning Repository，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。测试类别按池重排，训练类别按方案抽样。发布内容包括派生预测、类别、选择及摘要，不含完整声学特征库。

## 在仓库根目录复算

下列检查只需 Python 和 Node 标准库，保留 Python 断言。开发环境为 Python 3.12、Node 24。

```sh
python -B scripts/studies/delay/grade.py --blind
node scripts/studies/delay/verify.mjs --blind
python -B scripts/studies/delay/grade.py
node scripts/studies/delay/verify.mjs
python -B scripts/studies/delay/figure.py
```

--blind 只用传输回执、发送记录及接收者首猜，重建过去纠错门槛与当前分歧选择，不读取测试真值。评分时 Python 逐一枚举九种迟到状态。JavaScript 先求每种策略对各预测列的边际权重，独立复核池、算法、情景、计数和符号检验。20,000 次配对重抽区间由 Python 复算。图形程序用有理数核对主项均值、收支点及不依赖过去状态的策略在两种环境下是否一致。

## 从公开文件重建

split.py 使用 NumPy 和 7z 或支持 .Z 的 gzip。仅 --fetch 会下载缺失的[上游压缩文件](https://archive.ics.uci.edu/static/public/54/isolet.zip)。也可手动将两个 .data.Z 文件放入 .work/study53 并省略 --fetch。原开发环境使用 NumPy 2.4.6 和 7z。

```sh
python -B scripts/studies/delay/split.py --fetch
node scripts/studies/delay/blind.mjs
```

blind.mjs 从相同的分组向量和训练类别出发，直接计算所有初始猜测、检索、核验和预测。它不打开 target.bin 或 labels.gz，不经 AEN 取记录。独立实现从分组后开始，不能独立验证说话人边界，也不是外部团队复现。

要在真实本地 MCP 回读，先按仓库说明构建 dist，然后执行以下操作。

```sh
python -B scripts/studies/delay/propose.py
node scripts/studies/delay/exchange.mjs
python -B scripts/studies/delay/forecast.py
```

每个发送端在独立临时库中草拟、批准和检索，运行时检查正文、修订和读回类别。已完成的回执会被复用，重发可用全新工作副本。数据包同时封存首猜和核验值，延迟由接收端评测程序模拟。--record、--freeze 和 --release 只用于首次创建文件，复算时省略。

## 文件与单位

所有压缩数组解压后都是无符号单字节，类别 1 到 26。顺序和哈希见 inputs.json 及 lock.json。

* messages.gz 按池、发送端、追加记录、首猜与核验值排列，形状 30 × 3 × 24 × 2。每端前 6 条为过去窗口。
* audit.gz 按池、接收算法、发送端、当前 18 条排列，内容是接收者的独立判断。routes.json 记录每种过去迟到身份下的纠正数和是否隔离，以及每种当前身份下 U 的选择。
* pred.gz 按池、接收算法、题、15 个候选排列。最前面为 P、T、C，之后每个当前迟到身份分别对应 4 列，即不剔除、剔除第 0、1、2 端的当前记录。labels.gz 按池、题排列，四算法共用。
* results.json 的 pools 按池保存整数和。除以 72 × 4 × 当池题数得每千次效用。72 份包含持续状态每格 18 份和换端状态每格 3 份，均可再三等分。设 H = 30 × 4 × 2652，其中 2652 为 51 和 52 的最小公倍数。overall 除以 72H，stay 除以 54H，switch 除以 18H，各算法除以 18H，initial 除以 H。效用得到每千次值，其余计数得到概率。
