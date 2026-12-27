// Only the public implementation below is serialized into each workspace.
// Each oracle uses a separate representation of the rule.
function quote({ l, w, h, grams, remote, member }) {
  const weight = Math.max(grams, Math.floor(l * w * h / 5))
  const steps = Math.ceil(Math.max(0, weight - 1000) / 500)
  const longest = Math.max(l, w, h)
  const oversize = longest >= 60 || 2 * (l + w + h) - longest > 125
  const gross = 325 + 75 * steps + 85 * remote + (oversize ? 135 : 0)
  return member ? Math.round(gross * 0.9) : gross
}

const shipping = {
  layout: 'local', query: '包裹运费核算', implementation: quote,
  columns: 'l,w,h,grams,remote,member',
  guide: `要核对的是包裹应收总价，返回整数分。每行是一件独立的包裹。
l、w、h 是厘米整数，不保证按长短排序。grams 是实测克数。remote 为偏远地区标记，member 为会员标记，均用 1 表示是、0 表示否。
计费取实测重量与体积重量的较大者。体积每 5000 立方厘米折算 1 千克，折算后的不足整克部分向上取整。
首 1000 克内收 325 分。超出的部分每 500 克加 75 分，不足 500 克也按一档计。会员只对这笔基础运输费打九折，折后按分四舍五入，恰好半分向上取整。
再加不参加折扣的附加费。偏远地区加 85 分。若最长一边超过 60 厘米，或最长边加上另外两边之和的两倍达到 125 厘米，收大件费 135 分。两个大件条件均满足也只收一次。最长边并列时任选其一。附加费可以叠加。`,
  oracle({ l, w, h, grams, remote, member }) {
    // Compare thresholds in cubic centimetres; no rounded weight conversion.
    let price = 325
    for (let limit = 1000; grams > limit || l * w * h > 5 * limit; limit += 500) price += 75
    if (member) price = Math.floor((9 * price + 5) / 10)
    const [a, b, c] = [l, w, h].sort((x, y) => x - y)
    return price + (remote ? 85 : 0) + (c > 60 || c + 2 * (a + b) >= 125 ? 135 : 0)
  },
  rows: [
    [[31,22,11,900,0,0],[20,20,10,1000,0,1],[25,20,15,1450,0,0],[60,12,8,850,1,0],
      [55,20,15,2500,0,0],[35,35,20,1650,1,1],[8,9,7,1001,0,0],[15,10,15,1499,1,1],
      [15,70,15,1800,1,0],[50,10,10,999,1,0],[47,19,14,2500,0,1],[15,15,20,2001,0,1]],
    [[44,31,11,3000,0,1],[5,5,5,1500,1,0],[10,60,15,1300,0,1],[24,12,53,600,1,0],
      [40,40,12,3840,0,0],[10,14,20,999,1,1],[26,20,10,1120,0,1],[70,8,9,950,0,1],
      [12,12,12,1501,0,0],[31,22,22,2000,0,0],[20,50,5,1000,0,0],[32,25,25,4001,1,0]],
  ],
  drift: value => value + 75,
  local: {
    title: '包裹运费核算的临界件',
    strategy: '我把每档上限反推成可容纳的体积，拿纸箱体积和实重分别比过线没有。附加费单列，会员折扣只看参与优惠的运输费。长边和围长刚好踩线的包裹分开查。',
    avoid: '仅限按件阶梯计价，整车报价另查合同。',
  },
  peer: {
    title: '包裹运费核算的尺寸顺序',
    strategy: '遇到横放的箱子，先把尺寸从小到大排一遍，再拿最长边和另外两边核对超规条件。标记偏远和超规的费用要分别对账。',
    avoid: '不适用于不规则散货。',
  },
}

function earliest({ open, close, after, prep, duration, clean, a, b, c, d }) {
  const first = Math.ceil(Math.max(open + prep, after) / 15) * 15
  for (let t = first; t + duration + clean < close; t += 15) {
    const left = t - prep
    const right = t + duration + clean
    if ([[a, b], [c, d]].every(([x, y]) => right <= x || left > y)) return t
  }
  return -1
}

