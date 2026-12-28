import { compileScript, parse } from '@vue/compiler-sfc'
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript'
import { describe, expect, it } from 'vitest'
import * as Vue from 'vue'

import * as compareSelection from '../application/compare-selection'
import * as favoriteTargets from '../application/favorite-targets'
import * as favoriteDomain from '../domain/favorite'
import type { FavoriteItem } from '../domain/favorite'
import favoritesPageSource from '../presentation/FavoritesPage.vue?raw'

function unavailableItem(targetType: FavoriteItem['targetType'], title: string): FavoriteItem {
  return {
    targetType,
    targetId: `00000000-0000-4000-8000-00000000000${title.length}`,
    favoritedAt: '2026-12-15T02:00:00Z',
    available: false,
    title,
    meta: null,
    tag: null,
    price: null,
    coverUrl: null,
    productCategory: null,
  }
}

describe('FavoritesPage 按收藏类型区分无图占位与不可用文案', () => {
  it('keeps product copy for PRODUCT while avoiding 商品图 / 不能购买 on CONTENT and other non-product types', () => {
    const compiled = compileScript(parse(favoritesPageSource, { filename: 'FavoritesPage.vue' }).descriptor, {
      id: 'favorites-fallback-test',
    })
    const js = transpileModule(compiled.content, {
      compilerOptions: { esModuleInterop: true, module: ModuleKind.CommonJS, target: ScriptTarget.ES2020 },
    }).outputText

    const deps: Record<string, unknown> = {
      vue: Vue,
      '@/shared/ui/AppPageHeader.vue': {},
      '@/shared/ui/LineIcon.vue': {},
      '../application/compare-selection': compareSelection,
      '../application/favorite-targets': favoriteTargets,
      '../domain/favorite': favoriteDomain,
      './CompareBar.vue': {},
      './CompareCheck.vue': {},
    }
    const mod = { exports: {} as { default?: { setup?: (props: unknown, ctx: unknown) => Record<string, unknown> } } }
    new Function('module', 'exports', 'require', js)(mod, mod.exports, (id: string) => deps[id])

    const bindings = mod.exports.default?.setup?.(
      {
        cityCode: '370100',
        compare: compareSelection.createCompareSelection({ read: () => [], write: () => undefined }),
        state: {
          group: 'CONTENT',
          counts: { GOODS: 1, SERVICE: 1, EVENT: 1, CONTENT: 1 },
          undo: null,
          list: {
            status: 'ready',
            items: [
              unavailableItem('PRODUCT', '入门教学无人机'),
              unavailableItem('CONTENT', '一台机器狗如何完成园区夜间巡逻'),
              unavailableItem('ACTIVITY', '机器人研学体验'),
              unavailableItem('VENUE', '东营智享智能机器人体验馆'),
              unavailableItem('INSPECTION_SERVICE', '园区综合巡检服务'),
            ],
            page: 1,
            hasMore: false,
            loadingMore: false,
            loadMoreFailed: false,
          },
        },
      },
      { emit: () => undefined, expose: () => undefined },
    ) as {
      rows: Vue.ComputedRef<Array<{
        item: FavoriteItem
        fallback: { icon?: string; lines: readonly string[]; goneTag: string; goneNote: string }
      }>>
    }

    const byType = Object.fromEntries(bindings.rows.value.map((row) => [row.item.targetType, row.fallback]))
    expect(byType.PRODUCT).toEqual({
      lines: ['商品图', '待授权素材'],
      goneTag: '已下架',
      goneNote: '不能查看详情或购买',
    })
    expect(byType.CONTENT).toEqual({
      icon: 'doc',
      lines: ['内容'],
      goneTag: '暂不可看',
      goneNote: '已下线，或不在当前城市展示',
    })
    for (const type of ['CONTENT', 'ACTIVITY', 'VENUE', 'INSPECTION_SERVICE'] as const) {
      expect(byType[type].lines.join('')).not.toContain('商品图')
      expect(byType[type].goneNote).not.toContain('购买')
    }
  })
})
