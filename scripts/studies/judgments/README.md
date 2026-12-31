# 复算第 62 轮

[计分前公开的版本](https://github.com/symmetryseeker/dsh-akn-plugin/blob/cf60d9fc14f6e919b3f52b6dadad649ac48cd39f/docs/study-62-plan.md) · [结果与限制](../../../docs/judgments-study-62.md) · [离线分配器](../../../packages/client/src/judgment-review.ts)

在仓库根目录运行，使用 Node 24、仓库锁定的 pnpm 依赖和 Python 3.12 标准库。日常复算使用匿名合票记录，无须访问外网或模型。

```sh
pnpm build
node --test test/judgment-review.test.mjs
node scripts/studies/judgments/run.mjs --check
python -B scripts/studies/judgments/audit.py
python -B scripts/studies/judgments/figure.py
git diff --exit-code -- assets/judgments-62.svg assets/judgments-62-dark.svg
```

从[作者的官方缓存](https://github.com/TIGER-AI-Lab/MMLU-Pro/tree/f418b116db00b065c2aea046518d8fcf74d39872/eval_results)重新提取时运行以下命令。第一条会按需下载五份固定版本的公开压缩包到本地忽略目录，检查文件摘要与题目版本。个别超长单行会使原始贪婪匹配耗时数分钟。第二条使用不同写法核对三层提取结果、每个模型的选项是否正确及两两同答关系。两条命令均不覆盖既有输出。

```sh
python -B scripts/studies/judgments/prepare.py .work/study62
python -B scripts/studies/judgments/verify_inputs.py .work/study62
```

## 如何阅读文件

- `inputs.json` 固定模型顺序、压缩包校验值、来源名册和研究代码。每个来源独立使用 `schedules.json` 中的一枚公开随机种子，只生成一次调度。各组使用相同顺序。
- `partitions.json` 的每个位置记录选项数、五个同答组编号、首层解析位掩码、解析失败后填补的位掩码和正确组编号。按模型首次出现编组，最低位对应模型 0。正确组为 −1 表示无人答对。没有原始选项字母、题目或模型回答正文。
- `run.mjs` 在决策后才将当前标签送往评分和延迟队列。校准数据一次性提供。票型审查器看不到当前标签、来源名称、题目编号或答案文本。
- `pools.csv` 每行一个来源、接收者与策略。净值列是总值，各来源先除以本组题数，再等权汇总。每行把所有决定的分组编号按时间顺序拼接，保存 SHA-256。模型顺序见输入承诺。
- `audit.py` 用 Python 元组集合重建同答统计，独立计算到期下标、八种策略选择、逐行摘要和十二项校正比较。与 TypeScript 共用输入，不构成新样本。CI 从合票记录复算，不重复下载原始输出。
- `summary.json` 汇总平均效用、答题准确率、纠错与退步、三类语料、接收者分项和全部检验。校正上界只用于固定归档下的随机调度解释。
- `fallback-counts.json` 在主检验完成后对原始改对与改错次数按解析状态做分账，合计必须与主结果一致。
