# 复算第 61 轮

[预登记](../../../docs/study-61-plan.md) · [结果与边界](../../../docs/probes-study-61.md) · [客户端离线分配器](../../../packages/client/src/probe-allocation.ts)

从仓库根目录运行。使用 Node 24、仓库锁定的 pnpm 依赖和 Python 3.12 标准库。以下核对不需要模型或网络。

```sh
pnpm build
node --test test/probe-allocation.test.mjs
node scripts/studies/probes/replay.mjs --check
python -B scripts/studies/probes/audit.py
python -B scripts/studies/probes/figure.py
git diff --exit-code -- assets/probes-61.svg assets/probes-61-dark.svg
```

全链条复验时另将[官方压缩归档](https://storage.googleapis.com/tff-datasets-public/shakespeare.sqlite.lzma)保存在本地的 `.work/study61/shakespeare.sqlite.lzma`。不要将其提交到仓库。准备脚本先核对压缩文件摘要，再在内存解析固定 SQLite 格式。预测程序核对分组、拟合、校准、调度和源文件的摘要，重算并逐字比较账本。以下命令不会覆盖已登记输出。

```sh
python -B scripts/studies/probes/prepare.py .work/study61/shakespeare.sqlite.lzma
python -B scripts/studies/probes/forecast.py .work/study61/shakespeare.sqlite.lzma
```

- `inputs.json` 固定版本、材料和各池长度，`schedules.json` 给出 65 份公开调度种子。每池连续使用同一随机数流安排两个方向。
- `ledger.jsonl` 每行一个方向。每格校准记录为总数、改对、改错。测试流每两个字符一项，首位十六进制数为排序可见分档，次位为事后评分用的两位状态，数值等于本地正确乘二再加同伴正确。每批第一项固定为共同探测。只有该项延迟后的得失可以更新分配器。账本没有文本、客户端名称或预测字符。
- `pools.csv` 每池一行，两个方向合计。净值列是尚未除以位置数的总和。每方向以竖线起始，按批拼接固定组和反馈组选中的槽位编号，对双向串计算 SHA-256 得到选择摘要。槽位从 0 起算。最后一列用于核对两种独立的选择实现。
- `summary.json` 保存主终点、删池范围、改判和成本。图中的探测与定向分账来自 `figure.py`，用于解释主分析，未重新拟合或选择模型。CI 从派生账本复验，不下载语料，不重抽调度。
