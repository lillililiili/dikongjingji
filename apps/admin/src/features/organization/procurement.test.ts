import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus, { ElForm } from 'element-plus'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiRequestError } from '@/core/http/api-error'
import { confirmAction } from '@/core/ui/feedback'
import type { OpsOrganizationDetail, OrganizationApi } from './organization-api'
import type { Procurement, ProcurementApi } from './procurement-api'
import ProcurementGrantDialog from './ProcurementGrantDialog.vue'
import ProcurementMembersPanel from './ProcurementMembersPanel.vue'
import OrganizationCreateDialog from './OrganizationCreateDialog.vue'

vi.mock('@/core/ui/feedback', () => ({
  confirmAction: vi.fn().mockResolvedValue(true), notifyRecorded: vi.fn(), showError: vi.fn(),
}))
vi.mock('@/core/ui/use-city-names', () => ({ useCityNames: () => ({ cityName: () => '济南市' }) }))

const org = {
  organizationId: 'subject', organizationCode: 'ORG-123', name: '采购业务验收企业', type: 'CUSTOMER',
  creditCode: '91370100MA00000001', cityCode: '370100', cityName: '济南市', status: 'ACTIVE',
  qualificationStatus: 'NOT_SUBMITTED', qualificationReviewedAt: null, createdAt: '2026-12-09T01:00:00Z',
} as const
const customer = { accountId: 'legacy', loginName: 'old-user', displayName: '原客户', status: 'ACTIVE',
  roles: ['CUSTOMER'], createdAt: org.createdAt }
const detail: OpsOrganizationDetail = {
  organization: org, qualification: null, attachments: [], accounts: [customer], grantableRoles: ['CUSTOMER'],
  providerProfileStatus: null,
}
const unopened: Procurement = { operating: false, procurementEnabled: false, creditCode: org.creditCode, members: [] }
const opened: Procurement = { ...unopened, procurementEnabled: true, members: [{ ...customer, role: 'ADMIN' }] }
const global = { plugins: [ElementPlus], stubs: { CityPicker: true } }
const attachTo = document.body
const button = (name: string) => [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === name)!
beforeEach(() => { vi.mocked(confirmAction).mockResolvedValue(true) })
afterEach(() => { document.body.innerHTML = '' })

describe('同一主体开通企业采购', () => {
  it('以明确选定的旧客户账号开通采购，不创建账号或修改密码', async () => {
    const enable = vi.fn().mockResolvedValue({ procurement: opened, initialPassword: null })
    const wrapper = mount(ProcurementGrantDialog, { global, attachTo,
      props: { api: { enable } as unknown as ProcurementApi, detail, procurement: unopened } })
    await flushPromises()
    expect(document.body.textContent).toContain('首位采购管理员')
    button('开通企业采购').click()
    await flushPromises()
    expect(enable).not.toHaveBeenCalled()
    Object.assign(wrapper.getComponent(ElForm).props('model')!, { loginName: customer.loginName })
    button('开通企业采购').click()
    await flushPromises()
    await vi.waitFor(() => expect(enable).toHaveBeenCalledWith(org.creditCode, { loginName: customer.loginName, createAccount: false }))
    expect(wrapper.emitted('granted')).toEqual([[opened, null]])
    wrapper.unmount()
  })

  it('后续新建账号默认普通成员，单独交接新账号的初始密码', async () => {
    const add = vi.fn().mockResolvedValue({ procurement: opened, initialPassword: 'test-only' })
    const wrapper = mount(ProcurementGrantDialog, { global, attachTo,
      props: { api: { add } as unknown as ProcurementApi, detail, procurement: opened } })
    await flushPromises()
    Object.assign(wrapper.getComponent(ElForm).props('model')!, {
      createAccount: true, loginName: 'second-user', displayName: '普通采购员',
    })
    await nextTick()
    button('添加采购成员').click()
    await flushPromises()
    await vi.waitFor(() => expect(add).toHaveBeenCalledWith({ loginName: 'second-user', createAccount: true, displayName: '普通采购员' }, 'MEMBER'))
    expect(wrapper.emitted('granted')).toEqual([[opened, { loginName: 'second-user', password: 'test-only' }]])
    wrapper.unmount()
  })

  it('最后一位采购管理员不能移除或降级', async () => {
    const wrapper = mount(ProcurementMembersPanel, { global, attachTo,
      props: { api: { read: vi.fn().mockResolvedValue(opened) } as unknown as ProcurementApi, detail } })
    await flushPromises()
    expect(wrapper.text()).toContain('需保留一位采购管理员')
    expect(wrapper.get('.el-table__row').text()).not.toMatch(/移除|设为普通成员/)
    wrapper.unmount()
  })

  it.each([
    ['OPS_SUBJECT_EXISTS', org.creditCode, org],
    ['OPS_SUBJECT_UNVERIFIED', org.name, { ...org, creditCode: null }],
  ] as const)('遇到 %s 冲突后从原机构档案继续办理', async (code, keyword, match) => {
    const create = vi.fn().mockRejectedValue(new ApiRequestError(409, code, '', null))
    const list = vi.fn().mockResolvedValue({ items: [match] })
    const wrapper = mount(OrganizationCreateDialog, { global, attachTo,
      props: { api: { create, list } as unknown as OrganizationApi, open: false } })
    await wrapper.setProps({ open: true })
    await flushPromises()
    Object.assign(wrapper.getComponent(ElForm).props('model')!, {
      businessIdentities: ['MERCHANT'], name: org.name, cityCode: org.cityCode, creditCode: org.creditCode,
    })
    button('新建').click()
    await flushPromises()
    await vi.waitFor(() => expect(list).toHaveBeenCalledWith({ keyword, type: '', qualificationStatus: '' }, 1, 20))
    button(`查看 ${org.name}（${org.organizationCode}）`).click()
    expect(wrapper.emitted('existing')).toEqual([[org.organizationId]])
    wrapper.unmount()
  })
})
