// Cold-start fixture. Only the public batch sheets are needed to solve it.
const query = '薄膜回料复核'
const local = {
  title: query + '交班时的盘点方法',
  strategy: '我会按批次号排好生产单，单独记一列班间移交后的槽存量、一列清线后的读数和一列完工读数。先看维护标记再判断回切。清线可能先把设备推过温限，不能只看完工后降下来的温度。最后一批和停机切换分开核账。',
  avoid: '只适用于批次不可重排、回料和温度逐步结算的生产线。',
}
const peer = {
  title: query + '的状态归并和峰值破平',
  strategy: '把批次进度、槽存量、温度和最近配方历史相同的前缀归在一起。若还要按峰值破平，直接留下当前峰值较低的一条会少算并列路径，后面的高峰能抹平原有差异。我会逐轮确定峰值上限，每轮从班初重算，固定已经选定的上限。最后在全部最优上限内只比可累加的目标，同分累加前缀数量并保留按工艺偏好排序最小的前缀，停机费算完再跨终态合并。',
  avoid: '不能只保留最终代表路径来估算总数，也不要按字母自然顺序替代车间的配方偏好。',
}

// Internal digits follow the plant's preference order.
const codes = 'BCA'
const recipes = [[-2,2], [0,-2], [2,3]]
const csv = (header, rows) => [header, ...rows.map(r => r.join(',')), ''].join('\n')

function generate(seed) {
  let x = 18253 * seed + 39071
  const draw = n => {
    x = x * 48271 % 2147483647
    return Math.floor(n * x / 2147483647)
  }
  const fees = [...codes].map((_,i) => [...codes].map((_,j) => i === j ? 0 : 1 + draw(3)))
  const lots = []
  // The neighboring line borrows or deposits a unit and reverses it next batch.
  let flow = 0
  for (let i = 1; i <= 50; i++) {
    flow = i % 2 ? draw(3) - 1 : -flow
    const fan = draw(3)
    const stop = [12, 26, 39].includes(i) ? 1 : 0
    const blocked = draw(9)
    const pay = [8 + draw(6), 5 + draw(5), 8 + draw(6)]
    lots.push({ i, flow, fan, stop, skip: blocked === 0 ? 0 : blocked === 1 ? 2 : -1, pay })
  }
  return { lots, fees }
}

// Phase one fixes the smallest heat ceiling among highest-net schedules.
// Phase two fixes the inventory ceiling afresh under that heat limit. Counting
// is safe only on the final pass, where no ranking term is a running maximum.
function solve({ lots, fees }) {
  const pack = (qty, heat, older, last) => ((qty * 9 + heat) * 3 + older) * 3 + last
  function pass(phase, hotLimit, fillLimit) {
    const counting = phase === 2
    let frontier = new Map([[pack(4,0,1,1), {
      qty:4, heat:0, older:1, last:1, net:0, cost:phase === 1 ? 4 : 0, count:1, path:'',
    }]])
    function merge(map, key, row, score, cost, choice, qty, heat, older) {
      const prior = map.get(key)
      if (prior && (prior.net > score || (prior.net === score && prior.cost < cost))) return
      const path = counting ? row.path + (choice < 0 ? '' : choice) : ''
      if (prior && prior.net === score && prior.cost === cost) {
        if (counting) {
          prior.count += row.count
          if (!Number.isSafeInteger(prior.count)) throw new Error('plan count exceeds exact range')
          if (path < prior.path) prior.path = path
        }
        return
      }
      map.set(key, { qty, heat, older, last:choice, net:score, cost, count:row.count, path })
    }
    for (const lot of lots) {
      const next = new Map()
      for (const row of frontier.values()) {
        const last = lot.stop ? 1 : row.last
        const older = lot.stop ? 1 : row.older
        const stock = row.qty + lot.flow
        const cooled = lot.stop ? 0 : Math.max(0, row.heat - lot.fan)
        if (stock < 0 || stock > fillLimit) continue
        for (let mode = 0; mode < 3; mode++) {
          if (mode === lot.skip || (mode !== 1 && last === mode && older === mode)) continue
          const rinse = mode === older && mode !== last ? 1 : 0
          const during = cooled + rinse
          const [change, load] = recipes[mode]
          const qty = stock - rinse + change
          const heat = Math.max(0, during + load)
          if (stock < rinse || during > hotLimit || qty < 0 || qty > fillLimit || heat > hotLimit) continue
          const net = row.net + lot.pay[mode] - fees[last][mode] - 2 * rinse
          const cost = phase === 0 ? Math.max(row.cost, during, heat)
            : phase === 1 ? Math.max(row.cost, stock, qty)
            : row.cost + rinse
          merge(next, pack(qty, heat, last, mode), row, net, cost, mode, qty, heat, last)
        }
      }
      frontier = next
    }
    const final = new Map()
    for (const row of frontier.values()) {
      if (row.qty === 4 && row.heat <= 3)
        merge(final, 0, row, row.net - fees[row.last][1], row.cost, -1, row.qty, row.heat, row.last)
    }
    return final.get(0)
  }
  const hot = pass(0, 8, 12)
  const fill = pass(1, hot.cost, 12)
  const winner = pass(2, hot.cost, fill.cost)
  if (hot.net !== fill.net || hot.net !== winner.net) throw new Error('inconsistent optimization passes')
  const selected = [...winner.path].map(d => codes[Number(d)]).join('')
  const gross = lots.reduce((sum, lot, i) => sum + lot.pay[Number(winner.path[i])], 0)
  let changes = 0
  for (let i = 0; i < selected.length; i++) {
    if (selected[i] !== (i === 0 || lots[i].stop ? 'C' : selected[i-1])) changes++
  }
  if (selected.at(-1) !== 'C') changes++
  return {
    net:winner.net, heatPeak:hot.cost, stockPeak:fill.cost, rinses:winner.cost,
    ties:winner.count, gross, changes, plan:selected.match(/.{10}/g),
  }
}

