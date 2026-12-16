import { test, expect } from '@playwright/test'

import { openSignedIn } from './support/account-fixtures'
import { apiLogin, BUYER } from './support/trade-fixtures'

test('我的发布按当前分类打开编辑页，缺少必填项时在原页提示，返回后保留输入', async ({ page, request }) => {
  const user = await apiLogin(request, BUYER)
  if (!user) throw new Error('请先启动独立验收环境')
  const id = (key: string) => page.getByTestId(key)
  await openSignedIn(page, user.token, '/pages/content/my-videos')
  await id('mine-create').click()
  await id('video-publish-submit').click()
  await expect(id('video-publish-error')).toHaveText('先选一个视频')
  const title = id('video-publish-title').locator('input')
  await title.fill('园区机器人巡检实拍')
  await id('video-publish-mine').click()
  await id('my-videos-back').last().click()
  await expect(title).toHaveValue('园区机器人巡检实拍')
  await id('video-publish-back').click()
  await id('mine-knowledge').click()
  await id('mine-create').click()
  await id('knowledge-submit').click()
  await expect(id('knowledge-error')).toContainText('标题')
  await id('knowledge-title').locator('input').fill('机器人选购经验')
  await expect(id('knowledge-error')).toContainText('封面')
  await id('knowledge-mine').click()
  await expect(id('mine-knowledge').last()).toHaveAttribute('aria-pressed', 'true')
})
