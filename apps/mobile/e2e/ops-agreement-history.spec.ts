import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { API, BUYER, apiLogin, psql } from './support/trade-fixtures'
import { testAdmin } from './support/test-stack'

test.use({ trace: 'off', viewport: { width: 1280, height: 900 } })

test('历史协议可恢复为当前版本，移除历史版本后仍保留正文和同意记录', async ({ page, request, context }, testInfo) => {
  const password = process.env.DEV_OPERATOR_PASSWORD
  test.skip(!password || process.env.E2E_OPS_AGREEMENTS_TEST !== '1', '需要独立运营验收库')
  test.slow()
  const base = API + '/api/v1/ops/agreements'
  const publicUrl = API + '/api/v1/platform/agreements/USER_AGREEMENT'
  const consentUrl = API + '/api/v1/account/agreement-consent'
  const login = await request.post(API + '/api/v1/auth/login', { data: { loginName: 'dev-operator', password } })
  expect(login.status()).toBe(200)
  const buyer = (await apiLogin(request, BUYER))!
  const headers = { Authorization: 'Bearer ' + (await login.json()).accessToken }
  const marker = '历史验收-' + randomUUID().slice(0, 8)
  const ids: string[] = []
  const [yesterday, today, tomorrow] = psql("SELECT d-1,d,d+1 FROM (SELECT (now() AT TIME ZONE 'Asia/Shanghai')::date AS d) dates").split('|')

  async function publish(suffix: string, effectiveOn: string) {
    const version = marker + '-' + suffix
    const title = marker + ' 第' + suffix + '版'
    const sections = [{ title: '服务范围', body: title + '正文' }]
    const draft = await request.post(base, { headers, data: { doc: 'USER_AGREEMENT', version, title, effectiveOn, sections } })
    expect(draft.status()).toBe(201)
    const { document } = await draft.json()
    expect(document.id).toMatch(/^[a-f0-9-]{36}$/)
    ids.push(document.id)
    const response = await request.post(base + '/' + document.id + '/publish', { headers, data: { revision: document.revision } })
    expect(response.status()).toBe(200)
    return { ...(await response.json()).document, sections }
  }

  async function consent() {
    const current = await request.get(consentUrl, { headers: buyer.headers })
    expect(current.status()).toBe(200)
    return current.json()
  }

  async function accept(version: string) {
    const current = await consent()
    expect(current.userAgreementVersion).toBe(version)
    const accepted = await request.put(consentUrl, { headers: buyer.headers, data: {
      userAgreementVersion: version, privacyPolicyVersion: current.privacyPolicyVersion,
    } })
    expect(accepted.status()).toBe(200)
    return (await accepted.json()).acceptedAt
  }

  try {
    const older = await publish('1.0', yesterday)
    const firstConsent = await accept(older.version)
    const privacy = (await consent()).privacyPolicyVersion
    const newer = await publish('1.1', today)
    await accept(newer.version)
    const scheduled = await publish('1.2', tomorrow)
    await page.goto(testAdmin + '/content/agreements')
    await page.locator('input[autocomplete=username]').fill('dev-operator')
    await page.locator('input[autocomplete=current-password]').fill(password!)
    await page.locator('form').getByRole('button', { name: '登录' }).click()
    const row = (title: string) => page.getByRole('row').filter({ hasText: title })
    const use = row(older.title).getByRole('button', { name: '使用此版本', exact: true })
    const remove = row(newer.title).getByRole('button', { name: '删除', exact: true })
    await expect(use).toBeVisible()
    await expect(remove).toHaveCount(0)
    await expect(row(scheduled.title).getByRole('button', { name: /使用此版本|删除/ })).toHaveCount(0)
    for (const width of [320, 375, 430]) {
      await page.setViewportSize({ width, height: 900 })
      await use.scrollIntoViewIfNeeded()
      await expect(use).toBeInViewport()
      await expect(async () => {
        await page.screenshot({ path: testInfo.outputPath('agreement-history-' + width + '.png'), animations: 'disabled' })
      }).toPass({ timeout: 5000 })
    }
    await page.setViewportSize({ width: 1280, height: 900 })
    await use.click()
    await page.getByRole('button', { name: '取消', exact: true }).click()
    expect((await (await request.get(publicUrl)).json()).version).toBe(newer.version)
    const restore = (id: string, revision: number) => request.post(base + '/' + id + '/reactivate', { headers, data: { revision } })
    const drop = (id: string, revision: number) => request.delete(base + '/' + id, { headers, params: { revision } })
    expect((await request.post(base + '/' + older.id + '/reactivate', { headers: buyer.headers, data: { revision: older.revision } })).status()).toBe(403)
    for (const item of [newer, scheduled]) {
      expect((await restore(item.id, item.revision)).status()).toBe(409)
      expect((await drop(item.id, item.revision)).status()).toBe(409)
    }
    await use.click()
    await page.getByRole('button', { name: '确认使用', exact: true }).click()
    await expect(row(older.title)).toContainText('已生效')
    await expect(row(newer.title)).toContainText('历史版本')
    expect(await (await request.get(publicUrl)).json()).toMatchObject({ version: older.version, publishedOn: today, sections: older.sections })
    expect(await consent()).toMatchObject({ userAgreementVersion: older.version, privacyPolicyVersion: privacy, acceptedAt: firstConsent })
    const mobile = await context.newPage()
    await mobile.goto('/#/pages/mine/agreement?doc=USER_AGREEMENT')
    await expect(mobile.getByText(older.sections[0].body, { exact: true })).toBeVisible()
    expect((await restore(older.id, older.revision)).status()).toBe(409)
    await remove.click()
    await page.getByRole('button', { name: '取消', exact: true }).click()
    await expect(remove).toBeVisible()
    await remove.click()
    await page.getByRole('dialog', { name: '确认删除' }).getByRole('button', { name: '删除', exact: true }).click()
    await expect(row(newer.title)).toHaveCount(0)
    expect((await request.get(base + '/' + newer.id, { headers })).status()).toBe(404)
    expect((await restore(newer.id, newer.revision)).status()).toBe(404)
    expect((await (await request.get(publicUrl)).json()).version).toBe(older.version)
    expect(psql(`SELECT count(*) FROM account_agreement_acceptance WHERE user_agreement_id='${newer.id}'`)).toBe('1')
    expect(psql(`SELECT body FROM platform_agreement_section WHERE agreement_id='${newer.id}'`)).toBe(newer.sections[0].body)
    expect(psql(`SELECT action FROM platform_agreement_change WHERE agreement_id='${older.id}' ORDER BY revision DESC LIMIT 1`)).toBe('REACTIVATE')
    expect(psql(`SELECT action FROM platform_agreement_change WHERE agreement_id='${newer.id}' ORDER BY revision DESC LIMIT 1`)).toBe('DELETE')
    const reused = await request.post(base, { headers, data: { doc: 'USER_AGREEMENT', version: newer.version, title: newer.title, effectiveOn: today, sections: newer.sections } })
    expect(reused.status()).toBe(409)
    // 只移动本用例三份材料的时间，以验证既有排期到日后会正常接替恢复的版本。
    psql(`UPDATE platform_agreement SET published_on=published_on-3, activated_at=activated_at-interval '3 days' WHERE id IN (${ids.map(id => `'${id}'`).join(',')})`)
    expect((await (await request.get(publicUrl)).json()).version).toBe(scheduled.version)
    expect(await consent()).toMatchObject({ userAgreementVersion: scheduled.version, acceptedAt: null })
    const revision = (await (await request.get(base + '/' + older.id, { headers })).json()).document.revision
    const [activation, deletion] = await Promise.all([restore(older.id, revision), drop(older.id, revision)])
    const restored = activation.status() === 200
    expect([activation.status(), deletion.status()]).toEqual(restored ? [200, 409] : [404, 204])
    expect((await (await request.get(publicUrl)).json()).version).toBe(restored ? older.version : scheduled.version)
  } finally {
    if (ids.length) {
      const owned = ids.map(id => `'${id}'`).join(',')
      psql(`BEGIN;
        DELETE FROM account_agreement_acceptance WHERE user_agreement_id IN (${owned});
        DELETE FROM platform_agreement_change WHERE agreement_id IN (${owned});
        DELETE FROM platform_agreement_section WHERE agreement_id IN (${owned});
        DELETE FROM platform_agreement WHERE id IN (${owned});
        COMMIT;`)
    }
  }
})
