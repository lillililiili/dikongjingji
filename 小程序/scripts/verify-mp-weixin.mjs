import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'

import { verifyMpWeixinBundle } from './optimize-mp-weixin-bundle.mjs'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const defaultDistDir = resolve(scriptDir, '..', 'dist', 'build', 'mp-weixin')

const STRICT_COMPONENT_WXSS = [
  'features/content/presentation/article/ContentArticlePage.wxss',
  'features/content/presentation/video/ContentVideoPage.wxss',
  'features/content/presentation/video/VideoCommentSheet.wxss',
  'features/favorite/presentation/MallComparePage.wxss',
  'features/mall/presentation/channel/MallChannel.wxss',
  'features/content/presentation/related/ContentRelatedBlock.wxss',
  'features/content/presentation/shared/WorkMenu.wxss',
  'features/content/presentation/shared/PersonalFollow.wxss',
  'features/circle/CrewPanel.wxss',
  'features/mall/presentation/channel/MallFilterSheet.wxss',
  'features/favorite/presentation/ShopComparePicker.wxss',
  'features/circle/CircleFeed.wxss',
  'features/circle/CircleCard.wxss',
  'features/circle/InteractionNotices.wxss',
  'features/content/presentation/discover/ContentDiscoverPage.wxss',
  'features/content/presentation/discover/DiscoverVideoCard.wxss',
  'features/inspection/presentation/platform/mine/PlatformMinePage.wxss',
  'features/mall/presentation/cart/MallCartPage.wxss',
  'shared/city/presentation/CitySelectionSheet.wxss',
  'features/platform/presentation/closed/CityClosedPanel.wxss',
  'features/platform/presentation/service/PlatformServiceChannelContent.wxss',
  'features/platform/presentation/service/PlatformServiceChannel.wxss',
  'features/course/presentation/channel/CourseChannelList.wxss',
  'features/recommend/presentation/HomeProductShelves.wxss',
  'features/recommend/presentation/ShopCarousel.wxss',
  'features/recommend/presentation/HomeShortcuts.wxss',
  'features/recommend/presentation/IndustryNews.wxss',
  'app-shell/components/MessageEntry.wxss',
  'app-shell/components/HomeCarousel.wxss',
  'features/inspection/presentation/platform/home/PlatformHomePage.wxss',
  'features/activity/presentation/channel/ActivityChannel.wxss',
  'features/experience/presentation/channel/VenueChannel.wxss',
  'app-shell/components/HomeHeader.wxss',
  'app-shell/components/RootAppTabBar.wxss',
  'features/message/presentation/MessageCenterPage.wxss',
  'features/recommend/presentation/HomeProductCard.wxss',
  'features/recommend/presentation/ShopScenes.wxss',
  'features/content/presentation/discover/DiscoverCount.wxss',
  'features/favorite/presentation/CompareCheck.wxss',
  'features/proservice/presentation/shared/ProServiceCard.wxss',
  'features/activity/presentation/detail/ActivityDetailPage.wxss',
  'features/activity/presentation/enroll/ActivityEnrollPage.wxss',
  'features/experience/presentation/venue/VenueDetailPage.wxss',
  'features/experience/presentation/book/VenueBookPage.wxss',
  'features/mall/presentation/product/MallProductPage.wxss',
  'features/mall/presentation/checkout/MallCheckoutPage.wxss',
  'features/inspection/presentation/detail/pages/InspectionServiceDetailPage.wxss',
  'features/inspection/presentation/detail/components/ServiceDetailHeader.wxss',
]

