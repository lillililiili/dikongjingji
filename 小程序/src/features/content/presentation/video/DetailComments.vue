<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { createSupportKey } from '@/features/support/application/chat-view'
import { contentVideoApi } from '../../data/content-video-api-client'
import { createCommentSheet, emptyCommentSheet } from '../../application/video-feed-session'
import VideoCommentSheet from './VideoCommentSheet.vue'

const props = defineProps<{ id: string; count: number; accessToken: string | null }>()
const emit = defineEmits<{ close: []; login: []; posted: [] }>()
const state = ref(emptyCommentSheet(props.id))
let active = true
const sheet = createCommentSheet({
  api: contentVideoApi,
  getAccessToken: () => props.accessToken,
  getState: () => active ? state.value : emptyCommentSheet(''),
  setState: next => { if (active) state.value = next },
  createKey: createSupportKey,
  onLoginRequired: () => { if (active) { emit('close'); emit('login') } },
  notify: title => { if (active) uni.showToast({ title, icon: 'none' }) },
  onPosted: id => { if (active && id === props.id) emit('posted') },
})
function send(text: string, done: (ok: boolean) => void) {
  void sheet.send(text).then(result => { if (active) done(result) })
}
onMounted(() => { void sheet.open(props.id) })
onBeforeUnmount(() => { active = false })
</script>
<template>
  <VideoCommentSheet :state="state" :count="count" @close="emit('close')" @send="send"
    @more="sheet.loadMore()" @retry="sheet.open(id)" @report="sheet.report" />
</template>
