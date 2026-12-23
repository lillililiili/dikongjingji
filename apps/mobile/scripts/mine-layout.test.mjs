// Isolated render of the product pages. No uni runtime, backend, login or dev server is needed.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { chromium } from '@playwright/test'
import { compileScript, compileStyle, parse } from '@vue/compiler-sfc'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const { initPreContext, preCss } = require('@dcloudio/uni-cli-shared')
initPreContext('app', {}, 'app-android', false)
const read = path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8')
const compile = source => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText

async function mount(t, path, counts = false) {
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ offline: true, hasTouch: true })
  page.setDefaultTimeout(5000)
  const styles = ['body{margin:0}view,scroll-view{display:block}button{box-sizing:border-box}']
  function component(file) {
    // Use an HTML image for the uni-app icon in the browser.
    const { descriptor } = parse(read(file).replace('<image', '<img'))
    const id = 'data-v-mine-' + styles.length
    const style = descriptor.styles[0]
    const css = compileStyle({ source: preCss(style.content, file), filename: file, id, scoped: style.scoped })
    assert.deepEqual(css.errors, [])
    styles.push(css.code)
    const script = compileScript(descriptor, { id, inlineTemplate: true })
    return compile(script.content) + '\nexports.default.__scopeId = "' + id + '"'
  }
  const modules = {
    './line-icons': compile(read('shared/ui/line-icons.ts')),
    './LineIcon.vue': component('shared/ui/LineIcon.vue'),
    '@/shared/ui/AppPageHeader.vue': component('shared/ui/AppPageHeader.vue'),
    '../shared/DemandPageHeader.vue': component('features/demand/presentation/shared/DemandPageHeader.vue'),
    '../../application/demand-list-sources': compile(read('features/demand/application/demand-list-sources.ts')),
    '../../domain/demand': compile(read('features/demand/domain/demand.ts')),
    '../../navigation/demand-routes': compile(read('features/demand/navigation/demand-routes.ts')),
    '../../domain/experience-record': compile(read('features/experience/domain/experience-record.ts')),
    '../../data/experience-record-api': compile(read('features/experience/data/experience-record-api.ts')),
    page: component(path),
  }
  await page.setContent('<style>' + styles.join('\n') + '</style><div id="app"></div>')
  await page.addScriptTag({ path: require.resolve('vue/dist/vue.global.prod.js') })
  await page.evaluate(({ modules, counts }) => {
    const unavailable = async () => { throw new Error('网络连接失败') }
    let recordReads = 0
    // The list can fail independently of its optional counters.
    const inquiries = async (_, status, page, size) =>
      counts && size === 1 ? { total: 50 } : unavailable()
    const deps = {
      vue: Vue,
      '@/features/trade/application/trade-keys': { createTradeKey: () => 'offline' },
      '@/shared/http/public-api-request': { ApiRequestError: Error },
      '../../data/identity-account-api-client': { identityAccountApi: { listEnterprises: unavailable } },
      '../../data/demand-api-client': { demandApi: {
        list: unavailable, counts: counts ? async () => ({ total: 130, draft: 7 }) : unavailable,
      } },
      '../../../rental/data/rental-api-client': { rentalApi: { listInquiries: inquiries } },
      '../../../mall/data/inquiry-api-client': { mallInquiryApi: { list: inquiries } },
      '../../application/demand-view': { DEMAND_FILTER_LABELS: {} },
      '../../data/experience-record-api-client': { experienceRecordApi: {
        list: async () => ++recordReads === 1 ? unavailable() : { items: [], hasMore: false, total: 0 },
      } },
      '../../data/venue-booking-api-client': { venueBookingApi: { list: unavailable } },
    }
    for (const [name, js] of Object.entries(modules)) {
      const exports = {}
      new Function('exports', 'require', js)(exports, id => deps[id])
      deps[name] = exports
      if (name === './LineIcon.vue') deps['@/shared/ui/LineIcon.vue'] = exports
    }
    Vue.createApp(deps.page.default, { accessToken: 'offline', refreshKey: 1,
      initialFilter: 'ALL', initialTab: 'ALL', reachBottomKey: 0, enterpriseId: null, cityCode: null, cityName: null,
    }).mount('#app')
  }, { modules, counts })
  return page
}

