import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const ORIGIN = 'https://47.105.112.199:8443'
const PUBLIC_PREFIX = `${ORIGIN}/prod-public-assets/ops/ops-media/`
const CITY_CENTERS = {
  '370100': { lon: 117.1201, lat: 36.6512 },
  '370500': { lon: 118.6748, lat: 37.4347 },
}

const LEGACY_PRODUCT_IDS_WITH_ORDERS = [
  '0fc4a189-44af-45a2-9a22-1ca11c240920',
  'c0d8a938-6d11-497f-9ecd-fa240b7ec59d',
  '0aec57f7-abd8-4f24-857a-0a6774780be9',
]
const LEGACY_PRODUCT_IDS_UNUSED = [
  '79992fe4-a9d6-4732-a69e-f1d4b95871e6',
  'b89fff3f-825c-41e5-b3b4-88795cfecee2',
]
const LEGACY_INSPECTION_IDS = [
  'fea8a3cf-efa8-41ab-be15-283970ba2858',
  '304c6d5c-60c0-4185-8816-6d951618d6b0',
]
const LEGACY_ACTIVITY_IDS = ['16d68ae9-db8f-4030-8952-b33dee6cdf3b']
const LEGACY_VENUE_IDS = ['58833da0-03b5-4c1b-83ed-31711a77caf5']
const LEGACY_SLIDE_IDS = [
  'eee14148-a411-4f1e-86dd-12cf6e69305c',
  'e6d253ce-3dd7-4469-bcd2-2da8f639520a',
  '17a1099a-df16-498f-90df-6f318a8352e0',
]
const LEGACY_ORG_IDS_INSPECTION_PROFILE = [
  '30697406-54fa-4968-95b7-c3e80ee9aaa6',
  '8824181d-bcbb-46b5-bda1-c00bbcbcce02',
]

function detUuid(key) {
  const h = createHash('sha256').update(key).digest('hex').slice(0, 32).split('')
  h[12] = '5'
  h[16] = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16)
  const s = h.join('')
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20, 32)}`
}

function sqlStr(val) {
  if (val === null || val === undefined) return 'NULL'
  return `'${String(val).replaceAll('\0', '').replaceAll("'", "''")}'`
}

function sqlNum(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return 'NULL'
  return String(Number(val))
}

function sqlBool(val) {
  return val ? 'true' : 'false'
}

function sqlJson(val) {
  return `${sqlStr(JSON.stringify(val))}::jsonb`
}

function sqlTimestamptz(val) {
  if (!val) return 'NULL'
  const ts = Date.parse(val)
  if (!Number.isFinite(ts)) throw new Error(`Invalid timestamp: ${val}`)
  return `${sqlStr(new Date(ts).toISOString())}::timestamptz`
}

function sqlUuid(val) {
  if (val === null || val === undefined) return 'NULL'
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val)) {
    throw new Error(`Invalid UUID: ${val}`)
  }
  return `${sqlStr(val.toLowerCase())}::uuid`
}

function truncate(val, max) {
  if (val === null || val === undefined) return null
  const s = String(val)
  return s.length > max ? s.slice(0, max) : s
}

function makeMediaResolver(urlMap) {
  const resolveUrl = ref => {
    if (!ref) return null
    const mapped = urlMap[ref]
    if (!mapped) throw new Error(`Missing uploaded media mapping for ${ref}`)
    if (!mapped.startsWith('https://') || /localhost|127\.0\.0\.1/.test(mapped)) {
      throw new Error(`Invalid resolved media URL for ${ref}: ${mapped}`)
    }
    return mapped
  }
  const resolveOpsMediaKey = ref => {
    const full = resolveUrl(ref)
    if (full.startsWith(PUBLIC_PREFIX)) {
      return `ops-media/${full.slice(PUBLIC_PREFIX.length)}`
    }
    return full
  }
  return { resolveUrl, resolveOpsMediaKey }
}

function uniqueBy(arr, keyFn) {
  const map = new Map()
  for (const item of arr) {
    const k = keyFn(item)
    if (!map.has(k)) map.set(k, item)
  }
  return [...map.values()]
}

function orgCodeFromId(id) {
  return `UI-${id.slice(0, 8).toUpperCase()}`
}

function inferInspectionMethods(service) {
  const text = `${service.name} ${service.summary || ''}`
  const methods = new Set()
  if (/无人机|航拍|飞行|空中|光伏|管线/.test(text)) methods.add('UAV')
  if (/机器人|机器狗|四足|轮式|地面|仓储|变电站|管廊/.test(text)) methods.add('ROBOT')
  if (!methods.size) methods.add('UAV')
  return [...methods]
}

function inferPickupAndExpress(offer, cityName) {
  const note = `${offer.deliveryNote || ''} ${offer.shippingNote || ''}`
  const hasPickup = /自提|上门取|到店/.test(note)
  const pickupPoint = hasPickup ? truncate(`${cityName}门店自提点`, 120) : null
  const expressAvailable = true
  return { expressAvailable, pickupPoint }
}

