import { expect, it } from 'vitest'
import { productPictures } from '../application/product-gallery'

it('keeps the cover first, removes duplicates and supports a gallery without a cover', () => {
  const coverImage = { url: 'a', alt: 'a' }
  const gallery = [{ url: 'b', alt: 'b' }, coverImage]
  expect(productPictures({ coverImage, gallery })).toEqual(['a', 'b'])
  expect(productPictures({ coverImage: null, gallery })).toEqual(['b', 'a'])
  expect(productPictures(null)).toEqual([])
})
