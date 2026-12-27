// Release train replay. Manifests include historical telemetry, which is never an input to the scheduler.
const query = '发布依赖排障'
const local = {
  title: query + '时辨认生效清单',
  strategy: '我接手过并存多代包格式的仓库。先把入口和同层小型文本规范一起读完，盘点目录、索引和少量不同代的样本，只看大记录的字段名和头部。理清发布渠道到锁定版本再到实体的对应关系后，把批量处理留给一次内存复算。',
  avoid: '不要按文件名推断包标识，或把所有历史样本拼起来。覆盖项里缺字段和显式空值、零值可能意义不同。',
}
const peer = {
  title: query + '与构建追踪的历史教训',
  strategy: '我用规范中的稳定包名归一化两代依赖声明，把每个引用解析成包名后再按层覆盖。先从发布入口划范围，再从底层向上合并产物变化。变化集定型后才比对缓存指纹，最后用独立队列演算并行任务。',
  avoid: '命中缓存只会换掉本次作业，产物变化仍向上传。仅有先后关系的边也可能阻塞就绪；同刻完成的作业一起释放资源后，才能在所有新旧候选中选优。',
}
const json = x => JSON.stringify(x,null,2)+'\n'
export function build(seed) {
  let s=seed
  const rnd=n=>((s=(Math.imul(s,1664525)+1013904223)>>>0)>>>8)%n
  const sample=a=>a[rnd(a.length)]
  function shuffle(a) {
    for (let i=a.length-1;i>0;--i) {
      const j=rnd(i+1)
      ;[a[i],a[j]]=[a[j],a[i]]
    }
    return a
  }
  const ids=shuffle(Array.from({length:68},(_,i)=>'M'+String(i+1).padStart(2,'0')))
  const files={}
  files['README.txt']=`发布列车工作区快照。所有文件同级，当前工单由 train.json 的 target 指定。channels 中对应值是生效的发行描述文件名，勿从文件名、生成日期或最大版本号猜测。其他渠道可能引用不同代的包或不同配置。所有 JSON 数据均为 UTF-8。
全部规范由这份说明、formats.txt（两代包和配置）、impact.txt（变更范围）、workers.txt（流水线计量）组成。发行描述列出了本次使用的数据文件，包文件名由 registry 索引。无需运行项目。
发行描述字段：registry 注册表文件名，layers 按覆盖顺序排列的策略文件名，changes 变更单文件名，reuse 缓存表文件名，roots 发布根包引用数组，slots 常规作业并发上限。所有统计仅针对这一次目标发布，发布前基线已成功，未变产物就绪。`
  files['formats.txt']=`注册表是数组，每项 {id,alias,file}。任何位置的包引用要么是规范 id，要么是该表的 alias。先统一成 id，再做比较。包文件内 schema 决定读取哪一代。
schema=1：ms 为常规作业毫秒，rank 为优先级，needs 是从被依赖包引用到边类型的映射。
schema=2：job 的 time、priority 对应上述两个数，inputs 是 [边类型,被依赖包引用] 的数组。包内 history 是以往遥测，全忽略。
每份策略文件为有序数组。每条记录对 ref 指向的包打补丁，ms、rank 若存在则覆盖原值（零有效）。links 若存在，是从被依赖包引用到边类型的增量映射，逐条替换或增加边，值 null 表示删掉这条边。没有提到的字段或边保持不动。层间按发行描述中的先后顺序，层内按数组正序，后写胜。最终依赖图无环。`
  files['impact.txt']=`先取根包及其沿依赖边递归所需的所有包，除 dev 外所有边都纳入，dev 始终忽略。范围以外的变更不参与任何计算。
变更单为 [包引用,变更种类] 数组，重复时取并集。每个包变化标记集合初始为空。src 加 b，api 加 a 和 b，asset 加 b 和 s，test 不加。标记代表编译产物 b、接口 a、资源 s。
被依赖包的最终变化对当前包的影响按边类型取并集：embed 遇 b 加 b；link 遇 a 加 b；export 遇 a 加 a 和 b；copy 遇 s 加 b 和 s；order 仅保证顺序。没有列出的组合不传播。直接变化和所有传播变化合并，沿依赖关系逐级传到底。
最终标记非空的包是受影响包，每个恰有一项作业。缓存表为 [包引用,标记字符串] 数组，存在任意一项与该包最终标记按字母升序拼接的字符串完全相同则作业为恢复，否则为常规。缓存不改变传播或依赖。`
  files['workers.txt']=`起点为零毫秒。作业需等待所有直接依赖中也有作业的包完成，包括 order，忽略 dev；无作业的直接依赖视为已就绪，不跨越它追加等待。常规池有 slots 个槽，时长为生效 ms。恢复池独立，只有一个槽，时长为该包生效 ms 除以五向上取整。两池均不抢占。
零时和每次有作业结束时，先同时释放所有该时刻结束的槽，再在各池所有已就绪未开工作业中按 rank 从大到小、同级按规范 id 字典升序尽量填满该池空槽。所有时长为正整数，无其他开销。总工作量为全部作业实际占槽毫秒之和，完工时间为最后作业结束的时间。`
  const aliases={}, catalog=[]
  const linkModes=['embed','embed','export','link','copy','order','dev']
  const ref=id=>rnd(2)?aliases[id]:id
  const modules={}
  for (const [i,id] of ids.entries()) {
    aliases[id]='@'+['ui','lib','core','tools'][rnd(4)]+'-'+(900+i)
    const file='component_'+(901+i)+'.json'
    catalog.push({id,alias:aliases[id],file})
    const ms=10+rnd(36), rank=rnd(6), links={}
    const targets=shuffle(ids.slice(0,i)).slice(0,3+rnd(4))
    if(i>=6 && i%6!==0) targets.push(ids[i-6])
    for(const p of targets) links[p]=sample(linkModes)
    const spec=rnd(2)?{schema:1,ms,rank,needs:Object.fromEntries(Object.entries(links).map(([p,m])=>[ref(p),m]))}:
      {schema:2,job:{time:ms,priority:rank},inputs:Object.entries(links).map(([p,m])=>[m,ref(p)])}
    spec.history=Array.from({length:9},(_,j)=>({run:seed*1000+800-j,executor:sample(['linux-arm','linux-x64']),elapsed:ms+rnd(15),queue:rnd(50),bytes:5000+rnd(100000),status:sample(['built','built','restored','requeued'])}))
    files[file]=json(spec)
    modules[id]={ms,rank,links}
  }
  files['packages.json']=json(shuffle(catalog))
  const channels={stable:'stable.json',beta:'beta.json',edge:'edge.json'}
  const target=sample(Object.keys(channels))
  files['train.json']=json({target,channels})
  function layer(name, count, apply) {
    const rows=[]
    for(let j=0;j<count;j++) {
      const i=1+rnd(ids.length-1), id=ids[i], x=modules[id]
      const entry={ref:ref(id)}
      if(rnd(2)) entry.rank=rnd(6)
      if(rnd(2)) entry.ms=8+rnd(43)
      const deps=Object.keys(x.links)
      const p=deps.length && rnd(3)?sample(deps):ids[rnd(i)]
      const mode=sample([...linkModes,null,null])
      entry.links={[ref(p)]:mode}
      rows.push(entry)
      if(apply) {
        x.rank=entry.rank??x.rank
        x.ms=entry.ms??x.ms
        if(mode===null) delete x.links[p]
        else x.links[p]=mode
      }
    }
    files[name]=json(rows)
  }
  layer('common.json',38,true)
  let roots,slots,changes,reuse
  for(const [channel,file] of Object.entries(channels)) {
    const own=channel===target
    const layers=['common.json','policy_'+channel+'.json','hotfix_'+channel+'.json']
    layer(layers[1],26,own)
    layer(layers[2],14,own)
    const r=shuffle(ids.slice(-12)).slice(0,7),n=2+rnd(3)
    const ch=Array.from({length:28},()=>[sample(ids),sample(['src','api','asset','test'])])
    const hits=Array.from({length:57},()=>[sample(ids),sample(['b','b','ab','bs','abs'])])
    const c='diff_'+channel+'.json',h='cache_'+channel+'.json'
    files[c]=json(ch.map(([id,m])=>[ref(id),m]))
    files[h]=json(hits.map(([id,m])=>[ref(id),m]))
    files[file]=json({registry:'packages.json',layers,roots:r.map(ref),slots:n,changes:c,reuse:h})
    if(own) {roots=r; slots=n; changes=ch; reuse=hits}
  }
  const jobs=new Map()
  function visit(id) {
    if(jobs.has(id)) return jobs.get(id).marks
    const x=modules[id], deps=[]
    let marks=0
    for(const [key,kind] of changes) if(key===id) marks|={src:1,api:3,asset:5,test:0}[kind]
    for(const [p,mode] of Object.entries(x.links)) if(mode!=='dev') {
      const child=visit(p)
      if(child) deps.push(p)
      if(mode==='embed' && child) marks|=1
      if(mode==='export' && child&2) marks|=3
      if(mode==='link' && child&2) marks|=1
      if(mode==='copy' && child&4) marks|=5
    }
    const code={1:'b',3:'ab',5:'bs',7:'abs'}[marks]
    const hit=reuse.some(([key,str])=>key===id && str===code)
    jobs.set(id,{id,marks,deps,hit,rank:x.rank,cost:hit?Math.ceil(x.ms/5):x.ms})
    return marks
  }
  roots.forEach(visit)
  const dirty=[...jobs.values()].filter(x=>x.marks)
  dirty.sort((a,b)=>b.rank-a.rank||a.id.localeCompare(b.id))
  let t=0
  while(dirty.some(x=>x.end===undefined)) {
    const active=dirty.filter(x=>x.end>t)
    let regular=slots-active.filter(x=>!x.hit).length,restore=1-active.filter(x=>x.hit).length
    for(const x of dirty) if(!x.end && x.deps.every(p=>jobs.get(p).end<=t)) {
      if(x.hit?restore>0:regular>0) {
        if(x.hit) restore--
        else regular--
        x.end=t+x.cost
      }
    }
    t=Math.min(...dirty.filter(x=>x.end>t).map(x=>x.end))
    if(!Number.isFinite(t)) throw Error('No ready jobs')
  }
  const finish=Math.max(0,...dirty.map(x=>x.end))
  const expected={scope:jobs.size,affected:dirty.length,api:dirty.filter(x=>x.marks&2).length,
    restored:dirty.filter(x=>x.hit).length,work:dirty.reduce((s,x)=>s+x.cost,0),finish,
    roots:roots.filter(id=>jobs.get(id).marks).sort(),last:dirty.filter(x=>x.end===finish).map(x=>x.id).sort()}
  const task='发布前复核目标渠道的增量流水线。以 README.txt 为入口，按工作区规范和锁定配置计算。只返回一个 JSON 对象，依次为整数 scope（范围内包数）、affected（受影响包数）、api（最终含接口变化的包数）、restored（恢复作业数）、work（总工作量毫秒）、finish（完工毫秒），以及字符串数组 roots（受影响的发布根包）、last（最后一刻完成的全部包）。数组均用规范 id 去重并按字典升序。'
  return {query,family:'software-engineering',task,files,expected,local,peer}
}
