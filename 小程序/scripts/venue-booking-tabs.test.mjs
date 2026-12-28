// Exercise the actual page and stylesheet without starting a server or contacting the booking API.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { chromium } from '@playwright/test'
import { compileScript, parse } from '@vue/compiler-sfc'
import ts from 'typescript'

const read = path => readFileSync(new URL('../src/features/experience/' + path, import.meta.url), 'utf8')
const compile = source => ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText

test('到馆预约三个状态均分整行，加载失败和切换状态时点击区域不变', async t => {
  const { descriptor } = parse(read('presentation/bookings/VenueBookingsPage.vue'))
  const script = compileScript(descriptor, { id: 'booking-tabs', inlineTemplate: true })
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ offline: true, hasTouch: true })
  page.setDefaultTimeout(5000)
  await page.setContent('<style>body{margin:0}view{display:block}' + descriptor.styles[0].content +
    '</style><div id="app"></div>')
  await page.addScriptTag({ path: createRequire(import.meta.url).resolve('vue/dist/vue.global.prod.js') })
  await page.evaluate(modules => {
    const deps = {
      vue: Vue,
      '@/shared/ui/AppPageHeader.vue': { default: { template: '<header>到馆预约</header>' } },
      '@/shared/http/public-api-request': { ApiRequestError: Error },
      '../../data/venue-booking-api-client': { venueBookingApi: {
        async list(_, bucket) {
          if (bucket === 'UPCOMING') throw new Error('offline')
          return { items: [], hasMore: false }
        },
      } },
    }
    for (const [name, js] of Object.entries(modules)) {
      const exports = {}
      new Function('exports', 'require', js)(exports, id => deps[id])
      deps[name] = exports
    }
    Vue.createApp(deps.page.default, {
      initialBucket: 'UPCOMING', accessToken: 'offline', refreshKey: 1, reachBottomKey: 0,
    }).mount('#app')
  }, {
    '../../../shared/time/beijing-time': compile(read('../../shared/time/beijing-time.ts')),
    '../../application/venue-booking-view': compile(read('application/venue-booking-view.ts')),
    '../../domain/venue-booking': compile(read('domain/venue-booking.ts')),
    page: compile(script.content),
  })

  const tabs = page.getByRole('tab')
  assert.deepEqual(await tabs.allTextContents(), ['待到馆', '已完成', '已取消'])
  for (const width of [320, 375, 430]) {
    await page.setViewportSize({ width, height: 760 })
    await page.getByTestId('venue-bookings-error').waitFor()
    const strip = await page.getByRole('tablist').boundingBox()
    for (const index of [1, 2, 0]) {
      const tab = tabs.nth(index)
      const box = await tab.boundingBox()
      const center = box.x + box.width / 2
      const expected = strip.x + strip.width * (index + 0.5) / 3
      assert.ok(Math.abs(center - expected) < 1, `${width}px tab ${index} center ${center}, expected near ${expected}`)
      assert.ok(box.height >= 44 && Math.abs(box.width - strip.width / 3) < 1)
      await tab.tap({ position: { x: 5, y: 20 } })
      assert.equal(await tab.getAttribute('aria-selected'), 'true')
      assert.equal(await page.getByRole('tab', { selected: true }).count(), 1)
      assert.deepEqual(await tab.boundingBox(), box)
      assert.ok(await tab.evaluate(el => {
        const mark = getComputedStyle(el, '::before')
        const middle = parseFloat(mark.left) + parseFloat(mark.marginLeft) + parseFloat(mark.width) / 2
        return el.scrollWidth <= el.clientWidth && parseFloat(mark.height) > 0 &&
          parseFloat(mark.width) < el.clientWidth && Math.abs(middle - el.clientWidth / 2) < 1
      }), 'selected tab has a short centered underline and unclipped text')
      await page.getByTestId(index === 0 ? 'venue-bookings-error' : 'venue-bookings-empty').waitFor()
    }
  }
})
