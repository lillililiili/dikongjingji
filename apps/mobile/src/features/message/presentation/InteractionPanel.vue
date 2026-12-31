<script setup lang="ts">
import { ref } from 'vue'

import type { SocialNotice } from '@/features/content/data/social-api'
import LineIcon from '@/shared/ui/LineIcon.vue'
import type { createSocialInbox } from '../application/social-inbox'
import { formatMessageTime } from './message-format'

defineProps<{ inbox: ReturnType<typeof createSocialInbox>['state'] }>()
const emit = defineEmits<{ open: [notice: SocialNotice]; more: [] }>()
const expanded = ref(false)
</script>

<template>
  <view class="interactions">
    <button class="bar" :aria-expanded="expanded" data-testid="interaction-panel" @click="expanded = !expanded">
      <LineIcon name="heart" color="#e85d13" :size="20" />
      <text>互动通知</text>
      <text class="hint" :class="{ highlight: inbox.unread }">
        {{ inbox.failed ? '加载失败，点此查看' : inbox.unread ? inbox.unread + ' 条未读' : '点赞、评论和关注' }}
      </text>
      <text class="arrow" :class="{ expanded }">›</text>
    </button>
    <template v-if="expanded">
      <button v-for="row in inbox.items" :key="row.id" :data-testid="'interaction-' + row.id"
        class="notice" :class="{ unread: !row.read }" :disabled="inbox.writing" @click="emit('open', row)">
        <view class="title"><text>{{ row.title }}</text><text class="time">{{ formatMessageTime(row.createdAt, new Date()) }}</text></view>
        <view class="copy">{{ row.body }}</view>
      </button>
      <view v-if="inbox.loading" class="state">正在加载…</view>
      <button v-else-if="inbox.failed || inbox.hasMore" class="state" :disabled="inbox.writing" @click="emit('more')">
        {{ inbox.failed ? '互动通知加载失败，点击重试' : '查看更多互动' }}
      </button>
      <view v-else-if="!inbox.items.length" class="state">暂无互动通知</view>
    </template>
  </view>
</template>

<style scoped>
.interactions { background: #fff; margin: 12px 0; padding: 0 16px; }
button { color: inherit; background: none; margin: 0; padding: 0; font-size: inherit; line-height: inherit; }
button::after { border: none; }
.bar, .title { display: flex; align-items: center; gap: 10px; color: #1d2a3e; font-size: 16px; font-weight: 600; }
.bar { min-height: 55px; }
.arrow { color: #76859b; font-size: 22px; }
.arrow.expanded { transform: rotate(90deg); }
.hint, .time { margin-left: auto; font-size: 13px; color: #607087; font-weight: 400; flex: none; }
.highlight { color: #c3480b; }
.notice { display: block; position: relative; text-align: left; padding: 14px 0 14px 16px; border-top: 1px solid #eef1f4; border-radius: 0; }
.title { font-size: 15px; overflow-wrap: anywhere; }
.unread::before { position: absolute; width: 7px; height: 7px; border-radius: 50%; background: #f46321; content: ''; top: 21px; left: 0; }
.copy { margin-top: 6px; font-size: 14px; color: #566577; overflow-wrap: anywhere; }
.state { color: #627185; font-size: 14px; padding: 16px; text-align: center; }
</style>
