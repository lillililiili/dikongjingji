import type { KnowledgeDraft } from '../data/knowledge-submission-api'
import { describePublishFailure } from './video-publish'

export const MAX_KNOWLEDGE_IMAGES = 9
export const MAX_KNOWLEDGE_TITLE = 60
export const MAX_KNOWLEDGE_BODY = 3000

export function knowledgeProblem(city: string, title: string, cover: string, body: string, images: number) {
  if (!city) return '请先回到发现页选择城市'
  if (!title.trim()) return '请填写标题'
  if (Array.from(title.trim()).length > MAX_KNOWLEDGE_TITLE) return '标题最多 60 字'
  if (!cover) return '请添加封面'
  if (!body.trim()) return '请填写正文'
  if (Array.from(body.trim()).length > MAX_KNOWLEDGE_BODY) return '正文最多 3000 字'
  if (images > MAX_KNOWLEDGE_IMAGES) return '最多添加 9 张配图'
  return null
}

export function restoreKnowledgeDraft(saved: KnowledgeDraft): KnowledgeDraft {
  return {
    ...saved,
    title: saved.title ?? '',
    body: saved.body ?? '',
    cityCode: saved.cityCode || 'ALL',
    coverUrl: saved.coverUrl ?? '',
    imageUrls: [...(saved.imageUrls ?? [])],
    aiGenerated: saved.aiGenerated ?? null,
    rightsConfirmed: false,
  }
}

export function declarationProblem(draft: KnowledgeDraft, newProof = false) {
  if (!draft.category) return '请选择资讯分类'
  if (draft.source === 'LICENSED') {
    if (!draft.originalAuthor?.trim()) return '请填写原作者'
    const url = draft.sourceUrl?.trim() || ''
    if (!/^https:\/\/[^/?#@\s]+(?:[/?#][^\s]*)?$/i.test(url)
        || /[?&](?:token|access_token|auth|signature|x-amz-signature|key|ticket)=|\/api\/v1\//i.test(url)) {
      return '请填写可公开的 HTTPS 原文链接'
    }
    if (!draft.proofId && !newProof) return '请上传转载授权凭证'
  }
  if (draft.aiGenerated == null) return '请选择是否含 AI 生成内容'
  if (!draft.rightsConfirmed) return '请确认图文发布授权'
  return null
}

export function knowledgeFailure(error: unknown): string {
  const code = typeof error === 'object' && error && 'code' in error ? error.code : null
  const status = typeof error === 'object' && error && 'status' in error ? error.status : null
  if (status === 413 || code === 'OPS_MEDIA_TOO_LARGE') return '每张图片不能超过 5 MB'
  if (code === 'OPS_MEDIA_TYPE_UNSUPPORTED') return '图片请选择 JPG、PNG 或 WebP'
  if (code === 'OPS_MEDIA_STORE_UNAVAILABLE') return '图片存储暂时不可用，请稍后再试'
  if (code === 'CONTENT_SUBMISSION_BLOCKED') return '标题或正文中有不允许发布的内容，请修改后再发'
  if (code === 'CONTENT_SUBMISSION_TOO_MANY') return '已有 5 篇资讯待审核，请稍后再发'
  if (code === 'KNOWLEDGE_DRAFT_LIMIT') return '最多保留 10 篇草稿，请先清理旧草稿'
  if (code === 'KNOWLEDGE_PROOF_LIMIT') return '24 小时内最多上传 12 张授权凭证'
  if (code === 'KNOWLEDGE_DRAFT_CONFLICT' || status === 409) return '稿件已变更，请返回我的发布查看最新记录'
  if (status === 400) return '请核对城市、图片和正文后重试'
  return describePublishFailure(error)
}
