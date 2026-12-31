import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { webCatalog } from './plan-ui-sync.mjs'

const sha = data => createHash('sha256').update(data).digest('hex')
const read = path => JSON.parse(readFileSync(path, 'utf8'))
const formats = { webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', mp4: 'video/mp4' }

function saveReport(path, value) {
  const body = JSON.stringify(value, null, 2) + '\n'
  if (existsSync(path) && readFileSync(path, 'utf8') === body) return
  writeFileSync(path, body, { flag: 'wx' })
}

export function inspectMedia(dir) {
  webCatalog(dir)
  const manifest = read(join(dir, 'manifest.json'))
  const aliases = new Set(Object.values(read(join(dir, 'media-map.json'))))
  const index = new Map()
  let references = 0
  for (const [section, count] of Object.entries(manifest.sections)) {
    if (!/^[a-z-]+$/.test(section)) throw Error('Invalid catalog section')
    const records = read(join(dir, 'catalog', section + '.json'))
    if (records.length !== count) throw Error('Missing records: ' + section)
    JSON.stringify(records, (_, value) => {
      if (typeof value !== 'string' || !value.startsWith('media/')) return value
      const match = /^media\/[a-f0-9]{18}\.(webp|png|jpg|mp4)$/.exec(value)
      if (!match || !aliases.has(value)) throw Error('Invalid reference: ' + value)
      references++
      if (!index.has(value)) {
        const data = readFileSync(join(dir, value))
        const kind = match[1] === 'mp4' ? 'VIDEO' : 'IMAGE'
        const type = match[1]
        const valid = {
          webp: data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP',
          png: data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a',
          jpg: data.subarray(0, 3).toString('hex') === 'ffd8ff',
          mp4: data.toString('ascii', 4, 8) === 'ftyp',
        }
        if (!valid[type] || data.length > (kind === 'VIDEO' ? 50 : 5) * 1024 ** 2) throw Error('Unsupported file: ' + value)
        index.set(value, { file: value, sha256: sha(data), kind, contentType: formats[type], sizeBytes: data.length, references: 0 })
      }
      index.get(value).references++
      return value
    })
  }
  if (references !== manifest.media.references || !references) throw Error('Incomplete media references')
  return [...index.values()]
}

function checkReceipt(file, receipt) {
  const url = new URL(receipt.url)
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
      !/^[a-f0-9-]{36}\.(jpg|webp|png|mp4)$/.test(receipt.fileName) ||
      !url.pathname.endsWith('/' + receipt.fileName) ||
      receipt.contentType !== file.contentType || receipt.sizeBytes !== file.sizeBytes || receipt.kind !== file.kind) {
    throw Error('Invalid upload receipt for ' + file.file)
  }
}

export async function syncMedia(dir, files, journal, request) {
  const receipts = new Map()
  const waiting = new Set()
  if (existsSync(journal)) {
    for (const line of readFileSync(journal, 'utf8').split(/\r?\n/).filter(Boolean)) {
      const { digest, receipt } = JSON.parse(line)
      if (receipt) {
        receipts.set(digest, receipt)
        waiting.delete(digest)
      } else waiting.add(digest)
    }
  }
  if (waiting.size) throw Error('Uncertain upload outcome. Reconcile unfinished receipts before resuming.')
  const record = entry => appendFileSync(journal, JSON.stringify(entry) + '\n', { mode: 0o600 })
  const mapping = {}
  const verified = new Set()
  for (const file of files) {
    const digest = file.sha256
    let receipt = receipts.get(digest)
    if (!receipt) {
      const data = readFileSync(join(dir, file.file))
      if (sha(data) !== digest) throw Error('Changed since validation: ' + file.file)
      const body = new FormData()
      body.set('file', new Blob([data], { type: file.contentType }), file.file.slice(6))
      // The upload API is not idempotent. Stop on uncertain results rather than duplicating files.
      record({ digest })
      const result = await request('', { method: 'POST', body })
      if (result.status !== 201) throw Error('Media upload HTTP ' + result.status)
      receipt = await result.json()
      checkReceipt(file, receipt)
      record({ digest, receipt })
      receipts.set(digest, receipt)
    }
    checkReceipt(file, receipt)
    if (!verified.has(digest)) {
      const preview = await request('/' + receipt.fileName, { method: 'GET' })
      if (preview.status !== 200 || sha(Buffer.from(await preview.arrayBuffer())) !== digest) {
        throw Error('Server file did not verify: ' + file.file)
      }
      verified.add(digest)
    }
    mapping[file.file] = receipt.url
  }
  return mapping
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [, , directory, mode = '--check'] = process.argv
  if (!directory || !['--check', '--upload'].includes(mode)) throw Error('Expected <snapshot directory> [--check|--upload]')
  const dir = resolve(directory)
  const files = inspectMedia(dir)
  const images = files.filter(f => f.kind === 'IMAGE').length
  console.log({ images, videos: files.length - images, unique: new Set(files.map(f => f.sha256)).size,
    bytes: files.reduce((n, f) => n + f.sizeBytes, 0), references: files.reduce((n, f) => n + f.references, 0) })
  if (mode === '--check') {
    saveReport(dir + '.media.json', files)
  } else {
    const token = process.env.LA_OPS_TOKEN
    if (!token) throw Error('Platform operator session required')
    const mapping = await syncMedia(dir, files, join(dir, '..', 'ops-8443-receipts.jsonl'), (suffix, options) =>
      fetch('https://47.105.112.199:8443/api/v1/ops/media' + suffix, {
        ...options, redirect: 'error', signal: AbortSignal.timeout(90000), headers: { Authorization: 'Bearer ' + token },
      }))
    saveReport(dir + '.urls.json', mapping)
    console.log('Verified media URLs:', Object.keys(mapping).length)
  }
}
