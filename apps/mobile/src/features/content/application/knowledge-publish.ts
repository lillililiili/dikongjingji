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

export function knowledgeFailure(error: unknown): string {
  const code = typeof error === 'object' && error && 'code' in error ? error.code : null
  const status = typeof error === 'object' && error && 'status' in error ? error.status : null
  if (status === 413 || code === 'OPS_MEDIA_TOO_LARGE') return '每张图片不能超过 5 MB'
  if (code === 'OPS_MEDIA_TYPE_UNSUPPORTED') return '图片请选择 JPG、PNG 或 WebP'
  if (code === 'OPS_MEDIA_STORE_UNAVAILABLE') return '图片存储暂时不可用，请稍后再试'
  if (code === 'CONTENT_SUBMISSION_BLOCKED') return '标题或正文中有不允许发布的内容，请修改后再发'
  if (code === 'CONTENT_SUBMISSION_TOO_MANY') return '已有 5 篇知识待审核，请稍后再发'
  if (status === 400) return '请核对城市、图片和正文后重试'
  return describePublishFailure(error)
}
