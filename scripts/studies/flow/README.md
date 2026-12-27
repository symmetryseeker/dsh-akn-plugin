# AEN 06 · 经验流动的净效应

[实验结果](../../../docs/flow-study-06.md) · [同一授权空间内的转发模块](../../../packages/client/src/relay.ts) · [边界与路径测试](../../../test/relay.test.mjs)

## 研究问题

把相同的接收者、问题、练习次数、经验条数和解题调用机会固定下来，改变节点之间能交换什么。主比较只含三种 Qwen，Sol 在第四节点扩展组与其他模型使用相同的协议，不写全局指令。

| 条件 | 第二轮练习能看到什么 | 最终读取范围 | 比较用途 |
| --- | --- | --- | --- |
| `local` | 自身第一轮 | 本地 8 条 | 无通信的基线 |
| `direct` | 自身和前一节点 | 本地和前一节点共 16 条 | 限制最终转发距离，邻居的第二轮记录可能已受他人影响 |
| `mesh` | 自身和前一节点 | 两跳后共 24 条 | 相对本地的总效应 |
| `pool` | 仅自身 | 三方独立处理后集中汇集的 24 条 | 与 `mesh` 具有相同的历史题号和核对标签，隔离练习时交互 |
| `random` | 同 `mesh` | 对相同的 24 条真实记录按题号散列选取 | 检查相关性排序的贡献 |
| `four` | 四节点环内自身和前一节点 | 三跳后共 32 条 | 测加入第四节点后的改变 |

`mesh − local = (pool − local) + (mesh − pool)` 是同一批配对结果的代数分解。最后一项反映模型选词、错误记录以及由此改变的检索结果。不能用它估计协议实现相对另一种传输软件的优势。`four − mesh` 同时改变了可用的历史题目数量和连接关系，不能解释成 Sol 模型能力本身的因果效应。

## 数据与流程

使用 [SWE-bench 完整版固定快照](https://huggingface.co/datasets/SWE-bench/SWE-bench/tree/c6fe717fd7a4c3ac1daa4055a4fd082c6a1d28a2) 的公开 test 表，先排除上一轮使用的全部 Lite 测试实例。本研究重新划分实验内的历史题和未见题，属于组件定位改编。不能上报为官方 SWE-bench 成绩。数据转换不运行仓库代码，不使用补丁正文、测试或解答提示构建模型输入。

1. `prepare.py` 选择六个仓库中单一 Python 改动路径的实例，移除特定敏感主题、信息不足的题与近重复题。按 `created_at` 排序，保留各库前 32 道历史题和最后 36 道评估题。时间依据是公开表字段，不能保证历史修复当时已经合入。描述最多 540 字符。普通源码取前两个路径段，`src` 与 `lib` 布局取前三段。每个仓库用三种 Qwen 的 24 个历史实例定义最多八个常见组件，其余归 Z。选项表对所有条件相同。选项表使用两轮历史任务的分布，不包含测试标注或 Sol 专属历史样本。
2. 四个节点各自负责两组互不重叠的四道题。第一轮无记忆，第二轮只展示四条历史记录。模型需预测组件字母并在四个关键词里选出一项。脚本用模型选词加两个辅助词、初次预测和历史参考标签构建记录。格式无效时初猜记为未知，选用第一个词。参考标签只用于历史反馈或最终本地判分，模型没有被要求自由改写参考标签。
3. 每四条记录在隔离 SQLite 库内形成一条 H0 笔记。经 AEN MCP 草稿、本地批准、检索与配方读回后才分配给逻辑节点。脚本模拟同一授权空间内的有向环，只按同步轮次转发已核验摘要。相邻仓库交替使用正向和反向环。没有在公共索引发布记录，未使用个人经验库，更没有实现跨组织传输。
4. 最终查询按关键词在问题描述中的匹配情况排序，模型选中的词权重为 3，两个辅助词各为 1，散列打破并列。每次只发四条记录，每条相同结构。检索不读测试标签或来源模型身份。接收模型只能提交一个组件字母，格式错误算错。记录展示证明该提示收到信息，不能证明模型采纳。
5. 主比较有 216 个问题，648 个问题与接收者的配对位置。另有原生 Sol 在每个仓库最早的四道测试题上做本地和四节点对照。Sol 使用 Codex CLI 的只读临时会话，关闭记忆、插件、搜索和子代理。其他节点通过 GPUStack 单题请求，温度 0.35，最多 96 个输出 token。相同抽样轮中相同模型、相同完整提示共享一次响应。调用上限、经验槽位与结构一致，实际分词长度会有小幅差异。
6. `repeat.mjs` 在测试前另行固定两轮求解重采样，复用已冻结的历史和分组。报告三次抽样均值，不挑最优轮次。每个仓库内以题目为单位进行 10,000 次配对重采样，同题全部模型和抽样轮次一起移动。另给出完整仓库重采样区间及六个仓库合计差的符号翻转诊断。固定历史的区间没有覆盖重新分配历史问题、重新成网或跨模型族的变化。次要比较不做多重检验校正。

## 离线复算

在离线包或包含实验记录的仓库根目录运行。使用 Node.js 24 和 Python 3.12 标准库。不需要登录或请求推理服务。

```powershell
$study = 'scripts/studies/flow'
node --test test/relay.test.mjs
node "$study/run.mjs" verify
node "$study/repeat.mjs" verify
node "$study/ablate.mjs" verify
python -B "$study/analyse.py"
python -B "$study/inspect_flow.py"
python -B "$study/figure.py"
```

`panel.json` 是筛选后公开数据。`frozen.json` 的 `training` 记录每次修订读到了哪些条目，`lineage` 关联原始题号与卡片，`events` 给出每跳路径，`assignments` 固定测试输入。`calls.jsonl`、`receipts.jsonl` 和 `repeats.jsonl` 分别保留格式化响应、H0 回执和追加响应。`scores.csv` 与 `repeats.csv` 逐题展开配对数据。离线模式可重建提示、转发、分组和评分，无法独立证明服务端实际加载的权重。

## 事后诊断

`ablate.mjs` 在主试验结果出现后追加两组检查。无历史记录条件只保留组件菜单和题目。隐藏初猜条件使用原先检索的记录，将初猜设为同一个未知标记，不改变核对标签和关键词。两组都只做一次额外抽样。`inspect_flow.py` 生成逐条路径对照 `chains.csv` 和 `diagnostics.json`。其中类别平衡诊断在每个仓库内对测试中出现过的各个组件类别求平均召回率，再给六个仓库相同权重。类别集合和样本量因仓库而异。

## 重新执行

在完整源码仓库执行 `pnpm install --frozen-lockfile` 与 `pnpm build`。重新生成面板还需要 Python 的 `pyarrow` 和上轮 Lite 排除名单 `.work/study05/answers.json`，后者可用 `scripts/studies/routing/prepare.py --fetch` 生成。运行模型需本机 Codex CLI 已登录，进程环境已有 `GPUSTACK_API_KEY` 和可信的 HTTPS 服务地址 `GPUSTACK_BASE_URL`。密钥不会传给 CLI 或 AEN 子进程。每次独立复现使用新的目录，重复使用同一目录只适合断点续跑。

```powershell
$study = 'scripts/studies/flow'
$out = '.work/study06-new'
python -B "$study/prepare.py" --root $out --fetch
node "$study/suite.mjs" $out $env:GPUSTACK_BASE_URL
node "$study/ablate.mjs" live $out $env:GPUSTACK_BASE_URL
python -B "$study/analyse.py" $out
python -B "$study/inspect_flow.py" $out
python -B "$study/figure.py" $out "$out/figures"
```
