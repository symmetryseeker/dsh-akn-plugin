# 高失败任务上的独立重试

[结论和适用范围](../../../docs/hard-agent-study.md) · [首次筛选方案](./plan.md) · [扩充题型的时间顺序](./extension.md) · [诊断后固定的候选](./candidate.md) · [逐次记录](./results)

## 复算已发布的结果

在仓库根目录执行。除安装依赖外，以下操作不需要外部服务或模型账号。

```sh
pnpm install --frozen-lockfile
pnpm build
study=scripts/studies/hard
node "$study/score.mjs" "$study/results" pilot
node "$study/score.mjs" "$study/results" holdout
node "$study/score.mjs"
node "$study/materials.mjs" "$study/results" dist
node --test test/recovery.test.mjs test/hard-study.test.mjs
```

- 判分器重新生成所有输入与标准答案，检查任务集合、分组、顺序计划、命令数、最终 JSON、用量、提示哈希和卡片。第三条判分命令只合并共同的 A、R、B、C。每阶段另有分任务结果。并发完成的文件顺序不等于启动顺序。
- `summary.arms` 的 pass 和用量是各臂单次运行结果。formed 表示有成功 shell、正常结束且输出的键集和字段类型完整，不代表值正确。cumulative 和 policy 是首答通过即停、否则换用一次对应尝试的结果与累计开销。paired 下的 all 是整组直接比较，afterFailure 只比较原生首答失败的任务。所有比较均以键名前者减后者计。
- materials 命令通过临时 SQLite、回环分享服务和真实 MCP 复取两张卡，逐字段核对。诊断和留出各臂都复用这些固定材料。发布的耗时是准备时一次检索的实测记录，不会计入每个会话。CI 只复算已记录的数据。
- 锁文件记录各阶段任务与调度、视图、CLI、执行参数和构建指纹。hash 使用 SHA-256，输入是 JSON.stringify(value) 的 UTF-8 字节。script 顺序为 protocol、cases、agent、execute 的源码，builds 为各版 aen、client、codex 的构建文本。扩充题型时为 cases 加入三个生成器，并在 agent 中加记命令退出码。核对最初两批的脚本哈希时，在本次提交的临时副本根目录执行 `git apply --unidiff-zero scripts/studies/hard/results/initial.patch` 恢复旧文件。锁在本地写入，没有外部时间证明。

## 重新运行模型

以下步骤使用已登录的 Codex CLI 并消耗模型额度。需要对应的 CLI 版本及模型访问权限。在本次提交的干净检出执行。先复用已发布的筛选名单，在另一个目录重新跑诊断和留出，避免重新抽样后换了题型。两步合计 88 次真实调用。

```sh
set -e
mkdir -p .work
dir=$(mktemp -d "$PWD/.work/hard-XXXXXX")
mkdir "$dir/original"
git archive 3c987bc6f59dea8591d48e11e9d265fe7d2172a8 | tar -xf - -C "$dir/original"
(cd "$dir/original" && pnpm install --frozen-lockfile && pnpm build)
base="$dir/original/dist"
pnpm install --frozen-lockfile
pnpm build
study=scripts/studies/hard
for name in screen joint extension; do
  cp "$study/results/$name.jsonl" "$study/results/$name.lock.json" "$dir/"
done
node "$study/materials.mjs" "$dir" "$base"
node "$study/trial.mjs" pilot "$dir" "$base"
node "$study/trial.mjs" holdout "$dir" "$base"
node "$study/score.mjs" "$dir" holdout
```

如需单独从头筛选，可在另一个空目录执行 `node scripts/studies/hard/screen.mjs 该目录`。至多另调用 36 次。模型采样不固定，再筛可能选出不同题型，需另订验证计划。不要将新筛选记录与这里的固定留出试验拼接。相同目录重启会跳过已记录的尝试，包含失败。切勿并发写同一目录。题面和答案已公开，不再是未见任务。
