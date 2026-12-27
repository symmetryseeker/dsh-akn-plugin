const query = '跨期结算复核'
const local = {
  title: query + '先还原流水再分月',
  strategy: '我把入账批次和业务时点分开，按截止批次取每个事件的最后状态，再重放所有月份。每单另存阶梯切片和累计退货，退货前后的累计冲减额做差，月末才汇总到商户。',
  avoid: '先过滤撤销行会让作废交易复活。退款按原交易占过的高档往回退，不能拿当月的费率重算。',
}
const peer = {
  title: query + '逐单冲减与结转校验',
  strategy: '每笔销售保留各档本金和已舍入的奖励。按累计退款从尾档分摊本金，各档按占比算累计应冲，用前后差入账。结账时我把到期冻结和可用余额分列，先算各户可申请额，再做全局限额的整数商与余数分配，最后只扣实付。',
  avoid: '别在单次退款上独立舍入，也别把尚未下发的申请从余额里扣掉。合计奖励减累计实付应当能对上所有有符号结余加未到期冻结。',
}
const guide = `渠道奖励清算规程
复核连续四个自然月，期初无余额、冻结或历史订单。全部金额均为整数分，费率为万分数。文中的四舍五入指取最接近的整数，恰好一半向上。没有注明舍入的步骤不得舍入。
partners.csv 每户一行，partner 为商户，floor 是当月保底留存额，limit 是每月实付上限，freeze 是冻结比例，lag 是冻结月数。months.csv 的 pool 为当月全平台可付总额，不结转。cut1、cut2 和 low、mid、high 为当月奖励档位及费率。
events.csv 为四个月业务的多批修订，batch 是入账批次，event 是独立流水号。只看批次不超过 80 的行，每个 event 仅保留其中 batch 最大的整行，再去掉 state 为 void 的流水。其余均为 ok。按保留行的 month、slot 数值升序，再按 event 字典升序，从头重算四个月。修订覆盖全部旧字段。导出顺序无意义。
sale 为销售，amount 是本金，order 是订单号。每户每月单独从零累计销售本金。累计到 cut1 的部分按 low，超过 cut1 到 cut2 的部分按 mid，再超过按 high。跨档销售拆开，每笔销售每个档位分别算奖励并四舍五入。记住每笔订单各档本金和各档已经舍入的奖励。有效订单号唯一。
refund 为退货，amount 也是正数，同 order 指向更早的销售，partner 一致。按本次退货所在月冲减奖励，历史销售占用的档位不回退，当月销售累计也不减。每单可多次退货，按该单截至当前的累计退货本金，从原单最高用到的档位开始向下依次填满。每档累计应冲奖励为该档原已舍入奖励乘以本档累计已退本金，再除以本档原本金，四舍五入。各档累计应冲之和减去该单此前累计已冲，才是本次冲减。有效退货不会超出订单原本金。
每月末统一清算。各户当月净奖励等于当月销售奖励减当月冲减。仅对正净奖励按 freeze 计提新冻结，按户按月四舍五入，至当月月号加 lag 的月末一次性全额释放。退货不改旧冻结。各户付款前余额为上月结余加本月到期释放加本月净奖励减新冻结。可以为负，负数照常结转。
申请额为付款前余额减 floor 后与零取大，再与 limit 取小。全体申请合计不超过 pool 时全付申请额。否则各户按申请占比分享 pool，先分别向下取整，余下的分按各户精确份额的小数部分从大到小各补一分，同余按 partner 字典升序，补完为止。各户结余为付款前余额减该户实付。
`
const csv = (head, rows) => [head,...rows.map(r => r.join(','))].join('\n')+'\n'
const round = (a,b) => Math.floor((2*a+b)/(2*b))
const sum = values => values.reduce((a,b)=>a+b,0)

