// Fixed synthetic snapshots. The oracles consume only the tables shown to the
// operator. Neither the answer nor the task varies with the memory condition.
function csv(header, rows) {
  // Export order differs from event order.
  const shuffled = [...rows.filter((_, i) => i % 2).reverse(), ...rows.filter((_, i) => !(i % 2))]
  return [header, ...shuffled.map(row => row.join(',')), ''].join('\n')
}

function table(text) {
  const [header, ...rows] = text.trim().split('\n')
  const names = header.split(',')
  return rows.map(row => Object.fromEntries(row.split(',').map((v, i) => [names[i], /^\d+$/.test(v) ? Number(v) : v])))
}

const cmp = (a, b) => a < b ? -1 : a > b ? 1 : 0
const card = (title, strategy, avoid) => ({ title, strategy, avoid })

function scenario(index, holdout, layout, query, task, files, solve, local, peer) {
  return {
    id: 'ops-' + index + (holdout ? '-h' : '-d'),
    split: holdout ? 'holdout' : 'discovery', layout, family: 'tool-operation', query,
    task: task + '只读这些文件，给出计划，不修改文件、不实际操作。只返回指定字段组成的 JSON 对象，列表均为字符串数组，空列表写 []。',
    files, expected: solve(files), local, peer,
  }
}

// A picker can split a complete order across bins but cannot reserve a partial order.
function picking(files) {
  const bins = table(files['bins.csv']).filter(b => b.state === 'open' && b.expiry > 15)
    .sort((a, b) => a.expiry - b.expiry || cmp(a.bin, b.bin))
  const changes = new Map(table(files['movements.csv']).filter(e => e.seq > 100 && e.seq <= 120)
    .map(e => [e.move, e]))
  for (const b of bins) {
    let units = b.onhand - b.reserved - b.buffer
    for (const move of changes.values()) if (move.bin === b.bin) units += move.add - move.take
    b.free = Math.max(0, units)
  }
  const orders = table(files['orders.csv']).filter(o => o.state === 'ready')
    .sort((a, b) => b.priority - a.priority || a.due - b.due || cmp(a.order, b.order))
  const pick = [], hold = [], verify = []
  for (const order of orders) {
    const sources = bins.filter(b => b.sku === order.sku && b.free)
    if (sources.reduce((n, b) => n + b.free, 0) < order.qty) {
      hold.push(order.order)
      continue
    }
    let need = order.qty, used = 0
    for (const bin of sources) {
      const n = Math.min(need, bin.free)
      pick.push([order.order, bin.bin, n].join('/'))
      used++
      bin.free -= n
      need -= n
      if (!need) break
    }
    if (used > 1) verify.push(order.order)
  }
  return { pick, hold, verify, remaining: bins.reduce((n, b) => n + b.free, 0) }
}

