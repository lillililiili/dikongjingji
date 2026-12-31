import { publicRequest } from '@/shared/http/public-api-request'
import { toImage } from './content-api'
import { uploader } from './video-submission-api-client'
import type { NewsCategory } from '../application/content-view'
import type { VideoSubmissionStatus } from './video-submission-api'

// contracts/openapi-knowledge-submission.yaml
export interface KnowledgeDraft {
  cityCode: string
  title: string
  coverUrl: string
  body: string
  imageUrls: string[]
  category: NewsCategory | null
  source: 'ORIGINAL' | 'LICENSED'
  originalAuthor: string | null
  sourceUrl: string | null
  proofId: string | null
  aiGenerated: boolean | null
  rightsConfirmed: boolean
  draftRevision: number
  revisionOf: string | null
}

export interface SavedDraft {
  id: string
  revision: number
  updatedAt: string
  draft: KnowledgeDraft
}

interface SubmissionDto {
  title: string
  cityCode: string
  coverUrl: string
  body: string
  category: NewsCategory | null
  source: KnowledgeDraft['source'] | null
  originalAuthor: string | null
  aiGenerated: boolean | null
  submissionId: string
  status: VideoSubmissionStatus
  authorName: string
  rejectReason: string | null
  articleId: string | null
  submittedAt: string
  reviewedAt: string | null
}

export type KnowledgeSubmission = ReturnType<typeof toSubmission>

function toSubmission(item: SubmissionDto) {
  return {
    submissionId: item.submissionId,
    title: item.title,
    status: item.status,
    cityCode: item.cityCode,
    articleId: item.articleId,
    // 仅保留本人待审稿的文字信息，不复制上传地址、原文链接或授权凭证。
    preview: item.status === 'PENDING' && item.body?.trim() ? {
      title: item.title,
      body: item.body,
      category: item.category,
      cityCode: item.cityCode,
      authorName: item.authorName,
      source: item.source,
      originalAuthor: item.source === 'LICENSED' ? item.originalAuthor : null,
      aiGenerated: item.aiGenerated,
    } : null,
    // Public media is available only after approval. Never request a private cover anonymously.
    coverImage: item.status === 'APPROVED' ? toImage({ url: item.coverUrl, alt: item.title }) : null,
    rejectReason: item.rejectReason,
    submittedAt: item.submittedAt,
  }
}

const base = '/api/v1/content/knowledge-submissions'
const auth = (token: string) => ({ Authorization: 'Bearer ' + token })

export const knowledgeSubmissionApi = {
  async uploadProof(filePath: string, token: string): Promise<string> {
    // 只复用 multipart 传输。授权材料必须走私有接口，不能作为图文的公开图片上传。
    const result = await uploader({ url: base + '/proofs', filePath, headers: auth(token) }) as { proofId?: string }
    if (!result?.proofId) throw new Error('授权凭证上传失败')
    return result.proofId
  },

  async drafts(token: string): Promise<SavedDraft[]> {
    const result = await publicRequest<{ items: SavedDraft[] }>({
      method: 'GET', url: base + '/drafts', headers: auth(token),
    })
    return result.items
  },

  async save(id: string, draft: KnowledgeDraft, token: string) {
    return publicRequest<SavedDraft>({
      method: 'PUT', url: base + '/drafts/' + encodeURIComponent(id), headers: auth(token), data: draft,
    })
  },

  async discard(id: string, revision: number, token: string) {
    await publicRequest({
      method: 'DELETE', url: base + '/drafts/' + encodeURIComponent(id) + '?revision=' + revision, headers: auth(token),
    })
  },

  async revise(id: string, token: string) {
    return publicRequest<KnowledgeDraft>({
      method: 'GET', url: base + '/' + encodeURIComponent(id) + '/revise', headers: auth(token),
    })
  },

  async submit(draft: KnowledgeDraft, key: string, token: string) {
    const dto = await publicRequest<SubmissionDto>({
      method: 'POST', url: base, data: draft, headers: { ...auth(token), 'Idempotency-Key': key },
    })
    return toSubmission(dto)
  },

  async mine(page: number, size: number, token: string) {
    const dto = await publicRequest<{ items: SubmissionDto[]; hasMore: boolean }>({
      method: 'GET', url: base + '/mine?page=' + page + '&size=' + size, headers: auth(token),
    })
    return { items: dto.items.map(toSubmission), hasMore: dto.hasMore }
  },

  async withdraw(id: string, token: string) {
    await publicRequest({ method: 'DELETE', url: base + '/' + encodeURIComponent(id), headers: auth(token) })
  },
}