function findDisallowedComponentSelectors(wxssText) {
  const cleaned = wxssText.replace(/\/\*[\s\S]*?\*\//g, '')
  const violations = []
  let i = 0
  while (i < cleaned.length) {
    const brace = cleaned.indexOf('{', i)
    if (brace < 0) break
    const header = cleaned.slice(i, brace).trim()
    let depth = 1
    let j = brace + 1
    while (j < cleaned.length && depth > 0) {
      if (cleaned[j] === '{') depth++
      else if (cleaned[j] === '}') depth--
      j++
    }
    const body = cleaned.slice(brace + 1, j - 1)
    if (header.startsWith('@media') || header.startsWith('@supports')) {
      violations.push(...findDisallowedComponentSelectors(body))
    } else if (!header.startsWith('@')) {
      for (const part of header.split(',')) {
        const s = part.trim()
        if (!s || s === 'from' || s === 'to' || /^\d+(\.\d+)?%$/.test(s)) continue
        if (
          /\[[^\]]+\]/.test(s) ||
          /(^|[\s>+~])(#|\*|[a-zA-Z])/.test(s) ||
          /:(?:not|nth-(?:last-)?(?:child|of-type)|(?:first|last|only)-(?:child|of-type))\b/.test(s)
        ) {
          violations.push(s)
        }
      }
    }
    i = j
  }
  return violations
}

function findWcscBinary() {
  const candidateRoots = [
    'C:\\Program Files (x86)\\Tencent\\微信web开发者工具',
    'C:\\Program Files\\Tencent\\微信web开发者工具',
  ]
  for (const root of candidateRoots) {
    if (!existsSync(root)) continue
    const queue = [root]
    while (queue.length > 0) {
      const dir = queue.shift()
      let entries
      try {
        entries = readdirSync(dir, { withFileTypes: true })
      } catch {
        continue
      }
      for (const entry of entries) {
        const full = join(dir, entry.name)
        if (entry.isFile() && entry.name.toLowerCase() === 'wcsc.exe') {
          return full
        }
        if (entry.isDirectory()) {
          queue.push(full)
        }
      }
    }
  }
  return null
}

function collectWxss(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) collectWxss(full, out)
    else if (entry.isFile() && entry.name.endsWith('.wxss')) out.push(full)
  }
  return out
}

const distDir = resolve(process.argv[2] || defaultDistDir)
verifyMpWeixinBundle(distDir, { checkBudgets: true })

const selectorErrors = []
const wxssFiles = collectWxss(distDir)
const required = new Set(STRICT_COMPONENT_WXSS)
const checked = new Set()
let checkedFiles = 0
for (const file of wxssFiles) {
  const rel = relative(distDir, file).split(sep).join('/')
  // The optimizer can put a component in several packages. Check every physical copy.
  const component = rel.replace(/^.*\/_sub\//, '')
  if (!required.has(component)) continue
  checked.add(component)
  checkedFiles++
  const violations = findDisallowedComponentSelectors(readFileSync(file, 'utf8'))
  if (violations.length > 0) {
    selectorErrors.push({ rel, violations })
  }
}
console.log(
  `[verify:mp-weixin] Strict component WXSS selector check (${checked.size}/${required.size} components, ${checkedFiles} files): ${selectorErrors.length} file(s) with violations.`,
)
for (const component of required) {
  if (!checked.has(component)) selectorErrors.push({ rel: component, violations: ['missing compiled component stylesheet'] })
}
if (selectorErrors.length > 0) {
  for (const e of selectorErrors) {
    console.error(`  FAIL ${e.rel}: ${e.violations.slice(0, 5).join(', ')}`)
  }
  process.exit(1)
}

const wcsc = findWcscBinary()
if (!wcsc) {
  console.log('\n[verify:mp-weixin] wcsc.exe not found on this machine; skipping WXSS compiler check.')
  process.exit(0)
}

const failed = []
for (const file of wxssFiles) {
  const res = spawnSync(wcsc, ['-lc', file], { encoding: 'utf8' })
  if (res.status !== 0) {
    failed.push({ file, stderr: (res.stderr || res.stdout || '').trim().slice(0, 300) })
  }
}

console.log(`[verify:mp-weixin] wcsc.exe checked ${wxssFiles.length} .wxss file(s): ${failed.length} failed.`)
if (failed.length > 0) {
  for (const f of failed.slice(0, 10)) {
    console.error(`  FAIL ${f.file}: ${f.stderr}`)
  }
  process.exit(1)
}