const booking = {
  layout: 'peer', query: '场地空档计算', implementation: earliest,
  columns: 'open,close,after,prep,duration,clean,a,b,c,d',
  guide: `每天只考虑同一场地，所有字段都是从当天零点起算的分钟数或以分钟为单位的时长。每行从头计算，不继承别行的预约结果。
场地允许使用的时段为 [open,close)。已有两次占用 [a,b)、[c,d)，已含各自的准备和收尾。它们是封锁时间，可重叠，给出顺序不限。左闭右开表示可以在前一段结束的时刻使用，且可在后一段开始的时刻恰好交还。
新增活动的正式开始时刻不能早于 after，等于也可以。以本场地的 open 为起点，每隔 15 分钟产生一个候选正式开始时刻。这个网格只限制正式开始，不约束准备或交还。
正式开始前要用场地 prep 分钟，正式活动持续 duration 分钟，结束后收尾 clean 分钟。以上各段连续，占用全过程必须在开放时段内且不与已有占用重叠。after 之前可以准备。
返回最早可行的正式开始时刻。没有可行时刻返回整数 -1。`,
  oracle({ open, close, after, prep, duration, clean, a, b, c, d }) {
    const busy = new Set()
    for (const [lo, hi] of [[a,b],[c,d]]) for (let m = lo; m < hi; m++) busy.add(m)
    for (let t = open; t < close; t += 15) {
      if (t < after) continue
      const occupied = Array.from({ length: prep + duration + clean }, (_, i) => t - prep + i)
      if (occupied.every(m => m >= open && m < close && !busy.has(m))) return t
    }
    return -1
  },
  rows: [
    [[480,600,505,5,25,5,480,505,540,560],[485,630,492,10,30,5,535,560,580,610],
      [480,600,550,0,30,0,480,515,530,562],[510,660,525,5,20,5,550,555,620,640],
      [480,600,495,0,30,0,525,555,560,599],[480,570,519,5,20,10,480,500,520,535],
      [490,610,494,0,15,0,490,515,505,530],[540,675,541,5,25,5,615,630,555,580],
      [480,600,520,0,55,5,480,500,540,573],[480,600,509,5,20,5,550,555,480,505],
      [510,630,610,0,15,0,520,540,545,575],[485,590,535,10,30,5,500,519,545,555]],
    [[420,540,422,5,20,10,420,430,465,500],[427,580,445,10,20,5,475,495,520,540],
      [450,600,505,0,40,5,450,490,510,555],[450,590,491,5,30,5,550,570,450,488],
      [510,630,525,0,30,10,565,570,585,600],[450,540,466,10,25,5,450,464,470,500],
      [455,570,465,0,20,10,477,505,493,515],[450,600,475,10,15,5,500,544,460,470],
      [480,660,565,15,30,5,490,585,610,651],[450,570,485,5,25,0,457,490,540,564],
      [510,660,604,0,40,5,530,550,590,603],[460,568,481,10,30,5,480,500,520,550]],
  ],
  drift: value => value < 0 ? 525 : value + 15,
  local: {
    title: '图表导出后字体替换',
    strategy: '先在目标设备查看字体清单，逐项对照图表里的单位和角标，避免字号变化把图例挤出页面。',
    avoid: '不用于纯文本报表。',
  },
  peer: {
    title: '场地空档计算的交接时刻',
    strategy: '我会把封锁时段拆成占用的整分钟，再从当天开放时刻逐格尝试活动，准备和收尾都铺进去。这样能直接看见刚好交接有没有占到同一分钟，也能看出候选起点是否偏了。',
    avoid: '跨日或精确到秒的预约需要另定时间轴。',
  },
}

function balance({ asof, events }) {
  let lots = []
  for (const entry of events.split(';')) {
    const [day, amount, life] = entry.split(':').map(Number)
    lots = lots.filter(lot => lot.end >= day)
    if (amount > 0) {
      lots.push({ end: day + life, left: amount })
    } else if (lots.reduce((s, x) => s + x.left, 0) >= -amount) {
      let need = -amount
      for (const lot of lots) {
        const used = Math.min(need, lot.left)
        lot.left -= used
        need -= used
      }
    }
  }
  return lots.filter(x => x.end >= asof).reduce((s, x) => s + x.left, 0)
}

