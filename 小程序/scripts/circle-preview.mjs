import { existsSync, readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

// Only the prototype's public cards. Never import accounts, inboxes or identity data.
export function circlePreview(file) {
  if (!existsSync(file)) return []
  const html = readFileSync(file, 'utf8')
  const block = id => html.match(new RegExp('<script id="' + id + '"[^>]*>([^<]+)</script>'))?.[1]
  const { data, assets } = JSON.parse(gunzipSync(Buffer.from(block('bundle'), 'base64')))
  const files = JSON.parse(block('files'))
  const feed = data.client['GET /v2/circle/feed?category=ALL&cityCode=ALL&sort=LATEST']
  const authors = new Map()
  return feed.items.filter(row => row.status === 'PUBLISHED').map((row, index) => {
    const { title, body, categoryName, cityName, author, budget, workTime, images } = row
    if (!authors.has(author.userId)) authors.set(author.userId, 'preview-' + index)
    const path = images[0] && new URL(images[0], 'https://preview.invalid').pathname
    const key = path?.startsWith('/static/images/preview/') && assets[path]
    const image = key && key.endsWith('.webp') && files[key]?.length < 60000 ? 'data:image/webp;base64,' + files[key] : ''
    return {
      id: 'sample-' + index, title, body, kind: categoryName, city: cityName, budget, workTime, image,
      author: { id: authors.get(author.userId), name: author.name, bio: author.bio, city: author.cityName,
        pilot: author.invitable && author.certified, skills: author.skills, gear: author.equipment },
    }
  })
}