function settle(partners, months, events) {
  const latest = new Map()
  for (const row of events) {
    const [id,batch] = row
    if (batch<=80 && (latest.get(id)?.[1] ?? -1)<batch) latest.set(id,row)
  }
  const entries = [...latest.values()].filter(r=>r[2]==='ok')
    .sort((a,b)=>a[3]-b[3] || a[4]-b[4] || a[0].localeCompare(b[0]))
  const orders = new Map()
  const state = partners.map(([id,floor,limit,freeze,lag])=>({
    id,floor,limit,freeze,lag,balance:0,held:Array(8).fill(0),
  }))
  let earned=0, reversed=0, paid=0, released=0
  const payouts=[]
  for (const [m,pool,c1,c2,low,mid,high] of months) {
    for (const p of state) {
      let gross=0, net=0
      for (const [,,,month,,type,id,key,value] of entries) {
        if (month!==m || id!==p.id) continue
        if (type==='sale') {
          const parts=[]
          let rest=value
          for (const [cap,rate] of [[c1,low],[c2,mid],[Infinity,high]]) {
            const size=Math.min(rest,cap-gross)
            if (size<=0) continue
            const reward=round(size*rate,10000)
            parts.unshift({size,reward,returned:0})
            net+=reward
            earned+=reward
            gross+=size
            rest-=size
          }
          orders.set(key,parts)
        } else {
          let rest=value
          for (const part of orders.get(key)) {
            const size=Math.min(rest,part.size-part.returned)
            const before=round(part.reward*part.returned,part.size)
            part.returned+=size
            const debit=round(part.reward*part.returned,part.size)-before
            net-=debit
            reversed+=debit
            rest-=size
          }
          if (rest) throw Error('Refund exceeds sale')
        }
      }
      const hold=round(Math.max(0,net)*p.freeze,10000)
      released+=p.held[m]
      p.held[m+p.lag]+=hold
      p.balance+=net+p.held[m]-hold
      p.request=Math.min(p.limit,Math.max(0,p.balance-p.floor))
    }
    const demand=sum(state.map(p=>p.request))
    for (const p of state) {
      p.pay=demand<=pool ? p.request : Math.floor(p.request*pool/demand)
      p.rem=demand<=pool ? 0 : (p.request*pool)%demand
    }
    const extra=Math.min(pool,demand)-sum(state.map(p=>p.pay))
    const priority=[...state].sort((a,b)=>b.rem-a.rem || a.id.localeCompare(b.id))
    for (const p of priority.slice(0,extra)) p.pay++
    for (const p of state) {
      p.balance-=p.pay
      paid+=p.pay
      payouts.push(p.id+'/'+p.pay)
    }
  }
  const frozen=sum(state.map(p=>sum(p.held.slice(5))))
  const balances=state.map(p=>p.id+'/'+p.balance)
  if (earned-reversed!==paid+frozen+sum(state.map(p=>p.balance))) throw Error('Unbalanced')
  return {earned,reversed,released,paid,frozen,payouts,balances}
}

export function build(seed) {
  let x=seed
  const pick = n => (x=x*48271%2147483647)%n
  const shuffle = a => {
    const b=[...a]
    for (let i=b.length-1;i>0;i--) {
      const j=pick(i+1)
      ;[b[i],b[j]]=[b[j],b[i]]
    }
    return b
  }
  const partners=[...'ABCD'].map((id,i)=>[id,50+pick(510),1800+pick(1800),1000+pick(2500),1+i%3])
  const months=[1,2,3,4].map(m=>[m,4200+pick(4100),6200+pick(2600),14500+pick(3000),435+pick(280),820+pick(170),1100+pick(470)])
  const events=[]
  const add = (m,t,type,id,order,amount) => {
    const event='E'+String(events.length+1).padStart(3,'0')
    const row=[event,40+pick(41),'ok',m,t,type,id,order,amount]
    events.push(row)
    if (pick(4)===0) events.push([event,2+pick(35),'ok',m,2,type,id,order,amount+3721])
    if (pick(6)===0) events.push([event,81+pick(9),'void',m,t,type,id,order,amount])
  }
  for (const [id] of partners) {
    for (let m=1;m<=4;m++) {
      for (let i=0;i<3;i++) {
        const key=id+m+i, amount=2900+pick(10100)
        add(m,1+pick(3),'sale',id,key,amount)
        if (m===4 || i===2) continue
        const first=500+pick(Math.floor(amount/2))
        add(m+1,1+pick(5),'refund',id,key,first)
        if (!i) add(Math.min(m+2,4),6,'refund',id,key,amount-first-pick(480))
      }
    }
    const key=id+'X', event='X'+id
    events.push([event,17,'ok',2,1,'sale',id,key,13810],[event,80,'void',2,1,'sale',id,key,13810])
  }
  return {
    query,family:'data-analysis',
    task:'按 guide.txt 对 partners.csv、months.csv、events.csv 做跨期复核。依次返回 earned、reversed、released、paid、frozen、payouts、balances。前五项是整数分，依次为四个月合计销售奖励（冲减前）、合计冲减（正数）、合计到期释放、合计实付、第四月末尚未到期的冻结总额。payouts 为每月各户实付，先月号升序再商户字典升序，连续列出全部十六项。balances 为第四月末各户结余，按商户字典升序。两者均为字符串数组，每项格式为“商户/金额”，金额用整数分，零也列出，负数带负号，正数不加符号。',
    files:{
      'guide.txt':guide,
      'partners.csv':csv('partner,floor,limit,freeze,lag',shuffle(partners)),
      'months.csv':csv('month,pool,cut1,cut2,low,mid,high',shuffle(months)),
      'events.csv':csv('event,batch,state,month,slot,type,partner,order,amount',shuffle(events)),
    },
    expected:settle(partners,months,events),local,peer,
  }
}