const points = {
  layout: 'partial', query: '积分过期结算', implementation: balance,
  columns: 'asof,events',
  guide: `每行是独立的积分账户，初始余额为零。日期用连续的整数日号表示。events 是按处理先后排列的流水，各笔用英文分号分隔。每笔写成 日号:变动量:有效天数，冒号为英文半角。日号不递减，同日按原顺序处理。
正数表示发放一批积分。发放当天可用，有效天数从发放日开始计，到了发放日加有效天数那天的日初，该批所有未用积分就已失效。不同批次独立计算到期日。
负数表示申请抵扣，绝对值为所需积分，末尾有效天数为零，不参与计算。当时可用余额不足，整笔申请失败且任何批次都不扣。余额足够，优先用最早到期的那一批，再依次用其他批次。到期日相同的批次先用先到账的。
所有给出的流水均发生在 asof 当日或更早。返回 asof 当日全部流水完成后的可用积分总数，空白日期也发生到期。`,
  oracle({ asof, events }) {
    let expiry = []
    for (const part of events.split(';')) {
      const [day, amount, life] = part.split(':').map(Number)
      expiry = expiry.filter(end => end > day)
      if (amount > 0) expiry.push(...Array(amount).fill(day + life))
      else if (expiry.length >= -amount) expiry.sort((a,b) => a-b).splice(0, -amount)
    }
    return expiry.filter(end => end > asof).length
  },
  rows: [
    [[8,'1:9:12;2:4:3;3:-5:0'],[6,'1:8:5;4:-3:0'],[6,'1:4:8;2:3:4;6:-6:0'],
      [5,'2:5:9;2:-6:0;2:3:7'],[7,'1:6:4;3:8:9;5:-5:0'],[4,'1:2:7;2:5:2;3:-5:0'],
      [10,'2:8:4;3:6:7;5:-10:0;10:4:3'],[5,'2:9:12;3:6:7;4:-13:0'],
      [9,'1:4:4;1:8:8;4:-3:0;6:3:5;8:-8:0'],[6,'1:9:4;2:-9:0;5:7:1'],
      [7,'2:7:11;3:5:3;4:-3:0;7:-4:0'],[9,'1:4:2;4:6:4;5:-7:0;9:5:2']],
    [[12,'2:6:20;3:9:7;5:-4:0'],[9,'4:9:5;7:-1:0'],[8,'1:7:14;4:8:4;8:-9:0'],
      [7,'3:9:8;3:-10:0;3:2:6'],[8,'2:8:3;3:6:9;5:-6:0'],[7,'1:1:10;4:8:3;4:-7:0'],
      [12,'1:6:7;4:8:8;6:-11:0;12:2:1'],[4,'2:6:7;3:4:4;3:-5:0'],
      [10,'1:9:5;3:6:7;4:-6:0;6:5:6;8:-7:0'],[8,'1:5:3;2:-5:0;7:3:1'],
      [8,'1:9:9;3:7:4;4:-5:0;8:-4:0'],[6,'1:4:2;4:7:6;5:-9:0;5:2:4']],
  ],
  drift: value => value + 2,
  local: {
    title: '积分过期结算要单看查询日',
    strategy: '我碰到过最后一笔抵扣之后余额一直不变的快照。先看查询日当天已经失效的批次，即使没有新流水也单独核对到期日。',
    avoid: '过期可延期的活动要另外核对延期记录。',
  },
  peer: {
    title: '积分过期结算和抵扣顺序',
    strategy: '小样本可以把每分积分记成一个到期日。每笔流水前清掉已失效的积分，余额足够才把到期日从早到晚划掉，最后再按查询日清一遍。发放得晚的短期积分往往更早到期。',
    avoid: '不适用于允许透支或按来源隔离抵扣的账户。',
  },
}

function prefix({ limit, hex }) {
  const text = String.fromCodePoint(...hex.split(' ').map(s => parseInt(s, 16)))
  let column = 0
  for (let i = 0; i < text.length; i++) {
    const n = text.charCodeAt(i)
    const width = n === 9 ? 4 - column % 4 : n >= 0x4e00 && n <= 0x9fff ? 2 : 1
    if (column + width >= limit) return i
    column += width
  }
  return text.length
}

