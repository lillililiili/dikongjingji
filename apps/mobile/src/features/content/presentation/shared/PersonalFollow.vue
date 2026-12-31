<script setup lang="ts">
import { onShow } from '@dcloudio/uni-app'
import { computed, onBeforeUnmount, ref, watch } from 'vue'

import { actionError, requireSocialLogin } from '../../application/social'
import { socialAccount, socialApi, socialToken, type PersonalAuthor, type Target } from '../../data/social-api'

type FollowState = Pick<PersonalAuthor, 'mine' | 'following'>
const props = defineProps<{ target: Target; author?: FollowState; floating?: boolean; video?: boolean }>()
const emit = defineEmits<{ updated: [author: PersonalAuthor] }>()
const personal = ref<FollowState>()
const current = computed(() => props.author ?? personal.value)
const busy = ref(false)
let revision = 0

async function refresh() {
  if (props.author || busy.value) return
  const { articleId, cityCode } = props.target
  const account = socialAccount()
  const request = ++revision
  personal.value = undefined
  try {
    const result = await socialApi.stats(cityCode, [articleId], socialToken())
    if (revision === request && account === socialAccount() && result[articleId]?.authorId && !result[articleId].hidden) {
      personal.value = result[articleId]
    }
  } catch { /* 用户仍可经作者主页关注，不影响视频播放。 */ }
}

// 播放器与关注按钮原地复用。只在作品或城市变更时切换上下文，丢弃前一条的在途请求。
watch([() => props.target.articleId, () => props.target.cityCode], () => {
  revision++
  busy.value = false
  personal.value = undefined
  void refresh()
}, { immediate: true, flush: 'sync' })
onShow(refresh)
onBeforeUnmount(() => { revision++ })

async function toggle() {
  if (busy.value || !current.value || current.value.mine) return
  const token = requireSocialLogin(props.target, props.video)
  if (!token) return
  const account = socialAccount()
  const request = ++revision
  busy.value = true
  try {
    const result = await socialApi.follow(props.target, !current.value.following, token)
    if (request !== revision || account !== socialAccount()) return
    personal.value = result
    emit('updated', result)
  } catch (error) {
    if (request === revision && account === socialAccount()) actionError(error)
  } finally {
    if (request === revision) busy.value = false
  }
}
</script>

<template>
  <button v-if="current && !current.mine" class="follow" :class="{ active: current.following, floating }" data-testid="personal-follow"
    :disabled="busy" :aria-pressed="current.following" :aria-label="current.following ? '取消关注' : '关注作者'" @click.stop="toggle">
    {{ floating ? (current.following ? '✓' : '+') : (current.following ? '已关注' : '+ 关注') }}
  </button>
</template>

<style scoped>
.follow { margin: 0; background: #fff3eb; color: #ad4300; padding: 0 10px; font-size: 13px; font-weight: 600;
  line-height: 34px; border-radius: 17px; white-space: nowrap; flex: none; }
.follow::after { border: none; }
.active { color: #58677c; background: #f2f5f8; }
.floating { position: absolute; bottom: 0; left: 50%; width: 24px; height: 24px; margin-left: -12px;
  padding: 0; color: #fff; background: #ff2d55; line-height: 24px; font-size: 16px; font-weight: 700; }
.floating.active { background: #159a70; }
</style>
