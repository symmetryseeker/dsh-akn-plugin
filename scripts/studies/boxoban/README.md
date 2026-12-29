# 第 59 轮 · Boxoban 固定提醒与按需检索

[计分前设计](../../../docs/study-59-plan.md) · [冻结记录](./registration.json) · [置信序列与假设](../../../docs/paired-route.md)

[验证集校准](../../../docs/calibration-59.md)已冻结强检索规则 `stall-128`。这里的任务接收者为固定规划程序，知识提供者为一个合成几何检查程序。[正式结果](../../../docs/boxoban-study-59.md)包含 1,000 道题的四组记录、998 池的核算和两项事后上限诊断。

## 无网络复核

在已经安装项目依赖的仓库根目录使用 Node 24、pnpm 和 Python 3.11 或更新版本运行。

```sh
pnpm build
node scripts/studies/boxoban/register.mjs --check
node --test scripts/studies/boxoban/check.mjs scripts/studies/boxoban/search-check.mjs scripts/studies/boxoban/checkpoint-check.mjs
python -B scripts/studies/boxoban/audit-calibration.py
python -B scripts/studies/boxoban/audit-heldout.py
python -B scripts/studies/boxoban/figure.py
```

CI 使用冻结的布局分组摘要重建全部任务对和登记摘要，不下载关卡。修改试验文档、调整任务顺序、替换经验或改动一个任务胶囊都会改变承诺。登记文档按 UTF-8 和 LF 计算。后续更正须单独记录，保留首版设计。登记阶段的检索器摘要绑定了候选顺序、校准规则和校准集。[选择摘要](./calibration.json)进一步绑定胜者、实现版本与验证记录。

## 从官方数据复核布局

取自 Guez 等，2018，[Boxoban levels 固定提交](https://github.com/google-deepmind/boxoban-levels/tree/78011d8c86ad423bfb2e1005012393b4c3c24409)。以下两份文件分别为 [validation](https://raw.githubusercontent.com/google-deepmind/boxoban-levels/78011d8c86ad423bfb2e1005012393b4c3c24409/unfiltered/valid/000.txt) 与 [test](https://raw.githubusercontent.com/google-deepmind/boxoban-levels/78011d8c86ad423bfb2e1005012393b4c3c24409/unfiltered/test/000.txt)。脚本只在本地读取。仓库附验证集和测试集的逐题记录与求解路径，不附棋盘。复现校准只需下载 validation。两份文件同时存在时可检查跨分片墙体重合。

```powershell
New-Item -ItemType Directory -Force -Path .work | Out-Null
$root = 'https://raw.githubusercontent.com/google-deepmind/boxoban-levels/78011d8c86ad423bfb2e1005012393b4c3c24409/unfiltered'
Invoke-WebRequest -Uri "$root/valid/000.txt" -OutFile .work/boxoban-59-valid.txt
Invoke-WebRequest -Uri "$root/test/000.txt" -OutFile .work/boxoban-59-test.txt
node scripts/studies/boxoban/register.mjs --check-data
```

文件摘要、行列数量、字符集、箱子与目标数量、连续题号、八种对称变换的合并结果，以及验证集排除项均须一致。冻结文件中的 `duplicates` 是共享墙体的题号，不能把它们视为同一道完整题目。名册按原文件摘要和原题号确定任务身份。

## 功效与合成验证

[功效程序](./power.mjs)在固定 998 池及池数减半两个假设下，对每个可能的退步数求满足统计条件的最小纠正数，再对条件二项分布求和。假定额外成本恒为 0.001 时，998 池中若分别出现 0、10、30、50 个整池退步，至少需 27、55、100、140 个整池纠正才越过统计门槛。真实池效用允许有分数，最终判定必须用原始配对成绩和逐题成本，不能直接套用这些整数。

[测试](./check.mjs)在 32 池的全部 561 种纠正、退步、不变计数组合上，用直接乘积及多项式概率复核求和。另以正式样本范围之外的合成 ID 调用两种本地通道及静默补取，要求同一 H0 修订、同一核验用途、相同正文与字节数、禁止二次读取。测试未访问校准题或测试题的求解结果。

## 仅复现检索校准

完成构建并准备好 `.work/boxoban-59-valid.txt` 后运行以下命令。均不读取测试题文件。

```sh
python -B scripts/studies/boxoban/audit-calibration.py --data
node scripts/studies/boxoban/calibrate.mjs --reproduce
```

第一条独立检查开局条件和所有成功路径。第二条重新运行六种规则，要求逐行匹配 [CSV](./calibration.csv) 且版本、汇总与选择摘要相符，允许计时变化。临时运行记录保存在 `.work/`，已冻结文件不会被覆盖。CSV 中 `read_at` 留空表示未读，0 表示开局取用，正数为取用前已展开数。`moves` 的小写 urdl 表示上右下左移动，大写表示推动。校准与测试分开保存，正式测试按原方案使用已冻结胜者。

## 重放正式测试

完成构建并准备好两个官方分片后，在仓库根目录执行以下命令。

```sh
python -B scripts/studies/boxoban/audit-heldout.py --data
node scripts/studies/boxoban/heldout.mjs --reproduce
```

[独立核算](./audit-heldout.py)无需 Node 即可从 [4,000 行 CSV](./heldout.csv) 重建四组计数、费用、池顺序、主项区间和上限，检查 X 与 D 的等价性及检查点头摘要的顺序承诺。加上 `--data` 还会从测试棋盘核对开局条件和逐步动作。CI 不下载关卡，无法单独证明路径合法或回执来源。

[正式执行器](./heldout.mjs)核对登记与校准摘要，按冻结顺序运行 L、P、X、D。每个 P 和 X 都使用独立的本地通道，另由[记账程序](./checkpoint.mjs)将真实读取与独立成绩封存到隔离的内存库。全部任务完成后按原名册调用 `assessPairedRoute`。复现必须逐行匹配 CSV 和[结果清单](./heldout.json)，仅运行时环境和耗时字段除外。重跑不提供新样本。

CSV 中 `pool` 为从 0 开始的池序号，`level` 为官方题号，`risk` 指 W > M。`channel` 取 `none`、`lookup`、`offer` 或 `direct`。D 的 `read_at` 表示直接启用时点，未读取 AEN 字节。`cost_units` 需除以 512,000。`decision` 保存 P 和 X 的各自决策摘要，`checkpoint` 在 X 行保存整对的检查点摘要。公开文件只含任务指标、路径和摘要。完整核验对象和回执可在本地重建。
