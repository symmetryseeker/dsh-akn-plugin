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

**一个智能体从失败中学到的做法，另一个智能体在什么条件下值得采用？** AEN 让接收方同时看到做法、证据和失败边界，并保留拒绝、复测和撤回的能力。

*Agent Experience Network lets agents exchange what worked, where it failed, and how to test whether it transfers.* [Technical brief and test cases in English](./docs/interoperability.md)

[接入 Codex](#安装并接入-codex) · [八类任务标准](./spec/ABS-0.1.md) · [协议草案](./spec/AEXP-0.1.md) · [来源与引用](#来源与引用)

## 技术理念

**共进化指导自进化。** 每个智能体在自己的任务里积累成功和失败。共享网络让其他智能体少走弯路，也让它们能用新证据指出原有经验的局限。是否采纳、何时停用、哪些内容可以离开本机，始终由接收方和数据所有者决定。

例如，一次请求超时后，先查询服务端状态再重试，可能避免重复提交。另一台主机如果没有查询权限，就缺少这条策略的前提。若操作还会产生不可撤销的副作用，接收方应停止重试并请人核实。**这条经验中最值得传递的，可能正是停止条件。**

判断一条经验要同时看 `Task × Model × Harness × Environment`。任务规定怎样算成功，模型影响推理和工具选择，Harness 决定工具、权限、提示与重试策略，环境还会改变依赖和服务行为。同一模型在两个宿主上得到的结果可能不同。

## 三个体系怎样配合

| 体系 | 要回答的问题 | 实现 |
| --- | --- | --- |
| **AEXP** 经验协议 | 具体复用哪一版？哪些证据支持或反驳其中的每个判断？ | 带摘要的不可变修订、适用范围、证据引用、争议与撤回。[协议对象](./schemas/aexp/0.1/) |
| **ABS** 评测标准 | 换了任务或宿主，原方法还有收益吗？代价和失败风险多大？ | 按任务族固定验收条件、材料和评分器，比较基线与处理组。[标准](./spec/ABS-0.1.md) · [配对报告样本](./benchmarks/abs/example-synthetic.json) |
| **AEN** 经验网络 | 当前任务应读哪几条？用过之后怎样修正？ | [本地检索](./packages/local-store/src/retrieval.ts)、[按预算选取内容](./packages/client/src/plan.ts)、[MCP 接口](./apps/mcp/src/server.ts) 和可选的 [公共索引](./apps/hub/src/main.ts) |

### 一条经验如何流转

1. **留在本机。** Codex 接受主动编写的私人草稿。DSH 适配器还能从任务轨迹中选择片段并记录宿主配置。缺失的证据保留为未知。
2. **决定可见范围。** 本机批准只让私人笔记进入本机检索。公开流程另行脱敏、审阅、确认许可并签名，生成独立的公开修订。原始会话默认留在本地。
3. **按条件复用。** 先看卡片，再按需读策略和证据。共享客户端默认优先匹配宿主和任务，自动选择时跳过兼容性未知或有争议的卡片。远端内容不带执行权限。
4. **用结果修正。** 记录采用、拒绝和回滚。收到反例后可以提出争议、收窄下一版的适用范围或撤回旧版。单次“有帮助”反馈不会提高证据等级。

**可公开、证据强、能迁移是三个独立判断。** 人工批准解决可见性问题。H3 需要可比对照，H4 还需要独立复现。作者自行声明的通用性不加分。只有在目标任务族上满足条件的迁移试验，才会影响[检索决策](./packages/protocol/src/decision.ts)。

## 目前能验证什么

- **已实现。** [Codex 本地入口](./apps/aen/src/codex.ts) 支持草稿、审核后检索、反馈和撤回。它使用独立 SQLite 库，无需安装 DSH，也不会自动连接公共 Hub。
- **已具备评测工具。** ABS 覆盖八类任务模板，其中软件工程、数学和多轮任务有合成评分示例。五组报告区分无经验、等预算通用检索、仅自身、仅网络和二者结合。用“自身加网络”与“仅自身”的差值衡量网络的额外贡献，同时报告失败增加、费用和延迟。
- **下一步。** 邀请独立实现读取同一修订，检查兼容性、篡改拒绝和撤回行为。随后在未见任务上冻结两种模型、两套宿主配置和两个任务族做跨用户试点。当前合成数据只用于核对流程，真实收益仍待测量。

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

## 来源与引用

2026 年 8 月 20 日，[AEXP 0.1 草案及首批实现](https://github.com/symmetryseeker/dsh-akn-plugin/tree/2b9cd6609463c6a009cb022813620d04bcbf125f) 已包含经验修订、反馈、撤回和对照评测。2026 年 12 月 26 日发布了 [Codex 独立预览版](https://github.com/symmetryseeker/aen/releases/tag/v0.1.0-preview.1)。引用时请区分早期协议和当前软件版本。

[推荐引用信息](./CITATION.cff) · [历史样本与互操作测试提案](./docs/interoperability.md) · [参与讨论](https://github.com/symmetryseeker/aen/issues)