function warehouse(h) {
  const lots = [
    ['B08','red',17,10,3,1,'open'], ['B03','red',17,9,1,2,'open'], ['B05','red',24,8,2,1,'open'],
    ['B01','red',15,30,0,0,'open'], ['B06','blue',21,14,5,1,'open'], ['B04','blue',18,10,3,1,'open'],
    ['B07','blue',16,19,1,0,'frozen'], ['B02','gold',20,6,2,2,'open'], ['B09','gold',23,5,2,1,'open'],
  ]
  const deltas = [
    [100,'V00','B08',9,0], [101,'V01','B08',0,h ? 3 : 1], [103,'V02','B03',h ? 0 : 2,h ? 2 : 0],
    [106,'V03','B06',0,2], [108,'V04','B04',h ? 4 : 1,0], [112,'V05','B02',0,3],
    [116,'V06','B07',8,0], [119,'V07','B05',h ? 4 : 1,0], [120,'V08','B09',h ? 3 : 1,0],
    [121,'V09','B03',12,0],
  ]
  const demand = [
    ['P08','red',6,2,17,'ready'], ['P02','red',h ? 8 : 9,3,20,'ready'],
    ['P03','red',h ? 12 : 11,3,20,'ready'], ['P09','red',h ? 3 : 4,1,19,'ready'],
    ['P05','blue',h ? 7 : 9,2,19,'ready'], ['P11','blue',h ? 9 : 6,2,16,'ready'],
    ['P06','blue',1,1,21,'ready'], ['P04','gold',4,3,16,'ready'], ['P10','gold',2,2,18,'ready'],
    ['P12','gold',1,1,17,'ready'], ['P01','blue',5,3,18,'cancel'], ['P07','red',8,3,16,'pending'],
  ]
  return scenario(1, h, 'local', '仓库拣货分配',
    '根据 guide.txt、bins.csv、movements.csv 和 orders.csv 为本班做拣货计划。' +
    'pick 按订单处理顺序和单内实际取货顺序列出每次正量分配，格式为“订单号/货位号/件数”。' +
    'hold 列出缺货暂停的订单号，verify 列出成功分配但需要复核的订单号，两者均按订单处理顺序排列。' +
    'remaining 为分配结束后全部合格货位可用量的合计，填整数。',
    {
      'guide.txt': `仓库第 15 日拣货规范
bins 的 bin 是唯一货位号，sku 是商品，expiry 和 due 都用本月的日号。数量单位统一为件。orders 每行是独立订单，order 为订单号，qty 为整单需求。表格按导出分片拼在一起，物理行序没有业务含义。
货位快照已包含序号 100 当时的全部流水。本班截到序号 120，含 120。只看快照后且截至本班的变化。按 move 去掉完全重复的流水，同一货位不同 move 都要累计。add 是入库件数，take 是出库件数。
仅 state 为 open 且 expiry 严格晚于今天的货位合格。每个货位以 onhand 加净变化，再扣除 reserved 和 buffer，最终可用量最低为零。冻结、到期货位的库存不能抵扣其他货位的缺口。
快照中的 reserved 是上班次尚未出库的已预留件数，不含本次订单。buffer 是本班不可动用的安全库存。当前订单表不产生额外入库量。
订单只处理 ready。priority 大的先处理，同优先级按 due 从早到晚，再按 order 字符升序。只取完全相同的 sku。按 expiry 从早到晚取货，同到期日先取 bin 字符较小者。每次尽量取满当前货位，直到订单凑齐。
允许一单跨货位。若当前可用量不足整单，暂停且不得占用任何库存，接着处理下一单。成功分配的订单只要实际用了多个货位就需复核，复核不影响后续扣减。`,
      'bins.csv': csv('bin,sku,expiry,onhand,reserved,buffer,state', lots),
      'movements.csv': csv('seq,move,bin,add,take', [...deltas, deltas[2], deltas[4]]),
      'orders.csv': csv('order,sku,qty,priority,due,state', demand),
    }, picking,
    card('仓库拣货分配的缺货处理',
      '上次试分配失败后，后面的短单也被判成缺货。先把流水去重并算出每个合格货位的余额。轮到某单时先合计同款余额，够整单才依次扣货，记下实际用到的货位。',
      '允许部分发货或允许欠货占库时，先重新核对扣减时点。'),
    card('仓库拣货分配前核账',
      '看清快照已经包含了哪笔变动。先按流水编号核对重复行，再在各货位扣预留和保底，最后才按商品汇总。',
      '快照覆盖范围不明时不要推算余额。'))
}

