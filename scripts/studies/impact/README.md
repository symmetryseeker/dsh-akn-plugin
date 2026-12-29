# 第 56 轮复算

[计分前设计](../../../docs/study-56-plan.md) · [结果与局限](../../../docs/impact-study-56.md) · [各臂统计](./summary.csv)

以下命令在仓库根目录执行，用普通模式运行 Python，保留断言。原环境为 Python 3.12、Node 24。无需模型密钥。

## 从封存的预测离线核对

仅用标准库。先核验记录选择、投票差异和共同真值下的可达界，再用已公开的标签核对结果。Python 验证整表和重抽区间，JavaScript 独立重建两阶段选择、逐池效用、精确概率和 Holm 判定。最后重建表和图。

```sh
python -B scripts/studies/impact/test_votes.py
python -B scripts/studies/impact/audit56.py
node scripts/studies/impact/verify.mjs --blind
python -B scripts/studies/impact/grade56.py
node scripts/studies/impact/verify.mjs
python -B scripts/studies/impact/summary56.py
git diff --exit-code -- scripts/studies/impact assets/impact-56*.svg
```

## 从公开原始数据重算模型

预处理和 Python 模型另需 NumPy，原版本为 2.4.6。若本地已有原始压缩包，放到 `.work/study56/avila.zip` 和 `.work/study56/gas.zip` 并省掉 `--fetch`。该参数仅在文件缺失时从 UCI 下载。预处理会写出独立的目标标签文件并核对摘要，分类器不读这个文件。

```sh
python -B scripts/studies/impact/data56.py --fetch
node scripts/studies/impact/direct.mjs
node scripts/studies/impact/verify.mjs --blind
```

`direct.mjs` 从预处理数组重新计算发送者、检索、近邻投票、单条替换的影响和每项预测，不经过 AEN。它读取封存的核验分配，分配由 `verify.mjs` 另行重建。两库共核对 516,096 个预测值、73,728 个投票差异计数和对应 3,327,104 个单条替换情景的影响分数。多列复算没有增加样本量。

若还要复现 AEN 传输，在已安装仓库依赖并运行 `pnpm build` 后执行下列命令，再运行第一组离线核对。使用新的工作副本可重走所有本地交换，原目录重复执行会复用已完成的回执。每个包的本地服务使用隔离目录。比对包数、载荷大小、记录数、消息标识和回读内容。回执摘要保留原运行值，复跑时不要求一致。

```sh
python -B scripts/studies/impact/send56.py
node scripts/studies/impact/exchange.mjs
python -B scripts/studies/impact/rank.py
python -B scripts/studies/impact/emit.py
```

## 存档格式

* `inputs.json` 保存源文件、抽样、数组和目标承诺。`lock.json` 覆盖发布结果之前的存档。`exchange.json` 保存回读核对信息。消息标识中沿用原脚本的空标签字段，训练标签摘要单独按 `inputs.json` 中的 `hashes.y` 校验。
* `messages.gz` 是 JSON，每库按池、来源、追加位置记录首猜与核验类别。`plans.gz` 按池、接收算法记录本地猜测、检索次数、三种迟到情景中的影响和选择。`diagnostic.gz` 单独保存 X 的影响和选择。核验索引按来源展开 36 条当前记录，从 0 起算。
* 其他三个 gzip 文件是无符号字节，先 Avila 后 Gas。`pred.gz` 维度为 2 × 48 × 4 × 64 × 21，依次为任务、池、算法、查询、策略列。初始 P、私人 T、全部核验 F 占 0、1、2 列。K、D、B、R、I、X 从 3、6、9、12、15、18 起各占三列，按迟到来源排序。`votes.gz` 末维改为三种迟到身份，记录 I 和 D 投票标签差异数。`labels.gz` 维度为 2 × 48 × 64，每条查询只对应一个真值。
* `limits.json` 中每池的上下界除以 768，核验错标数和逐条替换记录数除以 12 得每个接收算法与迟到情景的平均值。`results.json` 中每库初始正确数除以 12,288，每库其余策略总数与效用贡献除以 36,864。逐池分母为 768，逐算法为 9,216。

## 数据来源与改动

UCI Machine Learning Repository 的两个数据集均采用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。署名按 UCI 引用信息列出。

* Stefano, C., Fontanella, F., Maniaci, M., & Freca, A. (2018). [Avila](https://doi.org/10.24432/C5K02X).
* Vergara, A. (2012). [Gas Sensor Array Drift Dataset](https://doi.org/10.24432/C5RP6W).

本研究分层保留开发与评估边界，重排行、标准化、量化、去重、抽样并把类别改为整数编号。仓库随附抽取后的标签、模型判断和派生统计，原始压缩包留在本地。
