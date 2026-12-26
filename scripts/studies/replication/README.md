# 第十三轮 · 复核实验设计

[预注册方案](../../../docs/study-13-plan.md)包含研究假设、七组对照、主要终点和统计规则。[第一池用量](../../../docs/study-13-budget.md)只覆盖历史首答。尚无 CLINC150 测试成绩。使用 Node.js 24 和 Python 3.10+，从仓库根目录运行，Python 需启用正常断言。

## 离线校验

```sh
node --test scripts/studies/replication/check.mjs
python -B scripts/studies/replication/check.py
python -B scripts/studies/replication/power.py
node scripts/studies/replication/budget.mjs
```

前两条只使用合成单元测试。第三条用固定随机种子复算检验力，核对 `power.json`。模拟使用位压缩多项式加速符号翻转尾概率计算，对照[共享整数算法](../paired.py)验证。不同情景的数值不代表真实模型表现。

## 重新生成七组分配

```sh
python -B scripts/studies/replication/prepare.py
node scripts/studies/replication/route.mjs
```

首次运行下载 [Clinc 官方文件](https://github.com/clinc/oos-eval/tree/828f8093932c8fe6ca7936c3d2e52903b1c523de/data)，已有 `.work/study13/data_full.json` 和 `domains.json` 时只校验 SHA-256。所有原文、行号和标签保留在忽略目录。公开 `panel.json` 固定输入和划分，`schedule.json` 固定路由及顺序。已有文件不一致就停止，无需使用 `--freeze`。本地各文件分工如下。

| 文件 | 允许的用途 |
|---|---|
| `blind.json` | 仅匿名 ID、节点、消息、标签字典与分池，供离线路由和独立提示生成 |
| `keys.json` | 只由核对及评分进程持有。先按历史 ID 列表核对训练选择，正式测试封存后才能评价新题 |
| `membership.json` | 官方行号与匿名 ID 的对应关系，仅供审计 |
| `schedule.json` | 每个请求的节点、池、两种单邻居选择、七组命中及执行顺序 |

`prompts.mjs` 提供历史和测试共用的单题提示、输出解析和按输入复用。`buildCalls` 只接收当池的已读回经验记录，字段为 `uid, pool, text, guess, verified`。分片和集中检索在本地离线枚举，无法替代实际宿主读回日志。正式采集仍需连接四个宿主、从 AEN 收集封存回执、检查投递及成本、隔离评分文件和运行目录。不要把工作区作为模型可访问目录。不能用数据准备脚本代替真实预测。

## 采集边界

`run.mjs` 的位置参数依次为阶段、节点号、累计池数上限和服务地址。没有默认上限，不存在自动续跑。实际采集需要已配置的宿主、授权的模型服务和明确预算。运行中如出现 `.work/study13/PAUSE`，采集器在请求间暂停。节点锁防止并发重复采集，追加台账保存交付和失败记录。`seal.mjs` 按池核对训练历史，经隔离 MCP 读回，不读取测试答案文件。`combine` 模式要求全部 28 个池与公开封存摘要一致。测试阶段另外要求完整测试提示承诺。公开复算只使用以上离线命令。

## 后续模型实测计分接口

只有真实采集和审计完成后才创建 `.work/study13/observations.json`。根对象只包含以下三个键。

- `schedule` 保存公开 `schedule.json` 中同名摘要。
- `history` 是 12,544 个历史匿名 ID 到首答整数的映射。
- `responses` 是 5,096 个目标匿名 ID 到七组整数答复的映射，组名见公开路由承诺。150 为超范围，−1 为格式错误，−2 为耗尽传输重试。相同输入必须共用结果。

```sh
python -B scripts/studies/replication/analyse.py
```

此命令要求完整台账并输出 JSON。`positive` 表示顺序检验通过，`sensitivityPass` 只检查逐池剔除和超范围错误上界，不构成部署批准。`netBeforeOverhead` 未扣费用。脚本检查摘要、覆盖、输出范围和相同输入的一致性。模型身份、投递真实性、近重复诊断及成本需要在实验报告中另行核验。
