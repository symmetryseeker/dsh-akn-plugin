# AEN 公开题集交接研究 · 第 2 轮

[研究报告](../../../docs/handoff-study-02.md) · [ABS 评测规范](../../../spec/ABS-0.1.md)

这里测量模型交接时的上下文选择。实验只向推理服务发送公开题干、公开材料和据此生成的交接摘要。脚本没有连接用户的经验库、工具或外部动作执行器。每次作答使用新请求。

## 任务、材料与方法

- [OpenAI GSM8K](https://github.com/openai/grade-school-math/tree/3101c7d5072418e28b9008a6636bde82a006892c) 使用 test 划分。为保证交接条件下仍能保留原始提问，按末句问号和分句规则选出 1,215 个合格样例，再按固定种子散列排序取 32 题。题号为原始文件中从 0 起算的行号。只比较 `#### ` 后第一个数值，去千分位后按字符串匹配。[参考评分实现](https://github.com/openai/grade-school-math/blob/3101c7d5072418e28b9008a6636bde82a006892c/grade_school_math/dataset.py)
- [Stanford SQuAD 2.0](https://rajpurkar.github.io/SQuAD-explorer/) 使用 dev 划分。首批每篇文章最多取一个问题。第二批每篇各取一道有答案题、一道无答案题，排除全部已使用段落。保留原问题 ID。明确的 `NO_ANSWER` 映射为空串，按公开规则对多个参考答案取最大规范化精确匹配和词元 F1。[公开评分实现](https://github.com/huggingface/evaluate/blob/main/metrics/squad_v2/compute_score.py)
- 首批每题两个写入模型，每个摘要复用给两个接收者。V 仅原文，每个接收者每轮作答一次。S 仅摘要，P 原文加同一份标为建议的摘要，每个写入与接收组合分别执行。V 作为同题、同接收者、同轮次下的共享对照，在报告中按真实调用次数计数。
- 第二批只做跨模型交接，两个模型在每篇文章的两题上对调角色。接收端的上限从 64 调成 128 token。写入上限始终为 144，首批数学作答上限为 48。提示希望摘要不超过 45 个英文单词，超长摘要原样保留。
- 主检验按预先冻结的配对差值聚合。首批按题聚合，阅读题分有无答案重采样。复核批以文章为单位，同时保留每篇的两道题和全部重复。用 10,000 次有放回抽样计算百分位区间。在零假设下假定每个独立单位的差值符号可互换，动态规划穷举符号翻转的双侧概率，首批两个主检验用 Holm 校正。报告的区间为各自的未校正 95% 区间。[配对评测背景](https://aclanthology.org/2021.acl-long.179/) · [显著性检验方法](https://aclanthology.org/P18-1128/)

## 复算已有记录

使用 Python 3.12 和 Node.js 24，在仓库根目录执行。Python 脚本只依赖标准库，请保留默认的断言检查。数据、模型输出和用量只进入忽略的 `.work/study02` 目录。仓库本身不包含模型输出。完整实验包按相同目录结构存放复核材料。

```powershell
$study = 'scripts/studies/handoff-v2'
python -B "$study/test_study.py"
python -B "$study/plan.py" --fetch
python -B "$study/followup.py"
python -B "$study/analyse.py"
python -B "$study/confirm.py"
python -B "$study/figure.py"
python -B "$study/dashboard.py"
node "$study/test_dashboard.mjs"
```

`figure.py` 从两份 `results.json` 读取各组答对次数和总次数，重新生成仓库首页的[浅色图](../../../assets/handoff-study-02.svg)和[深色图](../../../assets/handoff-study-02-dark.svg)。

`--fetch` 只下载缺少的公开文件并比对固定摘要。如果本地已具备四份输入文件，可去掉这个参数完全离线运行。`analyse.py` 与 `confirm.py` 根据原始记录重建全部提示，检查每个提示的 SHA-256、模型角色、轮次、配对和重试条件，缺失或重复时停止。`audit.py` 从校验过的上游文件中只取评分函数，与独立实现逐条交叉检查。两份评分器的完整文件摘要记录在 `plan.py`。若上游文件更新，脚本会拒绝使用变更后的内容。

## 重新发起推理

此操作会消耗推理服务配额。在单独的全新工作副本中先运行测试及两条方案生成命令。把服务 HTTPS 地址设在 `GPUSTACK_BASE_URL`，密钥使用终端无回显输入或由进程环境提供 `GPUSTACK_API_KEY`。不要在命令行粘贴密钥。仅对自己生成或确认可信的输入运行。两个阶段分别有 2,048 和 700 条记录，各最多两次请求，不能从 token 数推算实际费用。

```powershell
node "$study/request.mjs" $env:GPUSTACK_BASE_URL run both
node .work/study02/check/request.mjs $env:GPUSTACK_BASE_URL run both
```

同目录重跑时按记录 ID 恢复，已完成记录不会重采样。默认每个模型两个并发请求，单次超时 30 秒，仅对临时服务异常重试一次。认证错误及连续服务失败会暂停。无效、截断和服务失败的作答保留在分母。两批都使用温度 0.5，客户端固定抽样和派题顺序，服务端采样随机种子与权重修订不可控。不要把重复请求解释为独立样本。

## 数据来源与使用范围

GSM8K 原题及答案来自 OpenAI grade-school-math。SQuAD 2.0 来自 Rajpurkar、Jia、Liang 与 Stanford NLP Group，原文材料出自维基百科，数据集按 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) 提供。实验执行了抽样、题干分段和模型摘要。原数据及相应衍生内容沿用各自上游许可。未将上游语料、参考评分器或推理回复打包进 AEN npm 产品。