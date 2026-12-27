# AEN 11 · 独立解题与历史迁移

[实验报告](../../../docs/chronicle-study-11.md) · [实验方案](../../../docs/study-11-plan.md)

从仓库根目录运行。离线复算只需 Node.js 24 和 Python 3.10+ 标准库，无需登录、密钥或安装项目依赖。

```sh
node scripts/studies/chronicle/replay.mjs
python -B scripts/studies/chronicle/analyse.py
node scripts/studies/linked.mjs
```

- `replay.mjs` 核对第十轮归档责任与原答、历史摘要、封存请求、路由、送达记录、格式和逐题判分。只保留清洗后的短经验与标准化选择。公开回放不能重新认证远端模型身份。
- `analyse.py` 检查统计量及公开数据文件的摘要。`linked.mjs` 从第十一、十二轮逐题表独立重建共享记录的连通分量，并在 1、1.5、2 三种退步代价下检查建议。`--write` 仅供明确重建派生文件时使用。
- `python -B scripts/studies/chronicle/figure.py` 从已发布的统计生成浅色及深色 SVG。

## 重建检索与请求

安装 Python `pyarrow` 并允许下载[固定版本的 AI2 语料](../science/prepare.py)。文件保存在被忽略的 `.work`。以下命令不调用模型。准备脚本使用已发布的封存摘要，不修改私人库或本机封存。

```sh
python -B scripts/studies/chronicle/prepare.py --rebuild
node scripts/studies/chronicle/replay.mjs --rebuild
```

它重新抽样、重建原始提示、删除目标金标再次生成请求并核对摘要。研究者本机另可使用 `--full` 核对未提交的原始实验台账。`run.mjs`、`seal.mjs`、`exchange.mjs` 与 `route.mjs` 记录实际采集流程，依赖本机 CLI、模型服务及隔离实验库。重新调用模型会产生费用，并可能得到不同答复。
