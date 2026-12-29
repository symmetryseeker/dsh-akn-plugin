# 在计分前检查配对试验能测到什么

[推导、适用条件及风险](../../../docs/paired-feasibility.md) · [历史复核和规划输入](./review.json) · [概率上限](./planning.csv)

## 本地复算

使用 Node 24、已有项目依赖、pnpm 及 Python 3.11 或更新版本。在仓库根目录运行。

```sh
pnpm build
node --test test/paired-feasibility.test.mjs
node scripts/studies/feasibility/review.mjs --check
python -B scripts/studies/feasibility/check.py
```

[回放程序](./review.mjs)验证第 59 轮原始 CSV 的固定摘要，仅提取强检索组及其开局条件，重建原顺序的 1,000 题、998 池。使用 [原有计划](../boxoban/register.mjs)和[客户端](../../../packages/client/src/paired-feasibility.ts)计算两项上限。未读取外部关卡或运行新策略。另按固定的四种样本量和四种成本界生成假设性设计表。记录数值保留 12 位有效数字。

[独立校验](./check.py)使用整数乘积分别检查每个机会数量临界点及其前一位置，枚举小样本二项分布与单侧覆盖率，再核对全部概率。若本机已有 SciPy，可另外运行 `python -B scripts/studies/feasibility/check.py --scipy`，复核 80 个单元格及假设开发样本的单侧上限。CI 不安装 SciPy。

## 新设计的用法

客户端的固定名册接口沿用 `PairedRoutePlan`。须传入可信留存的登记摘要，按池顺序和池内任务顺序展开同一份开发名册。下面的 `rows` 每项均只能有 `taskDigest`、`pullPassed`、`pullCost`、`exposure` 四个字段。缺失成绩和成本用 `null`，不删任务。无法证明不受影响时使用 `{kind: "unknown"}`。无权限访问的记录不得为计算上限而另行读取。

```js
import { boundPairedFeasibility, pairedOpportunityFrontier } from './dist/client.js'

const screen = boundPairedFeasibility(pilotPlan, registeredPilotDigest, rows)
const design = pairedOpportunityFrontier({
  pools: 998, correction: 1, regression: 1.5,
  armCostCap: 0.015, minimumNet: 0.010, familySize: 1, familyAlpha: 0.05,
  savingCeiling: 0.015,
})
```

`screen.restricted` 和 `screen.unrestricted` 分别代表给定行为约束和取消这些约束的上限。`meanCeiling` 以每池为单位。`logEvidenceCeiling` 与 `logThreshold` 是自然对数。`screen.counts.possiblePools` 将所有未知且未能证明不变的潜在纠正计入。`inputDigest` 绑定完整输入和登记摘要。它不能验证登记发生的时间、记录真实性或行为保证是否成立。

`design.minimumPools` 是固定终点通过所需的最低机会池数。给定该数，可从本目录导入 [Python 精确二项计算](./power_bound.py)。下例仅展示假设情景，设每池至少多付 0.001，故临界点为 27。若只知道单组成本上限，如上方 JavaScript 示例，则临界点为 8。

```python
from fractions import Fraction as Q
from power_bound import tail, power_upper

# 假设新池独立，机会概率固定为 2%。
print(float(tail(998, 27, Q(2, 100))))

# 假设有独立的定长开发样本，开发阶段同时考察六个事先固定的候选。
q_upper, probability_upper = power_upper(
    998, 27, pilot_pools=1000, possible=10, alpha=Q(1, 20), choices=6)
print(float(q_upper), float(probability_upper))
```

## 表格字段

`saving_per_1000` 为每池节省上限乘 1,000。负数表示一定会多付成本。`minimum_pools` 为最低必要机会池数。`q005`、`q010`、`q020`、`q050` 分别假设 q 为 0.5%、1%、2%、5%。`pilot_upper` 与 `pilot_power_upper` 使用上面的假设开发样本。所有带 `_ppb` 的列均向上取整到十亿分之一，转为概率须除以 1,000,000,000。极小的非零概率会显示为 1，不表示一次实际通过。
