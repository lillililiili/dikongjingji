<script setup lang="ts">
import { CREW_PREVIEW_ENABLED } from './application/circle-preview'
import { pilot, personal } from './circle'
import { computed, ref, watch } from 'vue'
import { useMedia } from './circle-media'
import { api, captureOwner, chatEnabled, errorText, go, isAuth, login, path, say, send, stamp, type Thread, type Note } from './circle'

const props = defineProps<{ active: boolean }>()
const owner = captureOwner()
const notes = ref<Note[]>([])
const emit = defineEmits<{ unread: [number] }>()
const count = ref(0)
watch(count, value => emit('unread', value))
const { media } = useMedia()
const displayChats = ref(false)
const chats = ref<Thread[]>([])
const showNotes = ref(true)
const moreThreads = ref(false)
const more = computed(() => showNotes.value ? nextPage.value : moreThreads.value)
const privateUnread = computed(() => chats.value.reduce((sum,t) => sum + t.unread,0))
const nextPage = ref(false)
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const auth = ref(false)
const unread = computed(() => notes.value.filter(note => !note.read))
let page = 0
let seq = 0

async function load(append = false) {
  if (!props.active || saving.value || (append && (!more.value || loading.value))) return
  const current = ++seq
  const targetPage = append ? page + 1 : 1
  error.value = ''
  auth.value = false
  loading.value = true
  try {
    const result = await api('inbox', {}, targetPage)
    if (seq !== current) return
    const existing = new Set(append ? notes.value.map(note => note.id) : [])
    notes.value = [...(append ? notes.value : []), ...result.notes.filter(n => !existing.has(n.id))]
    displayChats.value = chatEnabled && result.canChat
    const existingUsers = new Set(append ? chats.value.map(t => t.peer.userId) : [])
    chats.value = [...(append ? chats.value : []), ...(result.items || []).filter(t => !existingUsers.has(t.peer.userId))]
    moreThreads.value = result.threadsHasMore
    if (!displayChats.value) showNotes.value = true
    else if (!page) showNotes.value = !privateUnread.value && unread.value.length > 0
    count.value = result.unread
    nextPage.value = result.hasMore
    page = targetPage
  } catch (e) {
    if (current !== seq) return
    error.value = errorText(e)
    auth.value = isAuth(e)
  } finally {
    if (current === seq) loading.value = false
  }
}

// The action is scoped to the shown IDs. Messages received later remain unread.
async function mark(visible: Note[]) {
  const ids = visible.filter(n => !n.read).map(n => n.id)
  if (!ids.length || !props.active || saving.value || loading.value) return
  saving.value = true
  const current = seq
  try {
    for (let i = 0; i < ids.length; i += 15) {
      const noteIds = ids.slice(i, i + 15)
      owner()
      const result = await send('read', { noteIds })
      if (current !== seq) return
      for (const note of notes.value) if (noteIds.includes(note.id)) note.read = true
      count.value = result.unread
    }
  } catch (e) {
    say(errorText(e))
  } finally { saving.value = false }
}
async function open(note: Note) {
  if (saving.value || loading.value) return
  const current = seq
  if (!note.read) await mark([note])
  if (current !== seq || !props.active) return
  if (note.kind === 'CREW' && CREW_PREVIEW_ENABLED && pilot && !personal.value) go('work')
  else if (note.postId) go('post', { id: note.postId })
}
watch(() => props.active, active => {
  if (active) void load()
  else {
    ++seq
    notes.value = []
    chats.value = []
    nextPage.value = moreThreads.value = false
    loading.value = false
  }
}, { immediate: true })
defineExpose({ load })
</script>

<template>
  <view data-testid="circle-inbox-list" :data-unread="count">
    <view class="fc-tabs fc-topics">
      <button v-if="displayChats" :class="{ 'fc-on': !showNotes }" @click="showNotes=false">私信
        <text v-if="privateUnread" class="fc-new">{{privateUnread}}</text>
      </button>
      <button :class="{ 'fc-on': showNotes }" @click="showNotes=true">通知
        <text v-if="unread.length" class="fc-new">{{unread.length}}</text>
      </button>
      <view class="fc-flex" />
      <button v-if="showNotes && unread.length" class="fc-link" :disabled="loading || saving" data-testid="circle-read-loaded"
        @click="mark(unread)">本页已读</button>
    </view>
    <view class="fc-panel">
      <view v-if="!showNotes">
        <button v-for="thread in chats" :key="thread.peer.userId" data-testid="circle-thread" class="fc-row fc-rule fc-wide fc-left"
          @click="go('chat',{userId:thread.peer.userId})">
          <image v-if="thread.peer.avatarUrl" :src="media(thread.peer.avatarUrl)" class="fc-avatar" mode="aspectFill"/>
          <text v-else class="fc-avatar">{{thread.peer.name.slice(0,1)}}</text>
          <view class="fc-flex">
            <view class="fc-line"><text class="fc-strong fc-cut">{{thread.peer.name}}</text>
              <text class="fc-sm fc-nowrap">{{stamp(thread.last.createdAt)}}</text>
            </view>
            <view class="fc-line">
              <text class="fc-note fc-cut">{{thread.last.image?'[图片] ':''}}{{thread.last.body}}</text>
              <text v-if="thread.unread" class="fc-new">{{thread.unread}}</text>
            </view>
          </view>
        </button>
      </view>
      <template v-else>
      <button v-for="note in notes" :key="note.id" class="fc-rule fc-left fc-wide note"
        :disabled="saving || loading" @click="open(note)">
        <view class="fc-line">
          <text class="fc-sm">{{ stamp(note.createdAt) }}</text>
          <text v-if="!note.read" class="fc-kind">未读</text>
        </view>
        <view>{{ note.body }}<text v-if="note.postId" class="fc-link">　查看帖子 ›</text><text v-else-if="note.kind==='CREW' && CREW_PREVIEW_ENABLED && pilot && !personal" class="fc-link">　查看安排 ›</text></view>
      </button>
      </template>
      <view v-if="error" class="fc-empty">
        <text>{{ error }}</text>
        <button v-if="auth" class="fc-main" @click="login(path('inbox'))">登录</button>
        <button v-else class="fc-link" @click="load()">重新加载</button>
      </view>
      <view v-else-if="loading" class="fc-empty">正在加载…</view>
      <view v-else-if="!showNotes && !chats.length" class="fc-empty">暂无私信，可以从帖子或个人主页发起交流</view>
      <view v-else-if="showNotes && !notes.length" class="fc-empty">暂无圈内通知</view>
      <button v-else-if="more" class="fc-link fc-wide" :disabled="saving" @click="load(true)">{{showNotes?'查看更多通知':'查看更多私信'}}</button>
    </view>
  </view>
</template>

<style scoped>
.fc .note { display: flex; flex-direction: column; align-items: stretch; text-align: left; gap: 6px; line-height: 1.6; }
</style>
