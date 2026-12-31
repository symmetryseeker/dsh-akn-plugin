# 复算第 63 轮

[计数前公开方案和证明](https://github.com/symmetryseeker/dsh-akn-plugin/blob/0c4b2d06db04d26bfe63d779d657c5aeae09ce48/docs/study-63-plan.md) · [结果](../../../docs/reads-study-63.md) · [客户端实现](../../../packages/client/src/weighted-review.ts)

从仓库根目录运行。使用 Node 24、锁定的 pnpm 依赖与 Python 3.12 标准库。只读取[第 62 轮派生数据](../judgments/)，不需要下载模型或语料。

```sh
pnpm typecheck
pnpm build
node --test test/weighted-review.test.mjs
node scripts/studies/short-circuit/replay.mjs --check
python -B scripts/studies/short-circuit/verify.py
python -B scripts/studies/short-circuit/figure.py
git diff --exit-code -- assets/reads-63.svg assets/reads-63-dark.svg
```

## 检查内容

- `inputs.json` 锁定 H 的原始执行器、归档、名册、决策摘要和本轮复核代码。按 UTF-8 读取，统一 LF 行尾。
- `replay.mjs` 只在历史模拟器中持有完整记录。每次仅提供被请求者的格式层级以及它与某一已读位次相同或不同的信息。测试题的正确选项不参与计算。未读的实际格式位也不可见。
- `reads.csv` 每行对应一个来源、一种顺序和一个接收者。`r0` 至 `r4` 为读零至四次的任务数。`full_audit` 是必须读四次的子集。`unique_union` 对同一来源、顺序的五行重复列出，合计时仅取一次。它把每题五个接收者向同一个同伴发出的请求合并，忽略自有首答。
- `choices_sha256` 对按调度顺序拼接的同答组号取摘要，应等于 H 的冻结值。`requests_sha256` 对逐题按读取次序拼出的模型位次串取摘要，每题末尾都加竖线，零读也保留分隔符。
- `verify.py` 直接用不等式独立求最早可停位置。若最强对手得分加剩余上限仍不超本地保护线，可以保留本地。若某对手严格超过本地保护线加剩余上限，并且其他对手加上全部剩余权重也无法在得分和顺序上胜出，就采用该对手。先判断停读，再计算全读参照。程序逐行核对上述两个摘要和计数，重建 `summary.json`。
- `figure.py` 从独立复算的汇总重建两种主题的图。重放、独立复算和穷举测试均不增加源数据的样本数。

## 接口边界

可信宿主为每个任务构造一份固定的 `WeightedReviewPlan`。先检查每个来源的权限和修订，在同一个 `scope` 摘要中绑定任务、接收者、版本、顺序、权重与授权代次。五个来源的标识必须不同。该检查无法自己识别伪装成多个标识的同一来源。

调用 `step(activeScope)` 取得首次决定。仅当返回 `read` 才能在授权范围内读取一个指定槽位，并用 `step(activeScope, reply)` 交回这一项。`sameAs` 填一个已见同答者的槽位，若此前未见该答案则填 `null`。返回 `decided` 时按 `reference` 取一个已读答案。授权改变时传入新代次或 `null`。预算不够或权限改变会返回 `defer`。缺失、错位或越界的回执会使本次复核关闭并抛错。暂缓与失败均不能算为等价决策。不会发起真实网络读取。