for (const counts of [false, true]) {
  test('需求与报价四个标签均分整行，切换时不挤压文字' + (counts ? '（带统计）' : '（无统计）'), async t => {
    const page = await mount(t, 'features/demand/presentation/list/DemandListPage.vue', counts)
    await page.getByTestId('demand-list-error').waitFor()
    const tabs = page.getByRole('tab')
    assert.deepEqual(await tabs.allTextContents(), counts
      ? ['全部230', '需求单123', '询价单100', '草稿7'] : ['全部', '需求单', '询价单', '草稿'])
    for (const width of [375, 320, 430]) {
      await page.setViewportSize({ width, height: 760 })
      for (const index of [1, 2, 3, 0]) {
        const tab = tabs.nth(index)
        const box = await tab.boundingBox()
        const expected = width * (index + 0.5) / 4
        const center = box.x + box.width / 2
        assert.ok(Math.abs(center - expected) < 1, `${width}px tab ${index}: center ${center}, expected ${expected}`)
        assert.ok(Math.abs(box.width - width / 4) < 1 && box.height >= 44)
        await tab.tap({ position: { x: 4, y: 20 } })
        await page.getByTestId('demand-list-error').waitFor()
        assert.equal(await tab.getAttribute('aria-selected'), 'true')
        assert.equal(await page.getByRole('tab', { selected: true }).count(), 1)
        assert.deepEqual(await tab.boundingBox(), box)
        assert.ok(await tab.evaluate(el => {
          const mark = getComputedStyle(el, '::before')
          const middle = parseFloat(mark.left) + parseFloat(mark.marginLeft) + parseFloat(mark.width) / 2
          return getComputedStyle(el).textAlign === 'center' && el.scrollWidth <= el.clientWidth &&
            el.scrollHeight <= el.clientHeight && parseFloat(mark.height) > 0 &&
            parseFloat(mark.width) < el.clientWidth && Math.abs(middle - el.clientWidth / 2) < 1
        }), 'unclipped text and a short active underline')
      }
    }
  })
}

test('企业采购在错误态和滚动后均为原生状态栏留出空间', async t => {
  const page = await mount(t, 'features/account/presentation/org/OrgPage.vue')
  await page.locator('.org__error').waitFor()
  await page.locator('.org__body').evaluate(el => { el.style.minHeight = '1500px' })
  for (const [width, inset] of [[375, 24], [320, 44], [430, 0]]) {
    await page.setViewportSize({ width, height: 760 })
    await page.evaluate(px => document.documentElement.style.setProperty('--status-bar-height', px + 'px'), inset)
    for (const y of [0, 200]) {
      await page.evaluate(top => window.scrollTo(0, top), y)
      assert.equal(await page.evaluate(() => window.scrollY), y)
      const back = await page.getByTestId('org-back').boundingBox()
      const title = await page.getByText('企业采购', { exact: true }).boundingBox()
      assert.equal(back.y, inset + 8, `status bar ${inset}px, back button y=${back.y}`)
      assert.ok(title.y >= inset && title.x >= back.x + back.width)
      assert.equal(title.y + title.height / 2, back.y + back.height / 2)
    }
  }
})

for (const digits of [false, true]) {
  test('我的体验记录三个标签均分整行，切换后不跳动' + (digits ? '（附加数字压力测试）' : ''), async t => {
    const page = await mount(t, 'features/experience/presentation/records/ExperienceRecordsPage.vue')
    const tabs = page.locator('.records__tab')
    const labels = ['全部', '线上体验', '到馆预约']
    const suffixes = [' 0', ' 123', ' 45']
    await page.getByTestId('experience-records-error').waitFor()
    assert.deepEqual(await tabs.allTextContents(), labels)
    // The product has no counters. Exercise longer text in the offline DOM only.
    if (digits) await tabs.evaluateAll((els, values) => els.forEach((el, i) => el.append(values[i])), suffixes)
    for (const width of [375, 320, 430]) {
      await page.setViewportSize({ width, height: 760 })
      for (const index of [1, 2, 0]) {
        const tab = tabs.nth(index)
        const box = await tab.boundingBox()
        const expected = width * (index + 0.5) / 3
        const center = box.x + box.width / 2
        assert.ok(Math.abs(center - expected) < 1, `${width}px: ${labels[index]} 中心 ${center}，预期 ${expected}`)
        assert.ok(Math.abs(box.width - width / 3) < 1 && box.height >= 44)
        await tab.tap({ position: { x: 4, y: 22 } })
        assert.equal(await tab.getAttribute('aria-pressed'), 'true')
        assert.equal(await page.locator('.records__tab[aria-pressed="true"]').count(), 1)
        assert.equal(await tab.textContent(), labels[index] + (digits ? suffixes[index] : ''))
        assert.deepEqual(await tab.boundingBox(), box)
        assert.ok(await tab.evaluate(el => {
          const range = document.createRange()
          range.selectNodeContents(el)
          const text = range.getBoundingClientRect()
          const rect = el.getBoundingClientRect()
          const mark = getComputedStyle(el, '::before')
          const middle = parseFloat(mark.left) + parseFloat(mark.marginLeft) + parseFloat(mark.width) / 2
          return text.left >= rect.left && text.right <= rect.right && text.height < 30 &&
            Math.abs(text.left + text.width / 2 - rect.left - rect.width / 2) < 1 &&
            parseFloat(mark.height) > 0 && parseFloat(mark.width) < rect.width &&
            Math.abs(middle - rect.width / 2) < 1
        }), '单行文字不裁切，文字和选中短线均居中')
      }
    }
    await page.getByText('重新加载', { exact: true }).tap()
    const empty = page.getByTestId('experience-records-empty')
    const retry = page.getByTestId('experience-records-venue-retry')
    await empty.waitFor()
    assert.ok(await retry.isVisible())
    await tabs.nth(1).tap()
    assert.ok(await empty.isVisible() && !await retry.isVisible())
    await tabs.nth(2).tap()
    assert.ok(!await empty.isVisible() && await retry.isVisible())
    await tabs.nth(0).tap()
    assert.ok(await empty.isVisible() && await retry.isVisible())
  })
}
