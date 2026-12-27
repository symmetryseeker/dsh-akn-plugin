// Offline planning only: this module has no call path to the gold keys or any model.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {hash} from '../science/design.mjs'
import {createEpisodeIndex,compareHits} from '../../../packages/client/src/history.ts'
const here=new URL('./',import.meta.url)
const work=new URL('../../../.work/study13/',here)
const sources=['0','1','2','3']
export const arms=['none','local','localRaw','random','directory','network','raw']
const skip=new Set('a an the i my on in to from is are it with do can you me what how of for and this that'.split(' '))
const terms=s=>(s.toLowerCase().match(/[a-z0-9]+/g)??[]).filter(w=>!skip.has(w))
const bit=w=>parseInt(hash('aen13/word/'+w).slice(0,4),16)%2048
const tie=(uid,peer)=>hash('aen13/budget/'+uid+'/'+peer)
const uidOf=hit=>hit?.key??null

export function compile({support,queries},pool){
  const summaries=sources.map(()=>new Uint8Array(256))
  const index=createEpisodeIndex(support.map(({uid,node,text})=>{
    const tokens=terms(text)
    for(const t of tokens){
      const slot=bit(t)
      summaries[node][slot>>3]|=1<<(slot&7)
    }
    return {key:uid,terms:tokens,source:String(node)}
  }))
  return queries.map(({node,uid,text})=>{
    const words=terms(text)
    const bits=[...new Set(words.map(bit))]
    const peers=[0,1,2,3].filter(i=>i!==node).map(i=>({
      i,order:tie(uid,i),
      hits:bits.filter(s=>summaries[i][s>>3]&(1<<(s&7))).length
    }))
    peers.sort((a,b)=>a.order<b.order?-1:a.order>b.order?1:0)
    const randomPeer=peers[0].i
    // Stable tie breaking falls back to the very same label-independent draw.
    const directoryPeer=peers.sort((a,b)=>b.hits-a.hits)[0].i
    // Enumerate arm outcomes locally. Single-peer arms only use their chosen shard.
    const tops=sources.map(source=>index.rank(words,[source])[0])
    const best=group=>group.filter(Boolean).sort(compareHits)[0]
    const pair=i=>uidOf(best([tops[node],tops[i]]))
    const network=best(tops)
    assert.deepEqual(network,index.rank(words,sources)[0])
    const cards={none:null,local:uidOf(tops[node]),localRaw:uidOf(tops[node]),random:pair(randomPeer),
      directory:pair(directoryPeer),network:uidOf(network),raw:uidOf(network)}
    const order=[...arms].sort((a,b)=>hash([uid,a])<hash([uid,b])?-1:1)
    return {pool,node,uid,randomPeer,directoryPeer,cards,order}
  })
}

export function audit(pools,rows){
  const all=new Set()
  const queries=new Map()
  const archive=new Map()
  for(const [pool,p] of pools.entries()){
    for(const [group,book] of [[p.support,archive],[p.queries,queries]]){
      for(const {uid,node} of group){
        assert.ok(!all.has(uid)&&[0,1,2,3].includes(node))
        all.add(uid)
        book.set(uid,{pool,node})
      }
    }
  }
  assert.equal(rows.length,queries.size)
  for(const {uid,pool,node,cards,order,randomPeer,directoryPeer} of rows){
    assert.deepEqual(queries.get(uid),{pool,node})
    queries.delete(uid)
    assert.deepEqual([...order].sort(),[...arms].sort())
    assert.deepEqual(Object.keys(cards).sort(),[...arms].sort())
    assert.equal(cards.none,null)
    assert.equal(cards.raw,cards.network)
    assert.equal(cards.localRaw,cards.local)
    for(const peer of [randomPeer,directoryPeer])assert.ok([0,1,2,3].includes(peer)&&peer!==node)
    for(const a of arms){
      if(cards[a]===null)continue
      const r=archive.get(cards[a])
      assert.equal(r?.pool,pool,'Cross-pool or missing history')
      if(a==='local')assert.equal(r.node,node)
      if(a==='random'||a==='directory')assert.ok([node,a==='random'?randomPeer:directoryPeer].includes(r.node))
    }
  }
  assert.equal(queries.size,0)
}

function pinned(url,value){
  const raw=JSON.stringify(value)+'\n'
  if(process.argv.includes('--freeze')&&!existsSync(url))writeFileSync(url,raw,{flag:'wx'})
  assert.equal(hash(readFileSync(url,'utf8').replaceAll('\r\n','\n')),hash(raw))
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const manifest=JSON.parse(readFileSync(new URL('panel.json',here),'utf8'))
  const blind=readFileSync(new URL('blind.json',work),'utf8')
  assert.equal(hash(blind),manifest.commitments.blind)
  const {pools}=JSON.parse(blind)
  const rows=pools.flatMap(compile)
  audit(pools,rows)
  const design={panel:manifest.commitments.blind,arms,queries:rows.length,
    logicalSlots:rows.length*arms.length,summaryBytesPerNode:256,
    schedule:hash(JSON.stringify(rows)+'\n')}
  // Check the published commitment before writing anything to the local workspace.
  pinned(new URL('schedule.json',here),design)
  const url=new URL('schedule.json',work)
  if(!existsSync(url))writeFileSync(url,JSON.stringify(rows)+'\n',{flag:'wx'})
  pinned(url,rows)
  console.log('Blind schedule verified',design.queries,'queries,',design.logicalSlots,'logical slots. No inference.')
}
