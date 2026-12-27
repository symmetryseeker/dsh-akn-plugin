const query = '退货档案对账'
const local = {
  title: query + '交接时先摸清档案',
  strategy: '陌生归档第一次翻阅时，我会把所有短篇说明、批次索引和各类数据表的一份表头一起看完。按正式签收记录圈定分片，再根据字典整理同义字段，留出完整的一轮做跨表合并和汇总。',
  avoid: '全量铺开分片会淹没口径说明。编号最新的包也可能只是预演，同一业务的历史基线未必能丢。',
}
const peer = {
  title: query + '迁移核对的顺序',
  strategy: '这批档案的旧分片是竖线分隔，金额按元记，门店旧码和本地单号要通过对照表还原。新旧流水的版本可以直接比较，我按业务流、正式门店和流水号一起选版，随后才看状态和业务日期。',
  avoid: '冲销方向和删版标记是两回事。验收明细合到单再舍入，打款先合到单再比较。只拿目标单做差额，但落单的打款要另数流水。',
}
const task = '从 README.txt 入手，按这批工作区正式封账口径，核清退货赔付和实付差异。只返回一个 JSON 对象，依次是 checks（入围验收流水数）、claims（目标退货单数）、due（应赔合计）、paid（匹配实付净额）、unmatched（未匹配付款流水数）、short（少付总额）、over（多付总额）、priority（少付最多的前三张单号）。前七项都是整数，金额单位为分。最后一项是字符串数组，使用正式单号，按少付额降序，同额按正式单号字典升序。'
const readme = `售后中心归档交接
工作区保留多个报送版、切换前全量和并行运行数据。每个档案包的数字只是存储编号，没有版本意义。业务表按行散列拆片，文件之间没有顺序保证。
短篇交接资料均为顶层 txt。签收簿确定本次报表与关账参数，分片目录对应入选批次，字段沿革和财务说明分别记载跨代兼容与统计口径。数据表均为 UTF-8，有表头。旧试算、作废报告和非赔付业务保留供历史追溯，不并入本次封账。\n`
const schema = `字段沿革
分片目录中的 R 是验收，P 是付款，各有独立流水号体系。每类流的历史底账和增量都要使用。两代格式在同一版本序列内，新格式包也可能补送更早的版本。
一代 L 是竖线分隔文本。site 是旧门店码，ticket 是店内旧单号。以二者作为联合键查本次对照表的 site,ticket，得到正式门店 shop 和正式退货单号 claim。seq 为店内流水号，rev 是修订序，day 是业务日，flag 为 A 保留或 X 删除，yuan 为精确到两位小数的元金额。kind 的 1/2 在验收对应 OK/NG，在付款对应 PAY/BACK。
二代 N 为逗号分隔。shop、claim 已经是正式标识。flow 为店内流水号，revision 是修订序，biz 是业务日，live 的 1/0 为保留/删除，fen 已是分，action 是 OK、NG、PAY 或 BACK。
两代的流水号、修订序、业务日均视作整数，前导零无意义。对照表和费率表均为逗号分隔。正式标识为字符串。对照表中的同一正式退货单可能对应多个旧号。\n`
const policy = `财务说明
先跨代还原档案。丢弃修订序大于关账修订序的行，余下按业务流、正式门店、店内流水号三者联合分组，每组仅留修订序最大的整行，版本不并列。单号不是选版键。最新为删除则整条流水消失。随后才按业务日与动作筛选，日期边界均含。
目标单仅由验收期内动作 OK 的有效验收流水产生。流水金额为审核通过的基数，按正式退货单汇总基数，再乘费率表该正式门店在验收期末生效的 bp 万分数，除以一万，逐单四舍五入到分，半分进一。费率表 start 是生效首日，后值覆盖前值。
付款统计所有业务日不晚于付款截止日的有效付款流水，不限起始日。每条 PAY 加金额，BACK 减金额，原始金额均为正数。未命中目标单的付款按流水条数单计，不纳入任何金额。匹配实付净额按正式退货单归集，无付款视作零，允许负数。逐单以应赔减实付，正差加总为少付，负差绝对值加总为多付，不同单之间不抵消。\n`
const csv = (head,rows,sep=',') => head+'\n'+rows.map(r=>r.join(sep)).join('\n')+'\n'
const pad = (i,n=3) => String(i).padStart(n,'0')

function answer(rows, rates, start, end, close, asOf) {
  const latest = new Map(), totals = new Map()
  for (const r of rows) {
    const key = [r.stream,r.shop,r.seq].join('-')
    if (r.rev<=asOf && r.rev>(latest.get(key)?.rev ?? 0)) latest.set(key,r)
  }
  let checks=0, unmatched=0, due=0, paid=0, short=0, over=0
  for (const r of latest.values()) {
    if (r.stream!=='R' || !r.live || r.kind!==1 || r.day<start || r.day>end) continue
    checks++
    if (!totals.has(r.claim)) totals.set(r.claim,{shop:r.shop,base:0,paid:0})
    totals.get(r.claim).base+=r.amount
  }
  for (const r of latest.values()) {
    if (r.stream!=='P' || !r.live || r.day>close) continue
    const rec=totals.get(r.claim)
    if (!rec) unmatched++
    else rec.paid+=r.kind===1 ? r.amount : -r.amount
  }
  const ranks=[]
  for (const [claim,r] of totals) {
    const rate=rates.filter(([shop,day])=>shop===r.shop && day<=end).sort((a,b)=>b[1]-a[1])[0][2]
    const should=Math.floor((r.base*rate+5000)/10000)
    const delta=should-r.paid
    due+=should
    paid+=r.paid
    if (delta>0) {
      short+=delta
      ranks.push([claim,delta])
    } else over-=delta
  }
  const priority=ranks.sort((a,b)=>b[1]-a[1] || a[0].localeCompare(b[0])).slice(0,3).map(r=>r[0])
  return {checks,claims:totals.size,due,paid,unmatched,short,over,priority}
}

