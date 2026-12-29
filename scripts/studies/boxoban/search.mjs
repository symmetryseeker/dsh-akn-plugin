import assert from 'node:assert/strict'

// Weighted A* over pushes. Walks are witnesses for legal pushes, not edges.
// Positions are row-major and each board has a closed outer wall.
function parse(rows) {
  const w = rows[0].length, board = rows.join(''), size = board.length
  assert.ok(w >= 3 && rows.length >= 3 && size <= 100)
  assert.ok(rows.every(r => r.length === w && /^#[ #@+.$*]+#$/.test(r)))
  assert.ok([rows[0],rows.at(-1)].every(r => r === '#'.repeat(w)))
  const cells = Array.from({ length: size }, (_, i) => i)
  const boxes = cells.filter(i => '$*'.includes(board[i]))
  const goals = cells.filter(i => '.*+'.includes(board[i]))
  const players = cells.filter(i => '@+'.includes(board[i]))
  assert.ok(boxes.length >= 1 && boxes.length <= 4 && boxes.length === goals.length && players.length === 1)
  return { w, size, boxes, goals, player: players[0], floor: Uint8Array.from(board, c => Number(c !== '#')) }
}

// At most 4! assignments. Allowing two boxes to use the same target would
// give an incorrect lower bound for the registered matching heuristic.
export function minMatch(boxes, tables) {
  let best = Infinity
  function visit(k, used, cost) {
    if (cost >= best) return
    if (k === boxes.length) { best = cost; return }
    for (let i = 0; i < tables.length; i++)
      if (!(used & (1 << i))) visit(k + 1, used | (1 << i), cost + tables[i][boxes[k]])
  }
  visit(0, 0, 0)
  return best
}

function earlier(a, b) {
  return a.f < b.f || (a.f === b.f && (a.h < b.h || (a.h === b.h && a.order < b.order)))
}
function insert(heap, item) {
  let j = heap.length
  while (j > 0) {
    const i = (j - 1) >> 1
    if (!earlier(item, heap[i])) break
    heap[j] = heap[i]
    j = i
  }
  heap[j] = item
}
function pop(heap) {
  const first = heap[0], last = heap.pop()
  if (heap.length) {
    let i = 0
    while (2*i + 1 < heap.length) {
      let j = 2*i + 1
      if (j + 1 < heap.length && earlier(heap[j+1], heap[j])) j++
      if (!earlier(heap[j], last)) break
      heap[i] = heap[j]
      i = j
    }
    heap[i] = last
  }
  return first
}

function path(parent, suffix) {
  const segments = [suffix]
  for (let node = parent; node.parent; node = node.parent) segments.push(node.segment)
  return segments.reverse().join('')
}

export function solve(rows, rule, { start, read, limit = 512 }) {
  assert.ok(['never','immediate','wall','stall-8','stall-32','stall-128'].includes(rule))
  assert.ok(Number.isInteger(limit) && limit >= 1 && limit <= 512)
  const { w, size, boxes, player, goals, floor } = parse(rows)
  const directions = [-w,1,w,-1]
  const isGoal = new Uint8Array(size)
  for (const g of goals) isGoal[g] = 1
  const corner = floor.map((free, p) => Number(free && !isGoal[p] &&
    (!floor[p-w] || !floor[p+w]) && (!floor[p-1] || !floor[p+1])))
  const queue = new Uint8Array(size)
  function distances(reverse) {
    return goals.map(target => {
      const d = new Float64Array(size).fill(Infinity)
      d[target] = 0
      queue[0] = target
      for (let i = 0, n = 1; i < n; i++) {
        const t = queue[i]
        for (const step of directions) {
          const p = t - step
          if (!floor[p] || d[p] !== Infinity || (reverse && !floor[p-step])) continue
          d[p] = d[t] + 1
          queue[n++] = p
        }
      }
      return d
    })
  }
  const manhattan = goals.map(t => Float64Array.from(floor, (_, p) =>
    Math.abs(t % w - p % w) + Math.abs(Math.floor(t/w) - Math.floor(p/w))))
  const pack = list => list.reduce((key, p) => key * size + p, 0)
  const finished = pack(goals)
  const basic = new Map(), enhanced = new Map()
  function lookup(boxes, code, tables, cache) {
    let h = cache.get(code)
    if (h === undefined) { h = minMatch(boxes, tables); cache.set(code, h) }
    return h
  }

  // A second flood for a child must not overwrite the parent's walk tree.
  const walks = new Int8Array(size), area = new Int8Array(size)
  function flood(origin, obstacles, seen) {
    seen.fill(-1)
    for (const b of obstacles) seen[b] = -2
    seen[origin] = 4
    let least = origin
    queue[0] = origin
    for (let i = 0, n = 1; i < n; i++) {
      const p = queue[i]
      for (let k = 0; k < 4; k++) {
        const to = p + directions[k]
        if (!floor[to] || seen[to] !== -1) continue
        seen[to] = k
        queue[n++] = to
        if (to < least) least = to
      }
    }
    return least
  }
  function segment(stand, direction) {
    let str = 'URDL'[direction]
    while (walks[stand] !== 4) {
      const k = walks[stand]
      str = 'urdl'[k] + str
      stand -= directions[k]
    }
    return str
  }

  const root = pack(boxes)
  let bestM = lookup(boxes, root, manhattan, basic)
  const risk = minMatch(boxes, distances(false)) > bestM
  const preempt = start(risk)
  assert.ok(preempt === false || (preempt === true && risk))
  const threshold = rule.startsWith('stall-') ? Number(rule.slice(6)) : Infinity
  const bestG = new Map()
  let heap = [], expanded = 0, serial = 0, stalled = 0, readAt = null, reverse = null
  function result(outcome, moves = null) { return { outcome, expanded, readAt, moves, risk } }
  function enqueue(node) {
    node.h = reverse ? lookup(node.boxes, node.code, reverse, enhanced)
      : lookup(node.boxes, node.code, manhattan, basic)
    if (!Number.isFinite(node.h)) return
    node.f = node.g + 2*node.h
    insert(heap, node)
  }
  function activate() {
    assert.equal(readAt, null)
    assert.equal(read(expanded), 'reverse-match-v1')
    readAt = expanded
    reverse = distances(true)
    const old = heap
    heap = []
    for (const node of old) if (node.g === bestG.get(node.key)) enqueue(node)
  }
  if (preempt || rule === 'immediate' || (rule === 'wall' && risk)) activate()
  if (root === finished) return result('solved', '')
  if (boxes.some(p => corner[p])) return result('exhausted')
  const rootKey = root * size + flood(player, boxes, area)
  bestG.set(rootKey, 0)
  enqueue({ boxes, code: root, player, key: rootKey, g: 0, order: serial++, parent: null })
  while (expanded < limit) {
    while (heap.length && heap[0].g !== bestG.get(heap[0].key)) pop(heap)
    if (!heap.length) return result('exhausted')
    if (!reverse && stalled >= threshold) { activate(); continue }
    const node = pop(heap)
    expanded++
    const m = lookup(node.boxes, node.code, manhattan, basic)
    if (m < bestM) { bestM = m; stalled = 0 } else stalled++
    flood(node.player, node.boxes, walks)
    for (let i = 0; i < node.boxes.length; i++) {
      const box = node.boxes[i]
      for (let k = 0; k < 4; k++) {
        const stand = box - directions[k], to = box + directions[k]
        if (walks[stand] < 0 || !floor[to] || walks[to] === -2 || corner[to]) continue
        const next = node.boxes.slice()
        next[i] = to
        next.sort((a,b) => a-b)
        const code = pack(next)
        if (code === finished) return result('solved', path(node, segment(stand, k)))
        const key = code * size + flood(box, next, area)
        const g = node.g + 1
        if ((bestG.get(key) ?? Infinity) <= g) continue
        bestG.set(key, g)
        enqueue({ boxes: next, code, key, player: box, g, order: serial++,
          parent: node, segment: segment(stand, k) })
      }
    }
  }
  return result('budget')
}
