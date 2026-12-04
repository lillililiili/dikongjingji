const developmentMarkers = [
  '专业航拍',
  '无人机足球赛',
  '小小飞行家',
  'development-platform-content-repository',
  'platform-discover.fixture',
  'platform-mall.fixture',
  'platform-service.fixture',
  '/static/images/home/',
  '/api/v1/dev/trade/orders/',
  '演示环境：模拟微信支付',
]

export function publicBundleMarkers(output) {
  const matches = developmentMarkers.filter(marker => output.includes(marker))
  // 旧商城示例的完整标题。设备维护的正式业务说明也包含这四个字。
  if (/(["'`])智能装备\1/.test(output)) matches.push('智能装备')
  return matches
}
