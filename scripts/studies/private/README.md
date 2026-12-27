# 私人经验和通用方法的配对对照

[结论与限制](../../../docs/private-agent-study.md) · [运行前方案](./plan.md) · [原始结构化记录](./results)

## 离线核对

在仓库根目录使用 Node.js 22.18+ 和项目指定的 pnpm。以下命令不请求模型，不读取个人经验库。

```sh
pnpm install --frozen-lockfile
pnpm build
node scripts/studies/private/score.mjs
node scripts/studies/private/prepare.mjs scripts/studies/private/results dist
node --test test/private-study.test.mjs
```

- `score` 重新生成训练题和正式题，核对锁文件、检索卡与所选训练答案、提示摘要、每题每组唯一性、命令与用量记录，并从最终 JSON 重判。输出 `all`、`focus`、`other` 和 `byTemplate`。例如 `focus.PvsM.wins` 是高失败率两类任务中通用方法卡未通过、私人卡通过的题号，`losses` 为反向。分数为通过题数，`points` 单位为百分点。M 只参与 32 道指定题，未运行的组不进入分母。
- `prepare` 在临时 SQLite 库中重建已审阅的训练笔记，启动本地 MCP，经 SDK 读取并核对六组展示内容。已存在的快照只读不覆写。只有第一次按模板检索，正式会话复用固定展示，逐次记录的 `lookupMs: 0` 不代表检索无耗时。
- `train.lock.json` 和 `trial.lock.json` 使用 JSON.stringify 后的 SHA-256。训练锁覆盖输入题和通用展示，正式锁的 `cases` 还覆盖文件、预期答案、处理顺序和实际展示。`script` 依序覆盖 hard/agent、hard/protocol、live/protocol、private/common、private/trial 的 mjs 文本。`dist` 按 aen、client、codex 的顺序标记准备时的构建。使用同一平台和工具链时，可在单独检出的 `0d32a68` 构建目录运行下方命令核对原版摘要。当前构建单独用 `prepare` 比较展示。锁文件不提供外部时间证明，摘要也不能复现服务端采样或用量。

```sh
node --input-type=module -e "import {buildHash} from './scripts/studies/hard/context.mjs'; console.log(buildHash('dist'))"
```

## 重新调用模型

以下操作使用当前 Codex 账号的额度。训练数据和题面全部合成，仅在新目录内运行。需要对应的 CLI、模型和固定参数。旧数据已公开，新运行只可用于复现流程。

```sh
set -e
mkdir -p .work
run=$(mktemp -d "$PWD/.work/private-XXXXXX")
node scripts/studies/private/train.mjs "$run"
```

检查 `$run/train.jsonl`。每个模板按种子升序选择第一条已通过且 `lesson` 和 `avoid` 均无样本答案、标识、路径或敏感内容的概括。确有模板无可用卡时，可一次性把这些模板名全部接在同一条 `node scripts/studies/private/train.mjs "$run"` 命令之后，以种子 83、84 补训。将各模板对应的种子数字写成 `$run/review.json`，仍未通过的值写为 `null`。字段参见[本轮选择](./results/review.json)。仅审阅本次训练的输出，不沿用旧选择。

```sh
node scripts/studies/private/prepare.mjs "$run" dist
node scripts/studies/private/trial.mjs "$run" dist
node scripts/studies/private/score.mjs "$run"
```

训练默认 12 次，正式运行 160 次。每个目录同时只启动一个写入程序。中断后使用同一命令和目录会跳过已记录的会话。答错、超时、命令超限和基础设施错误都保留。连续运行期间累计三次基础设施错误会停止领取新任务，先检查服务可用性再续跑。仅留下最终结构化答案、状态、摘要与计量，不发布登录信息、执行流、命令文本或中间推理。
