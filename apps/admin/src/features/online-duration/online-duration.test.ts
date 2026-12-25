import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { describe, expect, it } from 'vitest'

import { recordingClient } from '@/core/http/recording-client'

import {
  applyEndDateChange,
  applyStartDateChange,
  endReasonLabel,
  formatDateTimeSeconds,
  formatDurationSeconds,
  presetDateRange,
  terminalLabel,
} from './duration-format'
import {
  createOpsOnlineDurationApi,
  createProviderOnlineDurationApi,
  type OpsOnlineDurationApi,
  type ProviderOnlineDurationApi,
} from './online-duration-api'
import OpsOnlineDurationPage from './OpsOnlineDurationPage.vue'
import WorkbenchOnlineDurationPage from './WorkbenchOnlineDurationPage.vue'

describe('在线时长格式化与快捷日期计算', () => {
  it('按秒精度格式化时长', () => {
    expect(formatDurationSeconds(0)).toBe('0秒')
    expect(formatDurationSeconds(-5)).toBe('0秒')
    expect(formatDurationSeconds(null)).toBe('0秒')
    expect(formatDurationSeconds(45)).toBe('45秒')
    expect(formatDurationSeconds(725)).toBe('12分05秒')
    expect(formatDurationSeconds(11_295)).toBe('3小时08分15秒')
  })

  it('按北京时间格式化精确到秒的上下线时间', () => {
    expect(formatDateTimeSeconds('2026-12-25T03:05:09Z')).toBe('2026-12-25 11:05:09')
    expect(formatDateTimeSeconds(null)).toBe('—')
    expect(formatDateTimeSeconds('not-a-date')).toBe('—')
  })

  it('按北京时间生成今日、近 7 天、近 30 天区间，并保证拆分为双日历控件后的起止日期有序', () => {
    const ref = new Date('2026-12-25T04:00:00Z') // 北京时间 2026-12-25 12:00:00
    expect(presetDateRange('TODAY', ref)).toEqual(['2026-12-25', '2026-12-25'])
    expect(presetDateRange('DAYS_7', ref)).toEqual(['2026-12-19', '2026-12-25'])
    expect(presetDateRange('DAYS_30', ref)).toEqual(['2026-11-26', '2026-12-25'])

    expect(applyStartDateChange(['2026-12-01', '2026-12-05'], '2026-12-03')).toEqual(['2026-12-03', '2026-12-05'])
    expect(applyStartDateChange(['2026-12-01', '2026-12-05'], '2026-12-10')).toEqual(['2026-12-10', '2026-12-10'])
    expect(applyEndDateChange(['2026-12-10', '2026-12-15'], '2026-12-12')).toEqual(['2026-12-10', '2026-12-12'])
    expect(applyEndDateChange(['2026-12-10', '2026-12-15'], '2026-12-02')).toEqual(['2026-12-02', '2026-12-02'])
  })

  it('终端与离线原因标签映射完整，未知编码原样回退', () => {
    expect(terminalLabel('CUSTOMER_ANDROID')).toBe('客户 App (Android)')
    expect(terminalLabel('ADMIN_WEB')).toBe('Web 工作台')
    expect(terminalLabel('PILOT_ANDROID')).toBe('飞手 App (Android)')
    expect(terminalLabel('FUTURE_DEVICE')).toBe('FUTURE_DEVICE')

    expect(endReasonLabel('OPEN', null)).toBe('当前在线')
    expect(endReasonLabel('CLOSED', 'IDLE_TIMEOUT')).toBe('无操作满 5 分钟离线')
    expect(endReasonLabel('CLOSED', null)).toBe('已离线')
  })
})

