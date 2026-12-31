import assert from 'node:assert/strict'
import test from 'node:test'
import { compareCatalog } from './plan-ui-sync.mjs'

const item = { section: 'products', id: 'web', title: '机器人', owners: ['A'], cities: ['370500'], subtype: 'ROBOT/BUY' }
const old = { ...item, id: 'old', state: 'UNPUBLISHED', linked: false }
const plan = (...rows) => compareCatalog([item], { version: 1, rows })

test('reuse server ID and retain existing transaction links', () => {
  const { target: [row] } = plan({ ...old, linked: true })
  assert.equal(row.action, 'reuse')
  assert.equal(row.serverId, 'old')
  assert.equal(row.linked, true)
})

test('same ID allows a rename but not a change of owner', () => {
  assert.equal(plan({ ...old, id: 'web', title: '旧名' }).target[0].action, 'reuse')
  assert.equal(plan({ ...old, id: 'web', owners: ['B'] }).target[0].action, 'review')
})

test('do not merge across cities, merchants, or ambiguous IDs', () => {
  for (const rows of [[{ ...old, cities: ['370100'] }], [{ ...old, owners: ['B'] }], [old, { ...old, id: 'other' }]]) {
    const result = plan(...rows)
    assert.equal(result.target[0].action, 'review')
    assert.ok(result.remaining.every(r => r.action === 'keep'))
  }
})

test('unknown links, active records, global rows and unrelated data are retained', () => {
  const rows = [old, { ...old, id: 'l', linked: true }, { ...old, id: 'u', linked: null },
    { ...old, id: 'a', state: 'PUBLISHED' }, { ...old, id: 'g', cities: ['*'], sample: true },
    { ...old, id: 'different', title: '其他商品' }]
  assert.deepEqual(plan({ ...old, id: 'web' }, ...rows).remaining.map(r => r.action),
    ['reviewRemoval', 'keep', 'keep', 'keep', 'keep', 'keep'])
})

test('missing inventory cannot be interpreted as an empty server', () => {
  assert.throws(() => compareCatalog([item], null))
  assert.throws(() => plan(old, old))
  assert.equal(plan().target[0].action, 'newDraft')
})
