<script setup lang="ts">
import { ref, watch } from 'vue'

import LineIcon from '@/shared/ui/LineIcon.vue'
import ContentOptions from '../shared/ContentOptions.vue'
import { formatVideoCount } from '../../application/video-view'
import { socialAccount, socialApi, socialToken, type SocialStats, type Target } from '../../data/social-api'
import Discussion from '../shared/Discussion.vue'

const props = defineProps<{ target: Target; compact: boolean; visible: boolean }>()
const emit = defineEmits<{ author: [stats?: SocialStats] }>()
const stats = ref<SocialStats>()
const comments = ref(false)
let revision = 0

async function refresh() {
  const current = ++revision
  const owner = socialAccount()
  stats.value = undefined
  emit('author')
  try {
    const { articleId, cityCode } = props.target
    const result = await socialApi.stats(cityCode, [articleId], socialToken())
    if (current !== revision || socialAccount() !== owner) return
    stats.value = result[articleId]
    emit('author', stats.value)
  } catch { /* 已有图文与评论入口仍可独立打开。 */ }
}

watch(() => props.visible, visible => {
  if (visible) void refresh()
  else {
    revision++
    comments.value = false
  }
}, { immediate: true })

function hiddenChanged(hidden: boolean) {
  if (!stats.value) return void refresh()
  stats.value.hidden = hidden
  emit('author', stats.value)
}
</script>

<template>
  <view class="social" :class="{ compact }">
    <button class="open" data-testid="article-comments" aria-label="查看评论" @click="comments = true">
      <LineIcon name="chatDots" :size="19" color="#536178" />
      <text v-if="!compact">{{ stats?.hidden ? '已屏蔽' : '写评论…' }}</text>
      <text v-if="stats" class="count">{{ formatVideoCount(stats.comments) }}</text>
    </button>
    <ContentOptions :target="target" @changed="hiddenChanged" />
    <Discussion v-if="comments" :target="target" :hidden="stats?.hidden" @close="comments = false" @change="(n) => { if (stats) stats.comments = n }" />
  </view>
</template>

<style scoped>
.social, .open { display: flex; align-items: center; justify-content: center; margin: 0; gap: 8px; }
.social, .open { flex: 1; min-width: 0; }
.open { height: 40px; padding: 0; font-size: 13px; color: #536178; line-height: 1.4; }
.open { padding: 0 14px; background: #f4f6f9; border-radius: 20px; }
.count { margin-left: auto; }
button::after { border: none; }
.compact { flex: none; gap: 0; }
.compact .open { flex-direction: column; flex: none; gap: 0; padding: 0 4px; background: transparent; }
.compact .count { font-size: 11px; margin-left: 0; }
</style>