export function build(seed) {
  if (!Number.isInteger(seed) || seed < 1 || seed > 100) throw new RangeError('Expected a seed from 1 to 100')
  const data = generate(seed)
  const order = [2,0,1]
  const files = {
    'guide.txt': `包装薄膜试生产线交班复核单

本班订单已经固定，不能交换顺序，不能跳批或拆批。每批都必须从当批允许的配方中选且仅选一种完成生产。同一配方可以在不同批次重复使用，具体限制见下文。整班只运行一条生产线。所有数字都是车间使用的整数记账单位，不做取整或比例换算。这里只推演可行的计划，不向设备发送任何操作。

文件
batches.csv 的 batch 是批次号，按十进制整数从小到大生产，最早一批是 1，最后一批是 50。文件合并了不同登记台的导出数据，物理行序不代表生产顺序。
flow 是批前与邻线交接回料的净变化，正数表示移入本线的回料，负数表示移出。fan 为本次批前冷却量。service 为 1 表示本批前有定期维护，为 0 表示没有。blocked 是本批唯一禁用的配方代号，横杠表示没有额外禁用。其余三列 A、B、C 为本批采用对应配方的毛分，每行只取实际配方对应的一列。批前定期维护不占生产批次，维护所在的那一行仍须正常生产。
recipes.csv 给出各配方生产完成时给槽存量带来的净增量 stock_delta 和给设备温度带来的净增量 heat_delta。负数表示消耗回料或使设备降温。增量按表中数值直接加到读数上，不要根据毛分另行调整。
switch.csv 是常规换配方的扣分表，from 是旧配方，列名是新配方。切换有方向性，去程和回程的扣分未必相同。主对角线为零。表中费用只影响得分，不直接改变槽存量或温度。临时清线的影响与本表分开计算。

开班与边界
本班开始时，回料槽存量为 4，设备温度为 0。开班时用于判断换料和连续使用的配方历史按从旧到新记为 C、C。这两次历史只是初始条件，不计入本班计划、产量、毛分、切换次数或清线次数。
回料槽存量在所有读数点都要处于 0 到 12 之间，含两端。槽存量不能靠截断修正。回料不足或槽满溢出均会使整份计划不可行。
温度的有效范围为 0 到 8，含两端。凡是降温步骤会让温度低于 0 的，读数取 0，不能把多余的冷量留给后续步骤。超出温度上限则视为计划不可行，即使同一批内的下一步骤能降温也不例外。
存量峰值和温度峰值都按整班所有读数点各自的最大值计算，包括开班的初始读数。每次批前维护完成、交接回料完成、冷却完成、临时清线完成、生产完成后均有读数。任何读数点违反上限或存量下限均不可行，不能只检查批末。即使后续维护把温度清零，也不撤回此前出现的峰值。

每一批必须依次经历以下阶段
第一阶段是定期维护。service 等于 1 时立即把当前温度置为 0，并把用于判断后续操作的配方历史重设为 C、C。回料槽的当前存量保持原值。它不产生任何扣分、普通切换或临时清线次数，不会清空已累计的毛分或重置往期峰值。service 等于 0 时完整继承上一批的槽存量、温度和配方历史。
第二阶段是交接和冷却。当前槽存量加上本行 flow，随即检查槽存量边界并更新峰值。然后从当前温度减去 fan，负值按温度下限规则归零。交接和冷却都不能推迟，二者均不影响配方历史。
第三阶段是选配方。配方必须符合本行 blocked 的限制。此外，A 和 B 各自不得连续使用三次，即若维护后的有效历史中最近两次都是 A，本批不得再选 A。连续 B 同理。C 是平衡配方，允许连续使用任意次。不同配方混用不会触发这个连续限制。
第四阶段是切换和临时清线。先把有效历史中的最近一次配方作为旧配方，以本批所选配方作为新配方，查 switch.csv 计入当批常规切换扣分。新旧不同时，累计普通切换次数加一次；相同时不加。紧接着判断是否须临时清线。若本批配方等于有效历史中较早一次的配方，且不等于最近一次的配方，则属于隔批回切，必须临时清线。所有配方都服从这一规则，包括回切到 C。即使较早的配方来自初始化的 C、C 也照算。其他情况不得自行安排临时清线。
每次临时清线恰好消耗 1 单位回料、使温度升高 1、额外扣 2 分，同时清线次数加一次。清线后的中间读数需立即检查边界并更新峰值。不能使用本批生产完成后才会得到的回料支付清线消耗。临时清线不会改变配方历史，它也不会免除本批的普通切换费。
第五阶段是生产。基于第四阶段结束的读数，同时加上对应配方的 stock_delta 和 heat_delta，温度应用下限规则，然后记录读数并检查上限和槽存量下限。计入本批该配方的毛分。最后将配方历史向前滑动，原来最近一次配方成为较早一次，本批配方成为最近一次。除了定期维护和这个批末更新，没有其他步骤会改写历史。

停机交接
最后一批完成后，回料槽存量必须恰好为 4，设备温度必须不超过 3。满足这两项条件的计划还需要把设备从最后使用的配方调整回 C。按 switch.csv 追加这一步的常规切换扣分，从非 C 切到 C 时普通切换次数也要增加一次。停机调整不属于生产批次，不触发隔批回切的临时清线，不改变槽存量或温度，不新增毛分，不能靠停机调整修复不合格的交接读数。

选优与并列
毛分总和减去所有常规切换扣分，再减去所有临时清线额外扣分，就是净分。优先选择净分最高的可行整班计划。净分相同时，选择整班温度峰值较小的。前两项都相同时，选择整班槽存量峰值较小的。上述三项完全相同时，选择临时清线次数较少的。只有这四项是数值选优指标。毛分总和、普通切换次数、最后一批结束时的温度都不参与进一步破平。
统计完成上述四级数值选优后仍并列的计划总数。完整配方序列有任意一批不同就算不同计划。即便最终读数完全相同也要分别计数。只存在一个最优方案时总数记为 1。不取模，不按结算过程重复计数，不按维护段拆成多份独立计划。
最后用车间的配方偏好确定唯一交接方案。对并列计划按批次先后逐项比较，在最早出现差异的那一批，B 优于 C，C 优于 A。选择按这一偏好顺序最靠前的完整序列。不能按英文字母的自然顺序，也不能按文件物理行序比较。所有附加核算值都取该最终交接方案。`,
    'recipes.csv': csv('mode,stock_delta,heat_delta', order.map(i => [codes[i], ...recipes[i]])),
    'switch.csv': csv('from,A,B,C', order.map(i => [codes[i], ...order.map(j => data.fees[i][j])])),
    'batches.csv': csv('batch,flow,fan,service,blocked,A,B,C',
      [...data.lots].sort((a,b) => a.i % 7 - b.i % 7 || b.i - a.i).map(lot => [
        lot.i, lot.flow, lot.fan, lot.stop, codes[lot.skip] ?? '-', ...order.map(j => lot.pay[j]),
      ])),
  }
  return {
    query, family:'tool-operation', local, peer, files,
    task: '只读 guide.txt、batches.csv、recipes.csv、switch.csv，按交班规范找出全局最优配方计划。只返回严格 JSON 对象。依次输出整数字段 net（净分）、heatPeak（温度峰值）、stockPeak（槽存量峰值）、rinses（临时清线次数）、ties（数值指标全部破平后的并列计划数）、gross（最终方案的毛分总和）、changes（含停机的普通切换次数）。最后输出 plan，按批次升序把配方代号直接连写，每十批一段，组成五个长度为十的字符串的有序数组，不含空格或分隔符。不写入文件，不实际操作设备。',
    expected: solve(data),
  }
}
