import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { describe, expect, it } from 'vitest'

import { jsonBody, recordingClient } from '@/core/http/recording-client'

import { createProviderStaffApi, type ProviderStaff, type ProviderStaffApi } from './workbench-staff-api'
import WorkbenchStaffPage from './WorkbenchStaffPage.vue'

describe('机构工作台员工账号管理 API 客户端', () => {
  it('写操作按契约携带 Idempotency-Key 与强 ETag If-Match', async () => {
    const { http, requests } = recordingClient({})
    const api = createProviderStaffApi(http)
    const target = { userId: 'u-staff-1', version: 4 }

    await api.list()
    await api.create({ loginName: 'shop_clerk01', displayName: '店员小王', role: 'STAFF' }, 'idem-create')
    await api.update(target, { displayName: '店长小王', role: 'ADMIN' }, 'idem-update')
    await api.changeStatus(target, 'DISABLED', 'idem-status')
    await api.resetPassword(target, 'idem-reset')
    await api.remove(target, 'idem-remove')

    expect(requests.map((r) => `${r.method} ${r.url}`)).toEqual([
      'GET /api/v1/provider/staff',
      'POST /api/v1/provider/staff',
      'PUT /api/v1/provider/staff/u-staff-1',
      'PUT /api/v1/provider/staff/u-staff-1/status',
      'POST /api/v1/provider/staff/u-staff-1/reset-password',
      'DELETE /api/v1/provider/staff/u-staff-1',
    ])
    expect(requests[1]?.headers['Idempotency-Key']).toBe('idem-create')
    expect(jsonBody(requests[1])).toEqual({ loginName: 'shop_clerk01', displayName: '店员小王', role: 'STAFF' })

    for (const idx of [2, 3, 4, 5]) {
      expect(requests[idx]?.headers['If-Match']).toBe('"4"')
      expect(requests[idx]?.headers['Idempotency-Key']).toBeTruthy()
    }
    expect(jsonBody(requests[3])).toEqual({ status: 'DISABLED' })
  })
})

describe('WorkbenchStaffPage 页面与管理员安全边界', () => {
  it('新增员工成功后展示一次性初始密码，已停用非本人账号才显示删除按钮', async () => {
    const listData: ProviderStaff[] = [
      {
        userId: 'u-admin-self',
        loginName: 'dev-merchant',
        displayName: '主管理员',
        role: 'ADMIN',
        status: 'ACTIVE',
        self: true,
        version: 1,
        createdAt: '2026-12-01T00:00:00Z',
      },
      {
        userId: 'u-disabled-1',
        loginName: 'old_clerk',
        displayName: '离职店员',
        role: 'STAFF',
        status: 'DISABLED',
        self: false,
        version: 2,
        createdAt: '2026-12-10T00:00:00Z',
      },
    ]

    const fakeApi: ProviderStaffApi = {
      list: async () => ({ maxStaff: 50, items: [...listData] }),
      create: async (input) => {
        const created: ProviderStaff = {
          userId: 'u-new-1',
          loginName: input.loginName,
          displayName: input.displayName,
          role: input.role,
          status: 'ACTIVE',
          self: false,
          version: 0,
          createdAt: '2026-12-25T03:00:00Z',
        }
        listData.push(created)
        return { staff: created, initialPassword: 'InitPwd2026Ab' }
      },
      update: async () => listData[0]!,
      changeStatus: async () => listData[1]!,
      resetPassword: async () => ({ staff: listData[0]!, initialPassword: 'ResetPwd2026Xy' }),
      remove: async () => undefined,
    }

    const wrapper = mount(WorkbenchStaffPage, {
      props: { api: fakeApi },
      global: { plugins: [ElementPlus] },
      attachTo: document.body,
    })
    await flushPromises()

    expect(wrapper.text()).toContain('主管理员')
    expect(wrapper.text()).toContain('本人')
    expect(wrapper.text()).toContain('离职店员')
    // 只有已停用且非本人的账号显示“删除”按钮
    expect(wrapper.findAll('[data-testid="wb-staff-delete"]')).toHaveLength(1)

    await wrapper.get('[data-testid="wb-staff-create"]').trigger('click')
    await flushPromises()

    const loginInput = document.querySelector<HTMLInputElement>('[data-testid="wb-staff-login-input"] input')
      ?? document.querySelector<HTMLInputElement>('input[data-testid="wb-staff-login-input"]')
    const nameInput = document.querySelector<HTMLInputElement>('[data-testid="wb-staff-name-input"] input')
      ?? document.querySelector<HTMLInputElement>('input[data-testid="wb-staff-name-input"]')
    loginInput!.value = 'staff_new01'
    loginInput!.dispatchEvent(new Event('input'))
    nameInput!.value = '新员工小赵'
    nameInput!.dispatchEvent(new Event('input'))
    await flushPromises()

    const saveBtn = document.querySelector<HTMLButtonElement>('[data-testid="wb-staff-save"]')!
    saveBtn.click()
    await flushPromises()

    expect(document.querySelector('[data-testid="wb-staff-issued-password"]')?.textContent).toBe('InitPwd2026Ab')
    expect(wrapper.text()).toContain('新员工小赵')

    wrapper.unmount()
    document.body.innerHTML = ''
  })
})
