# 第 57 轮复算

[预登记](../../../docs/study-57-plan.md) · [无标签界](../../../docs/queue-bound-57.md) · [结果与解释](../../../docs/queue-study-57.md) · [各臂统计](./summary.csv)

在仓库根目录执行，保留 Python 断言。原环境为 Python 3.12、Node 24。以下默认命令均核对既有存档，不创建新计分批次。

## 纯离线审计

只依赖标准库和同仓库的历史代码。先核验选择、单近邻等价和共同真值下的效用界，再从已公开的标签分别复算结果。Python 还复核整池重抽区间，JavaScript 另算逐池得分、符号概率与多重校正。最后重建 CSV 和两张图。

```sh
python -B scripts/studies/queue/test_queue.py
python -B scripts/studies/queue/audit57.py
node scripts/studies/queue/verify.mjs --blind
python -B scripts/studies/queue/grade57.py
node scripts/studies/queue/verify.mjs
python -B scripts/studies/queue/report57.py
git diff --exit-code -- scripts/studies/queue assets/queue-57*.svg
```

## 从公开数据独立重算模型

预处理和 Python 模型另需 NumPy，原版本 2.4.6。若已有两个源文件，放至 `.work/study57/wisdm.zip` 和 `.work/study57/magic.zip`，去掉 `--fetch`。有该参数且文件不存在时才从 UCI 获取，共约 311 MB。预处理核对原始文件、特征、训练类别和目标摘要。原始序列、时间戳、人员标识和本地数据库不入库。

```sh
python -B scripts/studies/queue/prepare57.py --fetch
node scripts/studies/queue/direct.mjs
node scripts/studies/queue/verify.mjs --blind
python -B scripts/studies/queue/forecast57.py
```

`direct.mjs` 直接读取预处理数组，计算三种发送者、四种接收者、当批候选、参与投票的位置和单条替换的影响。它只重算实际投票的替换，使用已存档核验位置重建全部预测。`verify.mjs` 和 `audit57.py` 另行重建核验位置。`forecast57.py` 读取 AEN 回读内容，独立核对发送结果，再用完整逐条替换计算。两条分类路径均不读取评估标签，复现共享预处理和分配规则。

如需重走本地 AEN 传输，在已安装依赖且执行过 `pnpm build` 的新工作副本中，完成源文件预处理后运行以下命令。每个包使用隔离的本地数据库。重复执行复用工作目录中的回执，核对传输数量、载荷字节、消息标识和回读内容。原始回执摘要仅作运行记录。

```sh
node scripts/studies/queue/exchange.mjs
python -B scripts/studies/queue/forecast57.py
```

## 存档

* `inputs.json` 给出源文件及处理后输入承诺，`lock.json` 固定开封前的档案。`messages.gz` 是按库、池、发送者和追加位置存储的首猜与复核类别 JSON。`plans.gz` 按库、池和算法存储本地预测、检索与投票次数、三种反馈情景的单条影响和实际核验位置。当前核验索引 0–35 按来源连续排列。
* `pred.gz` 是无符号字节，维度 2 × 48 × 4 × 64 × 18。顺序为 WISDM、MAGIC，再按池、算法、查询、策略列展开。列 0–2 为 P、T、F，K、D、B、V、I 依次从 3、6、9、12、15 开始，各三列按迟到来源排列。`labels.gz` 是 2 × 48 × 64 个无符号类别字节。
* `limits.json` 中每池的 counts 为冲突条数、检索次数、实际投票次数和替换改答数，按算法和情景合计。changes 给出各算法 I 与 B 的改答数。fixed 统计查出错标数，除以 12 得每轮六次核验的平均值。上下界除以 768。`results.json` 中每池、逐算法、逐库的总量分别除以 768、9,216、36,864，效用已乘千。

## 数据署名

两项均来自 UCI Machine Learning Repository，按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 使用。

* Weiss, G. (2019). [WISDM Smartphone and Smartwatch Activity and Biometrics Dataset](https://doi.org/10.24432/C5HK59). 本研究仅用手表加速度，切分活动窗口，计算统计特征，按人分池。
* Bock, R. (2004). [MAGIC Gamma Telescope](https://doi.org/10.24432/C52C8B). 本研究对模拟事件去重、重排并分池。

两库均按训练侧标准化、量化特征并重编类别编号。仓库仅提供抽样后的类别、预测与派生统计，不附原始数据。
