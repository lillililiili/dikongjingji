<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'

import { createSupportKey } from '@/features/support/application/chat-view'
import { createCommentSheet, emptyCommentSheet, takePendingCommentDraft } from '../../application/video-feed-session'
import { socialAccount, socialToken } from '../../data/social-api'
import { contentVideoApi } from '../../data/content-video-api-client'
import VideoCommentSheet from './VideoCommentSheet.vue'

const props = defineProps<{ videoId: string; count: number }>()
const emit = defineEmits<{ close: []; login: []; change: [count: number] }>()
const state = ref(emptyCommentSheet(props.videoId))
const account = socialAccount()
const initialDraft = takePendingCommentDraft(props.videoId, socialToken()) ?? ''
let disposed = false
const active = () => !disposed && socialAccount() === account
const sheet = createCommentSheet({
  api: contentVideoApi,
  getAccessToken: socialToken,
  getState: () => state.value,
  setState: next => { if (active()) state.value = next },
  createKey: createSupportKey,
  onLoginRequired() { emit('close'); emit('login') },
  notify(message) { uni.showToast({ title: message, icon: 'none' }) },
  onPosted: () => { if (active()) emit('change', state.value.total) },
})

function send(text: string, done: (sent: boolean) => void) {
  if (active()) void sheet.send(text).then(done)
}

onBeforeUnmount(() => { disposed = true })
void sheet.open(props.videoId)
</script>

<template>
  <VideoCommentSheet :state="state" :count="count" :initial-draft="initialDraft" @close="emit('close')"
    @send="send" @more="sheet.loadMore()" @retry="sheet.open(videoId)" @report="sheet.report" />
</template>
