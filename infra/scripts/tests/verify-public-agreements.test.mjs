import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const script = fileURLToPath(new URL('../verify-public-agreements.mjs', import.meta.url))
const run = promisify(execFile)
const types = ['USER_AGREEMENT', 'PRIVACY_POLICY', 'CHILD_PRIVACY_RULES']
const fixture = { title: '仅用于测试', version: 'QA-1', publishedOn: '2020-11-01', sections: [{ title: '一', body: '甲\n乙' }] }
const sha256 = doc => createHash('sha256').update(JSON.stringify({ doc, ...fixture })).digest('hex')

test('首发协议只读核验', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'agreement-verification-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const manifest = join(dir, 'qa-only.json')
  await writeFile(manifest, JSON.stringify(Object.fromEntries(types.map(doc => [doc, { version: fixture.version, sha256: sha256(doc) }]))))
  let privacy = fixture
  let status = 200
  const seen = []
  const server = createServer((req, res) => {
    const match = /^\/api\/v1\/platform\/agreements\/([^/?]+)$/.exec(req.url)
    assert.ok(match)
    assert.equal(req.method, 'GET')
    assert.equal(req.headers.authorization, undefined)
    assert.equal(req.headers.cookie, undefined)
    seen.push(match[1])
    res.writeHead(match[1] === 'PRIVACY_POLICY' ? status : 200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(match[1] === 'PRIVACY_POLICY' ? privacy : fixture))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  const origin = 'http://127.0.0.1:' + server.address().port
  const verify = (...opts) => run(process.execPath, [script, '--api', origin, ...opts])
  const check = () => verify('--approved', manifest)
  async function fails(promise, reason) {
    await assert.rejects(promise, error => error.code === 1 && reason.test(error.stderr))
  }

  await t.test('读取三份生效正文并比对批准清单', async () => {
    assert.match((await check()).stdout, /三份首发协议与批准清单一致/)
    assert.deepEqual(seen, types)
  })
  await t.test('本地批准稿可独立计算同一摘要', async () => {
    const source = join(dir, 'qa-source.json')
    await writeFile(source, JSON.stringify({ sections: [{ body: '甲\n乙', title: '一' }], publishedOn: fixture.publishedOn,
      version: fixture.version, title: fixture.title }, null, 2))
    const result = await run(process.execPath, [script, '--digest', types[0], source])
    assert.equal(result.stdout.trim(), sha256(types[0]))
  })
  await t.test('全功能首发核对交易协议和报名须知，原三份清单不能通过', async () => {
    const allTypes = [...types, 'TRADE_AGREEMENT', 'ENROLLMENT_NOTICE']
    await fails(verify('--scope', 'all', '--approved', manifest), /TRADE_AGREEMENT 缺少有效的批准版本/)
    const full = join(dir, 'full.json')
    await writeFile(full, JSON.stringify(Object.fromEntries(allTypes.map(doc => [doc,
      { version: fixture.version, sha256: sha256(doc) }]))))
    seen.length = 0
    assert.match((await verify('--scope', 'all', '--approved', full)).stdout, /五份/)
    assert.deepEqual(seen, allTypes)
    const source = join(dir, 'qa-source.json')
    await writeFile(source, JSON.stringify(fixture))
    for (const doc of allTypes.slice(3)) {
      const result = await run(process.execPath, [script, '--digest', doc, source])
      assert.equal(result.stdout.trim(), sha256(doc))
    }
  })
  await t.test('未提供业务清单即使正文齐全也未通过', async () => {
    await fails(verify(), /缺少业务批准清单/)
  })
  await t.test('清单漏项或摘要无效时指出对应文档', async () => {
    const incomplete = join(dir, 'incomplete.json')
    await writeFile(incomplete, JSON.stringify({ USER_AGREEMENT: { version: 'QA-1', sha256: 'x' } }))
    await assert.rejects(verify('--approved', incomplete), error => error.code === 1 &&
      types.every(doc => error.stderr.includes(doc + ' 缺少有效的批准版本或 SHA-256')))
  })
  await t.test('未发布明确报告对应协议', async () => {
    status = 404
    await fails(check(), /PRIVACY_POLICY 公开接口 HTTP 404/)
    status = 200
  })
  for (const [testName, changes, reason] of [
    ['不同版本', { version: 'QA-2' }, /与批准版本不符/],
    ['同版本篡改正文', { sections: [{ title: '一', body: '修改后的段落' }] }, /与批准摘要不符/],
    ['生效日在未来', { publishedOn: '2999-01-01' }, /尚未生效/],
    ['不是合法日期', { publishedOn: '2025-02-30' }, /生效日期格式无效/],
    ['无章节', { sections: [] }, /缺少有效章节/],
    ['空白章节标题', { sections: [{ title: ' ', body: '甲' }] }, /缺少有效章节/],
    ['空白正文', { sections: [{ title: '一', body: '　\n\u200b' }] }, /缺少有效章节/],
  ]) {
    await t.test(testName, async () => {
      privacy = { ...fixture, ...changes }
      await fails(check(), reason)
      privacy = fixture
    })
  }
  await t.test('拒绝带凭据的地址且不回显 URL', async () => {
    const wrong = origin.replace('://', '://qa-sentinel-user:qa-sentinel-password@')
    await assert.rejects(run(process.execPath, [script, '--api', wrong]), error =>
      error.code === 1 && /不能包含凭据/.test(error.stderr) && !error.stderr.includes('qa-sentinel'))
  })
})
