// Seeded read-only trace for a bounded, stale-while-revalidate cache.
const query = '并发轨迹回放'
const local = {
  title: query + '的异步缓存排障',
  strategy: '我会把外部请求、真正发起的加载产生的超时和回包都放进同一条时间线。每个处理阶段结束时核对当前加载的原始请求号、等待人数和当前缓存版本，单列过期边界上的请求，最后对账请求总数。',
  avoid: '驱逐缓存和取消加载是两件事。命中旧值的调用已经拿到结果，不能再算作等待者。',
}
const peer = {
  title: query + '中迟到回包的归属',
  strategy: '把可见缓存、按键独立的最低版本和正在飞行的加载分开记。加载由启动它的读请求号唯一标识，生成回包时就固定这个号。时间推进到下一个外部事件前也要处理内部事件。每批同刻操作前清理硬过期，逐个完成写入、更新访问顺序和驱逐，再处理读。最后按调用的最终去向平账。',
  avoid: '超时或失效后同键可能已经补发。旧回包只能记作迟到，不能结掉新一批等待者。刷新原本没有等待者，但硬过期或驱逐后别的读可能加入它。',
}
export function build(seed) {
  let s = seed
  const rnd = n => ((s = (Math.imul(1664525, s) + 1013904223) >>> 0) >>> 8) % n
  const capacity = 3 + rnd(2), timeout = 5 + rnd(3), fresh = 3 + rnd(3), hard = fresh + 6 + rnd(5)
  const keys = 'ABCDEFG'
  const rows = []
  for (let i=1;i<=235;i++) {
    const t = rnd(85), k = keys[rnd(keys.length)], op = rnd(9) ? 'R' : 'I'
    const v = Math.max(1, Math.floor(t/10) + rnd(4))
    rows.push({i,t,k,op,v,lag:op==='R' ? 1+rnd(timeout+3) : 0})
  }
  const guide = `缓存服务事故复盘。起点为空，所有键共享容量 ${capacity} 条。单一时钟，单位为毫秒，时间戳都是非负整数。读取日志只有外部输入，内部事件需按规则生成。文件行序无时间含义。
列 id 唯一整数，t 是到达时刻，op 为 R 读取或 I 失效，key 是键。R 的 version 和 lag 是该请求若启动后端加载，后端将返回的版本和耗时。未启动则这两个字段完全不用。I 的 version 是最低允许版本，lag 忽略。
每个有事件的时刻 t 严格按下列阶段串行处理，包含只有内部事件的时刻。各阶段内按 id 数值升序，内部事件用发起读取的 id。每一步的改动立即可见。最后一行输入后继续处理，直到所有内部事件结束。
一、先删除所有硬过期的缓存条目。条目从成功回包写入的时刻 w 起算，t-w < ${fresh} 为新鲜，${fresh} <= t-w < ${hard} 为陈旧但可读，t-w >= ${hard} 为硬过期。访问不续期。
二、处理 I。该键版本下限永久更新为旧下限和 version 的较大者，初始下限为零。无论下限是否变化、缓存版本有多高，都删除该键缓存并取消该键当前加载，所有正在等它的调用各计一次失败。取消不撤回未来回包。
三、处理超时。每次真正发起的加载在启动后 ${timeout} 毫秒超时。若仍是该键当前的同一笔加载，移除它并让所有等待者各失败一次，否则忽略。回包与超时同刻也先超时。
四、处理回包。每笔实际启动的加载在启动后 lag 毫秒必回一次，包括已取消或超时的。若不再是该键当前的同一笔加载，计一次迟到并丢弃，不能影响其他加载。否则结束该笔加载。若返回版本小于该键下限或小于此刻该键仍存在的缓存版本，拒收，等待者各失败一次。其余情况均接收并覆盖写入，即使同版本或无人等待，也重置写入时间，成为最近访问条目，等待者各成功一次。写入后若超容量，立即驱逐全局最久未访问的一个条目，计一次容量驱逐。
五、处理 R。新鲜则立即返回并更新为最近访问，不启动也不加入加载。陈旧也立即返回并更新为最近访问，若该键没有当前加载，另行启动后台刷新，初始等待者为零。若无缓存，有当前加载就加入等待，否则自己发起加载并成为首位等待者。两类加载完全同等，键内至多一笔当前加载，后续缺失读也能等后台刷新。
只有成功写入和命中读取更新访问顺序，同刻以实际处理先后为准。硬过期、驱逐均不取消加载，不清空版本下限。超时或拒收不改缓存。写入不抬高版本下限。等待者只指尚未返回的读取，失败不重试。无其他行为。`
  const files = {'guide.txt':guide, 'log.csv':'id,t,op,key,version,lag\n'+rows.map(r=>[r.i,r.t,r.op,r.k,r.v,r.lag].join(',')).join('\n')+'\n'}
  const task = '按 guide.txt 回放 log.csv，直至所有内部事件处理完。只返回一个 JSON 对象，按以下顺序给出八个整数。fresh 新鲜立即返回的读取数，stale 陈旧立即返回的读取数，starts 实际启动的加载总数（含刷新），joined 加入已有加载等待的读取数，failed 最终失败的读取数，late 迟到回包数，rejected 当前加载因版本不足被拒收的回包数，evicted 容量驱逐次数。'
  const expected = {fresh:0,stale:0,starts:0,joined:0,failed:0,late:0,rejected:0,evicted:0}
  const cache = new Map(), inflight = new Map(), floor = {}
  const events = rows.slice()
  const rank = {I:0,T:1,C:2,R:3}
  const touch = (k,x) => { cache.delete(k); cache.set(k,x) }
  while(events.length) {
    events.sort((a,b)=>b.t-a.t || rank[b.op]-rank[a.op] || b.i-a.i)
    const e = events.pop()
    const {i,t,k,op,v,lag} = e
    for (const [key,x] of cache) if (t-x.w >= hard) cache.delete(key)
    const flight = inflight.get(k), x = cache.get(k)
    if (op==='I') {
      floor[k] = Math.max(floor[k] ?? 0,v)
      cache.delete(k)
      expected.failed += flight?.waiting ?? 0
      inflight.delete(k)
    } else if (op==='R') {
      if (x) {
        touch(k,x)
        if (t-x.w < fresh) { expected.fresh++; continue }
        expected.stale++
      }
      if (flight) {
        if (!x) { flight.waiting++; expected.joined++ }
      } else {
        expected.starts++
        inflight.set(k,{i,waiting:x ? 0 : 1})
        events.push({...e,op:'T',t:t+timeout},{...e,op:'C',t:t+lag})
      }
    } else if (flight?.i !== i) {
      if (op==='C') expected.late++
    } else {
      inflight.delete(k)
      if (op==='T' || v < (floor[k] ?? 0) || v < (x?.v ?? 0)) {
        if (op==='C') expected.rejected++
        expected.failed += flight.waiting
      } else {
        touch(k,{v,w:t})
        if (cache.size>capacity) { cache.delete(cache.keys().next().value); expected.evicted++ }
      }
    }
  }
  return {query,family:'software-engineering',task,files,expected,local,peer}
}
