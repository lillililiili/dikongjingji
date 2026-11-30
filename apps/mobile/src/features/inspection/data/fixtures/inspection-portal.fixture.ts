import type { InspectionPortalContent } from '../../domain/inspection-portal-content'

export const DEVELOPMENT_PORTAL_CONTENT: InspectionPortalContent = {
  hero: {
    title: '专业巡检',
    accent: '隐患早发现',
    description: '无人机与智能设备，为您提供安全高效的巡检服务',
    highlights: ['专业团队', '安全合规', '报告清晰'],
    imageUrl: '/static/images/inspection/inspection-hero-v1.png',
  },
  categories: [
    {
      code: 'POWER',
      name: '电力巡检',
      subtitle: '线路·杆塔·变电站',
      imageUrl: '/static/images/inspection/category-power.webp',
    },
    {
      code: 'PHOTOVOLTAIC',
      name: '光伏巡检',
      subtitle: '热斑·组件·效率',
      imageUrl: '/static/images/inspection/category-photovoltaic.webp',
    },
    {
      code: 'OIL_GAS',
      name: '油气巡检',
      subtitle: '管线·泄漏·安全',
      imageUrl: '/static/images/inspection/category-oil-gas.webp',
    },
    {
      code: 'THERMAL',
      name: '热力巡检',
      subtitle: '热成像·管网评估',
      imageUrl: '/static/images/inspection/category-thermal.webp',
    },
    {
      code: 'PARK',
      name: '园区巡检',
      subtitle: '安防·设备·环境',
      imageUrl: '/static/images/inspection/category-park.webp',
    },
    {
      code: 'EQUIPMENT',
      name: '设备巡检',
      subtitle: '状态·故障·记录',
      imageUrl: '/static/images/inspection/category-equipment.webp',
    },
    {
      code: 'PERIODIC',
      name: '定期巡检',
      subtitle: '周期计划·持续跟踪',
      imageUrl: '/static/images/inspection/category-periodic.webp',
    },
    {
      code: 'MORE',
      name: '更多场景',
      subtitle: '按需求定制方案',
      imageUrl: '/static/images/inspection/category-more.webp',
    },
  ],
  guarantees: [
    {
      code: 'QUALIFICATION',
      title: '资质审核',
      description: '严格把关',
      icon: '盾',
      tone: 'blue',
    },
    {
      code: 'EQUIPMENT',
      title: '专业设备',
      description: '精准采集',
      icon: '机',
      tone: 'cyan',
    },
    {
      code: 'REPORT',
      title: '数据报告',
      description: '结果清晰',
      icon: '报',
      tone: 'green',
    },
    {
      code: 'AFTER_SALES',
      title: '售后保障',
      description: '全程跟进',
      icon: '服',
      tone: 'orange',
    },
  ],
  hotServices: [
    {
      id: 'dev-power-line',
      categoryCode: 'POWER',
      title: '电力线路巡检',
      tag: 'AI缺陷识别',
      imageUrl: '/static/images/inspection/service-power-line.webp',
      price: {
        mode: 'PER_DISTANCE',
        startingAmountMinor: 69900,
        currency: 'CNY',
        unitLabel: '公里',
      },
    },
    {
      id: 'dev-photovoltaic',
      categoryCode: 'PHOTOVOLTAIC',
      title: '光伏电站巡检',
      tag: '热斑检测',
      imageUrl: '/static/images/inspection/service-photovoltaic.webp',
      price: {
        mode: 'PER_VISIT',
        startingAmountMinor: 69900,
        currency: 'CNY',
        unitLabel: '次',
      },
    },
    {
      id: 'dev-oil-gas',
      categoryCode: 'OIL_GAS',
      title: '油气管线巡检',
      tag: '泄漏排查',
      imageUrl: '/static/images/inspection/service-oil-gas.webp',
      price: {
        mode: 'PER_VISIT',
        startingAmountMinor: 89900,
        currency: 'CNY',
        unitLabel: '次',
      },
    },
    {
      id: 'dev-park',
      categoryCode: 'PARK',
      title: '园区综合巡检',
      tag: '项目报价',
      imageUrl: '/static/images/inspection/service-park.webp',
      price: {
        mode: 'PROJECT_QUOTE',
        currency: 'CNY',
      },
    },
  ],
  processSteps: [
    { code: 'REQUEST', title: '提交需求', icon: '需' },
    { code: 'QUOTE', title: '方案报价', icon: '价' },
    { code: 'EXECUTE', title: '现场执行', icon: '巡' },
    { code: 'REPORT', title: '报告验收', icon: '验' },
  ],
}
