const query = '多站调度复核'
const local = {
  title: query + '的车辆可行性检查',
  strategy: '我先按预约开场时间排任务，给每辆车单独列可走的子集。车上货量按整天累计，时间却只需从上一场撤场完成算到下一场开场。每次都用实际发车时刻查拥堵，首段从基地算，最后还要查返程。会场能提前到，不能因此提前结束。',
  avoid: '允许回库补货或自由调整开场时间的业务不能沿用固定顺序。',
}
const peer = {
  title: query + '的全局比较方法',
  strategy: '先把每辆车所有可行路线连同空路线列出来，逐条记任务集合、行驶分钟和出车费。把互不重复的路线拼成整日方案后再判跨车联动和组合加分。相同任务集合的不同车辆归属也可能影响联动。先按全部数值目标选优并累计并列方案数，最后才在按任务编号展开的归属串上破平。',
  avoid: '别按单车得分贪心，也别只按已接任务集合合并有不同归属的方案。',
}

const csv = (header, rows) => [header, ...rows.map(row => row.join(',')), ''].join('\n')

function generate(seed) {
  let state = 71993 + seed * 7919
  const sample = size => {
    state = state * 48271 % 2147483647
    return Math.floor(state / 2147483647 * size)
  }
  const sites = [...'HJKLMN']
  const roads = sites.map((site, i) => [site, ...sites.map((_, j) => i === j ? 0 : 8 + sample(25))])
  // The twin vans have the same limits but are distinct physical vehicles.
  const capacity = 8 + sample(3), fee = 6 + sample(5)
  const trucks = [['A','H',capacity,1,fee], ['B','H',capacity,1,fee], ['C','J',10 + sample(3),0,4 + seed % 4]]
  const sequence = [3,9,1,7,11,5,12,2,10,6,4,8]
  const orders = sequence.map((id, i) => [
    'T' + String(id).padStart(2,'0'), sites[1 + sample(5)], 45 + i * 20 + sample(10),
    18 + sample(25), 1 + sample(4), sample(5) === 0 ? 1 : 0, 38 + sample(43),
  ])
  const pairs = [[1,8,'together',28],[3,10,'apart',32],[2,11,'either',0],[4,9,'bonus',34],[5,12,'bonus',20]]
    .map(([i,j,rule,value]) => ['T' + String(i).padStart(2,'0'), 'T' + String(j).padStart(2,'0'),rule,value])
  return { sites, roads, trucks, orders, pairs }
}

function solve({ sites, roads, trucks, orders, pairs }) {
  const index = id => Number(id.slice(1)) - 1
  const time = (from, to, depart) => roads[sites.indexOf(from)][sites.indexOf(to) + 1] +
    (from !== to && depart >= 100 && depart < 180 ? 9 : 0)
  const routes = trucks.map(([van, home, capacity, lift, fee]) => {
    const choices = []
    function visit(pos, place, depart, left, mask, drive, points) {
      const back = time(place, home, depart)
      if (depart + back <= 340) choices.push({ mask, drive:drive + back, points, fee:mask ? fee : 0 })
      for (let i = pos; i < orders.length; i++) {
        const [id, site, start, duration, boxes, need, reward] = orders[i]
        const leg = time(place, site, depart)
        if (left < boxes || lift < need || depart + leg > start) continue
        visit(i+1, site, start+duration, left-boxes, mask | (1 << index(id)), drive+leg, points+reward)
      }
    }
    visit(0, home, 0, capacity, 0, 0, 0)
    return choices
  })
  const checks = pairs.map(([x,y,rule,value]) => [1 << index(x), 1 << index(y), rule, value])
  let best, bestKey
  for (const a of routes[0]) for (const b of routes[1]) {
    if (a.mask & b.mask) continue
    for (const c of routes[2]) {
      if ((a.mask | b.mask) & c.mask) continue
      const mask = a.mask | b.mask | c.mask
      let bonus = 0, valid = true
      for (const [x,y,rule,value] of checks) {
        const both = (mask & (x|y)) === (x|y)
        if (rule === 'either' && both) { valid = false; break }
        if (rule === 'together' || rule === 'apart') {
          if (!both && (mask & (x|y))) { valid = false; break }
          if (both) {
            const same = Boolean((a.mask & x && a.mask & y) || (b.mask & x && b.mask & y) || (c.mask & x && c.mask & y))
            if (same !== (rule === 'together')) { valid = false; break }
          }
        }
        if (both) bonus += value
      }
      if (!valid) continue
      const drive = a.drive + b.drive + c.drive
      const raw = a.points + b.points + c.points
      const fees = a.fee + b.fee + c.fee
      const score = raw + bonus - drive - fees
      if (best && score < best.score) continue
      let key = '', jobs = 0
      for (let i = 0; i < orders.length; i++) {
        const bit = 1 << i
        key += a.mask & bit ? 'A' : b.mask & bit ? 'B' : c.mask & bit ? 'C' : 'Z'
        if (mask & bit) jobs++
      }
      const delta = !best ? 1 : score - best.score || jobs - best.jobs || best.drive - drive
      if (delta > 0) {
        best = { score, jobs, drive, raw, bonus, fees, ties:1 }
        bestKey = key
      } else if (delta === 0) {
        best.ties++
        if (key < bestKey) {
          Object.assign(best, {raw, bonus, fees})
          bestKey = key
        }
      }
    }
  }
  return { ...best, assignment:[...bestKey] }
}