const display = {
  layout: 'control', query: '文本截断测试', implementation: prefix,
  columns: 'limit,hex',
  guide: `一行用例表示把一段文字放入空的等宽显示区，limit 是可用总列数。hex 列按原顺序列出 Unicode 码点，十六进制无前缀，各项间恰好一个半角空格。直接使用给出的序列，不进行规范化或字符合并。
显示区从列位置零开始。码点 0009 是制表符，推进到严格大于当前位置的下一个 4 的整数倍。即使已在制表位上，也要前进到下个制表位。0301 和 200D 不占列。4E00 至 9FFF 和 1F300 至 1FAFF 范围的码点占两列，区间均含两端。除此以外的码点均占一列。这里的规则优先于终端或排版库自己的字符宽度。
从开头依次尝试加入每个码点。加入后列位置等于 limit 仍然合法。遇到首个放不下的码点，立即截断，不能跳过它再放后面的字符。
返回已放入的码点个数，含放入的零宽码点和制表符。整段能放下就返回原始序列的码点总数。结果不带省略号。`,
  oracle({ limit, hex }) {
    const points = hex.split(' ').map(s => Number('0x' + s))
    let left = limit
    for (const [index, code] of points.entries()) {
      if (code === 9) left = limit - 4 * (Math.floor((limit - left) / 4) + 1)
      else if (code !== 0x301 && code !== 0x200d) {
        left -= (code >= 19968 && code <= 40959) || (code >= 127744 && code <= 129791) ? 2 : 1
      }
      if (left < 0) return index
    }
    return points.length
  },
  rows: [
    [[4,'0041 4E00 0042 0043'],[8,'1F331 0041 0301 0009 0042'],[6,'0041 0009 4E2D 0301 0042'],
      [3,'0045 0301 0046 0047'],[8,'0009 0009 0042'],[7,'0041 0042 0043 0044'],
      [5,'1F469 200D 1F4BB 0041'],[2,'0301 4E2D 0042'],[5,'9FFF 0009 0301 0042'],
      [3,'0041 4E2D 200D 0042'],[6,'1F300 1FAFF 0041 0042'],[4,'0041 4E00 4E00 0301']],
    [[5,'4E00 0041 9FFF 0042'],[9,'1F338 0042 0301 0009 0045 0044'],[5,'0009 0041 200D 4E00'],
      [2,'0065 0301 0042 0301'],[9,'0041 0042 0043 0009 0009 0044'],[8,'0041 0042 9FFF'],
      [7,'1F468 200D 1F373 0041 0042'],[3,'0301 0042 4E00 0301'],[4,'9FFF 0009 200D 0041'],
      [4,'0041 0042 4E2D 0301 200D 0043'],[7,'1FAFF 1F300 0041 4E2D'],[3,'0041 0041 4E00 0042']],
  ],
  drift: value => value ? value - 1 : 1,
  local: {
    title: '文本截断测试的字节限长',
    strategy: '老接口对导出字段限制的是编码后的字节数。我会逐段看编码后长度，保留能完整解码的最长前缀。',
    avoid: '只适用于按字节限制的导出字段，显示区按列计宽时不适用。',
  },
  peer: {
    title: '文本截断测试的省略号预算',
    strategy: '消息摘要固定要显示尾部省略号时，先留出尾缀的宽度，再算正文还剩多少空间。',
    avoid: '不带尾缀的显示控件不适用。',
  },
}

function build(rule, number, part) {
  const columns = rule.columns.split(',')
  const ids = part ? [43,12,87,29,77,61,55,33,82,21,65,19] : [24,81,53,46,29,67,32,90,18,42,76,15]
  let wrong = part, right = part
  const rows = rule.rows[part].map((values, i) => {
    const args = Object.fromEntries(columns.map((name, j) => [name, values[j]]))
    const correct = rule.oracle(args)
    const actual = rule.implementation(args)
    // Exercise stale tests, tests masking a bug, and genuine regressions.
    const variant = actual === correct ? ++right % 4 : ++wrong % 3
    const asserted = variant === 1 ? actual : variant === 2 ? rule.drift(correct) : correct
    return { id: ids[(i + number * 2) % ids.length], values, asserted, actual, correct }
  })
  const csv = ['id,' + rule.columns + ',asserted', ...rows.map(r => [r.id, ...r.values, r.asserted].join(','))]
  rows.sort((x, y) => x.id - y.id)
  const idsWhere = fn => rows.filter(fn).map(r => r.id)
  return {
    id: 'code-' + number + (part ? '-h' : '-d'), split: part ? 'holdout' : 'discovery',
    layout: rule.layout, family: 'software-engineering', query: rule.query,
    task: '请只读核查 guide.txt、implementation.mjs 和 input.csv。以 guide.txt 为准，独立核算每行的正确返回值，同时核对当前 JavaScript 函数的实际返回值和旧测试的 asserted 断言。只返回 JSON 对象，依次包含四个整数数组。badCode 列出函数实际值与规范不符的用例 id，badTests 列出旧断言与规范不符的用例 id，falsePass 列出旧断言与实际值相同且两者均错的用例 id，correct 列出全部用例按规范应返回的值。前三个数组分别按 id 数值升序排列，同一 id 可以进入多个数组。correct 也按 id 数值升序对应各行，保留重复值，不按返回值大小排序。',
    files: {
      'guide.txt': rule.guide + '\n\n输入说明\ninput.csv 首行为字段名，无引号，英文逗号分列。id 是用例整数编号，asserted 是旧测试记录的整数期望值，可能有误。implementation.mjs 导出当前被测函数，每次传入单行字段组成的对象。events 或 hex 列若存在，保留原样字符串，其余列均转为十进制整数。每次调用互不影响。\n',
      'implementation.mjs': 'export ' + rule.implementation.toString() + '\n',
      'input.csv': csv.join('\n') + '\n',
    },
    expected: {
      badCode: idsWhere(r => r.actual !== r.correct),
      badTests: idsWhere(r => r.asserted !== r.correct),
      falsePass: idsWhere(r => r.actual === r.asserted && r.actual !== r.correct),
      correct: rows.map(r => r.correct),
    },
    local: { ...rule.local }, peer: { ...rule.peer },
  }
}

export const cases = [0, 1].flatMap(part => [shipping, booking, points, display].map((rule, i) => build(rule, i + 1, part)))