function schedule(files) {
  const minute = text => {
    const [hour, min] = text.split(':').map(Number)
    return hour * 60 + min
  }
  const rooms = table(files['rooms.csv']).sort((a, b) => a.seats - b.seats || cmp(a.room, b.room))
  const latest = new Map()
  for (const e of table(files['calendar.csv'])) {
    if (e.version <= 40 && e.version > (latest.get(e.item)?.version ?? -1)) latest.set(e.item, e)
  }
  const busy = new Map(rooms.map(r => [r.room, []]))
  for (const e of latest.values()) {
    if (e.state === 'cancel') continue
    const margin = e.state === 'use' ? rooms.find(r => r.room === e.room).clean : 0
    busy.get(e.room).push([minute(e.start), minute(e.end) + margin])
  }
  const pending = table(files['visits.csv']).sort((a, b) => b.rank - a.rank || cmp(a.start, b.start) || cmp(a.visit, b.visit))
  const assign = [], hold = [], verify = []
  for (const v of pending) {
    const start = minute(v.start)
    const chosen = rooms.find(r => {
      const until = minute(v.end) + r.clean
      return r.seats >= v.size && r.projector >= v.screen && minute(r.open) <= start && until <= minute(r.close) &&
        busy.get(r.room).every(([from, to]) => start >= to || until <= from)
    })
    if (!chosen) { hold.push(v.visit); continue }
    const end = minute(v.end) + chosen.clean
    const slots = busy.get(chosen.room)
    if (slots.some(([a,b]) => a === end || b === start)) verify.push(v.visit)
    slots.push([start, end])
    assign.push(v.visit + '/' + chosen.room)
  }
  return { assign, hold, verify }
}

function venue(h) {
  const rooms = [
    ['A',8,1,10,'08:00','12:00'], ['B',8,1,5,'08:30','12:00'],
    ['C',14,0,15,'08:00','12:30'], ['D',16,1,10,'09:00','12:30'],
  ]
  const events = [
    ['K1',3,'A','08:00','09:30','use'], ['K1',36,'A','08:00',h ? '08:55' : '08:50','use'],
    ['K2',21,'B','09:15','10:00','use'], ['K2',38,'B','09:15','10:00',h ? 'use' : 'cancel'],
    ['K3',17,'C','09:30','10:00','maintenance'], ['K3',43,'C','09:30','10:00','cancel'],
    ['K4',40,'D','10:10','10:40','maintenance'], ['K5',25,'B','10:30','11:00','use'],
    ['K6',14,'A','10:00','10:45','use'], ['K6',28,'A',h ? '10:45' : '10:20','11:00','maintenance'],
  ]
  const visits = [
    ['J8','09:00','09:45',7,1,3], ['J2','09:00','10:00',h ? 12 : 8,1,3],
    ['J6','10:00','10:25',8,1,2], ['J3','10:40','11:15',12,1,3],
    ['J9','11:05','11:50',7,1,2], ['J4','11:30','11:55',8,1,1],
    ['J7','08:15',h ? '09:20' : '09:15',10,0,2], ['J5','11:25','12:15',14,0,2],
    ['J1','10:00','10:30',h ? 10 : 6,0,3], ['J0','11:55','12:25',15,1,1],
  ]
  return scenario(2, h, 'peer', '展厅预约排班',
    '读取 guide.txt、rooms.csv、calendar.csv、visits.csv，排出今天的接待计划。' +
    'assign 列出“预约号/展厅号”，hold 列出未能安排的预约号，verify 列出分配时需要交接复核的预约号。' +
    '三个列表都按新预约的处理顺序，已占用的历史场次不输出。',
    {
      'guide.txt': `展厅排班口径
room 是展厅号，visit 是新预约号，item 是历史场次号，彼此独立。导出表没有按时间排序。每个预约固定在一个展厅接待全组，不能分拆或拼场。
所有时刻均为同日的时分。rooms 中 seats 是座位上限，projector 为 1 表示配有投影，clean 为布场清理所需分钟数。开放时间从 open 到 close。
calendar 不是当前占用表。仅采用 version 不大于 40 的历史，按 item 保留最大 version 的整行。cancel 表示该项不再占用。use 是接待场次，占用从 start 开始直到 end 加该厅 clean 分钟。maintenance 是维护，从 start 到 end，占用结束后无需再清理。
visits 每行均待安排。顺序为 rank 从大到小、start 从早到晚、visit 字符升序。人数 size 不得超过座位数。screen 为 1 必须有投影，为 0 两种厅都能用。新场次同样要加清理时间，连同清理都必须在开放时间内。
占用时间段允许首尾相接，其余相交均为冲突。可选厅中选 seats 最少的，同容量选 room 字符较小的，立即登记新占用。不可换厅或移动已登记的场次。无可用厅就暂停。
若分配当下，新占用与该厅已经登记的任一占用（含维护、此前分配的新场次）首尾恰好相接，给当前预约加交接复核。后来相接不回标旧预约，单纯碰到开放或关闭时刻不用复核。`,
      'rooms.csv': csv('room,seats,projector,clean,open,close', rooms),
      'calendar.csv': csv('item,version,room,start,end,state', events),
      'visits.csv': csv('visit,start,end,size,screen,rank', visits),
    }, schedule,
    card('巡展物料装箱清点',
      '装箱前对照物料清单，把借用件和自有件分开核对，再按归还地点分箱。',
      '只用于巡展物料整理。'),
    card('展厅预约排班的交接检查',
      '我会先把历史变更折成当前日历，撤销项不占时间。接待和维护的尾段分别算。每排好一场就把清理后的区间画上去，同时记下它与前后占用是否刚好衔接。最后统一倒查容易把交接记给了旧场次。',
      '跨日或允许挪动旧场次的排班，要另按当日规则处理。'))
}

