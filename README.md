<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/aen-dark.svg">
    <img src="./assets/aen.svg" alt="Agent Experience Network" width="108" height="108">
  </picture>
</p>

# Agent Experience Network

[![CI](https://github.com/symmetryseeker/aen/actions/workflows/ci.yml/badge.svg)](https://github.com/symmetryseeker/aen/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue)](./LICENSE)
[![Preview](https://img.shields.io/badge/status-Draft%20%2F%20Pilot-546a86)](https://github.com/symmetryseeker/aen/releases)

**把一次任务中学到的做法，变成下次可查、能核验、可撤回的经验。** AEN 可独立运行，在 Codex 中用本地 MCP 保存和查找经过审核的笔记。无需安装 DSH。当前为预览版，未证明真实模型迁移收益。

| 层次 | 解决的问题 | 入口 |
| --- | --- | --- |
| AEXP | 经验、主张、适用范围、证据和修订如何表示 | [协议草案](./spec/AEXP-0.1.md) · [JSON Schema](./schemas/aexp/0.1/) |
| ABS | 不同任务如何验收，如何衡量正负迁移 | [八类任务标准](./spec/ABS-0.1.md) · [五组样本](./benchmarks/abs/example-synthetic.json) |
| AEN | 如何在本机审核、检索和反馈，如何选择性地连接公开 Hub | [Codex 入口](./apps/aen/src/codex.ts) · [检索](./packages/local-store/src/retrieval.ts) · [Hub](./apps/hub/src/main.ts) |

## 安装并接入 Codex

建议使用 Node.js 24。可下载 [GitHub 预览包和 SHA256SUMS](https://github.com/symmetryseeker/aen/releases)，核对摘要后运行 `npm install -g ./symmetryseeker-aen-0.1.0-preview.1.tgz`，再运行 `codex mcp add aen -- aen-codex`。该入口所在目录需在 Codex 的 PATH 内。也可直接从源码启动，以下为 PowerShell 示例。

```powershell
git clone https://github.com/symmetryseeker/aen.git
Set-Location aen
pnpm install --frozen-lockfile
pnpm build
codex mcp add aen -- (Get-Command node).Source (Resolve-Path dist/codex.js).Path
codex mcp get aen
node scripts/check-codex.mjs
```

打开新的 Codex 会话，示例请求为“读取 AEN 的 `aexp://benchmarks/profiles`，列出与这次任务相关的硬性验收条件”。检查脚本通过本机 Codex app-server 获取工具和评测资源，无需发起模型请求。若要解除注册，运行 `codex mcp remove aen`，数据库保留。

## 第一条私人经验

在 Codex 中明确要求“将这条去标识化的做法保存为 AEN 草稿”，或在源码目录使用下面的命令。草稿不会自动进入检索。

```powershell
$digest = (node dist/aen.js draft examples/note.json | ConvertFrom-Json).digest
node dist/aen.js list
node dist/aen.js show $digest
# 审阅内容后，按需执行
node dist/aen.js approve $digest
# 需要撤回时执行
node dist/aen.js reject $digest
```

- `experience_draft` 只写入 H0 草稿，不采集会话。只提供抽象策略、适用任务族和失败边界。请勿输入原始对话、敏感路径、客户内容或凭据。扫描器无法识别所有敏感信息。
- `experience_search` 按任务族和意图返回至多三张已批准的私人卡片。通过 `aexp://experiences/{id}/revisions/{revision}/recipe` 按需读取策略，id 用 URI 组件编码。只开放 card 和 recipe。所有内容都应当作待判断的建议。
- `experience_feedback` 记录本地使用反馈。采纳事件需提供对应注入记录。反馈与审批均不会提升证据等级。撤回后检索和资源读取立即失效，历史记录仍保留。
- Windows 默认库在 `%LOCALAPPDATA%\AEN\codex.sqlite`，其他系统默认在 `~/.local/share/AEN/codex.sqlite`。SQLite 文件未加密，请使用受保护的本机目录。CLI 与 MCP 可通过 `--store` 指向同一独立库。命令行属于本机操作者权限范围，审批不能隔离拥有同一系统账户写权限的程序。

## 测试与评测

```sh
pnpm typecheck
pnpm test
node dist/aen.js abs list
node dist/aen.js abs smoke
node dist/aen.js abs report benchmarks/abs/example-synthetic.json
```

`abs template T01` 生成任务和评分器草稿，`abs validate FILE --formal` 检查正式运行所需的元数据。`check FILE` 校验单个 AEXP 对象，`pilot FILE` 对照本机库检查预注册。合成检查不能计为真实试验。当前版本不自动推断 H4 或 universal。详见 [ABS 准入要求](./spec/ABS-0.1.md)。

## 组件边界

`aen-codex` 仅连接本机私有库。通用 `aen-mcp` 保留两个工具，可另行指定 `--hub` 连接公开索引，务必与私人库分开使用。`aen-hub` 提供 verify、migrate、rebuild、serve，使用前需自行配置 PostgreSQL、签名贡献与授权公钥。本项目不会自动启动 Hub 或上传私有记录。

本仓库从 [dsh-akn-plugin](https://github.com/symmetryseeker/dsh-akn-plugin) 提取共享实现，保留 [来源与许可说明](./NOTICE)。DSH 安装、宿主适配、完整矩阵执行和协议一致性样本仍在原仓库维护。两者同源，不能当作两套独立协议实现。
