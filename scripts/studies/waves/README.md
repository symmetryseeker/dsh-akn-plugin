# 复算第 64 轮

[计数前的公开方案](https://github.com/symmetryseeker/dsh-akn-plugin/blob/b18b32a7ee0c6defa0d80fff746f0503e04c8014/docs/study-64-plan.md) · [结果与成本边界](../../../docs/waves-study-64.md) · [调度器](../../../packages/client/src/review-waves.ts)

在仓库根目录运行。离线核对使用 Node 24、仓库锁定的 pnpm 依赖和 Python 3.12 标准库，CI 不下载模型记录。

```sh
pnpm typecheck
pnpm build
node --test test/review-waves.test.mjs test/weighted-review.test.mjs
node scripts/studies/waves/run.mjs --check
python -B scripts/studies/waves/audit.py
python -B scripts/studies/waves/figure.py
git diff --exit-code -- assets/waves-64.svg assets/waves-64-dark.svg
```

如需从五份公开文件重新构建，以下额外步骤使用 PyArrow 24.0.0。命令会按需下载已经固定版本的 Open LLM Leaderboard v1 五样例记录，核对摘要、题目、完整提示、样例数、近重复分组和答案一致性，再与现有合票记录比较。原始压缩数据只放在忽略目录。

```sh
python -B scripts/studies/waves/prepare.py .work/study64/rebuild
```

## 核对内容

- `inputs.json` 固定官方归档的 URL、校验值、分组顺序与大小、两代调度器、预处理程序和执行器。训练、留出都按题组排列。
- `panels.json` 每项三个整数。第一项五个位表示对应模型的选择是否不同于模型 0，第二项五个位表示两项分差是否达到 ln(2)，第三项表示正确选项是否不同于模型 0。最低位对应模型 0。没有题面、选项正文、原始答案字母或输出文本。
- `traces.csv` 每行代表一个题目与接收者。模型编号从零开始，按输入文件中的顺序。serial 逐位列出同伴编号，waves 用竖线分隔连续批次。串行对照的强制核验也同时读完四票。decision 是相对模型 0 的同答位。复核器只在确定每批请求后得到与已读槽位是否同答的信息。
- `audit.py` 独立从本地得分加保护量减对手得分的差值出发。若差值不小于剩余权重上限，本地已确定。若严格小于剩余上限的负值，则对手已确定。其余情况递归枚举下一票的两种答案和两种档位，求最短可停距离，重建每批请求及全读答案。再按 32 组读取单价和 32 组延迟计算完整网格。`summary.json` 的 grid 单位为一整个固定面板的对照成本减 B 成本，正数表示 B 较省。
- `figure.py` 从审计汇总重建浅色和深色图像。执行器和复算程序共享归档，不能算作不同实验样本。

## 离线接口

先由可信宿主按[第 63 轮接口约定](../short-circuit/)建立冻结的五方计划。调用 `new CertifiedReviewWaves(plan)`，每轮执行 `step(activeScope, replies)`。第一次 replies 为空。如果返回 `read`，宿主只能请求列出的槽位，且应在读取前复查权限。收到整批后按请求顺序确定与已知槽位的同答关系，再提交完整回复。即使真实回复乱序，也不改变批内处理顺序。范围变更时传新摘要或 null。预算无法支持任何确定答案的路径时直接暂缓。撤权、错位、缺失和失败不得按已完成处理。本实现不访问外部服务。
