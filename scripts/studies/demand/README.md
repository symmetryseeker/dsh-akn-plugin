# AEN 08 · 分区内的取证与采用

[首次回放方案](../../../docs/study-08-plan.md) · [扩展检查计划](../../../docs/study-08-check.md) · [实验结果](../../../docs/demand-study-08.md) · [原型实现](../../../packages/client/src/demand.ts)

## 离线复算

在仓库根目录使用 Node.js 24。不需要密钥、联网或第三方依赖。两次回放都用实际接收到的 JSON 记录决策。脚本逐字节核对相应 CSV，统一处理换行。

```sh
node --test test/demand.test.mjs
node scripts/studies/demand/run.mjs
node scripts/studies/demand/run.mjs --check
node scripts/studies/demand/challenge.mjs
python -B scripts/studies/demand/figure.py
```

- `panel.json` 对应第七轮追加的 36 道单题。`check.json` 对应同一批仓库中余下 132 道题的新预测。`usage.json` 仅含追加推理的用量。节点 0 到 3 依次为 Qwen2.5-14B、Qwen3-32B、Qwen3-8B 和 Codex CLI 上的 GPT-6.2-Sol。空答复保留。
- 两张输入表列出分区、原始历史问题编号、AEN 回读记录的摘要、组件与模拟队列值、测试编号、目标组件和四个接收者的预测。公开输入不含题面、凭据或会话记录。摘要用于指向原始记录，不能独立鉴定发布者或模型权重。上游组与故障是模拟变量。
- `simulate.mjs` 不读目标组件。`run.mjs` 在决策结束后评分，并断言两组问题不重叠、并集等于第七轮全部问题、初次回放与第七轮诊断表逐题一致、本地已有分派不变、相同核验的三种传输得到相同结果。`--write` 明确要求重建结果文件。CI 只复算。
- `results.csv` 和 `check-results.csv` 各含 10 种方案乘 31 种条件。每行使用同一批模型答复。受影响组件依次轮换，每个分区同轮使用同一字母。单源错误和撤回按提供方节点编号排序，各轮换一次。`swap` 穷举六对字母。重复利用输入不能扩大独立样本量。
- `addedCorrect` 和 `addedWrong` 只统计本地会转交、共享后采取行动的位置。`badRule` 统计应用的队列值与所选组件的有效映射冲突的次数，组件判断错误但按该组件正确查表不会记在此列。`net1`、`net3`、`net5` 分别按 1、3、5 倍损失计算，未扣额外开销。各仓库列为三倍损失下的分项，`worstLeaveOneOut3` 为去掉任意一个仓库后的最低净值。
- `messages` 统计点对点应用层数据帧，包括空回复。`records` 是实际发送的事实条数。`asks`、`notices`、`votes` 分别统计询问、目录通告、意见批次的帧数。`bytes` 为 UTF-8 JSON 长度之和，每个分区从空缓存开始，模型输入和真实网络传输开销另计。分区内合并同一接收者的全部需求。`latest` 的回复按提供者编号排列，属于确定性的最后回复优先，不能代表真实到达时间。

## 追加的副本核对

`challenge.mjs` 在扩展组上回放原三票、紧凑投票、紧凑投票加持有者核对。`challenge.csv` 包含 37 种条件乘 3 个实现。新增的六个 `split` 情况分别交换两个编号，但提供者给同一键的另一位持有者展示旧的正确版本。`copies` 单列附在投票中的简短键值对，已计入字节数，不是另外发送的完整证据记录。脚本逐题确认压缩没有改变原三票策略的任何选择。

## 从本机留存的第七轮试验重新生成

需要完整源码、上轮的 `.work/study07` 文件和依赖。先按[第七轮指南](../transfer/README.md)验证主试验及单题诊断。`extract.mjs` 校验回执和诊断表后重建首批输入。`check.mjs verify` 使用已有的追加调用记录，验证提示标识、编码、用量与扩展输入。

```sh
node scripts/studies/demand/extract.mjs
node scripts/studies/demand/check.mjs verify
```

如要独立重新采样，另用一个实验副本，保留首批输入，将已发布的 `check.json` 和 `usage.json` 另存到对照目录，使用新的调用记录目录。模型输出可能变化。需要本机已登录的 Codex CLI、受保护的 `GPUSTACK_API_KEY` 和可信的 HTTPS 服务地址。真实调用会产生费用。

```powershell
node scripts/studies/demand/check.mjs plan .work/study08-replication
node scripts/studies/demand/check.mjs live .work/study08-replication $env:GPUSTACK_BASE_URL
node scripts/studies/demand/run.mjs --check --write
```