export function build(seed) {
  let x=seed
  const random = n => (x=x*48271%2147483647)%n
  const shuffle = rows => {
    const a=[...rows]
    for (let i=a.length-1;i>0;i--) {
      const j=random(i+1)
      ;[a[i],a[j]]=[a[j],a[i]]
    }
    return a
  }
  const files={'README.txt':readme,'dictionary.txt':schema,'finance.txt':policy}
  const start=7+random(5), end=21+random(4), close=end+3, asOf=66+random(17)
  const batches=shuffle(['F12','F24','F38'])
  const signed=batches[1]
  let expected
  const ids=shuffle(Array.from({length:20},(_,i)=>'bk'+pad(i+10,2)))
  const registry=[], catalog=['批次,业务流,格式,包名,分片数','每包实际文件名是包名加下划线和两位片号再加 .csv，片号从 01 连续到分片数（含）。MAP 和 RATE 仅一片。']
  for (let i=0;i<batches.length;i++) {
    const batch=batches[i], active=batch===signed
    registry.push([batch,['旧稿','签收','预演'][i],start+i-1,end+i-1,close+i-1,asOf+5*(i-1)])
    const sites=shuffle(['31','44','57','82','96','19'])
    const shops=[...'ABCDEF']
    const aliases=[], rates=[]
    for (const [j,shop] of shops.entries()) {
      const codes=shuffle(Array.from({length:70},(_,k)=>shop+pad(k+1)))
      for (let t=0;t<78;t++) aliases.push([sites[j],pad(t+1),shop,codes[t%70]])
      for (const day of [1,13,end,end+1]) rates.push([shop,day,7200+random(2751)])
    }
    const packs={}
    for (const key of ['RL','RN','PL','PN','MAP','RATE']) {
      const prefix=ids.pop()
      const meta=key.length===2
      const count=meta ? 5 : 1
      catalog.push([batch,meta?key[0]:key,meta?key[1]:'N',prefix,count].join(','))
      packs[key]=prefix
    }
    files[packs.MAP+'_01.csv']=csv('site,ticket,shop,claim',shuffle(aliases))
    files[packs.RATE+'_01.csv']=csv('shop,start,bp',shuffle(rates))
    const events=[]
    const parts={RL:[],RN:[],PL:[],PN:[]}
    for (const stream of ['R','P']) {
      for (let j=0;j<shops.length;j++) {
        for (let seq=1;seq<=137;seq++) {
          const base=random(3)===0 ? 'N' : 'L'
          const changes=random(5)<2
          const ref=random(78)
          for (let v=0;v<=(changes?1:0);v++) {
            const fmt=v ? (base==='L'?'N':'L') : base
            const [site,ticket,shop,claim]=aliases[j*78+(v && !random(4) ? random(78) : ref)]
            const amount=100+random(stream==='R'?30000:17000)
            const kind=random(6) ? 1 : 2
            const rev=v ? 56+random(40) : 1+random(55)
            const live=!v || !!random(4)
            const day=1+random(30)
            const action=(stream==='R'?['OK','NG']:['PAY','BACK'])[kind-1]
            events.push({stream,shop,claim,seq,rev,day,kind,amount,live})
            parts[stream+fmt].push(fmt==='L'
              ? [site,pad(seq,4),ticket,day,kind,(amount/100).toFixed(2),rev,live?'A':'X']
              : [rev,shop,claim,seq,Number(live),day,amount,action])
          }
        }
      }
    }
    for (const [key,rows] of Object.entries(parts)) {
      const unordered=shuffle(rows)
      for (let n=0;n<5;n++) {
        const shard=unordered.filter((_,k)=>k%5===n)
        files[packs[key]+'_'+pad(n+1,2)+'.csv']=key[1]==='L'
          ? csv('site|seq|ticket|day|kind|yuan|rev|flag',shard,'|')
          : csv('revision,shop,claim,flow,live,biz,fen,action',shard)
      }
    }
    if (active) expected=answer(events,rates,start,end,close,asOf)
  }
  files['receipt.txt']='签收簿，唯一签收的报送版为本次封账范围。只用该版对应的全部 R、P、MAP（对照表）、RATE（费率表）。业务日均为同月日号。\n'+csv('批次,状态,验收起日,验收末日,付款截止日,关账修订序',shuffle(registry))
  for (const prefix of ids) {
    catalog.push(['W09','运费','N',prefix,3].join(','))
    for (let n=1;n<=3;n++) {
      const rows=Array.from({length:145},(_,k)=>[pad(k+1),1+random(30),random(2000),random(500)])
      files[prefix+'_'+pad(n,2)+'.csv']=csv('route,day,weight,cost',rows)
    }
  }
  files['catalog.txt']=catalog.join('\n')+'\n'
  return {query,family:'data-analysis',task,files,expected,local,peer}
}
