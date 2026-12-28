import { expect, it } from 'vitest'
import { productCaption } from '../application/product-caption'

it('separates the model from supplied specifications and keeps missing data empty', () => {
  const empty = { specs: [], sellingPoints: [], summary: null }
  expect(productCaption(empty)).toEqual({ model: '', summary: '' })
  expect(productCaption({ ...empty, summary: '真实简介' }).summary).toBe('真实简介')
  expect(productCaption({ ...empty, specs: [
    { label: '产品型号', value: 'A3' }, { label: '载重', value: '6kg' },
    { label: '功率', value: ' ' }, { label: '续航', value: '2h' },
  ] })).toEqual({ model: 'A3', summary: '载重 6kg · 续航 2h' })
})
