# AEN 07 · 组件与队列分派

[试验前计划](../../../docs/study-07-plan.md) · [结果与局限](../../../docs/transfer-study-07.md) · [网络设计](../../../docs/selective-exchange.md)

## 复算公开得分

在仓库根目录用 Python 3.12 标准库运行，不需要模型密钥、推理用量或在线下载。

```powershell
python -B scripts/studies/transfer/analyse.py
python -B scripts/studies/transfer/figure.py
```

`evidence/primary.csv` 保留每个公开实例、接收节点与条件的二元得分。`valid` 指整批格式有效，`component` 与 `queue` 为单项正确，`joint` 要求两项均正确。`fault` 标记本题的目标组件是否属于本组被人为污染的那一项。`batch` 是任务组内的批次编号。`evidence/diagnostic.csv` 与 `evidence/single.csv` 是独立列出的事后检查。`results.json` 含汇总、逐仓库差值与三份公开表的摘要。复算验证分组和评分统计，无法从二元得分鉴定服务端权重或验证模型原始输出。

节点编号 0 至 3 依次表示 Qwen2.5-14B、Qwen3-32B、Qwen3-8B、GPT-6.2-Sol。主比较 `verified − local` 对每个仓库内所有题、模型、批次的成败差求和，保留其符号和幅度，枚举所有仓库级符号翻转。双侧概率包括与观测值绝对值相同的组合。区间对完整仓库有放回抽样，按抽到的有效面板位置总数重新计算比例，所有无效作答保留在分母中。

## 本地回放

本地完整复核包保留清理后的公开问题、响应编码、提示摘要、实验回执和冻结的转发路径。在包根目录执行以下命令，Node.js 24 即可离线回放。与仓库中的公开复算不同，这一步还会重建所有提示、核对响应编码和队列映射，并重新生成统计。

```powershell
$study = 'scripts/studies/transfer'
node --test test/consensus.test.mjs
node "$study/run.mjs" verify
node "$study/diagnostic.mjs" verify
node "$study/single.mjs" verify
python -B "$study/analyse.py" --run .work/study07 --out .work/study07/recomputed
python -B "$study/analyse.py"
```

## 重新采样

使用完整源码、`pnpm install --frozen-lockfile`、`pnpm build`、本机已登录的 Codex CLI、三种 Qwen 和启用 `gpt-6.2-sol` 的账号。设置受保护的进程环境变量 `GPUSTACK_API_KEY` 及可信 HTTPS 地址 `GPUSTACK_BASE_URL`。真实推理有成本，以下命令在全新工作副本中执行。历史排除名单依赖第 05、06 轮的数据准备脚本，需要 Python `pyarrow`。

```powershell
python -B scripts/studies/routing/prepare.py --fetch
python -B scripts/studies/flow/prepare.py --fetch
$study = 'scripts/studies/transfer'
python -B "$study/prepare.py"
node "$study/run.mjs" live .work/study07 $env:GPUSTACK_BASE_URL
node "$study/diagnostic.mjs" live .work/study07 $env:GPUSTACK_BASE_URL
node "$study/single.mjs" live .work/study07 $env:GPUSTACK_BASE_URL
python -B "$study/analyse.py" --run .work/study07 --out .work/study07/recomputed
```

- 题目来自公开单文件修复任务。仅把参考文件路径的组件前缀用于标注。人工路由表按任务组固定，未知值明确标为 `?`。相同四行槽位不等于拥有相同的信息。每个节点最多提交八题一批，严格要求按顺序返回同样多的字母数字对。
- 模型练习时从每道历史题的两个词中挑一个作为提示词。练习格式错误默认取首词。组件和队列事实由历史反馈核对。转发使用独立 SQLite 库，MCP 存入和读回 H0 笔记，脚本在一个授权空间中模拟四节点有向环。每个节点均能承载和接收证据。身份和核对状态是受控实验设定，不代表部署环境已有自动鉴证能力。
- 主试验的原始网络与核验网络看到同一份历史记录。脚本为每组一条规则模拟重复的错误更新。未经核验的广播把错误更新当成最新值，核验组忽略该未核验值，并要求两个不同节点和不同历史问题支持正确值。集中库使用相同证据与选择规则时得到相同表格，脚本逐项断言。没有把相同提示重复计作独立试验。
- 诊断从每个任务组的四个组件各取一个固定散列选中的问题。`diagnostic.mjs` 在没有队列表时只预测一次组件，再对同一输出分别查四种表，未知时推迟处理。`single.mjs` 在相同子集重新做单题端到端比较。两者均不替换主试验中的无效输出。