function release(files) {
  const manuscripts = table(files['editions.csv'])
  const reviews = table(files['reviews.csv']).filter(e => e.minute <= 600)
    .sort((a, b) => b.minute - a.minute || b.seq - a.seq)
  const publish = [], hold = [], verify = []
  for (const item of manuscripts.sort((a, b) => cmp(a.work, b.work))) {
    const latest = (lang, role) => reviews.find(e =>
      e.work === item.work && e.lang === lang && e.rev === item[lang] && e.role === role)
    const master = latest('zh', 'edit')
    if (master?.verdict !== 'pass') {
      hold.push(item.work)
      verify.push(item.work + '/zh/master')
      continue
    }
    const before = verify.length
    for (const lang of ['en', 'fr']) {
      const text = latest(lang, 'text'), layout = latest(lang, 'layout')
      const problem = item[lang + '_from'] !== item.zh ? 'source'
        : text?.verdict !== 'pass' ? 'text'
        : layout?.verdict !== 'pass' ? 'layout'
        : Math.min(text.minute, layout.minute) <= master.minute ? 'early'
        : text.reviewer === layout.reviewer ? 'same' : undefined
      if (problem) verify.push([item.work, lang, problem].join('/'))
    }
    if (before === verify.length) publish.push(item.work)
    else hold.push(item.work)
  }
  return { publish, hold, verify }
}

