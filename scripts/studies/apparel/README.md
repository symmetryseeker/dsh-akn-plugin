# 第 51 轮复算 · 校准窗口的结论能迁移吗？

[预先登记的设计与数据承诺](https://github.com/symmetryseeker/dsh-akn-plugin/blob/e1065200e282c89b2c1236767e4bd2fb300394f0/docs/study-51-plan.md)

从仓库根目录运行。以下核验只用 Python 和 Node 标准库，保持 Python 断言开启。开发环境为 Python 3.12.0 与 Node 24.14.1。

```sh
python -B scripts/studies/apparel/test_rules.py
node scripts/studies/apparel/verify.mjs --blind
python -B scripts/studies/apparel/grade.py
node scripts/studies/apparel/verify.mjs
```

第一步含缺失答案、并列、查询顺序和跨窗口误差界的穷举测试。第二步直接枚举十种正确类别和十六个掩码，重建每个接收者的查询路径及选择，不读测试真值。第三步重算完整统计，包括逐池配对重抽区间。最后一步独立重算所有效用总和、逐池值、计数、单侧尾概率和校正，区间由 Python 核对。两种实现由同一项目编写，尚未获得外部机构复现。

## 从上游文件核查模型

[Han Xiao、Kashif Rasul 和 Roland Vollgraf 的 Fashion-MNIST](https://github.com/zalandoresearch/fashion-mnist) 原训练集 60,000 张、测试集 10,000 张。[论文](https://arxiv.org/abs/1708.07747)。只在明确给出 --fetch 时下载缺少的四个原始压缩文件到 .work/study51。也可手工放入该目录，去掉 --fetch。每个文件的 SHA-256 均须与 inputs.json 一致。未提交图像、数据库或本机配置。

```sh
python -B scripts/studies/apparel/split.py --fetch
node scripts/studies/apparel/upstream.mjs
```

独立的 JavaScript 实现从原始 IDX 重做分层、去重、划池、算法分配、训练集混合、像素变换、四种预测和校准标签核查。直接从训练集构造同伴记录，与回读摘要、封存的校准和测试预测逐一对照。它检验相同内容经普通拷贝也能重现这些预测，不能把收益归因于传输协议本身。可用 --inputs-only 只检查输入。

## 在隔离本地 AEN 中重跑

先按仓库说明安装依赖并构建 dist，预测使用 NumPy（原环境 2.4.6）。运行过 split.py 后执行以下命令。每个发件节点使用单独的临时数据库，已有的有效回执会被复用。若要完整重发，请使用全新检出目录。无模型服务调用。

```sh
node scripts/studies/apparel/exchange.mjs
python -B scripts/studies/apparel/forecast.py
```

每条卡片携带 32 个训练位置与核验类别。假定接收者可通过公共索引访问对应特征，卡片字节数不包含这些图像、MCP 封装与数据库。每次检查草拟、批准、检索、修订号、内容与读回标签。回执可能因临时库而不同，重复运行核对发送内容、包数、字节、条数与有序读回的摘要。forecast.py 从回读标签生成两个候选，对照冻结的预测及路由。登记与开封用的 --record、--freeze、--release 仅可创建新文件，复算时不应使用。

## 二进制布局

* cal.gz 与 test.gz 解压后均为无符号字节，依次为池、算法、流、流内位置和字段。校准形状为 100 × 4 × 4 × 32 × 4，字段为 P、T、S、校准类。测试形状为 100 × 4 × 4 × 20 × 3，字段为 P、T、S。
* labels.gz 解压后为 100 × 4 × 20 个测试类别，同池四个接收者共享。inputs.json 固定解压后的真值摘要。lock.json 固定封存文件本身的摘要。
* routes.json 按池、算法排序。asked 记录流号乘 32 加位置，masks 顺序为 G、F、M、F_all、M_all、T、S，低位对应低亮度流。每个掩码以 1 表示 S。
* results.json 的 pools 和 algorithms 存效用整数和。除以每池 320 或每算法 8,000，得到每千次效用。采用同一批样本做强对照，每项均计入 32,000 个判决。