describe('在线时长 API 客户端请求编码', () => {
  it('平台运营与机构工作台查询参数按契约发出，ALL 与空关键词不传', async () => {
    const { http, requests } = recordingClient({ page: 1, size: 20, total: 0, hasMore: false, items: [] })
    const opsApi = createOpsOnlineDurationApi(http)
    const providerApi = createProviderOnlineDurationApi(http)

    await opsApi.personalCustomers({
      from: '2026-12-19',
      to: '2026-12-25',
      q: '  1380000 ',
      status: 'ALL',
      sort: 'TOTAL_DESC',
      page: 2,
      size: 10,
    })
    await opsApi.personalCustomers({
      from: '2026-12-25',
      to: '2026-12-25',
      q: '',
      status: 'CLOSED',
    })
    await opsApi.enterpriseMembers('ent-1', {
      from: '2026-12-19',
      to: '2026-12-25',
      memberStatus: 'ENDED',
    })
    await opsApi.organizationMembers('org-1', {
      from: '2026-12-19',
      to: '2026-12-25',
      memberKind: 'PILOT',
      memberStatus: 'ALL',
    })
    await opsApi.platformStaff({
      from: '2026-12-19',
      to: '2026-12-25',
      q: ' support ',
      role: 'PLATFORM_SUPPORT',
      status: 'ALL',
    })
    await opsApi.subjectDaily('u-1', {
      identityKind: 'CUSTOMER_ENTERPRISE',
      scopeOrganizationId: 'ent-1',
      from: '2026-12-19',
      to: '2026-12-25',
    })
    await opsApi.subjectSessions('u-1', {
      identityKind: 'CUSTOMER_PERSONAL',
      scopeOrganizationId: null,
      from: '2026-12-19',
      to: '2026-12-25',
    })

    await providerApi.members({
      from: '2026-12-19',
      to: '2026-12-25',
      memberKind: 'STAFF',
      memberStatus: 'REMOVED',
      sort: 'LAST_ACTIVE_DESC',
    })
    await providerApi.memberDaily('u-2', {
      identityKind: 'ORG_STAFF',
      from: '2026-12-19',
      to: '2026-12-25',
    })
    await providerApi.memberSessions('u-2', {
      identityKind: 'ORG_PILOT',
      from: '2026-12-19',
      to: '2026-12-25',
    })

    expect(requests.map((r) => r.url)).toEqual([
      '/api/v1/ops/online-duration/personal-customers?from=2026-12-19&to=2026-12-25&q=1380000&sort=TOTAL_DESC&page=2&size=10',
      '/api/v1/ops/online-duration/personal-customers?from=2026-12-25&to=2026-12-25&status=CLOSED&sort=PERIOD_DESC&page=1&size=20',
      '/api/v1/ops/online-duration/enterprises/ent-1/members?from=2026-12-19&to=2026-12-25&memberStatus=ENDED&sort=PERIOD_DESC&page=1&size=20',
      '/api/v1/ops/online-duration/organizations/org-1/members?from=2026-12-19&to=2026-12-25&memberKind=PILOT&sort=PERIOD_DESC&page=1&size=20',
      '/api/v1/ops/online-duration/platform-staff?from=2026-12-19&to=2026-12-25&q=support&role=PLATFORM_SUPPORT&sort=PERIOD_DESC&page=1&size=20',
      '/api/v1/ops/online-duration/subjects/u-1/daily?identityKind=CUSTOMER_ENTERPRISE&scopeOrganizationId=ent-1&from=2026-12-19&to=2026-12-25&page=1&size=20',
      '/api/v1/ops/online-duration/subjects/u-1/sessions?identityKind=CUSTOMER_PERSONAL&from=2026-12-19&to=2026-12-25&page=1&size=20',
      '/api/v1/provider/online-duration/members?from=2026-12-19&to=2026-12-25&memberKind=STAFF&memberStatus=REMOVED&sort=LAST_ACTIVE_DESC&page=1&size=20',
      '/api/v1/provider/online-duration/members/u-2/daily?identityKind=ORG_STAFF&from=2026-12-19&to=2026-12-25&page=1&size=20',
      '/api/v1/provider/online-duration/members/u-2/sessions?identityKind=ORG_PILOT&from=2026-12-19&to=2026-12-25&page=1&size=20',
    ])
  })
})

