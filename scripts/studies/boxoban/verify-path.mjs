import assert from 'node:assert/strict'

// Independent coordinate replay. No search state, distances, heap, occupancy
// code, or upstream claim of success is used to decide whether a path solves.
export function replay(rows, moves, expectedBoxes = 4) {
  assert.ok(Array.isArray(rows) && rows.length >= 3 && rows.every(r =>
    typeof r === 'string' && r.length === rows[0].length && /^[# @+*.$]+$/.test(r)))
  const board = rows.map(r => [...r])
  const targets = []
  let player, count = 0
  for (const [y, line] of board.entries()) for (const [x, symbol] of line.entries()) {
    if (symbol === '.' || symbol === '*' || symbol === '+') targets.push([x,y])
    if (symbol === '@' || symbol === '+') {
      assert.equal(player, undefined)
      player = [x,y]
    }
    if (symbol === '$' || symbol === '*') { line[x] = '$'; count++ }
    else if (symbol !== '#') line[x] = ' '
  }
  assert.ok(player && targets.length === expectedBoxes && count === expectedBoxes)
  const done = () => targets.every(([x,y]) => board[y][x] === '$')
  let steps = 0, pushes = 0
  const verdict = reason => ({ passed: reason === 'solved', reason, steps, pushes })
  if (moves === null) return verdict('no-path')
  if (typeof moves !== 'string' || /[^udlrUDLR]/.test(moves)) return verdict('bad-encoding')
  let [x,y] = player
  for (const symbol of moves) {
    if (done()) return verdict('trailing-action')
    const direction = symbol.toLowerCase()
    const dx = Number(direction === 'r') - Number(direction === 'l')
    const dy = Number(direction === 'd') - Number(direction === 'u')
    const next = board[y+dy]?.[x+dx]
    if (next !== '$' && next !== ' ') return verdict('blocked-step')
    if ((next === '$') !== (symbol !== direction)) return verdict('wrong-action')
    if (next === '$') {
      if (board[y+2*dy]?.[x+2*dx] !== ' ') return verdict('blocked-push')
      board[y+2*dy][x+2*dx] = '$'
      board[y+dy][x+dx] = ' '
      pushes++
    }
    steps++
    x += dx
    y += dy
  }
  return verdict(done() ? 'solved' : 'unfinished')
}
