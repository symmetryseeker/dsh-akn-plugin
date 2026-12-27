// Fixed synthetic exports. The reference calculations consume the serialized
// tables rather than the generation loops or their random draws.
function source(seed) {
  function draw(n) {
    seed = seed * 48271 % 2147483647
    return seed % n
  }
  function csv(header, rows) {
    const copy = [...rows]
    for (let i = copy.length - 1; i > 0; i--) {
      const j = draw(i + 1)
      ;[copy[i], copy[j]] = [copy[j], copy[i]]
    }
    return [header, ...copy.map(row => row.join(',')), ''].join('\n')
  }
  return { draw, csv }
}

function table(csv) {
  const [header, ...rows] = csv.trimEnd().split('\n')
  const names = header.split(',')
  return [...new Set(rows)].map(row => {
    const fields = row.split(',')
    return Object.fromEntries(names.map((name, i) => [name, fields[i].trim()]))
  })
}
const pad = n => String(n).padStart(2, '0')
const iso = ms => new Date(ms).toISOString().replace('.000Z', 'Z')
const hour = 3600000
const sum = values => values.reduce((a, b) => a + b, 0)
const ranked = totals => [...totals.keys()].sort((a, b) => totals.get(b) - totals.get(a) || a.localeCompare(b))

function settle(csv, start, end, cutoff) {
  const latest = new Map()
  for (const row of table(csv)) {
    if (Date.parse(row.received_at) > cutoff) continue
    const key = row.shop + ':' + row.entry
    if (!latest.has(key) || +row.rev > +latest.get(key).rev) latest.set(key, row)
  }
  const orders = new Map()
  for (const row of latest.values()) {
    const at = Date.parse(row.occurred_at)
    if (row.state !== 'POSTED' || at < start || at >= end) continue
    const key = row.shop + ':' + row.order_id
    if (!orders.has(key)) orders.set(key, { shop:row.shop, PAY:0, REFUND:0 })
    orders.get(key)[row.kind] += +row.fen
  }
  const sales = new Map()
  const zero = []
  let paid = 0
  for (const [key, {shop, PAY, REFUND}] of orders) {
    if (!PAY) continue
    paid++
    if (PAY <= REFUND) zero.push(key)
    sales.set(shop, (sales.get(shop) ?? 0) + Math.max(0, PAY - REFUND))
  }
  return { paid_orders:paid, net_fen:sum([...sales.values()]), zero_orders:zero.sort(), leading_shop:ranked(sales)[0] }
}

