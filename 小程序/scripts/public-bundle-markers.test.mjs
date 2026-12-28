import assert from 'node:assert/strict'
import test from 'node:test'
import { publicBundleMarkers } from './public-bundle-markers.mjs'

test('设备维护的业务说明和开发商城的卡片标题可以区分', () => {
  const description = 'description:"工业及服务机器人、智能装备的检修保养"'
  assert.deepEqual(publicBundleMarkers(description), [])
  for (const title of ['title:"智能装备"', "title:'智能装备'", '"title":"智能装备"']) {
    assert.deepEqual(publicBundleMarkers(description + ',' + title), ['智能装备'])
  }
})

test('开发素材路径和模拟支付仍会拦截公开构建', () => {
  assert.deepEqual(publicBundleMarkers('/static/images/home/a.png;演示环境：模拟微信支付'),
    ['/static/images/home/', '演示环境：模拟微信支付'])
})
