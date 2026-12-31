import { buildInspectionLoginUrl } from '@/features/inspection/navigation/inspection-routes'
import { createSupportKey } from '@/features/support/application/chat-view'

import { socialAccount, socialApi, socialToken, type Target } from '../data/social-api'
import { CONTENT_COMMENT_REPORT_REASONS } from '../domain/content'
import { buildContentArticleUrl, buildContentVideoUrl } from '../navigation/content-routes'
import { REPORT_REASON_LABELS } from './video-view'

export function requireSocialLogin(target: Target, video = false) {
  const token = socialToken()
  const build = video ? buildContentVideoUrl : buildContentArticleUrl
  if (!token) uni.navigateTo({ url: buildInspectionLoginUrl(build(target.articleId, target.cityCode)) })
  return token
}

export function actionError(error: unknown) {
  const text = error instanceof Error ? error.message : ''
  uni.showToast({ title: text || '操作未完成，请重试', icon: 'none' })
}

export function reportContent(target: Target, commentId?: string) {
  if (!requireSocialLogin(target)) return
  const account = socialAccount()
  uni.showActionSheet({
    itemList: CONTENT_COMMENT_REPORT_REASONS.map(reason => REPORT_REASON_LABELS[reason]),
    async success({ tapIndex }) {
      const reason = CONTENT_COMMENT_REPORT_REASONS[tapIndex]
      const token = socialToken()
      if (!reason || !token || socialAccount() !== account) return
      try {
        await socialApi.report(target, reason, token, commentId)
        if (account === socialAccount()) uni.showToast({ title: '举报已提交', icon: 'none' })
      } catch (error) { actionError(error) }
    },
  })
}

// 网络超时后重试同一条回复复用原键，改文字或回复对象则是新评论。
export function commentKey(create = createSupportKey) {
  let last: { text: string; parentId?: string; key: string } | null = null
  return {
    forDraft(text: string, parentId?: string) {
      if (!last || last.text !== text || last.parentId !== parentId) last = { text, parentId, key: create() }
      return last.key
    },
    clear() { last = null },
  }
}