function settlement(h) {
  const { draw, csv } = source(h ? 1210 : 807)
  const date = h ? '2025-11-18' : '2025-06-04'
  const start = Date.parse(date + 'T00:00:00+08:00')
  const end = start + 24 * hour
  const cutoff = end + 2 * hour
  const rows = []
  for (const shop of (h ? ['K2','K4','K6'] : ['A1','A2','A3'])) {
    const prefix = String(1 + draw(3))
    function post(order, entry, kind, amount, offset, rev = 1, state = 'POSTED', lag = 0) {
      const at = start + offset * 60000
      const stamp = draw(2) ? iso(at) : iso(at + 8 * hour).replace('Z', '+08:00')
      rows.push([shop, order, entry, rev, iso(end + lag * 60000), stamp, kind, state, amount])
    }
    const base = 800 + draw(4200)
    post('0' + prefix, 'X1', 'PAY', base, 0)
    post('0' + prefix, 'X2', 'PAY', 400 + draw(500), 2)
    post('0' + prefix + ' ', 'X3', 'REFUND', base + draw(950), 670)
    post(prefix, 'X4', 'PAY', base + 70, 1439)
    post(prefix, 'X4', 'PAY', base + 70, 1439, 2, 'VOID', 121)
    post('15', 'X5', 'PAY', 2600, 940, 2)
    post('15', 'X5 ', 'PAY', 1700 + draw(1400), 950, 10, draw(2) ? 'POSTED' : 'VOID', 120)
    post('15', 'X6', 'REFUND', 680, 980)
    post('22', 'X7', 'PAY', 1000 + draw(2000), -1)
    post('22', 'X8', 'REFUND', 340, 61)
    post('31', 'X9', 'PAY', 5000, 1440)
    post('37', 'Y1', 'PAY', 1800 + draw(2100), 212)
    post('37', 'Y2', 'REFUND', 2200 + draw(2000), 930)
    rows.push(rows.at(-2), rows.at(-6))
  }
  const ledger = csv('shop,order_id,entry,rev,received_at,occurred_at,kind,state,fen', rows)
  const guide = [
    '按东八区自然日结算，以次日凌晨两点整为入账截止时刻。时间戳中的 Z 表示 UTC。',
    '先丢弃 received_at 晚于截止时刻的记录。剩余记录按店号和流水号 entry 取最大整数 rev，重复导出的同一版本只算一次。撤销版本也参与选版。',
    '仅纳入最终版本状态为 POSTED 且 occurred_at 落在结算日内的流水。当天零点包含，次日零点不包含。',
    '标识符去掉两侧空格，保留前导零。流水号和订单号都只在店内唯一。金额 fen 均为正整数，PAY 是收款，REFUND 是退款。',
    '仅统计当天有有效收款的订单。允许分次付款，按单汇总收款减退款，负数按零计，超退不能抵其他订单。',
  ].join('\n')
  return {
    layout:'local', query:'订单结算净额',
    task:'请按 guide.txt 复核 ledger.csv 中 ' + date + ' 的结算。返回 JSON 对象，paid_orders 为有收款的订单数，net_fen 为所有订单净额合计（分），zero_orders 为其中净额为零的订单标识字符串数组（店号:订单号，按完整字符串升序），leading_shop 为净额最高的店号，并列取店号字典序最小者。',
    files:{'ledger.csv':ledger,'guide.txt':guide}, expected:settle(ledger, start, end, cutoff),
    local:{ title:'订单结算净额对不上时先查版本', strategy:'我会先按到达时间截取账本，再在每家店内按流水号取最新版本。若先筛有效状态，会把已撤销的旧收款捞回来。最后按订单合并分次付款，单独处理超退。', avoid:'退款按原支付日追溯的账本需另核口径。' },
    peer:{ title:'订单结算净额的日界线', strategy:'店铺报表的自然日与导出时间戳的日期可能不同。用统一时刻比较边界，挑零点前后的流水人工复算。', avoid:'不适用于固定按批次号分账的系统。' },
  }
}

function downtime(files, threshold) {
  const aliases = new Map(table(files['fleet.csv']).filter(r => r.live === 'Y').map(r => [r.alias, r.device]))
  const minutes = new Map([...aliases.values()].map(id => [id, new Uint8Array(1440)]))
  function paint(row, value) {
    const start = Math.max(0, +row.begin)
    const end = Math.min(1440, +(row.end || 1440))
    if (start >= end) return
    const targets = row.alias === '*' ? minutes.values() : [minutes.get(aliases.get(row.alias))]
    for (const mask of targets) mask?.fill(value, start, end)
  }
  for (const row of table(files['alarms.csv'])) if (row.status === 'confirmed') paint(row, 1)
  for (const row of table(files['maintenance.csv'])) paint(row, 0)
  const totals = new Map([...minutes].map(([id, mask]) => [id, sum(mask)]))
  const losses = [...totals.values()]
  return { total_minutes:sum(losses), impacted:losses.filter(v => v > 0).length,
    peak_minutes:Math.max(...losses), over_limit:ranked(totals).filter(id => totals.get(id) > threshold) }
}

