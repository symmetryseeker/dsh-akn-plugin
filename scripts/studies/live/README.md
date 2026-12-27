# Codex 三组对照复算

[实验报告](../../../docs/live-agent-study.md) · [本地预先写下的方案](./plan.md) · [逐次结果和锁文件](./results)

## 不调用模型

在仓库根目录使用 Node.js 22.18+。第一条命令只读固定任务和结果，逐题重新判分，核对顺序、分组、运行配置、空上下文、用量和配对差异。输出为每阶段一个格式化的 JSON 对象。

```sh
node scripts/studies/live/score.mjs
pnpm install --frozen-lockfile
pnpm build
node scripts/studies/live/replay.mjs
```

最后一条额外重建临时 SQLite 库和本机回环共享进程，核对全部路由、实际段落、UTF-8 字节和提示哈希。默认用当前构建重建两种展示方式，因此未来检索行为变化可能导致该检查报差异。传入结果目录和旧版构建目录可以重放当时的原版检索。它不能重现模型采样、计时和服务端计量。CI 只做离线判分和 SDK 测试。

## 重新调用真实 Agent

以下操作会使用当前 Codex 登录账号的额度。先在单独的干净检出中构建原版，再指定一个新的输出目录。请勿把个人经验或未审查的外部材料放入题库。

```sh
set -e
mkdir -p .work
run=$(mktemp -d "$PWD/.work/pilot-XXXXXX")
mkdir "$run/original"
git archive 582731e78c62d1b269da79eaa8c6a6a7d9b82f60 | tar -xf - -C "$run/original"
(cd "$run/original" && pnpm install --frozen-lockfile && pnpm build)
base="$run/original/dist"
pnpm install --frozen-lockfile
pnpm build
node scripts/studies/live/run.mjs preflight "$run" "$base"
node scripts/studies/live/run.mjs discovery "$run" "$base"
node scripts/studies/live/run.mjs holdout "$run" "$base"
node scripts/studies/live/score.mjs "$run"
node scripts/studies/live/replay.mjs "$run" "$base"
```

preflight 只检查检索。另两次分别请求 36 和 60 个独立会话，需要与锁文件兼容的 CLI、模型和运行参数。使用相同输出目录续跑会跳过已记录的题目和组，包括答错、超时和基础设施错误。不得并发启动两个写同一目录的执行器。保留失败记录。不要以答题结果为由补跑。

## 核对版本

- `protocol.mjs` 的 hash 是对 JSON.stringify(value) 的 UTF-8 字节取 SHA-256，字符串也包括 JSON 引号和转义。cases 顺序是 data、ops、code，agent 是 CLI 固定参数数组。dist 和 candidate 依次组合 aen、client、codex 三个 JS 构建文件的文本。script 依次组合 protocol、agent、context、run 四个 mjs 文件的文本。
- 诊断和留出的题库、提示、判分规则、CLI、模型设置和原始构建相同。留出执行器加入候选展示选项和基线校验，脚本哈希随之变化。新版同伴按需触发后，C 组显式传入 `peerNeed: true`。复核历史脚本哈希时，请先在临时副本根目录运行 `git show 0d32a68:scripts/studies/live/context.mjs > scripts/studies/live/context.mjs` 恢复留出阶段的文件。需要核验诊断脚本时再运行 `git apply scripts/studies/live/results/discovery.patch` 恢复当时的两个文件。正常复跑使用当前脚本即可。
- 文件仅保存最终结构化答案、统计、提示摘要和配置。没有登录信息、原始执行流或链式推理。哈希能检查本地一致性，不提供外部时间证明。已公开题目不能再用作未见测试集。
