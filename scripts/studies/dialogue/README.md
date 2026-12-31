# 第 60 轮 · 对话交接的开发集检查

[冻结设计](../../../docs/study-60-plan.md) · [结果与限制](../../../docs/dialogue-study-60.md) · [数据锁](./inputs.json) · [假设与承诺](./design.json)

## 无网络复核

在已安装依赖的仓库根目录使用 Node 24、pnpm 和 Python 3.11 或更新版本。以下命令不会下载对话。

```sh
pnpm build
python -B scripts/studies/dialogue/check.py
node scripts/studies/dialogue/screen.mjs --verify
node scripts/studies/dialogue/screen.mjs --check
python -B scripts/studies/dialogue/audit.py
python -B scripts/studies/dialogue/figure.py
```

合成测试覆盖过去六句的截断、并列规则、未来隔离、输入相同的判定及检查时仅对 P 预测。Node 从已冻结的池大小重建完整顺序和上限。这里的机会、胶囊和修订摘要均为设计标识，未接入真实投递账本。独立 Python 程序只读取公开派生表，复算选择、逐池上限与证据值，无法单凭这些表证明原始预测正确。

## 从官方开发数据复现

来源为 Rastogi 等人的 [Schema-Guided Dialogue](https://arxiv.org/abs/1909.05855)，由 [Google 发布](https://github.com/google-research-datasets/dstc8-schema-guided-dialogue/tree/e852981ae34990f4358979625854259302feaa78/dev)，采用 [CC BY-SA 4.0](https://github.com/google-research-datasets/dstc8-schema-guided-dialogue/blob/e852981ae34990f4358979625854259302feaa78/LICENSE.txt)。本研究将开发对话按规范化全文摘要分割，提取服务帧，生成历史选择及判分记录。基于该数据发布的派生数据表沿用 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)。仓库不附原始对话。只需下载开发区，约 65 MB。下载脚本使用固定版本 URL，已有本地文件会先复用并校验。

```sh
python -B scripts/studies/dialogue/obtain.py
python -B scripts/studies/dialogue/prepare.py --check
python -B scripts/studies/dialogue/pilot.py --reproduce
node scripts/studies/dialogue/screen.mjs --check
python -B scripts/studies/dialogue/audit.py
```

第一条将原始文件放在忽略目录 `.work/sgd60/dev/`。其余步骤离线运行。脚本核验原始字节摘要、程序与方案的 LF 文本摘要、三份名册和逐行输出，拒绝覆盖冻结记录。官方训练和测试文件均不需要。

## 公开记录

- [choice.csv](./choice.csv) 每个选择帧有七行，按冻结顺序排列，`passed` 表示该按需规则是否匹配意图，`lag` 为历史话语距当前的轮次差，0 表示未读取。[pull.json](./pull.json) 保存按池等权的精确分数和胜者。
- [screen.csv](./screen.csv) 每个检查帧只有一行 P 结果。`offer_lag` 是提醒条件给出的候选位置，0 表示没有建议。`changed` 只比较说话方及截断文本，不代表真的送达、改变预测或获得收益。
- `pool` 和 `frame` 均为从 0 开始的分片内序号。每一段对话内的服务帧按原顺序排列。[bounds.json](./bounds.json) 中的均值以每池为单位，证据值使用自然对数。