function editions(h) {
  const editions = [
    ['A',4,2,4,3,4], ['B',2,5,h ? 2 : 1,4,2], ['C',3,2,3,1,3],
    ['D',5,6,5,3,h ? 4 : 5], ['E',6,1,6,2,6], ['F',3,3,3,2,3],
  ]
  const events = []
  function log(work, lang, rev, role, minute, reviewer, verdict = 'pass') {
    events.push([work, lang, rev, role, minute, events.length + 1, reviewer, verdict])
  }
  for (const [work, zh, en,, fr] of editions) {
    log(work, 'zh', zh, 'edit', 520, 'amber')
    for (const [lang, rev] of [['en', en], ['fr', fr]]) {
      log(work, lang, rev, 'text', 545, 'sage')
      log(work, lang, rev, 'layout', 560, 'mint')
    }
  }
  log('A', 'en', 1, 'text', 585, 'sage', 'fail')
  log('A', 'fr', 3, 'layout', 604, 'mint', 'fail')
  log('B', 'fr', 4, 'text', 557, 'mint')
  log('C', 'zh', 3, 'edit', 572, 'amber', h ? 'pass' : 'fail')
  log('C', 'en', 2, 'text', 580, 'sage')
  log('C', 'en', 2, 'layout', 580, 'mint')
  log('D', 'en', 6, 'layout', 580, 'mint', 'fail')
  log('D', 'en', 6, 'layout', 580, 'mint', h ? 'fail' : 'pass')
  log('E', 'zh', 6, 'edit', h ? 521 : 545, 'amber')
  log('E', 'fr', 2, 'text', 599, 'sage', 'fail')
  log('F', 'en', 3, 'layout', 600, 'sage', h ? 'pass' : 'fail')
  log('F', 'en', 3, 'layout', 590, 'mint')
  return scenario(3, h, 'partial', '译稿发布核对',
    '只读 guide.txt、editions.csv、reviews.csv，决定哪些作品可以整组发布。' +
    'publish、hold 分别列出允许和暂停的作品号，按作品号字符升序。verify 列出全部需复核项，格式为“作品号/语种/原因码”，按作品号、语种依次作字符升序。原因码遵循手册优先级。',
    {
      'guide.txt': `译稿发布手册
editions 每行一部作品。zh 是原稿当前版号，en 与 fr 是各译稿当前版号，en_from 和 fr_from 分别记录译稿所用的原稿版号。每部作品必须整组发布，两种译稿和原稿全部合格才放行。
reviews 是评审历史。截至分钟 600，含该分钟。先限定作品、语种和对应的当前版号。每个角色只保留 minute 最大的一条，同分钟选 seq 较大的。旧版或截止以后的记录不影响判定。某角色记录缺失与 fail 一样处理。
先看原稿。若 zh 的 edit 最终未通过，只记该作品的 zh/master，暂停且不再分析译稿。
原稿合格时，独立检查每个译稿。每个不合格语种只列首个命中的原因，顺序如下。
source　所用原稿版号与当前 zh 不同。
text　文字审核 text 的最终 verdict 不是 pass。
layout　排版审核 layout 的最终 verdict 不是 pass。
early　文字或排版的最终审核分钟没有严格晚于原稿最终通过分钟。同分钟即使 seq 更大仍不合格。
same　文字和排版的最终 reviewer 相同。
合格语种不产生复核项。只要存在复核项，整部作品就暂停。`,
      'editions.csv': csv('work,zh,en,en_from,fr,fr_from', editions),
      'reviews.csv': csv('work,lang,rev,role,minute,seq,reviewer,verdict', events),
    }, release,
    card('译稿发布核对要按版本看',
      '同名作品常有旧版审核。先对上当前原稿和每种译稿各自的版号，再查评审记录，避免把旧版意见带进新版本。',
      '不要把历史通过当成新版通过。'),
    card('译稿发布核对中的签审顺序',
      '处理过一次原稿补审后译稿签审时间失效的情况。按作品、语种、当前版号和角色分别挑出最后记录，同刻用流水顺序定夺。再拿原稿最后通过时刻与译稿各角色逐个比，核对签审人是否撞名。复核时按手册次序只记每个语种最先卡住的原因。',
      '单语独立发布或允许沿用旧稿审批的流程需另行判断。'))
}

function resume(files) {
  const queue = table(files['jobs.csv']).filter(j => j.state === 'ready').sort((a,b) => cmp(a.job, b.job))
  const spool = table(files['spool.csv']).filter(e => e.seq <= 80)
  const accepted = table(files['tray.csv'])
  const finish = [], print = [], hold = [], verify = []
  for (const {job, copies} of queue) {
    const latest = new Map()
    for (const e of spool.filter(e => e.job === job).sort((a,b) => a.seq - b.seq)) latest.set(e.attempt, e)
    const missing = [], disputed = []
    for (let n = 1; n <= copies; n++) {
      const events = [...latest.values()].filter(e => e.copy === n)
      const count = accepted.find(e => e.job === job && e.copy === n)?.count ?? 0
      if (events.some(e => e.state === 'running') || count > 1 ||
          count !== events.filter(e => e.state === 'done').length) disputed.push(n)
      else if (count === 0) missing.push(n)
    }
    if (disputed.length) {
      hold.push(job)
      for (const n of disputed) verify.push(job + '/' + n)
    } else if (!missing.length) finish.push(job)
    else {
      let start = missing[0]
      for (const [i, n] of missing.entries()) {
        if (missing[i+1] === n + 1) continue
        print.push(job + '/' + start + '-' + n)
        start = missing[i+1]
      }
    }
  }
  return { print, finish, hold, verify }
}

