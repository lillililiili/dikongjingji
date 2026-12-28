import { ref } from 'vue'
import type { ContentApi } from '@/features/content/data/content-api'
import type { ContentArticleCard } from '@/features/content/domain/content'

export function useIndustryNews(api: Pick<ContentApi, 'loadFeed'>, preview: boolean) {
  const items = ref<ContentArticleCard[]>([])
  const failed = ref(false)
  let version = 0
  let currentCity = ''

  async function load(city: string) {
    const request = ++version
    if (currentCity !== city) items.value = []
    currentCity = city
    failed.value = false
    if (!city) return
    try {
      const page = await api.loadFeed('KNOWLEDGE', city, 1, 6)
      if (request !== version) return
      items.value = page.items.filter(item => item.kind === 'KNOWLEDGE' && (preview || !item.sample)
        && (!item.cityCode || item.cityCode === city)).slice(0, 3)
    } catch {
      if (request === version) failed.value = true
    }
  }

  return { items, failed, load }
}
