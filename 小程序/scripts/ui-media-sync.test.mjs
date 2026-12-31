import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { syncMedia } from './ui-media-sync.mjs'

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'ui-media-test-'))
  const journal = join(dir, 'receipts.jsonl')
  const data = Buffer.from('RIFF1234WEBP')
  const file = { file: 'picture.webp', kind: 'IMAGE', contentType: 'image/webp', sizeBytes: data.length,
    sha256: createHash('sha256').update(data).digest('hex') }
  const fileName = '2c01e9c8-146c-44da-9365-c6ef076d73ad.webp'
  const receipt = { fileName, url: 'https://cdn.example.org/ops-media/' + fileName, kind: 'IMAGE',
    contentType: file.contentType, sizeBytes: data.length }
  writeFileSync(join(dir, file.file), data)
  t.after(() => {
    if (existsSync(journal)) unlinkSync(journal)
    unlinkSync(join(dir, file.file))
    rmdirSync(dir)
  })
  return { file, receipt, data, run: request => syncMedia(dir, [file], journal, request) }
}

test('upload once, recheck server bytes when resuming', async t => {
  const { file, receipt, data, run } = fixture(t)
  const methods = []
  const request = async (suffix, options) => {
    methods.push(options.method)
    if (suffix) {
      assert.equal(suffix, '/' + receipt.fileName)
      return new Response(data)
    }
    assert.deepEqual(Buffer.from(await options.body.get('file').arrayBuffer()), data)
    return Response.json(receipt, { status: 201 })
  }
  assert.equal((await run(request))[file.file], receipt.url)
  await run(request)
  assert.deepEqual(methods, ['POST', 'GET', 'GET'])
})

test('a mismatched preview never yields a publishable URL map', async t => {
  const { receipt, run } = fixture(t)
  await assert.rejects(run(async suffix => suffix ? new Response('wrong') : Response.json(receipt, { status: 201 })), /did not verify/)
})

test('do not resend a non-idempotent upload when the receipt was lost', async t => {
  const { run } = fixture(t)
  await assert.rejects(run(async () => { throw Error('disconnected') }), /disconnected/)
  await assert.rejects(run(() => assert.fail('unexpected upload')), /Uncertain/)
})

test('reject an insecure URL even if metadata matches', async t => {
  const { run, receipt } = fixture(t)
  receipt.url = receipt.url.replace('https:', 'http:')
  await assert.rejects(run(async () => Response.json(receipt, { status: 201 })), /Invalid upload receipt/)
})
