# 第 58 轮复算

[预登记](../../../docs/study-58-plan.md) · [切换条件](../../../docs/matched-bound-58.md) · [结果与边界](../../../docs/matched-study-58.md) · [效用与准确率](./metrics.csv) · [八个预定比较](./contrasts.csv)

在仓库根目录运行。保留 Python 断言。原环境为 Python 3.12、Node 24。以下命令只核对承诺、重新生成汇总和图表，不产生新的试验。

## 从存档核验

只用标准库。先核验未读结果时的决策，再从公开标签复算成绩。Python 复核重抽区间，JavaScript 另算每个配对的得分、精确概率和多重校正。

```sh
python -B scripts/studies/matched/test_matched.py
python -B scripts/studies/matched/route58.py
node scripts/studies/matched/verify.mjs --blind
python -B scripts/studies/matched/grade58.py
node scripts/studies/matched/verify.mjs
python -B scripts/studies/matched/report58.py
git diff --exit-code -- scripts/studies/matched assets/matched-58*.svg
```

## 从原始输入核验

如有原始包，放在 `.work/study58/uji.zip` 并省略 `--fetch`。该参数只在原始包缺失时下载 UCI 源文件。首条命令重建数组，第二条用另一套解析和栅格算法从源文件重建四项承诺，包含已公开真值。第三条只用两轮特征和首轮类别，直接计算所有首答和两臂复核预测，不经过 AEN。

```sh
python -B scripts/studies/matched/prepare58.py --fetch
python -B scripts/studies/matched/audit_source.py
node scripts/studies/matched/direct.mjs
```

复现本地 AEN 路径另需 NumPy（原版本 2.4.6）、项目依赖和 `pnpm build` 的输出。在完成预处理后运行。前两步的先后次序不影响读取，首答只使用本地种子。原运行先在独立进程中启动历史入库，在读取追加记录前封存决策。全新副本会走完 60 个隔离的本地数据库，重跑复用已有回执。核对内容、回读摘要、传输量与消息标识，原回执摘要仅作存档。

```sh
python -B scripts/studies/matched/forecast58.py --local
node scripts/studies/matched/exchange.mjs
python -B scripts/studies/matched/forecast58.py
```

## 文件说明

* `inputs.json` 保存源文件、首轮栅格、次轮输入、首轮类别和评估答案摘要。`exchange.json` 为回读核对材料。`lock.json` 固定开封前的五个存档。压缩文件均为 gzip JSON。
* `decisions.gz` 和 `pred.gz` 的外层按 30 对排序，每对内按两个方向、每方向四种接收算法排序。首答类别 P、首答最近距离 d、本地 T 和同伴 S 预测各长 124，前后各 62 条。choice 标记 G、V、M 各自选择同伴的批号，M 的第二半条目交换后再分配。
* `labels.gz` 只保存匿名配对的批序位和类别，原始笔迹、人员编号和回执不提交。`results.json` 中整数计数和总效用均放大两倍以精确计入 R 的等概率分配。每对分母为 1,984，逐算法每对分母 496。来源子组已换算至同一分母。picks 依次是 G、V 把同伴批送往同伴的次数以及 H 全选同伴的次数，分母均为每对 8 次。
* `price.json` 记录在保持预测和路由不变、允许最优固定策略随价格重选时，额外同伴单价使均值优势降至零的位置。该量没有单独做假设检验。

## 数据署名

Prat, F., Castro, M., Llorens, D., Marzal, A., & Vilar, J. (2008). [UJI Pen Characters (Version 2)](https://doi.org/10.24432/C5FG8S). UCI Machine Learning Repository. [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。抽取 62 类，按采集点内两人配对、重新划分两轮、栅格化、重排并重编类别编号。
