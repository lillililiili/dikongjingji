import { describe, expect, it, vi } from 'vitest'

import { normalizeInspectionReturnUrl } from '@/features/inspection/navigation/inspection-routes'
import { channelStartVideo, rememberVideo } from '../application/discover-video-entry'
import { declarationProblem, knowledgeFailure, knowledgeProblem, restoreKnowledgeDraft } from '../application/knowledge-publish'

describe('知识投稿', () => {
  const original = {
    title: '飞行记录', coverUrl: 'cover', imageUrls: [], body: '记录', cityCode: 'ALL', category: 'REVIEW',
    source: 'ORIGINAL', proofId: null, aiGenerated: false, rightsConfirmed: true,
    originalAuthor: null, sourceUrl: null, draftRevision: 1, revisionOf: null,
  } as const

  it('requires explicit declarations and separate evidence, author and an open link for licensed news', () => {
    const draft = { ...original, imageUrls: [] }
    expect(declarationProblem(draft)).toBeNull()
    expect(declarationProblem({ ...draft, category: null })).toContain('分类')
    expect(declarationProblem({ ...draft, aiGenerated: null })).toContain('AI')
    expect(declarationProblem({ ...draft, rightsConfirmed: false })).toContain('授权')
    const licensed = { ...draft, source: 'LICENSED' as const }
    expect(declarationProblem(licensed)).toContain('作者')
    const author = { ...licensed, originalAuthor: '作家' }
    for (const url of ['http://news.test', 'https://news.test/?token=abc', 'https://abc@news.test/']) {
      expect(declarationProblem({ ...author, sourceUrl: url })).toContain('链接')
    }
    const article = { ...author, sourceUrl: 'https://news.test/public' }
    expect(declarationProblem(article)).toContain('凭证')
    expect(declarationProblem(article, true)).toBeNull()
    expect(declarationProblem({ ...article, proofId: 'proof' })).toBeNull()
  })

  it('restores private attachments and never restores a previous sign-off', () => {
    const saved = { ...original, imageUrls: ['one'], proofId: 'proof', source: 'LICENSED' as const }
    const restored = restoreKnowledgeDraft(saved)
    expect(restored).toEqual({ ...saved, rightsConfirmed: false })
    restored.imageUrls.push('second')
    expect(saved.imageUrls).toEqual(['one'])
    expect(knowledgeFailure({ status: 409 })).toContain('变更')
    expect(knowledgeFailure({ code: 'KNOWLEDGE_PROOF_LIMIT' })).toContain('12')
    expect(knowledgeFailure({ code: 'KNOWLEDGE_DRAFT_LIMIT' })).toContain('10')
  })

  it('keeps the chosen page when logging in', () => {
    for (const path of ['/pages/content/write', '/pages/content/my-videos?type=knowledge']) {
      expect(normalizeInspectionReturnUrl(path)).toBe(path)
    }
  })

  it('requires city, title, cover and body, but photos are optional', () => {
    expect(knowledgeProblem('', '标题', '封面', '正文', 0)).toMatch(/城市/)
    expect(knowledgeProblem('370500', ' ', '封面', '正文', 0)).toMatch(/标题/)
    expect(knowledgeProblem('370500', '标题', '', '正文', 0)).toMatch(/封面/)
    expect(knowledgeProblem('370500', '标题', '封面', ' ', 0)).toMatch(/正文/)
    expect(knowledgeProblem('370500', '题'.repeat(60), '封面', '文'.repeat(3000), 0)).toBeNull()
    expect(knowledgeProblem('370500', '标题', '封面', '正文', 9)).toBeNull()
    expect(knowledgeProblem('370500', '标题', '封面', '正文', 10)).toMatch(/9/)
    expect(knowledgeFailure({ code: 'CONTENT_SUBMISSION_BLOCKED' })).toMatch(/正文/)
    expect(knowledgeFailure({ status: 413 })).toContain('5 MB')
  })
})

describe('发现视频入口', () => {
  it('resumes only a visible clip from the selected city and handles empty feeds', async () => {
    const check = vi.fn(async () => true)
    rememberVideo('370100', 'b')
    expect(await channelStartVideo('370500', ['a', 'b'], false, check)).toBe('a')
    expect(await channelStartVideo('370100', [], false, check)).toBeNull()
    expect(await channelStartVideo('370100', ['a', 'b'], false, check)).toBe('b')
    expect(await channelStartVideo('370100', ['a'], false, check)).toBe('a')
    expect(check).not.toHaveBeenCalled()
    expect(await channelStartVideo('370100', ['a'], true, check)).toBe('b')
    expect(check).toHaveBeenCalledWith('b')
    check.mockRejectedValueOnce(new Error('offline'))
    expect(await channelStartVideo('370100', ['a'], true, check)).toBe('a')
  })
})
