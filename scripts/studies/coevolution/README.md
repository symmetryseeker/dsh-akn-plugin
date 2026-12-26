# AEN 04 · 跨模型经验修订实验

[研究报告](../../../docs/coevolution-study-04.md) · [BIG-Bench Hard 源数据](https://github.com/suzgunmirac/BIG-Bench-Hard/tree/main/bbh) · [原论文](https://arxiv.org/abs/2210.09261)

所有脚本在仓库根目录运行。Node.js 24 与 Python 3.12 标准库即可离线复算。模型调用和 MCP 读写只出现在 `live` 模式。仓库只收录实现、汇总和图表。本地复核包保留原题、格式合规的响应、回执、配置及逐题得分。

## 离线复核

在复核包根目录或包含原记录的仓库根目录执行以下命令。`fetch.mjs` 优先校验本地文件，仅在缺失时从原始仓库取得三个公开 JSON。摘要不符即停止。若原始仓库后来更换了数据，请使用复核包对应版本。

```powershell
$study = 'scripts/studies/coevolution'
node "$study/fetch.mjs"
node --test "$study/study.test.mjs"
node "$study/run.mjs" verify
node "$study/reverse.mjs" verify
node "$study/seven.mjs" verify
python -B "$study/analyse.py"
python -B "$study/figure.py"
```

- `plan.json` 固定请求构建、去重、验证、评分脚本摘要和分组。`calls.jsonl` 按模型、提示和请求类型的摘要保存有效响应或空值。`receipts.jsonl` 记录隔离库返回的修订、摘要和建议。验证时重建请求与选择顺序、重放评分并检查主表摘要。离线核验能发现文件不一致，无法独立证明远程服务实际加载的权重或请求的真实发生时间。
- `frozen.json` 在主测试请求前写入，逐条给出三代祖先、候选、验证成绩与选择。`scores.csv` 以训练划分、任务族、模型、代次、题号为键。`F` 是中性建议，`S` 是接收者自己写建议，`Q` 是另一种 Qwen，`C` 是 Codex CLI 上的 GPT-6.2-Sol。`raw` 将最后一代的提议直接交给模型，前两代仍按相同规则选择。无合规提议时沿用第二代。
- `changes.csv` 给出每次修订在验证与测试上的变化，`results.json` 汇总主实验与反向复核。`reverse/` 和 `seven/` 各自有独立配置与逐题文件。七对象实验另读 `seven/scores.json`，不并入主表。
- 合并样本时，相同模型、相同完整提示和相同请求类型共用一次实测。一个输出可能出现在多个比较中。按原题在任务族内部有放回抽样 10,000 次。同题所有模型和两次训练划分共同进入样本，百分位区间描述固定策略下题目抽样的不确定性。主比较是 `C3−S3`。其余比较用于解释，未做多重比较校正。

## 重新执行实验

在完整源码仓库运行 `pnpm install --frozen-lockfile` 与 `pnpm build`。需已登录的 Codex CLI、可用的 `gpt-6.2-sol` 和兼容服务提供的三种 Qwen。推理服务密钥只从当前进程环境变量 `GPUSTACK_API_KEY` 读取。下列代码假定 `GPUSTACK_BASE_URL` 已指向希望使用的 HTTPS 推理服务。CLI 使用现有登录，关闭联网搜索、插件、记忆和子代理。不要将密钥写入项目或命令行。重新运行会产生真实推理用量。

```powershell
$study = 'scripts/studies/coevolution'
$data = '.work/study03'
$out = '.work/study04-new'
node "$study/fetch.mjs" $data
node "$study/run.mjs" live $data $out $env:GPUSTACK_BASE_URL
node "$study/reverse.mjs" live $data "$out/reverse" $env:GPUSTACK_BASE_URL
node "$study/seven.mjs" live $data $out
python -B "$study/analyse.py" $out
python -B "$study/figure.py" $out "$out/figures"
```

每次独立复现实验使用新目录。同一目录仅用于中断续跑。新采样出现不同响应属于正常情况。Codex CLI 以只读临时会话收发纯文本，未传递 GPUStack 凭据。所有 AEN 草稿均通过 `dist/codex.js` 进入本次输出目录下的独立 SQLite 文件，只为这项合成任务做本地批准、检索与配方核对。没有全局库写入、公共发布或证据升级。`policy.mjs` 的字符和词汇约束只适用于本研究，不能用作生产审核器。

## 任务与实现边界

- 主实验使用 BBH 导航和五对象交换，`benchmark.mjs` 排除上一轮各前 18 题及与它们动作相同的题。每个任务族只保留一个相同动作序列，交换双方次序规范化。每份训练划分依次使用三组不同的 4 道练习题和 8 道验证题。主测试每族 56 题，独立于所有练习与验证。反向复核使用每族另 4 道练习和 16 道测试。七对象追加实验避开上一轮使用的前 36 题，另取 40 个动作序列。
- 给修订者的信息包括原建议、四次练习的选择方式、是否正确或格式无效及操作完整性。没有题面、测试标签或其他作者身份。Qwen 接收端逐题作答，温度 0.35，最多 96 个输出 token。无效提议沿用原策略，验证必须正确数严格提高且无效数不增加。遇到服务中断可以重试，答案质量或格式不触发重试。
- 答案可直接提交 `D`，也可按顺序 `F` 或逆序 `R` 列出操作，由外部确定性模拟器计算结果。直接答对、操作不完整但最终结果正确均计成功。完整复现要求操作与题目逐步相符。主测试先做字符白名单检查，再做解析。反向和七对象实验使用四题 JSON 数组，数组或其中一个元素不满足外层格式时整批记错。主实验与反向实验的绝对分数不可合并。
- 反向实验是单轮、未使用验证筛选的附加诊断。七对象使用反向组五对象的原建议，并增加一条固定的正序建议，属于观察到反向组天花板之后的追加实验。所有结果只支持这套任务改编、特定模型服务、提示与工具组合下的解释。
