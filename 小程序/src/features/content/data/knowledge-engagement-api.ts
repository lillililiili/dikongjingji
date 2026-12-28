import { publicRequest } from '@/shared/http/public-api-request'

export interface KnowledgeEngagement {
  articleId: string
  readerCount: number
  likeCount: number
  liked: boolean
}

// Reopening a detail while its like is in flight must not load the pre-write state.
const pendingLikes = new Map<string, Promise<KnowledgeEngagement>>()

export function createKnowledgeEngagementApi(articleId: string, cityCode: string) {
  async function request(
    action: 'engagement' | 'read' | 'like',
    method: 'GET' | 'PUT' | 'DELETE',
    token: string | null,
  ): Promise<KnowledgeEngagement> {
    const result = await publicRequest<KnowledgeEngagement>({
      url: `/api/v1/content/articles/${encodeURIComponent(articleId)}/${action}?cityCode=${encodeURIComponent(cityCode)}`,
      method,
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    })
    if (!result || result.articleId !== articleId || typeof result.liked !== 'boolean'
      || !Number.isSafeInteger(result.readerCount) || result.readerCount < 0
      || !Number.isSafeInteger(result.likeCount) || result.likeCount < 0) {
      throw new Error('知识互动数据异常')
    }
    return result
  }

  return {
    async load(token: string | null) {
      const pending = pendingLikes.get(articleId)
      if (pending) await Promise.allSettled([pending])
      return request('engagement', 'GET', token)
    },
    read: (token: string) => request('read', 'PUT', token),
    async setLiked(liked: boolean, token: string) {
      const write = request('like', liked ? 'PUT' : 'DELETE', token)
      pendingLikes.set(articleId, write)
      try {
        return await write
      } finally {
        if (pendingLikes.get(articleId) === write) pendingLikes.delete(articleId)
      }
    },
  }
}

export type KnowledgeEngagementApi = ReturnType<typeof createKnowledgeEngagementApi>
