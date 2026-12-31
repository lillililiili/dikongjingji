import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'

const kinds = {
  products: 'productId', articles: 'articleId', videos: 'videoId', activities: 'activityId',
  venues: 'venueId', inspections: 'serviceId', services: 'serviceId', courses: 'courseId',
}
const unique = values => [...new Set(values)].sort()
const cleanTitle = title => title.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
const identity = row => row.section + '/' + row.id
const nameKey = row => row.section + '/' + cleanTitle(row.title)
const fingerprint = row => JSON.stringify([row.section, row.subtype, unique(row.cities), unique(row.owners)])
const businessKey = row => JSON.stringify([nameKey(row), fingerprint(row)])

function describe(section, { data: d, query, path }) {
  const id = d[kinds[section]]
  if (!id || !path.endsWith('/' + id)) throw Error('Unexpected detail key: ' + path)
  let subtype = d.type ?? ''
  let cities = [query.cityCode]
  let owners
  switch (section) {
    case 'products':
      subtype = d.category + '/' + d.saleMode
      owners = d.offers.map(o => o.merchant.organizationId)
      break
    case 'articles':
    case 'videos':
      subtype = d.kind ?? 'VIDEO'
      cities = [d.cityCode ?? '*']
      owners = [d.author.organizationId ?? d.author.kind + '/' + d.author.name]
      break
    case 'courses':
      subtype = d.topic
      cities = ['*']
      owners = [d.organization.organizationId]
      break
    case 'activities': owners = [d.organizer.organizationId]; break
    case 'venues': owners = [d.operator.organizationId]; break
    case 'inspections':
      cities = d.serviceCities.map(c => c.code)
      owners = [d.provider.providerId]
      break
    case 'services':
      cities = d.cities.map(c => c.cityCode)
      owners = [d.provider.providerId]
      break
  }
  const title = d.name ?? d.title
  if (!title || !cities.length || !owners.length || [...cities, ...owners].some(v => !v)) {
    throw Error('Missing business identity: ' + path)
  }
  return { section, id, title, subtype, cities: unique(cities), owners: unique(owners) }
}

export function webCatalog(dir) {
  const sums = readFileSync(join(dir, 'SHA256SUMS'), 'utf8').trim().split(/\r?\n/)
  for (const line of sums) {
    const [digest, file] = line.split('  ')
    if (!/^(?:(?:media|catalog)\/)?[\w.-]+\.[a-z0-9]+$/.test(file) ||
        createHash('sha256').update(readFileSync(join(dir, file))).digest('hex') !== digest) {
      throw Error('Corrupt entry: ' + file)
    }
  }
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json')))
  const result = new Map()
  for (const section of Object.keys(kinds)) {
    const records = JSON.parse(readFileSync(join(dir, 'catalog', section + '.json')))
    for (const [index, record] of records.entries()) {
      const row = describe(section, record)
      const key = identity(row)
      const previous = result.get(key)
      if (previous) {
        if (!isDeepStrictEqual(records[previous.index].data, record.data)) throw Error('Conflicting snapshots: ' + key)
        continue
      }
      result.set(key, { ...row, index })
    }
    if ([...result.values()].filter(row => row.section === section).length !== manifest.distinctDetails[section]) {
      throw Error('Incomplete snapshot: ' + section)
    }
  }
  const lists = {
    discover: ['articleId', 'articles', 'videos'], shelves: ['productId', 'products'],
    'activity-list': ['activityId', 'activities'], 'venue-list': ['venueId', 'venues'],
    'inspection-list': ['serviceId', 'inspections'], 'service-list': ['serviceId', 'services'],
    'course-list': ['courseId', 'courses'],
  }
  for (const [list, [field, ...sections]] of Object.entries(lists)) {
    for (const page of JSON.parse(readFileSync(join(dir, 'catalog', list + '.json')))) {
      for (const item of page.data.items) {
        if (!sections.some(section => result.has(section + '/' + item[field]))) {
          throw Error('Missing detail for ' + list + ': ' + item[field])
        }
      }
    }
  }
  return [...result.values()]
}

