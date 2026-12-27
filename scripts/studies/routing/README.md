# AEN 05 · 文件定位与继续检索

[实验结果](../../../docs/routing-study-05.md) · [客户端选择函数](../../../packages/client/src/route.ts) · [规则测试](../../../test/route.test.mjs)

## 复算本地记录

在离线复核包根目录或包含 `.work/study05` 的源码根目录运行。Node.js 24 和 Python 3.12 标准库即可完成以下复算。主试验与追加试验都需要核对输入、脚本和请求摘要。验证不会调用模型或修改 AEN 经验库。

```powershell
$study = 'scripts/studies/routing'
node --test test/route.test.mjs
node "$study/run.mjs" verify
node "$study/review.mjs" verify
node "$study/sensitivity.mjs"
python -B "$study/analyse.py"
python -B "$study/retrieval.py"
python -B "$study/figure.py"
```

`questions.json` 保存清理后的公开题面和候选路径，`answers.json` 只供判分，`splits.json` 固定题号与数据分组。`plan.json` 与 `routes.json` 分别记录参数和测评前确定的路径，`receipt-*.json` 记录实验库的本地 H0 修订。`calls.jsonl` 记录提示摘要、合规输出、耗时和用量。`scores.csv` 是按组展开的逐题得分，`audit.json` 绑定输入记录与得分表。追加实验单独存入 `review/`。离线验证可核对实验流程和响应是否一致，不能证明服务端实际权重。

## 获取公开数据与重新实验

使用完整源码仓库，先运行 `pnpm install --frozen-lockfile` 和 `pnpm build`。下载原始 Parquet 需要 Python 环境安装 `pyarrow`。`prepare.py` 从 [SWE-bench Lite](https://huggingface.co/datasets/princeton-nlp/SWE-bench_Lite/tree/6ec7bb89b9342f664a54a6e0a6ea6501d3437cc2) 与 [BM25 27K](https://huggingface.co/datasets/princeton-nlp/SWE-bench_Lite_bm25_27K/tree/19519c4a85faf070faaa7055026de59c6c3454d1) 的固定版本下载四份数据，验证 SHA-256 后按实例号、仓库、基线提交和补丁涉及的路径交叉核对。模型输入不含参考补丁、测试或提示字段，检索版只提取文件名。统一使用原版的公开问题描述，移除注释、链接和邮箱后最长保留约 1,150 字符。候选按每题固定哈希顺序排列。

```powershell
$study = 'scripts/studies/routing'
$out = '.work/study05-new'
python -B "$study/prepare.py" --fetch --root $out
node "$study/run.mjs" live $out $env:GPUSTACK_BASE_URL
node "$study/review.mjs" live $out $env:GPUSTACK_BASE_URL
node "$study/sensitivity.mjs" $out
python -B "$study/analyse.py" $out
python -B "$study/retrieval.py" --root $out --fetch --regenerate
python -B "$study/figure.py" $out "$out/figures"
```

`live` 会产生真实推理用量。使用已登录的 Codex CLI 和具有 `gpt-6.2-sol` 权限的账号。请通过受保护的进程环境配置 `GPUSTACK_API_KEY` 和服务地址 `GPUSTACK_BASE_URL`。复用上一阶段的模型传输实现，只有公开题面、候选路径、建议与开发集表现会进入模型请求。CLI 仅使用临时只读会话，不接收 GPUStack 密钥。每条合规建议通过独立的实验 SQLite 库完成本地批准、检索和修订读回，未写入个人经验库。相同输出目录用于中断续跑，独立运行请另选目录。重采样会造成差异。

## 验收口径

- 主测试在 300 道问题上固定三个接收者。每个问题要么选择参考补丁实际修改的一个文件，要么在该文件未进入候选时选择 `Z`。不合规回答记错。标准 SWE-bench 需要真实补丁与测试执行，本实验只评价检索后的路径判断。
- `retrieval.py` 在评分后将要求检索的判断与 [BM25 13K](https://huggingface.co/datasets/princeton-nlp/SWE-bench_Lite_bm25_13K/tree/8d4bee9605fd8d72f14373a7f64d070c92f575c8) 对齐，检查差集能否提供缺失文件。离线包的 `alternative.json` 保存候选路径与仅用于核对的参考文件名。脚本不再调用模型，不推断第二次选择一定正确。
- `sensitivity.mjs` 用固定回答重排开发集，枚举 16,170 种保持正负例数量的划分。只检查原有直接建议和独立的通用复核。追加的 Sol 建议接触过原选择集统计，不能当成预先固定的建议重新划分。
- 开发集的五题由四个模型各自练习并生成一条建议。建议未通过格式校验时保留初始策略。随后用十题选建议，另八题复核。相同模型与完全相同的提示只调用一次，确认集不会用来挑选第二名。不同的建议文本不保证不同的动作。
- 追加实验用已知的选择集表现指导 Sol 写一条检查建议。审核者只见问题和初选路径。初选已要求检索或格式无效时跳过复核。复核返回 `KEEP` 或 `FETCH`，无效复核保留初选。`plain` 与 `guided` 用量按相同初选配对。两者共享第一步回答、输出格式和调用次数。审核时不生成或检索新文件。额外的原生 CLI 小组每个测试仓库取哈希顺序前两题，复核 Qwen3-8B 的初选，不并入主结果。
- `analyse.py` 对同一个仓库的所有问题与接收者整体抽样 10,000 次，报告百分位区间。点估计按问题加权，同时给出等仓库权重敏感性。完全相同的逐题结果不生成推断区间。`confirmed` 与其他实验条件可共享请求，不能把展开后的记录当作独立样本。额外比较均为探索性结果。
