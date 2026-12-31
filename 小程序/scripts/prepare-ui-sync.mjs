import { createHash } from 'node:crypto'
import { readFileSync, mkdirSync, writeFileSync, mkdtempSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { basename, join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

// Read only the inert JSON blocks of the offline prototype. No page scripts are evaluated.
const root = fileURLToPath(new URL('../', import.meta.url))
const html = readFileSync(resolve(process.argv[2] ?? join(root, '../临时文件夹/小程序端修改/新版本UI.html')), 'utf8')
function block(id) {
  const match = html.match(new RegExp('<script id="' + id + '"[^>]*>([^<]+)</script>'))
  if (!match) throw new Error('Missing prototype block: ' + id)
  return match[1].trim()
}
const { data, assets } = JSON.parse(gunzipSync(Buffer.from(block('bundle'), 'base64')))
const files = JSON.parse(block('files'))
const hash = value => createHash('sha256').update(value).digest('hex')
const out = join(root, '.runtime/ui-sync')
mkdirSync(out, { recursive: true })
const stage = mkdtempSync(join(out, 'preview-'))
mkdirSync(join(stage, 'media'))
mkdirSync(join(stage, 'catalog'))
const checksums = []
function save(name, content) {
  writeFileSync(join(stage, name), content, { flag: 'wx' })
  checksums.push(hash(content) + '  ' + name)
}
function json(name, object) {
  save(name, JSON.stringify(object, null, 2) + '\n')
}
const aliases = new Map()
const byName = new Map()
const extensions = {}
for (const [path, name] of Object.entries(assets)) {
  if (!/^[a-f0-9]{18}\.(png|svg|webp|ttf|mp4)$/.test(name) || !files[name]) throw new Error('Bad asset ' + path)
  const file = 'media/' + name
  aliases.set(path, file)
  const leaf = basename(path)
  if (!byName.has(leaf)) byName.set(leaf, file)
  else if (byName.get(leaf) !== file) byName.set(leaf, null)
}
for (const file of new Set(aliases.values())) {
  const bytes = Buffer.from(files[basename(file)], 'base64')
  const ext = file.split('.').pop()
  const signature = bytes.subarray(0, 256).toString('latin1')
  const valid = { webp: signature.startsWith('RIFF') && signature.slice(8, 12) === 'WEBP',
    mp4: signature.slice(4, 8) === 'ftyp', png: signature.startsWith('\x89PNG'),
    ttf: signature.startsWith('\x00\x01\x00\x00'), svg: signature.includes('<svg') }
  if (!valid[ext]) throw new Error('Invalid media: ' + file)
  extensions[ext] = (extensions[ext] ?? 0) + 1
  save(file, bytes)
}
json('media-map.json', Object.fromEntries(aliases))

// Only public catalog resources. Exclude identity, interactions, checkout, legal and user state.
const sections = new Map(Object.entries({
  'home/carousel': 'carousel', 'v2/home': 'home',
  'mall/products': 'shelves', 'mall/products/#': 'products', 'mall/merchants/#': 'merchants',
  'content/feed': 'discover', 'content/articles/#': 'articles', 'content/videos/#': 'videos',
  'content/related': 'related', 'v2/related': 'recommendations',
  'activities': 'activity-list', 'activities/#': 'activities',
  'venues': 'venue-list', 'venues/#': 'venues', 'venues/#/sessions': 'venue-sessions',
  'venues/#/devices': 'venue-devices', 'experience/product-experiences': 'experiences',
  'inspection/portal': 'inspection-portal', 'inspection/filters': 'inspection-filters',
  'inspection/services': 'inspection-list', 'inspection/services/#': 'inspections',
  'pro-services': 'service-list', 'pro-services/#': 'services',
  'courses': 'course-list', 'courses/#': 'courses', 'providers/#': 'providers',
}))
const omit = /^(token|authorization|password|secret|phone|mobile|email|userId|accountId|reviews|comments|liked|followingAuthor|likeCount|commentCount|readerCount|favoriteCount|enrollmentId|tradeOrderId|orderId|openid|unionid|buyer|purchaser|contact|contactPhone|contactName|isFavorite|mine|profile)$/i
let references = 0
function clean(value) {
  if (Array.isArray(value)) return value.map(clean)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([key]) => !omit.test(key)).map(([key, v]) => [key, clean(v)]))
  }
  if (typeof value !== 'string') return value
  if (/^(https?:\/\/|\/(?:api|static|assets|cache|ops-media)\/)/.test(value)) {
    const path = new URL(value, 'https://invalid.local').pathname
    const file = aliases.get(path) ?? byName.get(basename(path))
    if (!file) throw new Error('Missing media reference: ' + path)
    references++
    return file
  }
  return value
}
const groups = new Map()
const identities = new Map()
for (const [route, value] of Object.entries(data.client)) {
  if (!route.startsWith('GET ')) continue
  const url = new URL(route.slice(4), 'https://invalid.local')
  const key = url.pathname.replace(/^\/(?:api\/v1\/)?/, '').replace(/[a-f0-9-]{36}/g, '#')
  const section = sections.get(key)
  if (!section) continue
  const query = Object.fromEntries([...url.searchParams].filter(([name]) =>
    /^(cityCode|shelf|page|size|channel|category|type|sort|projectId|date|refType|refId|productId|topic|id|facet|priceMode|format|merchantId|group|ids|limit|articleId|scope)$/.test(name)))
  const record = { path: url.pathname, query, data: clean(value) }
  if (!groups.has(section)) groups.set(section, [])
  groups.get(section).push(record)
  if (key.endsWith('/#')) {
    if (!identities.has(section)) identities.set(section, new Set())
    identities.get(section).add(url.pathname)
  }
}
for (const section of sections.values()) {
  if (!groups.has(section)) throw new Error('No rows for ' + section)
  const rows = groups.get(section)
  if (new Set(rows.map(r => JSON.stringify([r.path,r.query]))).size !== rows.length) {
    throw new Error('Ambiguous request keys for ' + section)
  }
  const body = JSON.stringify(rows)
  if (/localhost|127\.0\.0\.1|Bearer |accessToken|refreshToken|(?<!\d)1[3-9]\d{9}(?!\d)/i.test(body)) throw new Error('Review required: ' + section)
  json('catalog/' + section + '.json', rows)
}
const manifest = {
  version: 1, usage: 'offline-review-only', sourceSha256: hash(html),
  notices: ['仅供核对，不接入正式数据库，不公开媒体。', '库存、价格、支付能力、场次及余位均为原型快照，上架前须复核。'],
  cities: [...new Set(groups.get('home').map(row => row.query.cityCode))],
  sections: Object.fromEntries([...groups].map(([k, rows]) => [k, rows.length])),
  distinctDetails: Object.fromEntries([...identities].map(([k, ids]) => [k, ids.size])),
  media: { files: new Set(aliases.values()).size, aliases: aliases.size, references, extensions },
}
json('manifest.json', manifest)
writeFileSync(join(stage, 'SHA256SUMS'), checksums.join('\n') + '\n')
const archive = stage + '.tar.gz'
execFileSync('tar', ['-czf', archive, '-C', stage, 'manifest.json', 'SHA256SUMS', 'catalog', 'media-map.json', 'media'])
const sha256 = hash(readFileSync(archive))
writeFileSync(archive + '.sha256', sha256 + '  ' + basename(archive) + '\n')
console.log(JSON.stringify({ archive, sha256, ...manifest }))