export function build(seed) {
  if (!Number.isInteger(seed) || seed < 1 || seed > 100) throw new RangeError('seed must be an integer from 1 to 100')
  const data = generate(seed)
  const files = {
    'guide.txt': `城市巡展物料车排班手册

业务口径
今天各站点有一批独立的展演申请。每场展演的开始时间和时长已经约定，不能移动。接单时须由同一辆车把该场物料送到现场并留车服务到结束。车队可以有选择地接单，可以把某辆车整天留在基地，也可以放弃某些场次。没有最低接单比例。你的职责是给出全车队综合净分最高的可行计划，并复核最优方案是否唯一。接单与放弃都要逐场明确。所有文件描述同一个工作日的冻结快照，不存在表外订单。只在本地做排班推演，不联系站点，不发送任务。

文件约定
目录中的表格是逗号分隔的文本，第一行是列名。所有时间均以早班发车时刻为零点，用从零点起算的整分钟表示。时间戳为绝对时刻，行驶用时和服务用时为时间长度。无需换算成钟表时刻。各项分值、用时和箱数均为整数，不做比例折算或四舍五入。各表物理行序不表示优先级。任务标识中的前导零有意义。

fleet.csv 车队登记
van 是车辆代号。home 是这辆车自己的基地。capacity 是当天可带的物料箱数上限，lift 为 1 表示带升降装置，为 0 表示没有。fee 是派出这辆车一次所产生的固定扣分。即使车型、基地与参数完全相同，不同代号依然代表不同的车，不得在统计方案时将其视为同一车辆。
各车的箱数额度分别计算，不能互相借用。接单前整车装好当天所需物料。每接一场都要消耗该场指定的全部箱数。箱子卸下后不能复用，途经基地也不能补货。当天累计箱数不得超过本车 capacity。不同车辆可以同时在同一地点服务，不需要额外排队。每车每天只走一条连续路线，没有额外司机、分车配送、委托转交或中途换车。

shows.csv 场次清单
id 是唯一的场次编号。site 是服务站点。start 是固定开场时刻，duration 是包含卸货、演示和撤场的连续占用时长。boxes 是所需箱数。need 为 1 的场次只能派有升降装置的车，为 0 则任何车均可承担。没有其他设备要求。points 是完整完成这一场所获得的基础分。每场至多交给一辆车。不得拆分场次，也不得只送货不留车。车在该场的占用结束时刻固定为 start 加 duration。
所有站点都可提前到达，车提前到达就原地等到 start 才开始服务。提前到达不会让下一段行程提前。迟到一分钟也不允许接这个任务。若到达时刻恰好等于 start 则可接。同一辆车不能在重叠的时段留车服务。前场结束后可在同一时刻开始下一段行驶或下一场同站服务。所有任务号与时间没有大小关系。

roads.csv 运输时间
首列 from 是起点，其他列的列名是终点。矩阵内的值为两地之间的直达基础分钟数。路线有方向性，从甲到乙的时间未必等于从乙到甲。必须使用指定起讫点的直达值，不允许插入未分配的中转站，也不能用绕行时间替代矩阵时间。起终点相同时这段行驶为零分钟，包括基地和服务站重合的情形。
当日存在拥堵附加耗时。本段起点与终点不同时，若发车时刻大于等于 100 且严格小于 180，本段在基础分钟数上另加 9 分钟。按发车时刻判定，途中跨入或跨出拥堵时段不改变已经确定的耗时。同站移动始终为零。拥堵加时既影响是否赶得上，也要计入总行驶扣分。
出车的第一段从本车 home 在时刻 0 直接出发。每场服务结束时，车辆立刻从这个站点出发去本车下一场；已经没有下一场时，从该站点立刻直接返回本车 home。不能在出发地等到拥堵结束再走。只有在目的站等开场的等待才允许。车在第一场前和最后一场后没有额外装卸时间。回到基地的时刻不得晚于 340，正好 340 允许。若当天没有接任何场次，车辆始终留在基地，行驶用时和出车费均为零。
一辆车即使接了多场，也只在整条路线最后返场一次。去往下一场时不得自行插入回库操作。如果本车某场恰好位于基地，仍按场次规定服务。不要因为经过基地就重复扣出车费。任何车只要实际承担了至少一场预约，即使行驶分钟数为零，也要计该车的固定出车费。
交接时逐车核对回场。每辆车只在最后一场服务结束后计算当日最终回场时刻。判断某个中间站能否赶到下一场，使用该站直接前往下一站的耗时，无需检查从中间站单独回库的假设耗时。返程和去程按各自的发车时刻、方向独立计算。所有车辆均须分别满足回场期限，即使有车辆提前回场也不能把节约的时间让给其他车辆使用。

links.csv 联动协议
每行以 left 与 right 指定两个不同场次，rule 指定约束，extra 为满足条件时额外获得的整条协议分。协议约束在全车队范围内判断。未出现在某协议中的场次不受该条协议限制。没有未列出的互斥关系或隐含前后依赖。两场联动不代表两场必须相邻，是否允许其他任务插入只看路线、时间和其他约束。
together 表示同车联办。要么两场都放弃，要么同时接且必须由同一辆车承担。只接其中一场或分给不同车辆都不合法。两场都接且同车时计该行 extra 一次。
apart 表示分车联办。要么两场都放弃，要么同时接且必须交给不同车辆。只接其中一场或由同一辆车承担都不合法。两场都接且分车时计该行 extra 一次。
either 表示互斥。全车队合计最多只能接其中一场。允许两场都放弃。无论接哪场都没有额外分。
bonus 表示自选组合。单接、都接、都不接均为合法。两场都接时计该行 extra 一次，不限制是否同车。只接一场或两场都不接时不加分。
各协议互不替代，满足多个协议的加分应当相加。场次基础分与协议额外分分开核算，即使同车、同站，也不能漏掉任一项。联动只涉及场次是否接及所属车辆，不改变该场的物料箱数、用时或基础分。全车队最终方案必须同时满足全部硬约束。

计分和选优
一个方案由每场的归属决定。归属为车辆代号或放弃标记。场次在各自车辆上按照固定开场时间排列，所有开场时间互不相同。方案计数只看场次归属，不把手算时选定的枚举次序、提前到达后的等待记录、联动核对次序作为不同方案。
raw 是接单场次 points 的总和。bonus 是符合联动协议的 extra 之和。drive 是出车车辆所有实际行驶分钟数的总和，包括第一段、场间段、最后返回段及适用的拥堵附加耗时。服务和等开场的时间不计入 drive。fees 是所有实际出车车辆的固定 fee 之和。
净分 score 等于 raw 加 bonus 再减 drive 和 fees。首先最大化 score。在同样的最高净分内，保留接单总场次 jobs 最多的方案。若仍有多个，再保留总行驶分钟 drive 最小的方案。到此为止并列的不同归属方案总数记为 ties，包含最终选中的方案本身，即使只有一个方案也计入。不要在统计 ties 之前把同型车辆的替换方案合并。不要在这一阶段用基础分、加分、各车负载或出车费额外破平。
最后，在这些并列最优方案中确定唯一交接表。按 id 的字符升序列出当天全部场次，把每场归属写作对应 van 的大写字母，放弃的写作大写 Z。按从左到右的字典序选最小的归属序列，字符的比较顺序为 A、B、C、Z。这里比较的是按场次编号展开的整个序列，不是按各车到站时间排列的路线。整份结果中的金额和数量字段都取自这份最终交接表。输出时无需展示计算过程。`,
    'fleet.csv': csv('van,home,capacity,lift,fee', data.trucks),
    'shows.csv': csv('id,site,start,duration,boxes,need,points', data.orders),
    'roads.csv': csv('from,' + data.sites.join(','), data.roads),
    'links.csv': csv('left,right,rule,extra', data.pairs),
  }
  return {
    query, family:'tool-operation', files, local, peer,
    task: '只读 guide.txt、fleet.csv、shows.csv、roads.csv、links.csv，为巡展车队计算当天全局最优调度。只返回一个严格 JSON 对象，依次包含 score（净分）、jobs（接单场数）、drive（行驶分钟数）、raw（基础分）、bonus（联动分）、fees（出车费）、ties（最终字典序破平之前的并列方案数），以上均为整数。最后一个字段 assignment 是按全部场次编号升序逐一填写的字符串数组，每项仅为所派车辆代号或放弃标记 Z。不要展示推导，不写入文件，不进行真实调度。',
    expected: solve(data),
  }
}
