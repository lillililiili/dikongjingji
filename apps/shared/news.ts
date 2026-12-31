// 与 Content API 的 newsCategory 对应。无分类的历史稿件仍可从“全部”打开。
export const NEWS_CATEGORIES = [
  { code: 'INDUSTRY', label: '行业' },
  { code: 'NEW_PRODUCT', label: '新品' },
  { code: 'POLICY', label: '政策' },
  { code: 'REVIEW', label: '测评' },
  { code: 'TECHNOLOGY', label: '技术' },
] as const

export type NewsCategory = typeof NEWS_CATEGORIES[number]['code']

export function newsLabel(category?: string | null): string {
  return NEWS_CATEGORIES.find(item => item.code === category)?.label ?? '资讯'
}
