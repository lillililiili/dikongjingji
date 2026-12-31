import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

import { testApi } from './support/test-stack'
import {
  CORS,
  ORDER_ID,
  PLAN_ID,
  FIRST_VISIT,
  SECOND_VISIT,
  plan,
  reservation,
  visit,
  order,
  delivery,
  answerApi,
  planAnswers,
  type Answer,
} from './support/service-flow-fixtures'

test.use({ timezoneId: 'Asia/Shanghai' })

test.describe('M05 plan confirmation', () => {
  test('hides payment nodes while the platform has them off', async ({ page }) => {
    await answerApi(page, planAnswers(plan()))
    await page.goto(`/#/pages/service/inspection/plan-confirmation?planId=${PLAN_ID}`)

    await expect(page.locator('.plan-version__valid')).toHaveText('报价有效期至 11/05 18:00')
    await expect(page.locator('.plan-payment')).toHaveCount(0)
  })

  // 2026-11-20 (R5): the button stays orange; without the tick it says what is missing.
  test('only allows confirming after the customer has checked the plan', async ({ page }) => {
    let confirmCalls = 0
    await answerApi(page, (path, method) => {
      if (path.endsWith('/confirm') && method === 'POST') confirmCalls += 1
      return planAnswers(plan())(path)
    })
    await page.goto(`/#/pages/service/inspection/plan-confirmation?planId=${PLAN_ID}`)

    const confirm = page.locator('uni-button.plan-confirmation__confirm')
    await expect(confirm).not.toHaveAttribute('disabled', /.*/)
    await confirm.click()
    await expect(page.getByText('请先核对服务范围、报价与交付约定')).toBeVisible()
    expect(confirmCalls).toBe(0)
    await page.locator('uni-button.plan-confirmation__agreement').click()
    await expect(page.locator('.plan-confirmation__check--on')).toHaveCount(1)
  })

  test('offers an update instead of confirming once the quote has expired', async ({ page }) => {
    await answerApi(page, planAnswers(plan({ validUntil: '2026-11-02T18:00:00+08:00' })))
    await page.goto(`/#/pages/service/inspection/plan-confirmation?planId=${PLAN_ID}`)

    await expect(page.locator('.plan-version__chip')).toHaveText('已过期')
    await expect(page.locator('.plan-confirmation__agreement')).toHaveCount(0)
    await expect(page.locator('uni-button.plan-confirmation__confirm')).toHaveCount(0)
    await expect(page.locator('uni-button.plan-confirmation__primary')).toHaveText('申请更新方案')
    await expect(page.locator('uni-button.plan-confirmation__cancel')).toBeVisible()
  })

  test('shows a cancelled reservation as cancelled, with no way to confirm it', async ({ page }) => {
    await answerApi(page, planAnswers(plan(), reservation({ status: 'CANCELLED' })))
    await page.goto(`/#/pages/service/inspection/plan-confirmation?planId=${PLAN_ID}`)

    await expect(page.locator('.plan-version__chip')).toHaveText('已取消')
    await expect(page.locator('.plan-confirmation__status-title')).toHaveText('订单已取消')
    await expect(page.locator('uni-button.plan-confirmation__cancel')).toHaveCount(0)
    await expect(page.locator('uni-button.plan-confirmation__confirm')).toHaveCount(0)
  })

  test('moves to the version in force when the provider replaced the plan meanwhile', async ({ page }) => {
    const replacedBy = '50000000-0000-4000-8000-000000000003'
    let replaced = false
    await answerApi(page, (path, method) => {
      if (path.endsWith('/confirm') && method === 'POST') {
        replaced = true
        return { status: 422, body: { code: 'INS_PLAN_NOT_PUBLISHED', message: '方案不可确认', traceId: 't' } }
      }
      if (path.endsWith('/plans')) return { body: [] }
      if (path.endsWith(replacedBy)) return { body: plan({ id: replacedBy, planVersion: 2 }) }
      if (path.includes('/plans/')) return { body: plan({ status: replaced ? 'WITHDRAWN' : 'PUBLISHED' }) }
      if (path.includes('/reservations/')) {
        return { body: reservation({ currentPlanId: replaced ? replacedBy : PLAN_ID }) }
      }
      return null
    })
    await page.goto(`/#/pages/service/inspection/plan-confirmation?planId=${PLAN_ID}`)

    await page.locator('uni-button.plan-confirmation__agreement').click()
    await page.locator('uni-button.plan-confirmation__confirm').click()

    await expect(page.locator('.plan-version__title')).toHaveText('方案 v2')
    await expect(page.locator('.plan-confirmation__error')).toHaveText('方案已更新，请重新核对')
    await expect(page.locator('.plan-confirmation__check--on')).toHaveCount(0)
  })

  test('a tick does not carry over to a plan the customer has not checked', async ({ page }) => {
    const replacedBy = '50000000-0000-4000-8000-000000000003'
    let replaced = false
    await answerApi(page, (path, method) => {
      if (path.endsWith('/cancel') && method === 'POST') {
        replaced = true
        return { status: 412, body: { code: 'INS_VERSION_CONFLICT', message: '版本已变化', traceId: 't' } }
      }
      if (path.endsWith('/plans')) return { body: [] }
      if (path.endsWith(replacedBy)) return { body: plan({ id: replacedBy, planVersion: 2 }) }
      if (path.includes('/plans/')) return { body: plan({ status: replaced ? 'WITHDRAWN' : 'PUBLISHED' }) }
      if (path.includes('/reservations/')) {
        return { body: reservation({ currentPlanId: replaced ? replacedBy : PLAN_ID }) }
      }
      return null
    })
    await page.goto(`/#/pages/service/inspection/plan-confirmation?planId=${PLAN_ID}`)

    await page.locator('uni-button.plan-confirmation__agreement').click()
    await page.locator('uni-button.plan-confirmation__cancel').click()
    await page.locator('.uni-modal__btn_primary').click()

    await expect(page.locator('.plan-version__title')).toHaveText('方案 v2')
    await expect(page.locator('.plan-confirmation__check--on')).toHaveCount(0)
  })

  test('shows the confirmed state when it was confirmed on another device', async ({ page }) => {
    let confirmedElsewhere = false
    await answerApi(page, (path, method) => {
      if (path.endsWith('/confirm') && method === 'POST') {
        confirmedElsewhere = true
        return { status: 409, body: { code: 'INS_PLAN_ALREADY_CONFIRMED', message: '方案已确认', traceId: 't' } }
      }
      return planAnswers(plan(confirmedElsewhere
        ? { status: 'CONFIRMED', serviceOrderId: ORDER_ID, confirmedAt: '2026-11-03T08:50:00+08:00' }
        : {}))(path)
    })
    await page.goto(`/#/pages/service/inspection/plan-confirmation?planId=${PLAN_ID}`)

    await page.locator('uni-button.plan-confirmation__agreement').click()
    await page.locator('uni-button.plan-confirmation__confirm').click()

    await expect(page.locator('.plan-version__chip')).toHaveText('已确认')
    await expect(page.locator('uni-button.plan-confirmation__primary')).toHaveText('查看服务安排')
  })

  test('offers a retry when the plan cannot be read', async ({ page }) => {
    let attempts = 0
    await answerApi(page, (path) => {
      if (path.includes('/plans/')) {
        attempts += 1
        if (attempts === 1) {
          return { status: 500, body: { code: 'COMMON_INTERNAL_ERROR', message: '服务异常', traceId: 't' } }
        }
      }
      return planAnswers(plan())(path)
    })
    await page.goto(`/#/pages/service/inspection/plan-confirmation?planId=${PLAN_ID}`)

    await page.locator('uni-button.plan-confirmation__retry').click()

    await expect(page.locator('.plan-version__title')).toHaveText('方案 v1')
  })

  test('opening a replaced version goes to the one in force', async ({ page }) => {
    const replacedBy = '50000000-0000-4000-8000-000000000003'
    await answerApi(page, (path) => {
      if (path.endsWith('/plans')) return { body: [] }
      if (path.endsWith(replacedBy)) return { body: plan({ id: replacedBy, planVersion: 2 }) }
      if (path.includes('/plans/')) return { body: plan({ status: 'WITHDRAWN' }) }
      if (path.includes('/reservations/')) return { body: reservation({ currentPlanId: replacedBy }) }
      return null
    })
    await page.goto(`/#/pages/service/inspection/plan-confirmation?planId=${PLAN_ID}`)

    await expect(page.locator('.plan-version__title')).toHaveText('方案 v2')
    await expect(page.locator('.plan-version__chip')).toHaveText('待确认')
  })

  test('still opens when the version list fails', async ({ page }) => {
    await answerApi(page, (path) => {
      if (path.endsWith('/plans')) return { status: 500, body: { code: 'COMMON_INTERNAL_ERROR', message: '服务异常', traceId: 't' } }
      return planAnswers(plan())(path)
    })
    await page.goto(`/#/pages/service/inspection/plan-confirmation?planId=${PLAN_ID}`)

    await expect(page.locator('.plan-version__title')).toHaveText('方案 v1')
    await expect(page.locator('.plan-version__toggle')).toHaveCount(0)
  })
})