export function blockedSessions(dir, timestamp) {
  const blocked = []
  for (const section of ['activities', 'venue-sessions']) {
    const rows = JSON.parse(readFileSync(join(dir, 'catalog', section + '.json')))
    for (const { path, data } of rows) {
      for (const s of data.sessions) {
        if (!['OPEN', 'FULL_WAITLIST'].includes(s.status)) continue
        const reasons = []
        if (!(Date.parse(s.startsAt) > timestamp)) reasons.push('startedOrUnknown')
        if (section === 'activities' && !(Date.parse(s.enrollmentClosesAt) > timestamp)) reasons.push('deadlineOrUnknown')
        if (s.saleStopped) reasons.push('saleStopped')
        if (s.status === 'OPEN' && !(s.seatsLeft > 0)) reasons.push('noSeats')
        if (reasons.length) blocked.push({ section, path, sessionId: s.sessionId, reasons })
      }
    }
  }
  return blocked
}

// Read-only comparison. The API snapshots are partial views, never a deletion list.
export function compareCatalog(web, inventory) {
  if (inventory?.version !== 1 || !Array.isArray(inventory.rows)) throw Error('A complete server inventory is required')
  const live = inventory.rows
  const ids = new Map()
  for (const r of live) {
    if (!Object.hasOwn(kinds, r.section) || !r.id || !r.title || !Array.isArray(r.owners) ||
        !Array.isArray(r.cities) || !r.state || ids.has(identity(r))) throw Error('Invalid or duplicate inventory row')
    ids.set(identity(r), r)
  }
  const used = new Set()
  const blocked = new Set()
  const target = web.map(row => {
    const same = ids.get(identity(row))
    const names = live.filter(r => nameKey(r) === nameKey(row))
    const candidates = same ? [same] : names.filter(r => businessKey(r) === businessKey(row))
    const match = candidates[0]
    if (match && candidates.length === 1 && fingerprint(match) === fingerprint(row) &&
        (same || web.filter(w => businessKey(w) === businessKey(row)).length === 1) &&
        !used.has(identity(match)) && (same || !web.some(w => identity(w) === identity(match)))) {
      used.add(identity(match))
      return { ...row, action: 'reuse', serverId: match.id, previousTitle: match.title,
        previousState: match.state, updated: match.updated, linked: match.linked }
    }
    const ambiguous = same ? [same, ...names] : names
    for (const r of ambiguous) blocked.add(identity(r))
    return { ...row, action: ambiguous.length ? 'review' : 'newDraft', candidates: unique(ambiguous.map(r => r.id)) }
  })
  const remaining = live.filter(r => !used.has(identity(r))).map(row => {
    const duplicate = target.some(t => t.action === 'reuse' && businessKey(t) === businessKey(row))
    const local = row.cities.length > 0 && row.cities.every(c => ['370100','370500'].includes(c))
    const candidate = !blocked.has(identity(row)) && local && row.linked === false &&
      (row.sample === true || duplicate) && ['DRAFT','UNPUBLISHED','OFFLINE','DISABLED'].includes(row.state)
    return { ...row, action: candidate ? 'reviewRemoval' : 'keep' }
  })
  return { target, remaining }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [, , dir, input, output] = process.argv
  if (!dir || !output) throw Error('Usage: node scripts/plan-ui-sync.mjs <snapshot-dir> <inventory.json|--web-only> <new-report.json>')
  const web = webCatalog(dir)
  const plan = input === '--web-only' ? { web } : compareCatalog(web, JSON.parse(readFileSync(input, 'utf8').replace(/^\uFEFF/, '')))
  const checkedAt = new Date()
  const excludedSessions = blockedSessions(dir, checkedAt.getTime())
  writeFileSync(output, JSON.stringify({ mode: 'review-only', checkedAt, excludedSessions, ...plan }, null, 2) + '\n', { flag: 'wx' })
  console.log('Web records:', web.length, 'Inventory compared:', Boolean(plan.target), 'Stale sessions:', excludedSessions.length)
}
