import { describe, expect, it, vi } from 'vitest'

import { normalizeInspectionReturnUrl } from '@/features/inspection/navigation/inspection-routes'
import { channelStartVideo, rememberVideo } from '../application/discover-video-entry'
import { knowledgeFailure, knowledgeProblem } from '../application/knowledge-publish'

describe('知识投稿', () => {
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