export function buildUiSyncSql(snapshotDir, urlMap) {
  const read = name => JSON.parse(readFileSync(join(snapshotDir, 'catalog', `${name}.json`), 'utf8'))
  const { resolveUrl, resolveOpsMediaKey } = makeMediaResolver(urlMap)

  const products = read('products').map(r => r.data)
  const shelves = read('shelves')
  const merchants = read('merchants').map(r => r.data)
  const providers = read('providers').map(r => r.data)
  const inspections = read('inspections').map(r => r.data)
  const services = read('services').map(r => r.data)
  const activities = read('activities').map(r => r.data)
  const venues = read('venues').map(r => r.data)
  const venueDevices = read('venue-devices')
  const venueSessions = read('venue-sessions')
  const courses = read('courses').map(r => r.data)
  const articlesRaw = read('articles').map(r => r.data)
  const articles = uniqueBy(articlesRaw, a => a.articleId)
  const videos = read('videos').map(r => r.data)
  const carousel = read('carousel')

  const fallbackCoverUrl = resolveUrl(products[0].coverImage.url)
  const fallbackVenueCoverUrl = resolveUrl(venues[0].coverImage.url)
  const fallbackActivityCoverUrl = resolveUrl(activities[0].coverImage.url)
  const fallbackInspectionCoverUrl = resolveUrl(inspections[0].coverImage.url)

  // Map product -> shelf city
  const productShelfCities = new Map()
  for (const s of shelves) {
    for (const item of s.data.items || []) {
      const set = productShelfCities.get(item.productId) || new Set()
      set.add(s.query.cityCode)
      productShelfCities.set(item.productId, set)
    }
  }

  // Collect org metadata
  const orgMap = new Map()
  const ensureOrg = (id, name, cityCode) => {
    const existing = orgMap.get(id) || {
      id,
      name: name || id,
      cityCode: cityCode || null,
      identities: new Set(),
      inspectionProvider: false,
      proProvider: false,
    }
    if (name && (!existing.name || existing.name === id)) existing.name = name
    if (cityCode && !existing.cityCode) existing.cityCode = cityCode
    orgMap.set(id, existing)
    return existing
  }
  for (const m of merchants) {
    const o = ensureOrg(m.merchantId, m.name, m.saleCityCodes?.[0] || null)
    o.identities.add('MERCHANT')
  }
  for (const p of providers) {
    const o = ensureOrg(p.providerId, p.name, p.cityCode || null)
    o.identities.add('SERVICE_PROVIDER')
    o.inspectionProvider = true
    o.proProvider = true
  }
  for (const p of products) {
    for (const off of p.offers || []) {
      const o = ensureOrg(off.merchant.organizationId, off.merchant.name, null)
      o.identities.add('MERCHANT')
    }
  }
  for (const a of activities) {
    const o = ensureOrg(a.organizer.organizationId, a.organizer.name, null)
    o.identities.add('ACTIVITY_ORGANIZER')
    if (a.coOrganizer) {
      const co = ensureOrg(a.coOrganizer.organizationId, a.coOrganizer.name, null)
      co.identities.add('ACTIVITY_ORGANIZER')
    }
  }
  for (const v of venues) {
    const o = ensureOrg(v.operator.organizationId, v.operator.name, null)
    o.identities.add('VENUE_OPERATOR')
  }
  for (const ins of inspections) {
    const o = ensureOrg(ins.provider.providerId, ins.provider.name, ins.serviceCities?.[0]?.code || null)
    o.identities.add('SERVICE_PROVIDER')
    o.inspectionProvider = true
  }
  for (const sv of services) {
    const o = ensureOrg(sv.provider.providerId, sv.provider.name, sv.cities?.[0]?.cityCode || null)
    o.identities.add('SERVICE_PROVIDER')
    o.proProvider = true
  }
  for (const c of courses) {
    const o = ensureOrg(c.organization.organizationId, c.organization.name, null)
    o.identities.add('MERCHANT')
  }

  const lines = []
  const emit = s => lines.push(s)

  emit('-- Generated by 小程序/scripts/build-ui-sync-sql.mjs (idempotent single-transaction sync)')
  emit('BEGIN;')
  emit("SET LOCAL lock_timeout = '10s';")
  emit("SET LOCAL statement_timeout = '120s';")
  emit('')

  // 0. Ensure target cities 370100 & 370500 are OPEN
  emit('-- 0. Ensure Jinan (370100) and Dongying (370500) are OPEN')
  emit("UPDATE platform_city SET service_status = 'OPEN', updated_at = NOW() WHERE city_code IN ('370100', '370500') AND service_status <> 'OPEN';")
  emit('')

  // 1. Clean/offline legacy public catalog records while preserving historical rows & FKs
  emit('-- 1. Retire legacy public catalog items (unified HTML style, preserve history & FKs)')
  emit(`UPDATE mall_product SET status = 'OFFLINE', cover_url = ${sqlStr(fallbackCoverUrl)}, updated_at = NOW() WHERE id IN (${LEGACY_PRODUCT_IDS_WITH_ORDERS.map(sqlUuid).join(', ')});`)
  emit(`UPDATE mall_offer SET status = 'DISABLED', updated_at = NOW() WHERE sku_id IN (SELECT id FROM mall_sku WHERE product_id IN (${LEGACY_PRODUCT_IDS_WITH_ORDERS.map(sqlUuid).join(', ')}));`)
  emit(`UPDATE trade_order_line SET cover_url = ${sqlStr(fallbackCoverUrl)} WHERE product_id IN (${LEGACY_PRODUCT_IDS_WITH_ORDERS.map(sqlUuid).join(', ')}) AND cover_url IS NOT NULL;`)
  emit(`UPDATE mall_product SET status = 'DELETED', updated_at = NOW() WHERE id IN (${LEGACY_PRODUCT_IDS_UNUSED.map(sqlUuid).join(', ')});`)
  emit(`UPDATE mall_offer SET status = 'DISABLED', updated_at = NOW() WHERE sku_id IN (SELECT id FROM mall_sku WHERE product_id IN (${LEGACY_PRODUCT_IDS_UNUSED.map(sqlUuid).join(', ')}));`)
  emit(`UPDATE mall_sku SET status = 'DISABLED', updated_at = NOW() WHERE product_id IN (${LEGACY_PRODUCT_IDS_UNUSED.map(sqlUuid).join(', ')});`)
  emit(`UPDATE inspection_service SET status = 'DISABLED', cover_url = ${sqlStr(fallbackInspectionCoverUrl)}, updated_at = NOW() WHERE id IN (${LEGACY_INSPECTION_IDS.map(sqlUuid).join(', ')});`)
  emit(`UPDATE inspection_service_city SET status = 'DISABLED', updated_at = NOW() WHERE service_id IN (${LEGACY_INSPECTION_IDS.map(sqlUuid).join(', ')});`)
  emit(`UPDATE activity SET status = 'OFFLINE', cover_url = ${sqlStr(fallbackActivityCoverUrl)}, updated_at = NOW() WHERE id IN (${LEGACY_ACTIVITY_IDS.map(sqlUuid).join(', ')});`)
  emit(`DELETE FROM activity_gallery_image WHERE activity_id IN (${LEGACY_ACTIVITY_IDS.map(sqlUuid).join(', ')});`)
  emit(`UPDATE venue SET status = 'OFFLINE', cover_url = ${sqlStr(fallbackVenueCoverUrl)}, updated_at = NOW() WHERE id IN (${LEGACY_VENUE_IDS.map(sqlUuid).join(', ')});`)
  // Clear legacy content: non-USER soft-deleted/offline; USER rows retained (deleted_at unchanged) but OFFLINE so discover feed matches HTML style cleanly
  const newContentIds = uniqueBy([
    ...articles.map(a => a.articleId),
    ...videos.map(v => v.videoId),
  ], x => x)
  const keepList = newContentIds.map(sqlUuid).join(', ')
  emit(`UPDATE content_article SET status = 'OFFLINE', deleted_at = COALESCE(deleted_at, NOW()), updated_at = NOW() WHERE author_kind <> 'USER' AND id NOT IN (${keepList});`)
  emit(`UPDATE content_article SET status = 'OFFLINE', updated_at = NOW() WHERE author_kind = 'USER' AND id NOT IN (${keepList});`)
  emit(`UPDATE content_topic SET status = 'OFFLINE', updated_at = NOW() WHERE status <> 'OFFLINE';`)
  // Retire legacy home slides & invalid placeholder provider logos
  emit(`UPDATE content_home_slide SET status = 'DELETED' WHERE id IN (${LEGACY_SLIDE_IDS.map(sqlStr).join(', ')});`)
  emit(`UPDATE inspection_provider_profile SET logo_url = NULL, updated_at = NOW() WHERE provider_id IN (${LEGACY_ORG_IDS_INSPECTION_PROFILE.map(sqlUuid).join(', ')}) AND logo_url LIKE '%placeholder-provider-logo%';`)
  // Remove stale mall_media_asset rows pointing to purged old public objects (no FKs reference this table)
  emit(`DELETE FROM mall_media_asset WHERE url LIKE '%/prod-public-assets/mall/%';`)
  emit('')

  // 2. Organizations & profiles (do NOT fabricate credit_code, qualification attachments, or real sub_mchid)
  emit('-- 2. Organizations, business identities, and provider profiles')
  const sysOperatorSql = `(SELECT id FROM identity_user WHERE login_name = 'platform-admin' LIMIT 1)`
  for (const org of orgMap.values()) {
    emit(`INSERT INTO identity_organization (id, organization_code, organization_name, organization_type, status, city_code, listing_suspended, version, created_at, updated_at)`)
    emit(`VALUES (${sqlUuid(org.id)}, ${sqlStr(orgCodeFromId(org.id))}, ${sqlStr(truncate(org.name, 160))}, 'PROVIDER', 'ACTIVE', ${sqlStr(org.cityCode)}, false, 0, NOW(), NOW())`)
    emit(`ON CONFLICT (id) DO UPDATE SET organization_name = EXCLUDED.organization_name, status = 'ACTIVE', city_code = COALESCE(EXCLUDED.city_code, identity_organization.city_code), listing_suspended = false, updated_at = NOW();`)
    for (const kind of org.identities) {
      emit(`INSERT INTO identity_business_identity (organization_id, kind, status, version, initial_request, last_action, changed_by, updated_at)`)
      emit(`VALUES (${sqlUuid(org.id)}, ${sqlStr(kind)}, 'ACTIVE', 1, false, 'OPEN', ${sysOperatorSql}, NOW())`)
      emit(`ON CONFLICT (organization_id, kind) DO UPDATE SET status = 'ACTIVE', last_action = 'OPEN', updated_at = NOW();`)
    }
    if (org.inspectionProvider) {
      emit(`INSERT INTO inspection_provider_profile (provider_id, logo_url, logo_asset_code, certification_label, team_description, status, version, created_at, updated_at)`)
      emit(`VALUES (${sqlUuid(org.id)}, NULL, 'PROVIDER_INITIAL', NULL, NULL, 'ACTIVE', 0, NOW(), NOW())`)
      emit(`ON CONFLICT (provider_id) DO UPDATE SET status = 'ACTIVE', updated_at = NOW();`)
    }
    if (org.proProvider) {
      emit(`INSERT INTO pro_provider_profile (provider_id, status, submitted_legal_entity, submitted_service_modes, submitted_deliverables, submitted_by, submitted_at, published_legal_entity, published_service_modes, published_deliverables, reviewed_by, reviewed_at, version, created_at, updated_at)`)
      emit(`VALUES (${sqlUuid(org.id)}, 'APPROVED', ${sqlStr(org.name)}, '上门 / 送检 / 远程', '服务记录与交付文件', ${sysOperatorSql}, NOW(), ${sqlStr(org.name)}, '上门 / 送检 / 远程', '服务记录与交付文件', ${sysOperatorSql}, NOW(), 0, NOW(), NOW())`)
      emit(`ON CONFLICT (provider_id) DO UPDATE SET status = 'APPROVED', published_legal_entity = EXCLUDED.published_legal_entity, updated_at = NOW();`)
    }
  }
  emit('')

  // 3. Mall products, specs, pack items, selling points, gallery, intro blocks, SKUs, offers
  emit('-- 3. Mall products (32), SKUs (33), offers (33) and detail tables')
  for (const [idx, p] of products.entries()) {
    const cover = resolveUrl(p.coverImage?.url)
    const ownerOrg = p.offers?.[0]?.merchant?.organizationId || null
    emit(`INSERT INTO mall_product (id, category, name, summary, cover_url, sale_mode, experience_badge, sort_order, status, version, no_reason_return, owner_organization_id, created_at, updated_at)`)
    emit(`VALUES (${sqlUuid(p.productId)}, ${sqlStr(p.category)}, ${sqlStr(truncate(p.name, 160))}, ${sqlStr(truncate(p.summary, 300))}, ${sqlStr(cover)}, ${sqlStr(p.saleMode)}, ${sqlStr(p.experienceBadge || null)}, ${idx * 10}, 'PUBLISHED', 0, ${sqlBool(p.noReasonReturn)}, ${sqlUuid(ownerOrg)}, NOW(), NOW())`)
    emit(`ON CONFLICT (id) DO UPDATE SET category = EXCLUDED.category, name = EXCLUDED.name, summary = EXCLUDED.summary, cover_url = EXCLUDED.cover_url, sale_mode = EXCLUDED.sale_mode, experience_badge = EXCLUDED.experience_badge, sort_order = EXCLUDED.sort_order, status = 'PUBLISHED', no_reason_return = EXCLUDED.no_reason_return, owner_organization_id = EXCLUDED.owner_organization_id, updated_at = NOW();`)

    emit(`DELETE FROM mall_product_spec WHERE product_id = ${sqlUuid(p.productId)};`)
    for (const [si, sp] of (p.specs || []).entries()) {
      emit(`INSERT INTO mall_product_spec (id, product_id, label, value, sort_order, status, version, created_at, updated_at) VALUES (${sqlUuid(detUuid(`spec:${p.productId}:${si}`))}, ${sqlUuid(p.productId)}, ${sqlStr(truncate(sp.label, 40))}, ${sqlStr(truncate(sp.value, 200))}, ${si}, 'ACTIVE', 0, NOW(), NOW());`)
    }
    emit(`DELETE FROM mall_product_pack_item WHERE product_id = ${sqlUuid(p.productId)};`)
    for (const [pi, pk] of (p.packItems || []).entries()) {
      emit(`INSERT INTO mall_product_pack_item (id, product_id, name, quantity, sort_order, status, version, created_at, updated_at) VALUES (${sqlUuid(detUuid(`pack:${p.productId}:${pi}`))}, ${sqlUuid(p.productId)}, ${sqlStr(truncate(pk.name, 80))}, ${Math.max(1, Number(pk.quantity) || 1)}, ${pi}, 'ACTIVE', 0, NOW(), NOW());`)
    }
    emit(`DELETE FROM mall_product_selling_point WHERE product_id = ${sqlUuid(p.productId)};`)
    for (const [ti, pt] of (p.sellingPoints || []).slice(0, 5).entries()) {
      emit(`INSERT INTO mall_product_selling_point (id, product_id, label, sort_order, created_at) VALUES (${sqlUuid(detUuid(`sp:${p.productId}:${ti}`))}, ${sqlUuid(p.productId)}, ${sqlStr(truncate(pt, 12))}, ${ti}, NOW());`)
    }
    emit(`DELETE FROM mall_product_image WHERE product_id = ${sqlUuid(p.productId)};`)
    for (const [gi, g] of (p.gallery || []).slice(0, 9).entries()) {
      emit(`INSERT INTO mall_product_image (id, product_id, url, sort_order, created_at) VALUES (${sqlUuid(detUuid(`img:${p.productId}:${gi}`))}, ${sqlUuid(p.productId)}, ${sqlStr(resolveUrl(g.url))}, ${gi}, NOW());`)
    }
    emit(`DELETE FROM mall_product_intro_block WHERE product_id = ${sqlUuid(p.productId)};`)
    for (const [bi, b] of (p.introBlocks || []).entries()) {
      const bImg = b.image?.url ? resolveUrl(b.image.url) : null
      emit(`INSERT INTO mall_product_intro_block (id, product_id, block_type, text, image_url, sort_order, created_at) VALUES (${sqlUuid(detUuid(`intro:${p.productId}:${bi}`))}, ${sqlUuid(p.productId)}, ${sqlStr(b.type)}, ${sqlStr(truncate(b.text, 1000))}, ${sqlStr(bImg)}, ${bi}, NOW());`)
    }
    for (const [ki, sku] of (p.skus || []).entries()) {
      emit(`INSERT INTO mall_sku (id, product_id, name, sort_order, status, version, created_at, updated_at) VALUES (${sqlUuid(sku.skuId)}, ${sqlUuid(p.productId)}, ${sqlStr(truncate(sku.name, 80))}, ${ki}, 'ACTIVE', 0, NOW(), NOW())`)
      emit(`ON CONFLICT (id) DO UPDATE SET product_id = EXCLUDED.product_id, name = EXCLUDED.name, sort_order = EXCLUDED.sort_order, status = 'ACTIVE', updated_at = NOW();`)
    }
    const cityCodes = [...(productShelfCities.get(p.productId) || [])]
    const cityCode = cityCodes.length === 1 ? cityCodes[0] : (orgMap.get(ownerOrg)?.cityCode || null)
    const cityName = cityCode === '370500' ? '东营' : '济南'
    for (const off of p.offers || []) {
      const { expressAvailable, pickupPoint } = inferPickupAndExpress(off, cityName)
      const rentalMode = off.rentalMode || 'INQUIRY'
      const priceAmt = off.amountMinor === null || off.amountMinor === undefined ? null : Number(off.amountMinor)
      const shippingFee = 0
      const stock = off.stockQuantity === null || off.stockQuantity === undefined ? null : Math.max(0, Number(off.stockQuantity))
      emit(`INSERT INTO mall_offer (id, sku_id, merchant_id, merchant_kind, city_code, price_amount_minor, currency, price_unit, delivery_note, shipping_note, fulfilled_from, status, version, express_available, pickup_point, shipping_fee_minor, stock_quantity, invoice_issuer, aftersale_party, rental_mode, rental_deposit_minor, created_at, updated_at)`)
      emit(`VALUES (${sqlUuid(off.offerId)}, ${sqlUuid(off.skuId)}, ${sqlUuid(off.merchant.organizationId)}, ${sqlStr(off.merchant.kind || 'LOCAL_STORE')}, ${sqlStr(cityCode)}, ${sqlNum(priceAmt)}, 'CNY', ${sqlStr(off.unit || 'ITEM')}, ${sqlStr(truncate(off.deliveryNote, 200))}, ${sqlStr(truncate(off.shippingNote, 200))}, ${sqlStr(truncate(off.fulfilledFrom, 120))}, 'ACTIVE', 0, ${sqlBool(expressAvailable)}, ${sqlStr(pickupPoint)}, ${shippingFee}, ${sqlNum(stock)}, ${sqlStr(truncate(off.invoiceIssuer, 120))}, ${sqlStr(truncate(off.aftersaleParty, 120))}, ${sqlStr(rentalMode)}, ${sqlNum(off.rentalDepositMinor ?? null)}, NOW(), NOW())`)
      emit(`ON CONFLICT (id) DO UPDATE SET sku_id = EXCLUDED.sku_id, merchant_id = EXCLUDED.merchant_id, merchant_kind = EXCLUDED.merchant_kind, city_code = EXCLUDED.city_code, price_amount_minor = EXCLUDED.price_amount_minor, price_unit = EXCLUDED.price_unit, delivery_note = EXCLUDED.delivery_note, shipping_note = EXCLUDED.shipping_note, fulfilled_from = EXCLUDED.fulfilled_from, status = 'ACTIVE', express_available = EXCLUDED.express_available, pickup_point = EXCLUDED.pickup_point, shipping_fee_minor = EXCLUDED.shipping_fee_minor, stock_quantity = EXCLUDED.stock_quantity, invoice_issuer = EXCLUDED.invoice_issuer, aftersale_party = EXCLUDED.aftersale_party, rental_mode = EXCLUDED.rental_mode, rental_deposit_minor = EXCLUDED.rental_deposit_minor, updated_at = NOW();`)
    }
  }
  emit('')

  // 4. Inspection services (13) — covers both 370100 & 370500
  emit('-- 4. Inspection services (13) with city coverage and PostGIS center points')
  for (const ins of inspections) {
    const mainCity = ins.serviceCities?.[0]?.code || '370500'
    const cover = resolveUrl(ins.coverImage?.url)
    emit(`INSERT INTO inspection_service (id, provider_id, title, cover_url, city_code, status, service_no, category_code, category_name, summary, price_mode, starting_amount_minor, currency, unit_code, unit_label, availability, primary_action, price_note, completed_count, cancellation_note, includes_report, version, created_at, updated_at)`)
    emit(`VALUES (${sqlUuid(ins.serviceId)}, ${sqlUuid(ins.provider.providerId)}, ${sqlStr(truncate(ins.name, 160))}, ${sqlStr(cover)}, ${sqlStr(mainCity)}, 'ACTIVE', ${sqlStr(ins.serviceNo)}, ${sqlStr(ins.category.code)}, ${sqlStr(ins.category.name)}, ${sqlStr(truncate(ins.summary, 500))}, ${sqlStr(ins.price.mode)}, ${sqlNum(ins.price.startingAmountMinor)}, 'CNY', ${sqlStr(ins.price.unitCode)}, ${sqlStr(ins.price.unitLabel)}, ${sqlStr(ins.availability)}, ${sqlStr(ins.primaryAction)}, ${sqlStr(truncate(ins.priceNote, 240))}, 0, ${sqlStr(truncate(ins.cancellationNote, 500))}, ${sqlBool((ins.deliverables || []).length > 0)}, 0, NOW(), NOW())`)
    emit(`ON CONFLICT (id) DO UPDATE SET provider_id = EXCLUDED.provider_id, title = EXCLUDED.title, cover_url = EXCLUDED.cover_url, city_code = EXCLUDED.city_code, status = 'ACTIVE', service_no = EXCLUDED.service_no, category_code = EXCLUDED.category_code, category_name = EXCLUDED.category_name, summary = EXCLUDED.summary, price_mode = EXCLUDED.price_mode, starting_amount_minor = EXCLUDED.starting_amount_minor, unit_code = EXCLUDED.unit_code, unit_label = EXCLUDED.unit_label, availability = EXCLUDED.availability, primary_action = EXCLUDED.primary_action, price_note = EXCLUDED.price_note, cancellation_note = EXCLUDED.cancellation_note, includes_report = EXCLUDED.includes_report, updated_at = NOW();`)

    emit(`DELETE FROM inspection_service_coverage WHERE service_id = ${sqlUuid(ins.serviceId)};`)
    emit(`DELETE FROM inspection_service_city WHERE service_id = ${sqlUuid(ins.serviceId)};`)
    for (const c of ins.serviceCities || []) {
      const center = CITY_CENTERS[c.code] || CITY_CENTERS['370500']
      emit(`INSERT INTO inspection_service_city (service_id, city_code, status, version, created_at, updated_at) VALUES (${sqlUuid(ins.serviceId)}, ${sqlStr(c.code)}, 'ACTIVE', 0, NOW(), NOW());`)
      emit(`INSERT INTO inspection_service_coverage (service_id, city_code, center_point, distance_rule, version, created_at, updated_at) VALUES (${sqlUuid(ins.serviceId)}, ${sqlStr(c.code)}, ST_GeogFromText('SRID=4326;POINT(${center.lon} ${center.lat})'), 'CENTER_POINT', 0, NOW(), NOW());`)
    }
    emit(`DELETE FROM inspection_service_method WHERE service_id = ${sqlUuid(ins.serviceId)};`)
    for (const method of inferInspectionMethods(ins)) {
      emit(`INSERT INTO inspection_service_method (service_id, method_code, created_at) VALUES (${sqlUuid(ins.serviceId)}, ${sqlStr(method)}, NOW());`)
    }
    emit(`DELETE FROM inspection_service_detail_item WHERE service_id = ${sqlUuid(ins.serviceId)};`)
    const sections = [
      ['CAPABILITY', ins.capabilities || []],
      ['PROCESS', ins.processSteps || []],
      ['DELIVERABLE', ins.deliverables || []],
      ['GUARANTEE', ins.guarantees || []],
    ]
    for (const [secType, items] of sections) {
      for (const [di, item] of items.entries()) {
        const dImg = item.image?.url ? resolveUrl(item.image.url) : null
        emit(`INSERT INTO inspection_service_detail_item (id, service_id, section_type, item_code, title, description, icon_key, image_url, image_asset_code, display_order, status, version, created_at, updated_at) VALUES (${sqlUuid(detUuid(`insd:${ins.serviceId}:${secType}:${item.code}`))}, ${sqlUuid(ins.serviceId)}, ${sqlStr(secType)}, ${sqlStr(item.code)}, ${sqlStr(truncate(item.name, 120))}, ${sqlStr(truncate(item.description, 240))}, ${sqlStr(item.iconKey || null)}, ${sqlStr(dImg)}, ${sqlStr(item.imageAssetCode || null)}, ${di}, 'ACTIVE', 0, NOW(), NOW());`)
      }
    }
    for (const [fi, pf] of (ins.priceFactors || []).entries()) {
      emit(`INSERT INTO inspection_service_detail_item (id, service_id, section_type, item_code, title, description, display_order, status, version, created_at, updated_at) VALUES (${sqlUuid(detUuid(`insd:${ins.serviceId}:PF:${fi}`))}, ${sqlUuid(ins.serviceId)}, 'PRICE_FACTOR', ${sqlStr(`PRICE_FACTOR_${String(fi + 1).padStart(2, '0')}`)}, ${sqlStr(truncate(pf, 120))}, NULL, ${fi}, 'ACTIVE', 0, NOW(), NOW());`)
    }
    emit(`DELETE FROM inspection_service_booking_item WHERE service_id = ${sqlUuid(ins.serviceId)};`)
    for (const [bi, biItem] of (ins.inspectionItems || []).entries()) {
      emit(`INSERT INTO inspection_service_booking_item (id, service_id, item_code, item_label, description, icon_key, display_order, status, version, created_at, updated_at) VALUES (${sqlUuid(detUuid(`insb:${ins.serviceId}:${biItem.code}`))}, ${sqlUuid(ins.serviceId)}, ${sqlStr(biItem.code)}, ${sqlStr(truncate(biItem.name, 80))}, ${sqlStr(truncate(biItem.description, 240))}, ${sqlStr(biItem.iconKey || null)}, ${bi}, 'ACTIVE', 0, NOW(), NOW());`)
    }
  }
  emit('')

  // 5. Pro services (20)
  emit('-- 5. Pro services (20)')
  for (const [idx, sv] of services.entries()) {
    const cover = sv.coverUrl ? resolveUrl(sv.coverUrl) : null
    const priceAmt = sv.price?.mode === 'PRICE_FROM' ? Number(sv.price.amountMinor) : null
    const priceUnit = sv.price?.mode === 'PRICE_FROM' ? truncate(sv.price.unit, 40) : null
    const priceNote = sv.price?.mode === 'PRICE_FROM' ? truncate(sv.price.note, 40) : null
    emit(`INSERT INTO pro_service (id, provider_id, type, category_code, title, summary, price_mode, price_amount_minor, price_unit, price_note, cover_url, sample, sort_order, status, version, warranty_text, primary_action, created_at, updated_at)`)
    emit(`VALUES (${sqlUuid(sv.serviceId)}, ${sqlUuid(sv.provider.providerId)}, ${sqlStr(sv.type)}, ${sqlStr(sv.category.code)}, ${sqlStr(truncate(sv.title, 40))}, ${sqlStr(truncate(sv.summary, 80))}, ${sqlStr(sv.price.mode)}, ${sqlNum(priceAmt)}, ${sqlStr(priceUnit)}, ${sqlStr(priceNote)}, ${sqlStr(cover)}, false, ${idx * 10}, 'PUBLISHED', 0, ${sqlStr(sv.warrantyText || null)}, ${sqlStr(sv.primaryAction || 'RESERVE')}, NOW(), NOW())`)
    emit(`ON CONFLICT (id) DO UPDATE SET provider_id = EXCLUDED.provider_id, type = EXCLUDED.type, category_code = EXCLUDED.category_code, title = EXCLUDED.title, summary = EXCLUDED.summary, price_mode = EXCLUDED.price_mode, price_amount_minor = EXCLUDED.price_amount_minor, price_unit = EXCLUDED.price_unit, price_note = EXCLUDED.price_note, cover_url = EXCLUDED.cover_url, sample = false, sort_order = EXCLUDED.sort_order, status = 'PUBLISHED', warranty_text = EXCLUDED.warranty_text, primary_action = EXCLUDED.primary_action, updated_at = NOW();`)

    emit(`DELETE FROM pro_service_city WHERE service_id = ${sqlUuid(sv.serviceId)};`)
    for (const c of sv.cities || []) {
      emit(`INSERT INTO pro_service_city (service_id, city_code, status, version, created_at, updated_at) VALUES (${sqlUuid(sv.serviceId)}, ${sqlStr(c.cityCode)}, 'ACTIVE', 0, NOW(), NOW());`)
    }
    emit(`DELETE FROM pro_service_item WHERE service_id = ${sqlUuid(sv.serviceId)};`)
    const itemGroups = [
      ['CAPABILITY', (sv.capabilities || []).map(x => ({ label: x, detail: null }))],
      ['PRICE_ROW', (sv.priceRows || []).map(x => ({ label: x.label, detail: x.detail }))],
      ['SCOPE', (sv.scope || []).map(x => ({ label: x, detail: null }))],
      ['OUTPUT', (sv.outputs || []).map(x => ({ label: x.label, detail: x.detail }))],
      ['SERVICE_MODE', (sv.serviceModes || []).map(x => ({ label: x.label, detail: x.detail }))],
      ['TERM', (sv.terms || []).map(x => ({ label: x.label, detail: x.detail }))],
      ['STEP', (sv.steps || []).map(x => ({ label: x, detail: null }))],
      ['GUARANTEE', (sv.guarantees || []).map(x => ({ label: x, detail: null }))],
    ]
    for (const [kind, items] of itemGroups) {
      for (const [oi, it] of items.entries()) {
        emit(`INSERT INTO pro_service_item (id, service_id, kind, code, label, detail, sort_order, created_at, updated_at) VALUES (${sqlUuid(detUuid(`proi:${sv.serviceId}:${kind}:${oi}`))}, ${sqlUuid(sv.serviceId)}, ${sqlStr(kind)}, NULL, ${sqlStr(truncate(it.label, 40))}, ${sqlStr(truncate(it.detail, 120))}, ${oi}, NOW(), NOW());`)
      }
    }
  }
  emit('')

  // 6. Activities (14) and original sessions (never reschedule expired sessions!)
  emit('-- 6. Activities (14) and original sessions')
  const activityCityById = new Map()
  for (const al of read('activity-list')) {
    for (const it of al.data.items || []) activityCityById.set(it.activityId, al.query.cityCode)
  }
  for (const a of activities) {
    const cityCode = activityCityById.get(a.activityId) || '370100'
    const loc = a.location || {}
    const locSql = loc.longitude != null && loc.latitude != null
      ? `ST_GeogFromText('SRID=4326;POINT(${Number(loc.longitude)} ${Number(loc.latitude)})')`
      : 'NULL'
    const cover = resolveUrl(a.coverImage?.url)
    const priceAmt = a.price?.mode === 'PER_PERSON' ? Number(a.price.amountMinor) : null
    emit(`INSERT INTO activity (id, organizer_id, co_organizer_id, type, title, subtitle, cover_url, city_code, venue_name, venue_address, venue_location, schedule_note, price_mode, price_amount_minor, currency, min_age, max_age, eligibility_note, seat_note, refund_note, waitlist_allowed, team_enrollment_allowed, status, version, enrollment_notice, first_published_at, draft_only_since_creation, arrival_note, created_at, updated_at)`)
    emit(`VALUES (${sqlUuid(a.activityId)}, ${sqlUuid(a.organizer.organizationId)}, ${sqlUuid(a.coOrganizer?.organizationId || null)}, ${sqlStr(a.type)}, ${sqlStr(truncate(a.title, 160))}, ${sqlStr(truncate(a.subtitle, 200))}, ${sqlStr(cover)}, ${sqlStr(cityCode)}, ${sqlStr(truncate(loc.name, 120))}, ${sqlStr(truncate(loc.address, 240))}, ${locSql}, ${sqlStr(truncate(a.scheduleNote, 120))}, ${sqlStr(a.price.mode)}, ${sqlNum(priceAmt)}, 'CNY', ${sqlNum(a.ageRange?.minAge ?? null)}, ${sqlNum(a.ageRange?.maxAge ?? null)}, ${sqlStr(truncate(a.eligibilityNote, 300))}, ${sqlStr(truncate(a.seatNote, 300))}, ${sqlStr(truncate(a.refundNote, 500))}, ${sqlBool(a.waitlistAllowed)}, ${sqlBool(a.teamEnrollmentAllowed)}, 'PUBLISHED', 0, ${sqlStr(truncate(a.enrollmentNotice, 500))}, NOW(), false, ${sqlStr(truncate(loc.arrivalNote, 500))}, NOW(), NOW())`)
    emit(`ON CONFLICT (id) DO UPDATE SET organizer_id = EXCLUDED.organizer_id, co_organizer_id = EXCLUDED.co_organizer_id, type = EXCLUDED.type, title = EXCLUDED.title, subtitle = EXCLUDED.subtitle, cover_url = EXCLUDED.cover_url, city_code = EXCLUDED.city_code, venue_name = EXCLUDED.venue_name, venue_address = EXCLUDED.venue_address, venue_location = EXCLUDED.venue_location, schedule_note = EXCLUDED.schedule_note, price_mode = EXCLUDED.price_mode, price_amount_minor = EXCLUDED.price_amount_minor, min_age = EXCLUDED.min_age, max_age = EXCLUDED.max_age, eligibility_note = EXCLUDED.eligibility_note, seat_note = EXCLUDED.seat_note, refund_note = EXCLUDED.refund_note, waitlist_allowed = EXCLUDED.waitlist_allowed, team_enrollment_allowed = EXCLUDED.team_enrollment_allowed, status = 'PUBLISHED', enrollment_notice = EXCLUDED.enrollment_notice, arrival_note = EXCLUDED.arrival_note, updated_at = NOW();`)

    emit(`DELETE FROM activity_gallery_image WHERE activity_id = ${sqlUuid(a.activityId)};`)
    for (const [gi, g] of (a.gallery || []).entries()) {
      emit(`INSERT INTO activity_gallery_image (activity_id, sort_order, url, created_at) VALUES (${sqlUuid(a.activityId)}, ${gi + 1}, ${sqlStr(resolveUrl(g.url))}, NOW());`)
    }
    for (const s of a.sessions || []) {
      const status = s.status === 'CANCELLED' ? 'CANCELLED' : 'ACTIVE'
      const saleStatus = s.saleStopped ? 'STOPPED' : 'ON_SALE'
      const cap = Math.max(1, Number(s.capacity) || 1)
      emit(`INSERT INTO activity_session (id, activity_id, label, starts_at, ends_at, check_in_opens_at, enrollment_closes_at, capacity, enrolled_count, status, version, sale_status, created_at, updated_at)`)
      emit(`VALUES (${sqlUuid(s.sessionId)}, ${sqlUuid(a.activityId)}, ${sqlStr(truncate(s.label, 60))}, ${sqlTimestamptz(s.startsAt)}, ${sqlTimestamptz(s.endsAt)}, ${sqlTimestamptz(s.checkInOpensAt)}, ${sqlTimestamptz(s.enrollmentClosesAt)}, ${cap}, 0, ${sqlStr(status)}, 0, ${sqlStr(saleStatus)}, NOW(), NOW())`)
      emit(`ON CONFLICT (id) DO UPDATE SET label = EXCLUDED.label, starts_at = EXCLUDED.starts_at, ends_at = EXCLUDED.ends_at, check_in_opens_at = EXCLUDED.check_in_opens_at, enrollment_closes_at = EXCLUDED.enrollment_closes_at, capacity = GREATEST(EXCLUDED.capacity, activity_session.enrolled_count), status = EXCLUDED.status, sale_status = EXCLUDED.sale_status, updated_at = NOW();`)
    }
  }
  emit('')

  // 7. Venues (6), info items, projects, original sessions, devices (linked to product_id)
  emit('-- 7. Venues (6), projects, original sessions, and devices')
  const venueCityById = new Map()
  for (const vl of read('venue-list')) {
    for (const it of vl.data.items || []) venueCityById.set(it.venueId, vl.query.cityCode)
  }
  for (const [idx, v] of venues.entries()) {
    const cityCode = venueCityById.get(v.venueId) || '370100'
    const cover = resolveUrl(v.coverImage?.url)
    const locSql = v.longitude != null && v.latitude != null
      ? `ST_GeogFromText('SRID=4326;POINT(${Number(v.longitude)} ${Number(v.latitude)})')`
      : 'NULL'
    const projSummary = truncate((v.projects || []).map(p => p.name).join(' · '), 120)
    emit(`INSERT INTO venue (id, operator_id, name, cover_url, city_code, address, location, phone, opening_note, sort_order, status, version, checkin_opens_minutes, late_entry_minutes, published_at, project_summary, location_name, arrival_note, created_at, updated_at)`)
    emit(`VALUES (${sqlUuid(v.venueId)}, ${sqlUuid(v.operator.organizationId)}, ${sqlStr(truncate(v.name, 120))}, ${sqlStr(cover)}, ${sqlStr(cityCode)}, ${sqlStr(truncate(v.address, 240))}, ${locSql}, NULL, ${sqlStr(truncate(v.openingNote, 120))}, ${idx * 10}, 'PUBLISHED', 0, ${sqlNum(v.checkIn?.opensMinutesBeforeStart ?? 30)}, ${sqlNum(v.checkIn?.lateEntryMinutes ?? null)}, NOW(), ${sqlStr(projSummary)}, ${sqlStr(truncate(v.locationName, 120))}, ${sqlStr(truncate(v.arrivalNote, 500))}, NOW(), NOW())`)
    emit(`ON CONFLICT (id) DO UPDATE SET operator_id = EXCLUDED.operator_id, name = EXCLUDED.name, cover_url = EXCLUDED.cover_url, city_code = EXCLUDED.city_code, address = EXCLUDED.address, location = EXCLUDED.location, opening_note = EXCLUDED.opening_note, sort_order = EXCLUDED.sort_order, status = 'PUBLISHED', checkin_opens_minutes = EXCLUDED.checkin_opens_minutes, late_entry_minutes = EXCLUDED.late_entry_minutes, project_summary = EXCLUDED.project_summary, location_name = EXCLUDED.location_name, arrival_note = EXCLUDED.arrival_note, updated_at = NOW();`)

    emit(`DELETE FROM venue_info_item WHERE venue_id = ${sqlUuid(v.venueId)};`)
    for (const [ii, info] of (v.infoItems || []).entries()) {
      emit(`INSERT INTO venue_info_item (id, venue_id, label, content, sort_order, status, version, created_at, updated_at) VALUES (${sqlUuid(detUuid(`vinfo:${v.venueId}:${ii}`))}, ${sqlUuid(v.venueId)}, ${sqlStr(truncate(info.label, 40))}, ${sqlStr(truncate(info.content, 200))}, ${ii}, 'ACTIVE', 0, NOW(), NOW());`)
    }
    for (const [pi, pr] of (v.projects || []).entries()) {
      const pCover = pr.coverImage?.url ? resolveUrl(pr.coverImage.url) : null
      emit(`INSERT INTO venue_project (id, venue_id, name, duration_minutes, min_age, capacity, limit_note, price_amount_minor, currency, sort_order, status, version, cover_url, created_at, updated_at)`)
      emit(`VALUES (${sqlUuid(pr.projectId)}, ${sqlUuid(v.venueId)}, ${sqlStr(truncate(pr.name, 120))}, ${Math.max(1, Number(pr.durationMinutes) || 30)}, ${sqlNum(pr.minAge ?? null)}, ${Math.max(1, Number(pr.capacity) || 1)}, ${sqlStr(truncate(pr.limitNote, 200))}, ${Math.max(0, Number(pr.priceAmountMinor) || 0)}, 'CNY', ${pi}, 'ACTIVE', 0, ${sqlStr(pCover)}, NOW(), NOW())`)
      emit(`ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, duration_minutes = EXCLUDED.duration_minutes, min_age = EXCLUDED.min_age, capacity = EXCLUDED.capacity, limit_note = EXCLUDED.limit_note, price_amount_minor = EXCLUDED.price_amount_minor, sort_order = EXCLUDED.sort_order, status = 'ACTIVE', cover_url = EXCLUDED.cover_url, updated_at = NOW();`)
    }
  }
  // Venue sessions (dedup by sessionId)
  const seenVs = new Set()
  for (const rec of venueSessions) {
    const projectId = rec.query.projectId
    for (const s of rec.data.sessions || []) {
      if (seenVs.has(s.sessionId)) continue
      seenVs.add(s.sessionId)
      const status = s.status === 'CANCELLED' ? 'CANCELLED' : (s.status === 'STOPPED' ? 'STOPPED' : 'ACTIVE')
      emit(`INSERT INTO venue_session (id, project_id, starts_at, ends_at, capacity, booked_count, status, version, created_at, updated_at)`)
      emit(`VALUES (${sqlUuid(s.sessionId)}, ${sqlUuid(projectId)}, ${sqlTimestamptz(s.startsAt)}, ${sqlTimestamptz(s.endsAt)}, ${Math.max(1, Number(s.capacity) || 1)}, 0, ${sqlStr(status)}, 0, NOW(), NOW())`)
      emit(`ON CONFLICT (id) DO UPDATE SET starts_at = EXCLUDED.starts_at, ends_at = EXCLUDED.ends_at, capacity = GREATEST(EXCLUDED.capacity, venue_session.booked_count), status = EXCLUDED.status, updated_at = NOW();`)
    }
  }
  // Venue devices (dedup by deviceId)
  const seenVd = new Set()
  for (const rec of venueDevices) {
    const venueId = rec.path.split('/')[4]
    for (const [di, d] of (rec.data.items || []).entries()) {
      if (seenVd.has(d.deviceId)) continue
      seenVd.add(d.deviceId)
      const dImg = d.image?.url ? resolveUrl(d.image.url) : null
      emit(`INSERT INTO venue_device (id, venue_id, category, name, summary, image_url, trial_mode, sort_order, status, version, product_id, created_at, updated_at)`)
      emit(`VALUES (${sqlUuid(d.deviceId)}, ${sqlUuid(venueId)}, ${sqlStr(d.category)}, ${sqlStr(truncate(d.name, 120))}, ${sqlStr(truncate(d.summary, 200))}, ${sqlStr(dImg)}, ${sqlStr(d.trialMode)}, ${di}, 'ACTIVE', 0, ${sqlUuid(d.product?.productId || null)}, NOW(), NOW())`)
      emit(`ON CONFLICT (id) DO UPDATE SET category = EXCLUDED.category, name = EXCLUDED.name, summary = EXCLUDED.summary, image_url = EXCLUDED.image_url, trial_mode = EXCLUDED.trial_mode, sort_order = EXCLUDED.sort_order, status = 'ACTIVE', product_id = EXCLUDED.product_id, updated_at = NOW();`)
    }
  }
  emit('')

  // 8. Courses (5), chapters, lessons (assign sample MP4 from videos to trial lessons if available)
  emit('-- 8. Courses (5), chapters, and lessons')
  const sampleVideoUrl = videos[0]?.playUrl ? resolveUrl(videos[0].playUrl) : null
  for (const [idx, c] of courses.entries()) {
    const cover = resolveUrl(c.coverImage?.url)
    const galleryUrls = (c.gallery || []).map(g => resolveUrl(g.url))
    const priceAmt = c.price?.amountMinor != null ? Math.min(10000000, Math.max(1, Number(c.price.amountMinor))) : null
    emit(`INSERT INTO course (id, organization_id, delivery_mode, topic, title, subtitle, cover_url, gallery_urls, price_amount_minor, validity_days, age_note, instructor_name, instructor_title, includes, extra_specs, intro, experience_item_id, activity_id, schedule_label, sort_order, status, first_listed_at, version, created_at, updated_at, deleted_at)`)
    emit(`VALUES (${sqlUuid(c.courseId)}, ${sqlUuid(c.organization.organizationId)}, 'ONLINE', ${sqlStr(c.topic)}, ${sqlStr(truncate(c.title, 160))}, ${sqlStr(truncate(c.subtitle, 200))}, ${sqlStr(cover)}, ${sqlJson(galleryUrls)}, ${sqlNum(priceAmt)}, ${sqlNum(c.validityDays || 365)}, ${sqlStr(truncate(c.ageNote, 120))}, ${sqlStr(truncate(c.instructor?.name, 80))}, ${sqlStr(truncate(c.instructor?.title, 80))}, ${sqlJson(c.includes || [])}, ${sqlJson(c.extraSpecs || [])}, ${sqlJson(c.intro || [])}, NULL, NULL, NULL, ${(courses.length - idx) * 10}, 'LISTED', NOW(), 0, NOW(), NOW(), NULL)`)
    emit(`ON CONFLICT (id) DO UPDATE SET organization_id = EXCLUDED.organization_id, topic = EXCLUDED.topic, title = EXCLUDED.title, subtitle = EXCLUDED.subtitle, cover_url = EXCLUDED.cover_url, gallery_urls = EXCLUDED.gallery_urls, price_amount_minor = EXCLUDED.price_amount_minor, validity_days = EXCLUDED.validity_days, age_note = EXCLUDED.age_note, instructor_name = EXCLUDED.instructor_name, instructor_title = EXCLUDED.instructor_title, includes = EXCLUDED.includes, extra_specs = EXCLUDED.extra_specs, intro = EXCLUDED.intro, sort_order = EXCLUDED.sort_order, status = 'LISTED', deleted_at = NULL, updated_at = NOW();`)
    for (const [ci, ch] of (c.chapters || []).entries()) {
      emit(`INSERT INTO course_chapter (id, course_id, title, sort_order, created_at, updated_at) VALUES (${sqlUuid(ch.chapterId)}, ${sqlUuid(c.courseId)}, ${sqlStr(truncate(ch.title, 120))}, ${ci}, NOW(), NOW())`)
      emit(`ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, sort_order = EXCLUDED.sort_order, updated_at = NOW();`)
      for (const [li, l] of (ch.lessons || []).entries()) {
        const videoUrl = l.trial && sampleVideoUrl ? sampleVideoUrl : null
        emit(`INSERT INTO course_lesson (id, course_id, chapter_id, title, duration_seconds, trial, video_url, sort_order, created_at, updated_at) VALUES (${sqlUuid(l.lessonId)}, ${sqlUuid(c.courseId)}, ${sqlUuid(ch.chapterId)}, ${sqlStr(truncate(l.title, 120))}, ${Math.max(1, Number(l.durationSeconds) || 8)}, ${sqlBool(l.trial)}, ${sqlStr(videoUrl)}, ${li}, NOW(), NOW())`)
        emit(`ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, duration_seconds = EXCLUDED.duration_seconds, trial = EXCLUDED.trial, video_url = COALESCE(EXCLUDED.video_url, course_lesson.video_url), sort_order = EXCLUDED.sort_order, updated_at = NOW();`)
      }
    }
  }
  emit('')

  // 9. Discover articles (14) and videos (5)
  emit('-- 9. Discover knowledge articles (14) and videos (5)')
  const validRefIds = new Set([
    ...products.map(p => p.productId),
    ...inspections.map(i => i.serviceId),
    ...services.map(s => s.serviceId),
    ...activities.map(a => a.activityId),
    ...venues.map(v => v.venueId),
  ])
  for (const a of articles) {
    const cover = a.coverImage?.url ? resolveUrl(a.coverImage.url) : null
    const authorOrg = ['PROVIDER', 'MERCHANT'].includes(a.author.kind) ? a.author.organizationId : null
    const sponsored = a.author.kind === 'MERCHANT' ? true : Boolean(a.sponsored)
    emit(`INSERT INTO content_article (id, kind, title, author_kind, author_org_id, author_name, sponsored, city_code, cover_url, sample, status, published_at, version, video_rank, deleted_at, ever_published, author_account_id, created_at, updated_at)`)
    emit(`VALUES (${sqlUuid(a.articleId)}, ${sqlStr(a.kind)}, ${sqlStr(truncate(a.title, 60))}, ${sqlStr(a.author.kind)}, ${sqlUuid(authorOrg)}, ${sqlStr(truncate(a.author.name, 160))}, ${sqlBool(sponsored)}, ${sqlStr(a.cityCode || null)}, ${sqlStr(cover)}, false, 'PUBLISHED', ${sqlTimestamptz(a.publishedAt)}, 0, 0, NULL, true, NULL, NOW(), NOW())`)
    emit(`ON CONFLICT (id) DO UPDATE SET kind = EXCLUDED.kind, title = EXCLUDED.title, author_kind = EXCLUDED.author_kind, author_org_id = EXCLUDED.author_org_id, author_name = EXCLUDED.author_name, sponsored = EXCLUDED.sponsored, city_code = EXCLUDED.city_code, cover_url = EXCLUDED.cover_url, sample = false, status = 'PUBLISHED', published_at = EXCLUDED.published_at, deleted_at = NULL, ever_published = true, updated_at = NOW();`)
    emit(`DELETE FROM content_article_block_item WHERE block_id IN (SELECT id FROM content_article_block WHERE article_id = ${sqlUuid(a.articleId)});`)
    emit(`DELETE FROM content_article_block WHERE article_id = ${sqlUuid(a.articleId)};`)
    for (const [bi, b] of (a.blocks || []).entries()) {
      const bId = detUuid(`ablock:${a.articleId}:${bi}`)
      const bImg = b.image?.url ? resolveUrl(b.image.url) : null
      emit(`INSERT INTO content_article_block (id, article_id, sort_order, block_type, text, image_url, image_alt, image_caption) VALUES (${sqlUuid(bId)}, ${sqlUuid(a.articleId)}, ${bi + 1}, ${sqlStr(b.type)}, ${sqlStr(truncate(b.text, 500))}, ${sqlStr(bImg)}, ${sqlStr(truncate(b.image?.alt, 120))}, NULL);`)
      for (const [ii, it] of (b.items || []).entries()) {
        emit(`INSERT INTO content_article_block_item (block_id, sort_order, title, text) VALUES (${sqlUuid(bId)}, ${ii + 1}, ${sqlStr(truncate(it.title, 60))}, ${sqlStr(truncate(it.text, 200))});`)
      }
    }
    emit(`DELETE FROM content_article_ref WHERE article_id = ${sqlUuid(a.articleId)};`)
    for (const [ri, rf] of (a.refs || []).entries()) {
      if (!validRefIds.has(rf.refId)) continue
      emit(`INSERT INTO content_article_ref (article_id, sort_order, ref_type, ref_id, title) VALUES (${sqlUuid(a.articleId)}, ${ri + 1}, ${sqlStr(rf.type)}, ${sqlUuid(rf.refId)}, ${sqlStr(truncate(rf.title, 60))});`)
    }
  }
  for (const [vi, v] of videos.entries()) {
    const cover = resolveUrl(v.coverImage?.url)
    const playUrl = resolveUrl(v.playUrl)
    const authorOrg = ['PROVIDER', 'MERCHANT'].includes(v.author.kind) ? v.author.organizationId : null
    const sponsored = v.author.kind === 'MERCHANT' ? true : Boolean(v.sponsored)
    const tags = Array.isArray(v.tags) ? v.tags.join(',') : (v.tags || null)
    emit(`INSERT INTO content_article (id, kind, title, author_kind, author_org_id, author_name, sponsored, city_code, cover_url, sample, status, published_at, version, video_duration_seconds, video_orientation, video_url, video_caption, video_tags, video_rank, deleted_at, ever_published, author_account_id, created_at, updated_at)`)
    emit(`VALUES (${sqlUuid(v.videoId)}, 'VIDEO', ${sqlStr(truncate(v.title, 60))}, ${sqlStr(v.author.kind)}, ${sqlUuid(authorOrg)}, ${sqlStr(truncate(v.author.name, 160))}, ${sqlBool(sponsored)}, ${sqlStr(v.cityCode)}, ${sqlStr(cover)}, false, 'PUBLISHED', ${sqlTimestamptz(v.publishedAt)}, 0, ${Math.max(1, Number(v.durationSeconds) || 8)}, ${sqlStr(v.orientation || 'LANDSCAPE')}, ${sqlStr(playUrl)}, ${sqlStr(truncate(v.caption, 200))}, ${sqlStr(truncate(tags, 120))}, ${(videos.length - vi) * 10}, NULL, true, NULL, NOW(), NOW())`)
    emit(`ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, author_kind = EXCLUDED.author_kind, author_org_id = EXCLUDED.author_org_id, author_name = EXCLUDED.author_name, sponsored = EXCLUDED.sponsored, city_code = EXCLUDED.city_code, cover_url = EXCLUDED.cover_url, sample = false, status = 'PUBLISHED', published_at = EXCLUDED.published_at, video_duration_seconds = EXCLUDED.video_duration_seconds, video_orientation = EXCLUDED.video_orientation, video_url = EXCLUDED.video_url, video_caption = EXCLUDED.video_caption, video_tags = EXCLUDED.video_tags, video_rank = EXCLUDED.video_rank, deleted_at = NULL, ever_published = true, updated_at = NOW();`)
    emit(`DELETE FROM content_article_ref WHERE article_id = ${sqlUuid(v.videoId)};`)
    for (const [ri, rf] of (v.refs || []).entries()) {
      if (!validRefIds.has(rf.refId)) continue
      emit(`INSERT INTO content_article_ref (article_id, sort_order, ref_type, ref_id, title) VALUES (${sqlUuid(v.videoId)}, ${ri + 1}, ${sqlStr(rf.type)}, ${sqlUuid(rf.refId)}, ${sqlStr(truncate(rf.title, 60))});`)
    }
  }
  emit('')

  // 10. Home carousel slides (format=2 via content_home_slide.published_content)
  emit('-- 10. Home carousel slides for Jinan (370100) and Dongying (370500)')
  for (const c of carousel) {
    const cityCode = c.query.cityCode
    for (const [si, item] of (c.data.items || []).entries()) {
      const slideId = `ui-${item.id.slice(0, 12)}`.toLowerCase()
      const imgRef = resolveOpsMediaKey(item.imageUrl)
      const contentObj = {
        layout: item.layout || 'CARD',
        title: item.title,
        description: item.description || '',
        tag: item.tag || '',
        actionLabel: item.actionLabel || '查看详情',
        imageUrl: imgRef,
        imageAlt: item.imageAlt || item.title,
        tone: item.tone || 'SKY',
        focusX: Number.isFinite(Number(item.focusX)) ? Number(item.focusX) : 50,
        focusY: Number.isFinite(Number(item.focusY)) ? Number(item.focusY) : 50,
        targetType: item.targetType,
        targetId: item.targetId,
        startsAt: item.startsAt || null,
        endsAt: item.endsAt || null,
      }
      emit(`INSERT INTO content_home_slide (city_code, id, status, sort_order, version, draft_content, published_content, starts_at, ends_at)`)
      emit(`VALUES (${sqlStr(cityCode)}, ${sqlStr(slideId)}, 'PUBLISHED', ${si}, 0, ${sqlJson(contentObj)}, ${sqlJson(contentObj)}, ${sqlTimestamptz(item.startsAt)}, ${sqlTimestamptz(item.endsAt)})`)
      emit(`ON CONFLICT (city_code, id) DO UPDATE SET status = 'PUBLISHED', sort_order = EXCLUDED.sort_order, draft_content = EXCLUDED.draft_content, published_content = EXCLUDED.published_content, starts_at = EXCLUDED.starts_at, ends_at = EXCLUDED.ends_at;`)
    }
  }
  emit('')
  emit('COMMIT;')
  return lines.join('\n') + '\n'
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [, , snapshotDir, urlMapPath, outputPath] = process.argv
  if (!snapshotDir || !urlMapPath || !outputPath) {
    throw new Error('Usage: node scripts/build-ui-sync-sql.mjs <snapshot-dir> <urls.json> <output.sql>')
  }
  const urlMap = JSON.parse(readFileSync(resolve(urlMapPath), 'utf8'))
  const sql = buildUiSyncSql(resolve(snapshotDir), urlMap)
  writeFileSync(resolve(outputPath), sql, 'utf8')
  console.log('Generated SQL:', resolve(outputPath), 'bytes:', Buffer.byteLength(sql, 'utf8'))
}