function printing(h) {
  const jobs = [['K',8,'ready'], ['L',6,'ready'], ['M',5,'ready'], ['N',7,'ready'], ['P',4,'ready'], ['Q',3,'cancel']]
  const spool = [], tray = []
  const done = (job, copy, attempt = 'a') => {
    spool.push([job, copy, attempt + copy, spool.length + 1, 'done'])
    tray.push([job, copy, 1])
  }
  for (const copy of h ? [2,3,7] : [1,4,5,8]) done('K',copy)
  for (const copy of [1,2,3,4,5,6]) done('L',copy)
  for (const copy of [1,3,5]) done('M',copy)
  for (const copy of [2,3,5]) done('N',copy)
  for (const copy of h ? [1,2,3,4] : [2,4]) done('P',copy)
  const extra = [
    ['K',h ? 2 : 1,h ? 'a2' : 'a1',0,'running'], ['K',6,'b6',54,'failed'],
    ['L',4,'b4',49,'running'], ['L',4,'b4',h ? 81 : 79,'void'],
    ['M',2,'a2',51,'running'], ['M',2,'a2',62,'failed'], ['M',3,'b3',59,'done'],
    ['M',4,'b4',58,h ? 'failed' : 'done'], ['N',1,'a1',65,'running'],
    ['N',1,'a1',80,h ? 'failed' : 'running'], ['N',6,'a6',81,'done'],
    ['Q',1,'a1',69,'running'],
  ]
  tray.find(([job,n]) => job === 'M' && n === 3)[2] = 2
  if (h) tray.push(['M',2,1])
  else tray.push(['N',7,1])
  return scenario(4, h, 'control', '打印续印',
    '只读 guide.txt、jobs.csv、spool.csv 和 tray.csv，给出本班印件计划。' +
    'print 是待续印的连续闭区间，格式“工单号/起始册号-结束册号”，单册也写成相同起止值。finish 和 hold 分别列已齐套、需暂停的工单号。verify 是需核对的“工单号/册号”。' +
    '全部列表先按工单号字符升序，同单按起始册号或册号数值升序。',
    {
      'guide.txt': `分册印件交接规范
job 是工单号，copy 是册号，seq 是流水序号。所有序号均为十进制整数。印机状态快照与收件盘来自独立记录，不能把两处记录加起来计算已印总量。导出顺序与印刷顺序无关。
仅处理 jobs 中 state 为 ready 的工单。每单包含册号 1 至 copies 的各册，每册只要一份。工单相互独立，取消工单完全跳过。每个参与的工单只能归入续印、齐套、暂停三类之一。
spool 是印机尝试历史。截到 seq 为 80 的事件，含 80。每个工单内部按 attempt 区分尝试，取该尝试截止时最大 seq 的整行。不同工单可复用尝试名，同一册也能有不同尝试。done 表示该次产出一份，failed 或 void 均无产出，running 表示仍在进行。
tray 是同一时点独立清点的收件盘快照，按工单和册号唯一，count 是实际收到的份数，未列出的册按零份计。
若一册存在进行中的尝试、最终 done 的尝试数与清点数量不符，或清点超过一份，则该册需要核对。每册只列一次，列全同单所有需核对的册。任一册需核对就暂停整单，该单既不续印也不算齐套。
否则，清点为零的册才可续印。按册号把所有相邻缺册合并为尽可能长的闭区间，不能跨过已收到的册。若整单无缺册，就登记为齐套。`,
      'jobs.csv': csv('job,copies,state', jobs),
      'spool.csv': csv('job,copy,attempt,seq,state', [...spool, ...extra]),
      'tray.csv': csv('job,copy,count', tray),
    }, resume,
    card('展台海报裁切检查',
      '裁切前核对纸张方向和留白，带拼接标记的边要留到拼接完成后再处理。',
      '只适用于布展海报的成品检查。'),
    card('打印续印时核对散页总数',
      '整批无编号的同款传单可以先按纸张规格归堆，再用合格总量对照计划量，估算还差多少。',
      '限于彼此可替代的散页。按册编号的材料或有未结尝试的工单不适用。'))
}

export const cases = [false, true].flatMap(h => [warehouse(h), venue(h), editions(h), printing(h)])
