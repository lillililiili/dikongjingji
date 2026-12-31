import type { MallProductCard, MallSpec } from '../domain/mall'

export const SCENE_ORDER = ['旅行航拍', '工业巡检', '教育实训', '地理测绘', '农业植保', '科研开发', '商业服务', '家庭陪伴']

export function specText(spec?: MallSpec): string {
  if (!spec) return ''
  const value = spec.value.trim()
  const unit = spec.unit?.trim()
  if (!value || !unit || value.endsWith(unit)) return value
  return value + unit
}

export function selectionBrief(item: MallProductCard): string {
  const identity = [item.brand, item.model].filter(Boolean).join(' ')
  const facts = item.specs?.filter(s => s.comparable !== false && specText(s))
    .slice(0, 2).map(s => s.label + ' ' + specText(s)) ?? []
  return [identity, ...facts].filter(Boolean).join(' · ')
}