test.describe('M06 fulfillment', () => {
  test('shows the arranged crew only once there is one, and no acceptance without a delivery', async ({ page }) => {
    await answerApi(page, (path) => {
      if (path.includes('/plans/')) return { body: plan() }
      if (path.includes('/service-orders/')) return { body: order([visit(1, FIRST_VISIT, 'PENDING_SCHEDULE')], { status: 'ARRANGING' }) }
      return null
    })
    await page.goto(`/#/pages/service/inspection/fulfillment?serviceOrderId=${ORDER_ID}`)

    await expect(page.getByText('服务商正在安排人员和设备')).toBeVisible()
    await expect(page.locator('.fulfillment-summary__status-label')).toHaveText('待履约')
    await expect(page.locator('.fulfillment__footer')).toHaveCount(0)
  })

  // S4-4 (service flow 2.6.0, boards Fulfillment and FulfillOne): 持证飞手 N 名 counts the members the
  // provider marked certified; a role that merely reads 持证飞手 does not count.
  test('counts the certified pilots the provider marked', async ({ page }) => {
    const member = (name: string, roleLabel: string, certifiedPilot: boolean, contactMobileMasked: string | null = null) =>
      ({ type: 'TEAM_MEMBER', resourceId: name, displayName: name, roleLabel, contactMobileMasked, certifiedPilot })
    await answerApi(page, (path) => {
      if (path.includes('/plans/')) return { body: plan() }
      if (path.includes('/service-orders/')) {
        return {
          body: order([visit(1, FIRST_VISIT, 'SCHEDULED')], {
            assignments: [
              member('王工', '项目负责人', false, '138****6621'),
              member('飞手甲', '飞手', true),
              member('飞手乙', '飞手', true),
              member('见习飞手', '持证飞手', false),
              { type: 'DEVICE', resourceId: 'd1', displayName: '行业无人机', roleLabel: null,
                contactMobileMasked: null, certifiedPilot: false },
            ],
          }),
        }
      }
      return null
    })
    await page.goto(`/#/pages/service/inspection/fulfillment?serviceOrderId=${ORDER_ID}`)

    const rows = page.locator('.fulfillment-arrangement__row')
    await expect(page.locator('.fulfillment-arrangement__name')).toHaveText('王工')
    await expect(rows.filter({ hasText: '持证飞手' })).toContainText('2 名')
    await expect(rows.filter({ hasText: '作业人员' })).toContainText('1 名')
    await expect(rows.filter({ hasText: '设备' })).toContainText('行业无人机 ×1')
  })

  test('offers a retry when the order cannot be read', async ({ page }) => {
    let attempts = 0
    await answerApi(page, (path) => {
      if (path.includes('/plans/')) return { body: plan() }
      if (!path.includes('/service-orders/')) return null
      attempts += 1
      return attempts === 1
        ? { status: 500, body: { code: 'COMMON_INTERNAL_ERROR', message: '服务异常', traceId: 't' } }
        : { body: order([visit(1, FIRST_VISIT, 'SCHEDULED')]) }
    })
    await page.goto(`/#/pages/service/inspection/fulfillment?serviceOrderId=${ORDER_ID}`)

    await page.locator('uni-button.fulfillment__retry').click()
    await expect(page.locator('.fulfillment-summary')).toBeVisible()
  })
})

