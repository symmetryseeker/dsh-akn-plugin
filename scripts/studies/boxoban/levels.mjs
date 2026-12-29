import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

export const release = '78011d8c86ad423bfb2e1005012393b4c3c24409'
export const files = {
  valid: '52cd811af721d69eef71a4e3cfc40cd4f635269a8e26d42ec017aa43af02b8a9',
  test: '272928a4e7c185fdf84daa523b298750b6ff08703cb0c20d3be7eff93acc5256',
}
export const hex = data => createHash('sha256').update(data).digest('hex')

export function readLevels(split) {
  assert.ok(Object.hasOwn(files, split))
  const data = readFileSync('.work/boxoban-59-' + split + '.txt')
  assert.equal(hex(data), files[split], 'Unexpected level file')
  const levels = data.toString('utf8').trimEnd().split('\n\n')
  assert.equal(levels.length, 1000)
  return levels.map((part, i) => {
    const [name, ...rows] = part.split('\n')
    assert.equal(name, '; ' + i)
    assert.equal(rows.length, 10)
    assert.ok(rows.every(r => /^#[ #$@.]{8}#$/.test(r)))
    assert.ok([rows[0], rows[9]].every(r => r === '#'.repeat(10)))
    const board = rows.join('')
    for (const [symbol,n] of [['.',4],['$',4],['@',1]]) assert.equal(board.split(symbol).length, n+1)
    return rows
  })
}

// D4 includes all quarter turns and their reflections. Wall-only grouping is
// deliberately coarser than comparing literal tasks or just their targets.
export function layout(rows) {
  const keys = []
  let a = rows.map(row => row.replace(/[^#]/g, ' '))
  for (let r = 0; r < 4; r++) {
    keys.push(a.join(''), [...a].reverse().join(''))
    a = a.map((_, j) => a.map(row => row[j]).reverse().join(''))
  }
  return keys.sort()[0]
}

export function inventory(valid, test) {
  const groups = new Map()
  const index = new Map()
  for (const [i, rows] of test.entries()) {
    const key = layout(rows)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(i)
  }
  const excluded = []
  for (const [i, rows] of valid.entries()) {
    const key = layout(rows)
    if (groups.has(key)) excluded.push(i)
    else index.set(key, true)
  }
  return {
    validCount: valid.length, excluded, calibrationPools: index.size,
    testCount: test.length, testPools: groups.size,
    duplicates: [...groups.values()].filter(g => g.length > 1),
  }
}
