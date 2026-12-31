<script setup lang="ts">
import { ref } from 'vue'

import LineIcon from '@/shared/ui/LineIcon.vue'
import { actionError, reportContent, requireSocialLogin } from '../../application/social'
import { socialAccount, socialApi, socialToken, type Target } from '../../data/social-api'

const props = defineProps<{ target: Target; video?: boolean }>()
const emit = defineEmits<{ changed: [hidden: boolean] }>()
const changing = ref(false)

async function options() {
  if (changing.value) return
  const token = requireSocialLogin(props.target, props.video)
  if (!token) return
  const account = socialAccount()
  const { articleId, cityCode } = props.target
  let hidden: boolean
  changing.value = true
  try {
    const result = await socialApi.stats(cityCode, [articleId], token)
    if (account !== socialAccount() || articleId !== props.target.articleId) return
    if (!result[articleId]) throw new Error('作品不可用，请刷新后重试')
    hidden = result[articleId].hidden
  } catch (error) {
    actionError(error)
    return
  } finally { changing.value = false }
  const label = props.video ? '这个视频' : '这篇资讯'
  uni.showActionSheet({
    itemList: [(hidden ? '恢复推荐' : '在发现页屏蔽') + label, '举报作品'],
    async success({ tapIndex }) {
      const current = socialToken()
      if (!current || account !== socialAccount() || articleId !== props.target.articleId || changing.value) return
      if (tapIndex === 1) return reportContent(props.target)
      if (tapIndex !== 0) return
      changing.value = true
      try {
        const result = await socialApi.hide(props.target, !hidden, current)
        if (account !== socialAccount() || articleId !== props.target.articleId) return
        emit('changed', result.hidden)
        uni.showToast({ title: result.hidden ? '已在发现页屏蔽' : '已恢复推荐', icon: 'none' })
      } catch (error) { actionError(error) } finally { changing.value = false }
    },
  })
}
</script>

<template>
  <button :class="video ? 'video-menu' : 'menu'" :data-testid="video ? 'video-social-menu' : 'article-social-menu'"
    aria-label="屏蔽或举报" :disabled="changing" @click="options">
    <text v-if="video">屏蔽或举报作品</text>
    <LineIcon v-else name="more" :size="24" :stroke-width="3" />
  </button>
</template>

<style scoped>
button { display: flex; align-items: center; justify-content: center; padding: 0; margin: 0; background: transparent; color: #596a80; }
button::after { border: none; }
.menu { width: 36px; height: 40px; }
.video-menu { font-size: 13px; line-height: 44px; width: 130px; margin: 0 auto 12px; }
</style>