test.describe('M07 delivery and acceptance', () => {
  function deliveryAnswers(state: { accepted: string[] }) {
    return (path: string, method: string): Answer | null => {
      if (path.endsWith('/acceptance') && method === 'POST') {
        const visitId = path.split('/visits/')[1].split('/')[0]
        state.accepted.push(visitId)
        return {
          body: {
            id: 'a1',
            serviceOrderId: ORDER_ID,
            visitId,
            deliveryId: `delivery-${visitId}`,
            acceptedBy: 'c1',
            acceptedByName: '王女士',
            acceptedAt: '2026-11-03T09:00:00+08:00',
            visitStatus: 'ACCEPTED',
            orderStatus: 'IN_PROGRESS',
          },
        }
      }
      if (path.endsWith('/delivery')) {
        const visitId = path.split('/visits/')[1].split('/')[0]
        return {
          body: delivery(visitId, state.accepted.includes(visitId)
            ? { status: 'ACCEPTED', acceptedAt: '2026-11-03T09:00:00+08:00', acceptedByName: '王女士' }
            : {}),
        }
      }
      if (path.includes('/plans/')) return { body: plan() }
      if (path.includes('/service-orders/')) {
        return {
          body: order([FIRST_VISIT, SECOND_VISIT].map((id, index) => visit(
            index + 1,
            id,
            state.accepted.includes(id) ? 'ACCEPTED' : 'DELIVERED',
          ))),
        }
      }
      return null
    }
  }

  test('a link without a visit opens the pending one and stays on it after acceptance', async ({ page }) => {
    const state = { accepted: [] as string[] }
    await answerApi(page, deliveryAnswers(state))
    await page.goto(`/#/pages/service/inspection/delivery?serviceOrderId=${ORDER_ID}`)

    await expect(page.locator('.delivery__title')).toHaveText(/第 1 次巡检/)
    await page.locator('uni-button.delivery__accept').click()
    await page.locator('uni-button.acceptance-sheet__confirm').click()

    await expect(page.locator('.delivery__accepted-title')).toHaveText('第 1 次已验收')
    await expect(page.locator('.delivery__accepted-text')).toHaveText('11/03 09:00 · 王女士 · 验收记录已留存')
    await expect(page.locator('.delivery__title')).toHaveText(/第 1 次巡检/)
    await expect(page.locator('.delivery__footer')).toHaveCount(0)
    expect(state.accepted).toEqual([FIRST_VISIT])
  })

  test('opens without the plan, which only supplies the retention note', async ({ page }) => {
    await answerApi(page, (path, method) => {
      if (path.includes('/plans/')) {
        return { status: 500, body: { code: 'COMMON_INTERNAL_ERROR', message: '服务异常', traceId: 't' } }
      }
      return deliveryAnswers({ accepted: [] })(path, method)
    })
    await page.goto(`/#/pages/service/inspection/delivery?serviceOrderId=${ORDER_ID}&visitId=${FIRST_VISIT}`)

    await expect(page.locator('.delivery__title')).toHaveText(/第 1 次巡检/)
    await expect(page.locator('uni-button.delivery__accept')).toBeVisible()
    await expect(page.getByText('按交付约定保存')).toHaveCount(0)
  })

  test('reports no failure when the acceptance landed but its response was lost', async ({ page }) => {
    const state = { accepted: [] as string[] }
    await answerApi(page, (path, method) => {
      if (path.endsWith('/acceptance') && method === 'POST') {
        state.accepted.push(FIRST_VISIT)
        return { status: 500, body: { code: 'COMMON_INTERNAL_ERROR', message: '网络连接失败', traceId: 't' } }
      }
      return deliveryAnswers(state)(path, method)
    })
    await page.goto(`/#/pages/service/inspection/delivery?serviceOrderId=${ORDER_ID}&visitId=${FIRST_VISIT}`)

    await page.locator('uni-button.delivery__accept').click()
    await page.locator('uni-button.acceptance-sheet__confirm').click()

    await expect(page.locator('.delivery__accepted-title')).toHaveText('第 1 次已验收')
    await expect(page.locator('.delivery__error')).toHaveCount(0)
  })

  test('closing the sheet accepts nothing', async ({ page }) => {
    const state = { accepted: [] as string[] }
    await answerApi(page, deliveryAnswers(state))
    await page.goto(`/#/pages/service/inspection/delivery?serviceOrderId=${ORDER_ID}&visitId=${SECOND_VISIT}`)

    await page.locator('uni-button.delivery__accept').click()
    await expect(page.locator('.acceptance-sheet__title')).toHaveText('确认第 2 次验收')
    await page.locator('uni-button.acceptance-sheet__cancel').click()

    await expect(page.locator('.acceptance-sheet__panel')).toHaveCount(0)
    expect(state.accepted).toEqual([])
  })

  test('says so when the link points at a visit of another order', async ({ page }) => {
    await answerApi(page, deliveryAnswers({ accepted: [] }))
    await page.goto(`/#/pages/service/inspection/delivery?serviceOrderId=${ORDER_ID}&visitId=61000000-0000-4000-8000-000000000009`)

    await expect(page.getByText('未找到报告交付记录')).toBeVisible()
    await expect(page.locator('.delivery__footer')).toHaveCount(0)
  })

  for (const [action, suffix, name, payload] of [
    ['下载', '/f1/download-intent', '巡检报告.pdf', '%PDF-1.4\n%%EOF'],
    ['全部下载', '/download-all-intent', '巡检交付.zip', 'PK\x05\x06' + '\0'.repeat(18)],
  ]) {
    test('巡检交付 H5 ' + action + ' 交给浏览器保存并保留验收页', async ({ page }) => {
      const state = { accepted: [] as string[] }
      const headerErrors: string[] = []
      page.on('console', message => {
        if (message.type() === 'error' && /content-disposition/i.test(message.text())) headerErrors.push(message.text())
      })
      await answerApi(page, (path, method) => {
        if (method === 'POST' && path.endsWith('/delivery-files' + suffix)) {
          return { body: { method: 'GET', downloadUrl: testApi + '/report-file',
            suggestedFileName: name, expiresAt: '2026-11-03T09:10:00+08:00' } }
        }
        return deliveryAnswers(state)(path, method)
      })
      await page.route('**/report-file', route => route.fulfill({
        headers: CORS, contentType: 'application/octet-stream', body: Buffer.from(payload),
      }))
      await page.goto(`/#/pages/service/inspection/delivery?serviceOrderId=${ORDER_ID}&visitId=${FIRST_VISIT}`)
      const button = page.locator('.delivery-files uni-button').filter({ hasText: new RegExp('^' + action + '$') })
      await expect(button).toBeVisible()
      const [file] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }), button.click()])
      expect(file.suggestedFilename()).toBe(name)
      expect(await readFile(await file.path())).toEqual(Buffer.from(payload))
      expect(headerErrors).toEqual([])
      await expect(page.locator('.delivery__error')).toHaveCount(0)
      await expect(page.locator('.delivery__accept')).toBeVisible()
      expect(state.accepted).toEqual([])
    })
  }

  for (const [entry, button] of [['delivery', '对报告有疑问'], ['fulfillment', '联系负责人']]) {
    test('巡检咨询 ' + button + ' 打开本单服务商会话并带上服务单', async ({ page }) => {
      const providerId = 'a1000000-0000-4000-8000-000000000007'
      const actions: string[] = []
      await answerApi(page, (path, method) => {
        // 在线心跳与咨询无关，仍核对所有业务写入以防误触验收或重复建立会话。
        if (method === 'POST' && path !== '/api/v1/presence/heartbeat') actions.push(path)
        if (path.endsWith('/delivery')) return { body: delivery(FIRST_VISIT) }
        if (path.includes('/service-orders/')) return { body: order([visit(1, FIRST_VISIT, 'DELIVERED')], {
          providerId, provider: null,
          assignments: [{ type: 'TEAM_MEMBER', resourceId: 'm1', displayName: '王工', roleLabel: '项目负责人' }],
        }) }
        return planAnswers(plan())(path)
      })
      await page.goto(`/#/pages/service/inspection/${entry}?serviceOrderId=${ORDER_ID}&visitId=${FIRST_VISIT}`)
      const opened = page.waitForRequest(r => r.method() === 'POST' && r.url().endsWith('/api/v1/conversations'))
      await page.getByText(button, { exact: true }).click()
      expect((await opened).postDataJSON()).toEqual({ counterpartKind: 'PROVIDER', organizationId: providerId })
      await expect(page).toHaveURL(new RegExp('cardType=INSPECTION_ORDER&cardId=' + ORDER_ID))
      expect(actions).toEqual(['/api/v1/conversations'])
    })
  }

  test('shows when the download link stops working, from what the server returned', async ({ page }) => {
    const downloads: string[] = []
    page.on('download', file => downloads.push(file.suggestedFilename()))
    await page.route('**/expired-report', route => route.fulfill({ status: 403, headers: CORS, body: 'Expired' }))
    await answerApi(page, (path, method) => {
      if (path.endsWith('/download-intent') && method === 'POST') {
        return {
          body: {
            method: 'GET',
            downloadUrl: testApi + '/expired-report',
            suggestedFileName: '巡检报告.pdf',
            expiresAt: '2026-11-03T09:10:00+08:00',
          },
        }
      }
      return deliveryAnswers({ accepted: [] })(path, method)
    })
    await page.goto(`/#/pages/service/inspection/delivery?serviceOrderId=${ORDER_ID}&visitId=${FIRST_VISIT}`)

    await page.locator('.delivery-files__row uni-button').filter({ hasText: /^下载$/ }).click()

    await expect(page.locator('.delivery-files__row .delivery-files__link'))
      .toContainText('下载链接已生成，09:10 前有效')
    await expect(page.locator('.delivery__error')).toHaveText('文件下载失败（403）')
    expect(downloads).toEqual([])
  })
})
