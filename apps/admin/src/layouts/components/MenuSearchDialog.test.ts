import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { describe, expect, it } from 'vitest'
import { markRaw } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

import { createAuthGuard } from '@/core/navigation/guard'
import { buildMenu } from '@/core/navigation/module'
import { adminRoutes } from '@/core/navigation/router'
import { ADMIN_MODULES } from '@/modules'
import MenuSearchDialog from './MenuSearchDialog.vue'

const names = [
  ['帖子审核', '/content/circle'],
  ['合作中心', '/partners/requests', '/partners/resources'],
  ['主飞手', '/workbench/demands'],
] as const

describe('圈内治理、合作申请与作业邀请的功能搜索', () => {
  it.each([
    ['平台运营', ['PLATFORM_OPERATOR'], true, false],
    ['专职客服', ['PLATFORM_SUPPORT'], false, false],
    ['仅商城业务', ['PROVIDER_OPERATOR', 'MERCHANT'], false, false],
    ['服务商', ['PROVIDER_OPERATOR', 'SERVICE_PROVIDER'], false, true],
    ['多业务管理员', ['PROVIDER_OPERATOR', 'PROVIDER_ADMIN', 'MERCHANT', 'SERVICE_PROVIDER'], false, true],
  ] as const)('%s 只能搜到并打开本角色的菜单', async (_label, roles, operator, provider) => {
    const router = createRouter({ history: createMemoryHistory(), routes: adminRoutes(ADMIN_MODULES) })
    const guard = createAuthGuard({ hasToken: () => true, ensureAccount: async () => true, roles })
    const wrapper = mount(MenuSearchDialog, {
      props: { open: true, groups: markRaw(buildMenu(ADMIN_MODULES, roles)) },
      global: {
        plugins: [router, ElementPlus],
        stubs: { ElDialog: { template: '<div><slot /></div>' } },
      },
    })
    try {
      for (const [term, ...paths] of names) {
        await wrapper.get('input').setValue(term)
        await flushPromises()
        const visible = term === '主飞手' ? provider : operator
        const results = wrapper.findAll('.menu-search__item')
        expect(results.length).toBe(visible ? paths.length : 0)
        for (const path of paths) {
          expect(results.some(link => link.text().includes(path))).toBe(visible)
          const resolved = router.resolve(path)
          const allowed = await guard({ ...resolved, name: resolved.name ?? undefined })
          if (visible) expect(allowed).toBe(true)
          else expect(allowed).toMatchObject({ name: 'forbidden' })
        }
      }
    } finally {
      wrapper.unmount()
    }
  })
})
