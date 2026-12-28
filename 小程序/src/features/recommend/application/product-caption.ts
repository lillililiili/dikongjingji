import type { MallProductDetail } from '@/features/mall/domain/mall'

export function productCaption(detail: Pick<MallProductDetail, 'specs' | 'summary' | 'sellingPoints'>) {
  const specs = detail.specs.filter(item => item.value.trim())
  const model = specs.find(item => /型号|^model$/i.test(item.label.trim()))
  const parameters = specs.filter(item => item !== model).slice(0, 2)
    .map(item => item.label.trim() + ' ' + item.value.trim()).join(' · ')
  return {
    model: model?.value.trim() ?? '',
    summary: parameters || detail.sellingPoints.filter(Boolean).slice(0, 2).join(' · ') || detail.summary?.trim() || '',
  }
}