function incidents(h) {
  const { draw, csv } = source(h ? 6331 : 4401)
  const threshold = h ? 250 : 220
  const fleet = [], alarms = [], maintenance = [['*',100,160],['*',140,180],['*',1100,1130]]
  for (let i = 0; i < 9; i++) {
    const id = (h ? 'P' : 'D') + pad(i + 1)
    const old = 'old-' + pad(i + 11), current = 'new-' + pad(i + 31)
    for (const alias of [old, current]) fleet.push([alias, id, i === 8 ? 'N' : 'Y'])
    const alarm = (key, start, end, status = 'confirmed') => alarms.push([key,start,end,status])
    const pivot = 20 + draw(150)
    alarm(old, pivot - 95, pivot + 50)
    alarm(current, pivot, pivot + 75 + draw(90))
    alarm(old, 1000 + draw(90), 1130 + draw(80))
    alarm(current, 600, 990, i % 2 ? 'test' : 'cancelled')
    alarm(current, 1340 + draw(85), i % 2 ? '' : 1450)
    maintenance.push([old, pivot - 5, pivot + 30], [current, 1105, 1135 + draw(40)])
    alarms.push(alarms.at(-3))
    if (i === 2 || (h && i === 5)) maintenance.push([old, -1, ''])
  }
  alarms.push(['unmapped',0,1440,'confirmed'])
  const files = {
    'fleet.csv':csv('alias,device,live', fleet),
    'alarms.csv':csv('alias,begin,end,status', alarms),
    'maintenance.csv':csv('alias,begin,end', maintenance),
    'guide.txt':[
      '统计日从第 0 分钟开始，到第 1440 分钟前结束。所有区间包含 begin，不含 end。负数表示前一天，空 end 表示到统计日结束仍未结束。仅保留与当天相交的部分。',
      '设备新旧别名都指向 device。仅统计 live 为 Y 的设备，忽略未知别名。星号表示所有在用设备。',
      '仅 confirmed 告警对应停机。每台设备每分钟最多记一次，同一时刻不同设备分别计时。落入计划维护的分钟全部免计，重叠维护不能重复扣减，设备维护和全局维护同时生效。',
      '告警导出可能重复。全天维护等原因导致实际损失为零的设备不算受影响设备。',
    ].join('\n'),
  }
  return {
    layout:'peer', query:'告警停机时长',
    task:'请用 fleet.csv、alarms.csv、maintenance.csv 按 guide.txt 核算当日故障影响。返回 JSON 对象，total_minutes 为全网损失设备分钟数，impacted 为受影响设备数，peak_minutes 为单台最大损失分钟数，over_limit 为损失严格超过 ' + threshold + ' 分钟的设备编号字符串数组，按损失从高到低、并列按编号升序。',
    files, expected:downtime(files, threshold),
    local:{ title:'短信通知的送达统计', strategy:'同批短信回执会重复推送。先按消息编号保留最后的供应商状态，再分别统计成功与失败。', avoid:'这个口径只适用于消息投递报表。' },
    peer:{ title:'告警停机时长扣掉计划维护', strategy:'先把旧别名映射到设备，再按设备铺开当天的分钟格。故障覆盖的格子打标，全局和该设备的维护格子清掉标记，最后汇总。重叠告警和跨日维护最容易多扣或漏扣。', avoid:'需要秒级计费或按告警条数考核时不适用。' },
  }
}

function attribute(files, start, end) {
  const users = new Map(table(files['identity.csv']).map(r => [r.alias.toUpperCase(), r.user]))
  const key = row => users.get(row.alias.toUpperCase())
  const purchases = table(files['purchases.csv']).filter(r => key(r) && r.status === 'paid' && +r.fen > 0)
    .sort((a, b) => a.paid_at.localeCompare(b.paid_at) || a.order_id.localeCompare(b.order_id))
  const first = new Map()
  for (const p of purchases) if (!first.has(key(p))) first.set(key(p), p)
  const touches = table(files['touches.csv']).filter(r => r.bot === 'N' && r.channel !== 'direct')
    .sort((a, b) => b.clicked_at.localeCompare(a.clicked_at) || a.touch_id.localeCompare(b.touch_id))
  const channels = new Map(), organic = []
  let buyers = 0
  for (const [user, purchase] of first) {
    const time = Date.parse(purchase.paid_at)
    if (time < start || time >= end) continue
    buyers++
    const touch = touches.find(r => key(r) === user && Date.parse(r.clicked_at) >= time - 72 * hour &&
      Date.parse(r.clicked_at) < time)
    if (touch) channels.set(touch.channel, (channels.get(touch.channel) ?? 0) + +purchase.fen)
    else organic.push(user)
  }
  return { new_buyers:buyers, attributed_fen:sum([...channels.values()]),
    top_channel:ranked(channels)[0], organic_users:organic.sort() }
}