describe('在线时长看板页面交互', () => {
  it('运营端看板默认展示已注销客户匿名短尾号与标签，支持打开单人按日汇总抽屉', async () => {
    const fakeOpsApi: OpsOnlineDurationApi = {
      personalCustomers: async () => ({
        page: 1,
        size: 20,
        total: 2,
        hasMore: false,
        items: [
          {
            userId: '11111111-0000-4000-8000-a1b2c3d4e5f6',
            shortId: 'd4e5f6',
            displayName: '已注销用户',
            loginName: 'closed:11111111',
            maskedPhone: null,
            status: 'CLOSED',
            online: false,
            periodSeconds: 3665,
            totalSeconds: 7330,
            lastActiveAt: '2026-12-24T08:00:00Z',
          },
          {
            userId: '22222222-0000-4000-8000-000000000002',
            shortId: '000002',
            displayName: '王女士',
            loginName: 'dev-customer',
            maskedPhone: '138****2026',
            status: 'ACTIVE',
            online: true,
            periodSeconds: 125,
            totalSeconds: 900,
            lastActiveAt: '2026-12-25T03:00:00Z',
          },
        ],
      }),
      enterprises: async () => ({ page: 1, size: 20, total: 0, hasMore: false, items: [] }),
      enterpriseMembers: async (enterpriseId) => ({
        enterpriseId,
        enterpriseName: '东营示例企业',
        page: 1,
        size: 20,
        total: 0,
        hasMore: false,
        items: [],
      }),
      organizations: async () => ({ page: 1, size: 20, total: 0, hasMore: false, items: [] }),
      organizationMembers: async (organizationId) => ({
        organizationId,
        organizationName: '示例机器人商家',
        hasPilotCapability: false,
        page: 1,
        size: 20,
        total: 0,
        hasMore: false,
        items: [],
      }),
      platformStaff: async () => ({
        page: 1,
        size: 20,
        total: 2,
        hasMore: false,
        items: [
          {
            userId: 'op-1',
            shortId: '0001',
            displayName: '平台运营（示例）',
            loginName: 'dev-operator',
            maskedPhone: null,
            platformRoles: ['PLATFORM_OPERATOR'],
            status: 'ACTIVE',
            online: true,
            periodSeconds: 1850,
            totalSeconds: 9200,
            lastActiveAt: '2026-12-25T08:00:00Z',
          },
          {
            userId: 'sup-1',
            shortId: '0002',
            displayName: '平台客服小王',
            loginName: 'dev-support',
            maskedPhone: null,
            platformRoles: ['PLATFORM_SUPPORT'],
            status: 'ACTIVE',
            online: false,
            periodSeconds: 420,
            totalSeconds: 3600,
            lastActiveAt: '2026-12-25T07:00:00Z',
          },
        ],
      }),
      subjectDaily: async (userId, params) => ({
        userId,
        displayName: '已注销用户',
        identityKind: params.identityKind,
        scopeOrganizationId: params.scopeOrganizationId ?? null,
        page: 1,
        size: 20,
        total: 1,
        hasMore: false,
        items: [
          {
            date: '2026-12-24',
            activeSeconds: 3665,
            sessionCount: 2,
            lastActiveAt: '2026-12-24T08:00:00Z',
          },
        ],
      }),
      subjectSessions: async (userId, params) => ({
        userId,
        displayName: '已注销用户',
        identityKind: params.identityKind,
        scopeOrganizationId: params.scopeOrganizationId ?? null,
        page: 1,
        size: 20,
        total: 0,
        hasMore: false,
        items: [],
      }),
    }

    const wrapper = mount(OpsOnlineDurationPage, {
      props: { api: fakeOpsApi },
      global: { plugins: [ElementPlus] },
      attachTo: document.body,
    })
    await flushPromises()

    expect(wrapper.findAll('.date-picker-single')).toHaveLength(2)
    expect(wrapper.find('.date-range-sep').text()).toBe('至')
    expect(wrapper.text()).toContain('已注销用户 (#d4e5f6)')
    expect(wrapper.text()).toContain('已注销')
    expect(wrapper.text()).toContain('1小时01分05秒')
    expect(wrapper.text()).toContain('王女士')
    expect(wrapper.text()).toContain('在线中')

    await wrapper.findAll('[data-testid="ops-personal-drill"]')[0]!.trigger('click')
    await flushPromises()

    expect(document.body.textContent).toContain('单人按日汇总')
    expect(document.body.textContent).toContain('2026-12-24')
    expect(document.body.textContent).toContain('2 次')

    // 切换到第 4 个页签「平台内部人员」
    const platformTab = wrapper.findAll('.el-tabs__item').find((item) => item.text().includes('平台内部人员'))
    expect(platformTab).toBeDefined()
    await platformTab!.trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('平台运营（示例）')
    expect(wrapper.text()).toContain('平台客服小王')
    expect(wrapper.text()).toContain('30分50秒')

    wrapper.unmount()
    document.body.innerHTML = ''
  })

  it('机构工作台团队在线时长根据 hasPilotCapability 控制员工/飞手筛选并展示已移除成员记录', async () => {
    const fakeProviderApi: ProviderOnlineDurationApi = {
      members: async () => ({
        organizationId: 'org-1',
        organizationName: '示例巡检服务商',
        hasPilotCapability: true,
        page: 1,
        size: 20,
        total: 2,
        hasMore: false,
        items: [
          {
            userId: 's-1',
            shortId: '000001',
            displayName: '客服小张',
            loginLabel: 'staff_zhang',
            maskedPhone: null,
            memberKind: 'STAFF_NORMAL',
            identityKind: 'ORG_STAFF',
            memberStatus: 'REMOVED',
            online: false,
            periodSeconds: 610,
            totalSeconds: 1800,
            lastActiveAt: '2026-12-23T06:00:00Z',
          },
          {
            userId: 'p-1',
            shortId: '000002',
            displayName: '飞手老李',
            loginLabel: '139****8899',
            maskedPhone: '139****8899',
            memberKind: 'PILOT',
            identityKind: 'ORG_PILOT',
            memberStatus: 'ACTIVE',
            online: true,
            periodSeconds: 2400,
            totalSeconds: 7200,
            lastActiveAt: '2026-12-25T02:30:00Z',
          },
        ],
      }),
      memberDaily: async (userId, params) => ({
        userId,
        displayName: '客服小张',
        identityKind: params.identityKind,
        scopeOrganizationId: 'org-1',
        page: 1,
        size: 20,
        total: 0,
        hasMore: false,
        items: [],
      }),
      memberSessions: async (userId, params) => ({
        userId,
        displayName: '客服小张',
        identityKind: params.identityKind,
        scopeOrganizationId: 'org-1',
        page: 1,
        size: 20,
        total: 0,
        hasMore: false,
        items: [],
      }),
    }

    const wrapper = mount(WorkbenchOnlineDurationPage, {
      props: { api: fakeProviderApi },
      global: { plugins: [ElementPlus] },
    })
    await flushPromises()

    expect(wrapper.findAll('.date-picker-single')).toHaveLength(2)
    expect(wrapper.find('.date-range-sep').text()).toBe('至')
    expect(wrapper.find('[data-testid="wb-duration-kind"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('客服小张')
    expect(wrapper.text()).toContain('已移除')
    expect(wrapper.text()).toContain('飞手老李')
    expect(wrapper.text()).toContain('40分00秒')

    wrapper.unmount()
  })
})
