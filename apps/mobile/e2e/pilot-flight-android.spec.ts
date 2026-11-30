import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, expect, test, type Browser, type Page } from '@playwright/test'
import { randomPhone } from './support/account-fixtures'
import { json } from './support/inspection-fulfillment'
import { createPaidFlightOrder, taskCommand } from './support/service-flight-fixtures'
import { testAdmin, testDatabase } from './support/test-stack'
import { API, apiLogin, devPassword, psql } from './support/trade-fixtures'

// Opt-in hardware test. Use a dedicated, signed-out DCloud test base with a freshly installed candidate.
const serial = process.env.E2E_ANDROID_SERIAL ?? ''
const expectedId = process.env.E2E_ANDROID_ID
const bundle = process.env.E2E_ANDROID_PILOT_RESOURCES
const pkg = 'io.dcloud.HBuilder'
test.skip(!serial, '设置专用 Android 模拟器后执行')
test.use({ trace: 'off', screenshot: 'off', viewport: { width: 1366, height: 900 } })

function adb(...args: string[]) {
  return execFileSync('adb', ['-s', serial, ...args], { encoding: 'utf8', timeout: 25_000 }).trim()
}

async function webview(browser: Browser, route: string) {
  let selected: Page | undefined
  await expect.poll(async () => {
    for (const page of browser.contexts()[0]!.pages()) {
      if (page.url().includes('/Android/data/' + pkg + '/apps/HBuilder/') &&
          (await page.title().catch(() => '')).startsWith('pages/' + route + '[')) {
        selected = page
        return true
      }
    }
    return false
  }, { message: '打开原生页面 ' + route, timeout: 20_000 }).toBe(true)
  return selected!
}

function hideKeyboard() {
  if (/(?:mInputShown|isInputViewShown)=true/.test(adb('shell', 'dumpsys', 'input_method'))) {
    adb('shell', 'input', 'keyevent', '4')
  }
}

async function tapNativeControl(label: '确认' | '我的') {
  const dump = '/data/local/tmp/pilot-flight-e2e-window.xml'
  await expect(async () => {
    adb('shell', 'uiautomator', 'dump', dump)
    const nodes = adb('exec-out', 'cat', dump).match(/<node\b[^>]*>/g) ?? []
    const control = nodes.reverse().find(node => node.includes('text="' + label + '"') && node.includes('package="' + pkg + '"'))
    const rectangle = control?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/)
    expect(rectangle, '查找 Android 控件 ' + label).toBeTruthy()
    const [left, top, right, bottom] = rectangle!.slice(1).map(Number)
    adb('shell', 'input', 'tap', String(Math.floor((left + right) / 2)), String(Math.floor((top + bottom) / 2)))
  }).toPass({ timeout: 12_000 })
}

// The two scenarios share one physical emulator and its signed-in session.
test.describe.configure({ mode: 'serial' })
const scenarios = [
  { type: 'AERIAL', label: '航拍', equipment: 'QA-Aerial-Camera', progress: '园区航拍影像采集完成', deliverable: '影像资料' },
  { type: 'SURVEY', label: '测绘', equipment: 'QA-Survey-RTK', progress: '园区测绘外业采集完成', deliverable: '测绘报告' },
] as const