function acquisition(h) {
  const { draw, csv } = source(h ? 9525 : 5537)
  const start = Date.UTC(2025, h ? 8 : 3, 1)
  const end = start + 7 * 24 * hour
  const identity = [], orders = [], touches = []
  const channel = () => ['ads','social','partner'][draw(3)]
  for (let i = 0; i < 16; i++) {
    const user = (h ? 'W' : 'U') + pad(i + 1)
    const left = 'L' + pad(i), right = 'R' + pad(i + 20)
    identity.push([left,user],[right,user])
    const at = i === 0 ? start : i === 1 ? end : start + draw(160) * hour
    const prefix = pad(i + 1)
    orders.push([prefix+'A',left,iso(at),'paid',1000+draw(7000)],
      [prefix+'B',right,iso(at+(i % 4 ? 1 : 0)*hour),'paid',100+draw(4000)],
      [prefix+'C',' '+right.toLowerCase(),iso(start-hour),i % 3 === 1 ? 'void' : 'paid',i % (h ? 4 : 3) === 2 ? 500 : 0])
    const offset = [72,0,28,73,55,40][(i + Number(h)) % 6]
    touches.push([prefix+'A',right.toLowerCase(),iso(at-offset*hour),channel(),'N'],
      [prefix+'B',left,iso(at-(i % 3 ? 1 : offset)*hour),i % 3 ? 'direct' : channel(),'N'],
      [prefix+'C',right,iso(at-hour),'ads','Y'])
    if (i % 4 === 2) touches.push([prefix+'D',left,iso(at-4*hour),'partner','N'])
  }
  orders.push(['99Z','orphan',iso(start+hour),'paid',6000],orders[0])
  touches.push(touches[3])
  const files = {
    'identity.csv':csv('alias,user', identity),
    'purchases.csv':csv('order_id,alias,paid_at,status,fen', orders),
    'touches.csv':csv('touch_id,alias,clicked_at,channel,bot', touches),
    'guide.txt':[
      '活动期从 ' + iso(start) + ' 起到 ' + iso(end) + ' 前。所有时刻均为 UTC。别名去掉首尾空格后不分大小写，映射不到用户的行忽略。相同编号的订单或点击若重复只算一次。',
      '每位用户在完整历史中最早一笔状态为 paid 且金额大于零的订单为首购，时刻相同取订单号字典序最小者。只有首购发生在活动期才算拉新。',
      '首购前 72 小时内的点击可参与归因，含起点，不含付款瞬间。只看 bot 为 N 且渠道不是 direct 的点击，取时间最近的，平局取点击编号字典序最小者。',
      '无合格点击则归自然流量，否则将全部首购金额计给命中渠道。自然流量不参加渠道评比。金额单位为分。',
    ].join('\n'),
  }
  return {
    layout:'partial', query:'首购渠道归因',
    task:'按 guide.txt 关联 identity.csv、purchases.csv 和 touches.csv，复核活动拉新。返回 JSON 对象，new_buyers 为全部拉新人数，attributed_fen 为归因到非自然流量渠道的首购金额合计（分），top_channel 为其中金额最高的渠道字符串（并列按渠道名字典序取最小），organic_users 为自然流量新客的用户编号字符串数组，按编号升序。',
    files, expected:attribute(files, start, end),
    local:{ title:'首购渠道归因先合并账号', strategy:'同一用户会换设备下单。先把各端别名转成用户编号，再在全量有效流水里取首购。先截活动期会把复购客也当成新增。', avoid:'首次访问或首次注册的报表要另取事件。' },
    peer:{ title:'首购渠道归因遇到多个触点', strategy:'先以统一身份锁定全历史首购，再从首购向前找合格点击。机器人和直访要在排名前排掉，付款同刻的触点单独检查。每个首购最多接一个渠道，保留无匹配的买家，核对分类人数相加是否等于拉新人数。', avoid:'渠道可按权重分摊时不使用末次有效触点口径。' },
  }
}

