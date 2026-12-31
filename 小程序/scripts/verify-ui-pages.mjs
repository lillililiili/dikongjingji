// Run after a preview build. Check page and component wiring, not visual equivalence.
import { readFileSync, existsSync, writeFileSync } from 'node:fs'
import { posix } from 'node:path'
import './audit-ui-pages.mjs'

const changed = {
  "pages/home/index": ["ShopComparePicker","panel.value = 'compare'"],
  "pages/discover/index": ["publish-circle","openCircle('edit')"],
  "pages/service/inspection/plan-confirmation": ["CrewPanel","同意更换主飞手"],
  "pages/service/inspection/fulfillment": ["CrewPanel","拒绝这次更换","pendingAcceptance"],
  "pages/demand/quotes": ["CrewPanel","请服务商协调档期"],
  "pages/demand/compare": ["CrewPanel","查看候选飞手名片"],
  "pages/service-order/detail": ["CrewPanel","安排记录"],
  "pages/venue/detail": ["看大图","uni.previewImage","看商品","buildMallProductUrl"],
  "pages/mall/product": ["ShopComparePicker","choosing.value = true","applyComparison"],
  "pages/content/article": ["PersonalFollow","授权转载","复制原文链接","uni.setClipboardData"],
  "pages/content/video": ["PersonalFollow","个人关注暂无接口"],
  "pages/content/author": ["PersonalFollow","作者资讯暂无接口","加载更多"],
  "pages/content/write": ["授权转载","originalAuthor","sourceUrl","上传授权证明","if (licensed.value) return noLicenseApi()"],
  "pages/content/my-videos": ["circleTab","openCircle('profile', 'me')","openCircle('edit')"],
  "pages/shop/index": ["ShopComparePicker","panel.value = 'compare'"],
  "pages/partners/index": ["consent","补充资料暂无接口","合作申请暂无接口"],
  "pages/circle/chat": ["添加图片附件","图片附件暂无接口"],
  "pages/circle/request": ["作业人数","预算上限","toggleOutput","作业邀请暂无接口"],
  "pages/circle/work": ["CrewPanel","主飞手确认档期","安排记录"],
}
const reviewed = {
  "pages/message/index": ["filter.value === square ? null : square","markAllRead","InteractionNotices"],
  "pages/message/notice": ["noticeLinkDestination(link, ACCOUNT_PREVIEW_ENABLED)","destination.url"],
  "pages/cart/index": ["deliveryTag","需分开结算","useCartDelivery"],
  "pages/mine/inspection-order": ["describeOrderPaymentCard","openNodePayment"],
  "pages/service/inspection/catalog": ["搜索巡检服务","搜索城市","城市目录加载失败"],
  "pages/service/inspection/detail": ["价格与取消","ShareSheet","share-mp-poster","share-wechat"],
  "pages/service/inspection/login": ["normalizeInspectionReturnUrl","uni.redirectTo","isRootTabReturnUrl"],
  "pages/service/inspection/booking": ["attachment.status === 'FAILED'","retryAttachment","submitError"],
  "pages/service/inspection/delivery": ["ReworkRequestSheet","确认验收","已退回整改"],
  "pages/activity/detail": ["subject: '活动'","ShareSheet","share-mp-poster","share-wechat"],
  "pages/mine/addresses": [":disabled=\"!state.cityCode\"","请选择到城市"],
  "pages/trade/aftersale": ["waybillInput","waybillHint","提交运单"],
  "pages/mine/aftersales": ["退款/售后","售后状态","AFTERSALE_TAB_LABELS"],
  "pages/mine/orders": ["buildAftersalesUrl","全部售后单","showsAftersales"],
  "pages/course/detail": ["subject: '课程'","ShareSheet","share-mp-poster","share-wechat"],
  "pages/demand/publish": ["changeDemandCity","citySheet.select","CitySelectionSheet"],
  "pages/rental/inquiry": ["rentalDraftProblem","RENTAL_MAX_DAYS","RENTAL_MAX_QUANTITY","handoverMode","refreshPrice"],
  "pages/service-order/delivery": ["createDownload","resolveServiceOrderDownloadUrl","notice.value = failure.message"],
  "pages/mall/merchant": ["merchantQualRows","qualificationReviewed","mall-merchant-reviewed"],
  "pages/proservice/catalog": ["pro-catalog-publish","citySheet.select","buildDemandPublishUrl"],
  "pages/proservice/detail": ["subject: '服务'","ShareSheet","share-mp-poster","share-wechat"],
  "pages/support/chat": ["loadOlder","draft.value.trim()",":disabled=\"!canSend\""],
  "pages/mine/data": ["createDownload","downloadExport","下载失败"],
  "pages/content/publish": ["更换封面","恢复自动封面","正在提交审核","videoSubmissionLabel(submission)"],
  "pages/content/profile": ["需要相册或相机权限","请在设置中开启权限","相册或拍照","未获取到头像","photoError"],
}
const read = file => readFileSync(file, 'utf8')
const index = JSON.parse(read('.runtime/p10/inspection.json'))
const root = 'dist/build/mp-weixin/'
const app = JSON.parse(read(root + 'app.json'))
const routes = new Set([...app.pages, ...(app.subPackages ?? app.subpackages ?? []).flatMap(p => p.pages.map(page => p.root.replace(/\/$/, '') + '/' + page))])

// Follow the emitted components as well. A page can be registered but have a missing dependency.
function inspect(path, seen = new Set()) {
  if (seen.has(path)) return ''
  seen.add(path)
  for (const ext of ['.json','.wxml','.js']) {
    if (!existsSync(root + path + ext)) throw new Error('Missing ' + path + ext)
  }
  const config = JSON.parse(read(root + path + '.json'))
  const dependencies = Object.values(config.usingComponents ?? {}).filter(s => !s.includes('://'))
  const parts = dependencies.map(name => inspect(name.startsWith('/') ? name.slice(1) : posix.join(posix.dirname(path), name), seen))
  return [read(root + path + '.wxml'), read(root + path + '.js'), ...parts].join('\n')
}
const report = []
for (const [route, evidence] of Object.entries({ ...changed, ...reviewed })) {
  const row = index.find(item => item.route === route)
  if (!row?.registered || !routes.has(row.path)) throw new Error('Missing page ' + route)
  const source = row.vue.map(read).join('\n')
  const compiled = inspect(row.path)
  const missing = evidence.filter(key => !source.includes(key))
  const markers = evidence.filter(key => /[\u4e00-\u9fff]/.test(key) && !key.includes("'") || /^(share-mp-poster|share-wechat|publish-circle|mall-merchant-reviewed|pro-catalog-publish)$/.test(key))
  for (const marker of markers) if (!compiled.includes(marker)) missing.push('mp-weixin: ' + marker)
  report.push({ route, page: row.path, group: route in changed ? 'changed' : 'reviewed', evidence, markers, missing })
  if (missing.length) console.error(route, missing)
}
writeFileSync('.runtime/p10/p11-verification.json', JSON.stringify(report, null, 2))
for (const group of ['changed', 'reviewed']) {
  const subset = report.filter(row => row.group === group)
  console.log(group, subset.filter(row => !row.missing.length).length, '/', subset.length)
}
if (report.length !== 44 || report.some(row => row.missing.length)) process.exitCode = 1