for (const scenario of scenarios) {
  test('Android 原生' + scenario.label + '接单、现场作业、服务商交付与客户验收', async ({ page, request }, info) => {
    test.setTimeout(210_000)
    expect(serial).toMatch(/^emulator-[0-9]+$/)
    expect(expectedId).toBeTruthy()
    expect(adb('shell', 'settings', 'get', 'secure', 'android_id')).toBe(expectedId)
    expect(new URL(API).hostname).toBe('127.0.0.1')
    expect(process.env.E2E_PG_DATABASE).toBe(testDatabase)
    expect(testDatabase).toMatch(/^inspection_e2e(?:_|$)/)
    expect(bundle).toBeTruthy()
    const serviceScript = readFileSync(join(bundle!, 'app-service.js'))
    expect(serviceScript.includes(Buffer.from(API))).toBe(true)
    const hash = createHash('sha256').update(serviceScript).digest('hex')
    const installed = adb('shell', 'sha256sum', '/sdcard/Android/data/' + pkg + '/apps/HBuilder/www/app-service.js')
    expect(installed.split(/\s+/)[0]).toBe(hash)

    const pid = adb('shell', 'pidof', '-s', pkg)
    expect(pid).toMatch(/^\d+$/)
    const port = adb('forward', 'tcp:0', 'localabstract:webview_devtools_remote_' + pid)
    let device: Browser | undefined
    try {
      device = await chromium.connectOverCDP('http://127.0.0.1:' + port)
      const login = await webview(device, 'login')
      const provider = (await apiLogin(request, 'dev-provider'))!
      const { orderId, providerPath, orderPath, buyer } = await createPaidFlightOrder(request, provider, scenario.type)
      const name = scenario.label + '验收飞手' + orderId.slice(-6)
      const mobile = randomPhone()
      const account = await json(await request.post(API + '/api/v1/provider/pilots', {
        headers: { ...provider.headers, 'Idempotency-Key': randomUUID() }, data: { mobile, displayName: name },
      }))
      const title = '原生' + scenario.label + '采集 ' + orderId.slice(-8)
      const task = await json(await request.post(providerPath + '/flight-tasks', {
        headers: { ...provider.headers, 'Idempotency-Key': randomUUID() },
        data: { title, plannedStartAt: new Date(Date.now() + 86_400_000).toISOString() },
      }))
      expect(task.id).toMatch(/^[0-9a-f-]{36}$/)
      const taskId = task.id as string
      await page.goto(testAdmin + '/workbench/service-orders/' + orderId)
      await page.locator('input[autocomplete=username]').fill('dev-provider')
      await page.locator('input[autocomplete=current-password]').fill(devPassword())
      await page.locator('form').getByRole('button', { name: '登录' }).click()
      const row = page.getByRole('row').filter({ hasText: title })
      await expect(row).toContainText('待接单')
      await page.getByRole('button', { name: '标记开工', exact: true }).click()
      await page.locator('.el-message-box').getByRole('button', { name: '标记开工' }).click()

      await login.locator('#phone input').fill(mobile)
      await login.locator('#password input').fill(account.initialPassword)
      hideKeyboard()
      await login.locator('.consent').click()
      await login.locator('.enter-button').click()
      const hall = await webview(device, 'hall')
      await expect(hall.locator('.ticket').first()).toBeVisible()
      const card = hall.locator('[data-visit-id="' + taskId + '"]')
      while (!await card.count()) {
        const current = await hall.locator('.ticket').count()
        await hall.locator('.more').click()
        await expect.poll(() => hall.locator('.ticket').count()).toBeGreaterThan(current)
      }
      await expect(card).toContainText(title)
      await expect(card).toContainText(scenario.label)
      await expect(card).not.toContainText('验收园区东门')
      await card.scrollIntoViewIfNeeded()
      await card.locator('.claim').click()
      const detail = await webview(device, 'detail')
      await expect(detail.getByText(scenario.deliverable, { exact: true })).toBeVisible()
      await expect(detail.getByText('验收园区东门', { exact: true })).toBeVisible()
      await page.reload()
      await expect(row).toContainText(name)
      await expect(row).toContainText('已接单')
      await detail.locator('.job-dock .primary').click()
      await detail.locator('#equipment input').fill(scenario.equipment)
      hideKeyboard()
      await detail.locator('.arrival').click()
      await detail.locator('.form-actions .primary').click()
      await expect(detail.locator('.job-dock .primary')).toContainText('记录进度')
      await detail.locator('.job-dock .primary').click()
      await detail.locator('#progress textarea').fill(scenario.progress)
      hideKeyboard()
      await detail.locator('.form-actions .primary').click()
      await expect(detail.getByText(scenario.progress, { exact: true })).toBeVisible()
      await detail.locator('.job-dock .secondary').click()
      await tapNativeControl('确认')
      await expect(detail.getByText('飞行作业已完成，服务成果由服务商操作员交付。')).toBeVisible()
      await page.reload()
      await expect(row).toContainText('现场已完成')
      const readOrder = () => request.get(providerPath, { headers: provider.headers }).then(json)
      const inService = await readOrder()
      expect(inService.status).toBe('IN_SERVICE')
      expect(psql("SELECT string_agg(event_code, ',' ORDER BY id) FROM service_order_flight_event " +
        "WHERE task_id='" + taskId + "' AND event_code IN ('CLAIMED','SERVICE_STARTED','SERVICE_PROGRESS','SERVICE_COMPLETED')"))
        .toBe('CLAIMED,SERVICE_STARTED,SERVICE_PROGRESS,SERVICE_COMPLETED')
      const file = await json(await request.post(providerPath + '/files', { headers: provider.headers, multipart: {
        file: { name: scenario.deliverable + '.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\nQA ' + scenario.type + ' result\n%%EOF') },
      } }))
      const delivered = await json(await request.post(providerPath + '/delivery', {
        headers: taskCommand(provider, inService.version), data: { fileIds: [file.fileId], note: scenario.label + '测试成果' },
      }))
      expect(delivered.status).toBe('DELIVERED')
      await json(await request.post(orderPath + '/acceptance', {
        headers: taskCommand(buyer, delivered.version), data: { round: 1 },
      }))
      expect((await readOrder()).status).toBe('COMPLETED')
      expect(psql("SELECT type FROM service_order WHERE id='" + orderId + "'")).toBe(scenario.type)
      writeFileSync(info.outputPath('flight-complete.png'),
        execFileSync('adb', ['-s', serial, 'exec-out', 'screencap', '-p'], { maxBuffer: 16 * 1024 * 1024 }))
      adb('shell', 'input', 'keyevent', '4')
      await tapNativeControl('我的')
      const profile = await webview(device, 'mine')
      await expect(profile.locator('.display-name')).toHaveText(name)
      await profile.locator('.sign-out').click()
      await tapNativeControl('确认')
      await expect((await webview(device, 'login')).locator('#phone input')).toBeVisible()
      writeFileSync(info.outputPath('native-result.json'), JSON.stringify({ database: testDatabase, hash,
        android: adb('shell', 'getprop', 'ro.build.version.release'), title, orderId, taskId, serviceType: scenario.type, orderStatus: 'COMPLETED' }, null, 2))
    } finally {
      await device?.close()
      adb('forward', '--remove', 'tcp:' + port)
    }
  })
}