function allocate(files, shipDate) {
  const pack = new Map(table(files['catalog.csv']).map(r => [r.sku, +r.per_box]))
  const pieces = row => +row.qty * (row.uom === 'BOX' ? pack.get(row.sku) : 1)
  const bins = new Map()
  const bin = r => r.warehouse + ':' + r.sku
  for (const lot of table(files['stock.csv'])) {
    if (lot.expires <= shipDate) continue
    bins.set(bin(lot), (bins.get(bin(lot)) ?? 0) + Math.max(0, pieces(lot) - +lot.frozen_each))
  }
  const queue = table(files['requests.csv']).filter(r => r.status === 'open').sort((a, b) =>
    +b.priority - +a.priority || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
  const short = []
  let shipped = 0
  for (const order of queue) {
    const stock = bins.get(bin(order)) ?? 0
    const demand = pieces(order)
    if (demand > stock) short.push(order.id)
    else {
      bins.set(bin(order), stock - demand)
      shipped += demand
    }
  }
  return { filled_orders:queue.length-short.length, shipped_each:shipped, short_ids:short.sort(),
    remaining_each:sum([...bins.values()]) }
}

function inventory(h) {
  const { draw, csv } = source(h ? 7999 : 9187)
  const day = Date.UTC(2025, h ? 10 : 7, 9)
  const shipDate = iso(day).slice(0,10)
  const catalog = [], stock = [], requests = []
  for (let i = 0; i < 4; i++) {
    const sku = 'P' + pad(10 + i)
    const pack = 4 + draw(9)
    catalog.push([sku,pack])
    for (const site of ['E','W']) {
      const batch = (lot, expires, qty, uom, held) => stock.push([
        site,sku,lot,iso(day+expires*24*hour).slice(0,10),qty,uom,held,
      ])
      batch('a', 0, 8, 'BOX', 0)
      batch('b', 1, 1 + draw(3), 'BOX', draw(pack))
      batch('c', 9, 2 + draw(7), 'EA', draw(5))
      batch('d', -1, 25, 'EA', 0)
      const request = (priority, at, quantity, uom, state = 'open') => requests.push([
        (h ? 'Q' : 'R') + pad(requests.length+1),site,sku,priority,iso(day+at*hour),state,quantity,uom,
      ])
      request(3, 6, 5, 'BOX')
      request(2, 8, 1, 'BOX')
      request(2, 8, pack + draw(4), 'EA')
      request(1, 5, 1 + draw(3), 'EA')
      request(4, 4, 1, 'BOX', 'cancelled')
    }
  }
  stock.push(stock[1],stock[6])
  requests.push(requests[1],requests[7])
  const files = {
    'catalog.csv':csv('sku,per_box',catalog),
    'stock.csv':csv('warehouse,sku,lot,expires,qty,uom,frozen_each',stock),
    'requests.csv':csv('id,warehouse,sku,priority,created_at,status,qty,uom',requests),
    'guide.txt':[
      '相同仓库、商品、批号的库存行，以及相同申请编号的需求行可能重复导出，重复行只算一次。EA 表示件，BOX 表示箱，每箱件数按商品查 per_box。允许拆箱。',
      '发货日为 ' + shipDate + '。到期日必须晚于发货日。冻结数 frozen_each 始终按件记录，每批可用件数为换算后的数量减冻结数，最低为零。',
      '仅处理 open 申请。优先级数字大的在前，相同优先级按创建时间从早到晚，再按申请编号字典序升序处理。',
      '每张申请只有一种商品，限指定仓库，允许同仓跨批。必须整单满足才能扣减库存，不足则整单缺货，不占用任何库存，继续处理后续申请。',
    ].join('\n'),
  }
  return {
    layout:'control', query:'库存缺口',
    task:'请用 catalog.csv、stock.csv 和 requests.csv 按 guide.txt 复核发货日库存分配。返回 JSON 对象，filled_orders 为成功满足的申请数，shipped_each 为发出总件数，short_ids 为缺货申请编号字符串数组（按编号字典序升序），remaining_each 为分配完毕后各仓各商品剩余可用件数总和。',
    files, expected:allocate(files, shipDate),
    local:{ title:'库存缺口图表显示不全', strategy:'我遇到过仪表盘分页后只展示首屏的情况。核对图例、筛选器和分页，再确认报表是否真的缺行。', avoid:'只适用于仪表盘展示问题。' },
    peer:{ title:'库存缺口的月度采购预估', strategy:'做集中采购预估时，按商品汇总可自由调拨的全网库存与月度预测需求，记录差额用于下月讨论。', avoid:'仅适用于自由调拨的月度计划，不能用于指定仓库逐单发货。' },
  }
}

export const cases = ['discovery','holdout'].flatMap(split =>
  [settlement, incidents, acquisition, inventory].map((build, index) => ({
    id:'data-' + (index + 1) + '-' + split[0], split, family:'data-analysis', ...build(split === 'holdout'),
  })))
