<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'

import { resolveBusinessMediaUrl } from '@/shared/http/business-media'
import AppPageHeader from '@/shared/ui/AppPageHeader.vue'
import { formatVideoCount, nameInitial } from '../../application/video-view'
import { socialAccount, socialApi, socialToken, type PersonalAuthor, type Target, type Work } from '../../data/social-api'
import PersonalFollow from '../shared/PersonalFollow.vue'

const props = defineProps<{ target: Target }>()
const emit = defineEmits<{ open: [work: Work]; back: [] }>()
const author = ref<PersonalAuthor>()
const loading = ref(false)
const failed = ref(false)
let page = 0
let revision = 0
let account = socialAccount()

async function load(reset = false) {
  if (!reset && (loading.value || !author.value?.hasMore)) return
  const current = ++revision
  if (account !== socialAccount()) {
    author.value = undefined
    account = socialAccount()
  }
  loading.value = true
  failed.value = false
  const next = reset ? 1 : page + 1
  try {
    const result = await socialApi.author(props.target, next, socialToken())
    if (revision !== current || account !== socialAccount()) return
    const existing = reset ? [] : author.value?.items ?? []
    const known = new Set(existing.map(work => work.articleId))
    author.value = { ...result, items: [...existing, ...result.items.filter(work => !known.has(work.articleId))] }
    page = next
  } catch {
    if (revision !== current) return
    if (reset) author.value = undefined
    failed.value = true
  } finally {
    if (revision === current) loading.value = false
  }
}

function updated(result: PersonalAuthor) {
  if (author.value?.authorId === result.authorId) {
    author.value.following = result.following
    author.value.fans = result.fans
  }
}

defineExpose({ load })
onBeforeUnmount(() => { revision++ })
void load(true)
</script>

<template>
  <view class="author" data-testid="personal-author">
    <AppPageHeader plain centered title="作者主页" test-id="personal-author" @back="emit('back')" />
    <template v-if="author">
      <view class="profile">
        <view class="row">
          <image v-if="author.avatarUrl" class="avatar" :src="resolveBusinessMediaUrl(author.avatarUrl)" mode="aspectFill" />
          <text v-else class="avatar">{{ nameInitial(author.authorName) }}</text>
          <text class="name">{{ author.authorName }}</text>
          <PersonalFollow :target="target" :author="author" @updated="updated" />
        </view>
        <text v-if="author.bio" class="bio">{{ author.bio }}</text>
        <view class="numbers">
          <view>{{ formatVideoCount(author.follows) }} <text>关注</text></view>
          <view>{{ formatVideoCount(author.fans) }} <text>粉丝</text></view>
          <view>{{ formatVideoCount(author.likes) }} <text>获赞</text></view>
        </view>
      </view>
      <text class="heading">作品 {{ author.total }}</text>
      <view class="grid">
        <button v-for="work in author.items" :key="work.articleId" class="work" :data-testid="'author-work-' + work.articleId"
          @click="emit('open', work)">
          <image v-if="work.coverUrl" :src="resolveBusinessMediaUrl(work.coverUrl)" mode="aspectFill" lazy-load />
          <text class="title">{{ work.title }}</text>
          <view class="meta"><text>{{ work.kind === 'VIDEO' ? '视频' : '资讯' }}</text><text>{{ formatVideoCount(work.likes) }} 赞</text></view>
        </button>
      </view>
      <view v-if="!author.items.length" class="state">暂无可见作品</view>
    </template>
    <view v-if="loading" class="state">正在加载…</view>
    <button v-else-if="failed" class="state" @click="load(!author)">作品暂时不可用，点击重试</button>
    <button v-else-if="author?.hasMore" class="state" @click="load()">查看更多作品</button>
  </view>
</template>

<style scoped>
.author { min-height: 100vh; color: #1d2a3e; background: #f5f7fa; padding-bottom: calc(32px + env(safe-area-inset-bottom)); }
.profile { background: #fff; padding: 18px 20px; }
.row, .numbers, .meta { display: flex; align-items: center; gap: 12px; }
.avatar { width: 60px; height: 60px; line-height: 60px; font-size: 23px; font-weight: 700; text-align: center;
  border-radius: 50%; color: #a34412; background: #fff2e5; flex: none; }
.name { flex: 1; min-width: 0; font-size: 20px; font-weight: 700; overflow-wrap: anywhere; }
.bio { display: block; margin-top: 12px; line-height: 1.6; color: #566576; font-size: 14px; overflow-wrap: anywhere; }
.numbers { margin-top: 16px; gap: 30px; font-weight: 700; }
.numbers text, .meta { font-size: 12px; color: #66758b; font-weight: 400; }
.heading { display: block; margin: 18px 14px 12px; font-size: 16px; font-weight: 700; }
.grid { display: grid; grid-template-columns: repeat(2, minmax(0,1fr)); padding: 0 12px; gap: 10px; }
.work { width: 100%; display: flex; flex-direction: column; margin: 0; padding: 0; border-radius: 12px; background: #fff; }
.work image { width: 100%; height: 31vw; }
.title { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; overflow-wrap: anywhere;
  text-align: left; font-size: 15px; line-height: 1.45; margin: 10px; color: #1d2a3e; font-weight: 600; }
.meta { margin: auto 10px 10px; line-height: 1.5; justify-content: space-between; }
.state { text-align: center; font-size: 14px; padding: 16px; background: none; color: #5a6c83; }
button::after { border: none; }
</style>
