<script setup lang="ts">
import PersonalFollow from '../shared/PersonalFollow.vue'
import { computed, onMounted, ref } from 'vue'

import { ApiRequestError } from '@/shared/http/public-api-request'
import AppPageHeader from '@/shared/ui/AppPageHeader.vue'
import type { ContentApi } from '../../data/content-api'
import type { ContentArticleCard } from '../../domain/content'
import DiscoverVideoCard from '../discover/DiscoverVideoCard.vue'
import AuthorAvatar from '../shared/AuthorAvatar.vue'

const props = defineProps<{ api: Pick<ContentApi, 'loadAuthorVideos'>; videoId: string; cityCode: string }>()
const emit = defineEmits<{ back: []; open: [videoId: string] }>()
const works = ref<ContentArticleCard[]>([])
const author = computed(() => works.value[0]?.author)
const total = ref(0)
const more = ref(true)
const tab = ref<'全部作品' | '视频'>('全部作品')
function noArticles() { uni.showToast({ title: '作者资讯暂无接口', icon: 'none' }) }
const state = ref<'loading' | 'ready' | 'missing' | 'error'>('loading')
let page = 0
let revision = 0

async function load(reset = false): Promise<void> {
  if (!props.videoId || !props.cityCode) {
    state.value = 'missing'
    return
  }
  if (!reset && (state.value === 'loading' || !more.value)) return
  const request = ++revision
  state.value = 'loading'
  try {
    const next = reset ? 1 : page + 1
    const result = await props.api.loadAuthorVideos(props.videoId, props.cityCode, next, 12)
    if (request !== revision) return
    const items = reset ? [] : works.value
    const known = new Set(items.map(item => item.articleId))
    works.value = [...items, ...result.items.filter(item => !known.has(item.articleId))]
    page = next
    total.value = result.total
    more.value = result.hasMore
    state.value = works.value.length ? 'ready' : 'missing'
  } catch (error) {
    if (request !== revision) return
    const missing = error instanceof ApiRequestError && (error.status === 404 || error.status === 400)
    if (reset || missing) works.value = []
    state.value = missing ? 'missing' : 'error'
  }
}

onMounted(() => { void load(true) })
defineExpose({ load })
</script>

<template>
  <view class="author">
    <AppPageHeader plain centered title="作者主页" test-id="video-author" @back="emit('back')" />
    <view v-if="author" class="author__profile">
      <AuthorAvatar class="author__avatar" :author="author" />
      <view class="author__info">
        <text class="author__name" data-testid="video-author-name">{{ author.name }}</text>
        <text v-if="author.bio" class="author__bio" data-testid="video-author-bio">{{ author.bio }}</text>
        <text class="author__count">同城公开作品 · {{ total }} 条视频</text>
      </view>
      <PersonalFollow v-if="author.kind === 'USER'" />
    </view>
    <view v-if="author" class="author-tabs">
      <button class="author-tab" :class="{ selected: tab === '全部作品' }" @tap="tab = '全部作品'">全部作品</button>
      <button class="author-tab" :class="{ selected: tab === '视频' }" @tap="tab = '视频'">视频</button>
      <button class="author-tab" @tap="noArticles">资讯</button>
    </view>
    <view v-if="works.length" class="author__grid">
      <view v-for="work in works" :key="work.articleId" :data-testid="`video-author-work-${work.articleId}`">
        <DiscoverVideoCard :card="work" @open="emit('open', work.articleId)" />
      </view>
    </view>
    <view v-if="state === 'missing'" class="author__status" data-testid="video-author-missing">
      <text>视频已下架或在当前城市不可见</text>
      <button @click="emit('back')">返回</button>
    </view>
    <view v-else-if="state === 'error'" class="author__status">
      <text>作品加载失败</text>
      <button @click="load(!works.length)">重新加载</button>
    </view>
    <view v-else-if="state === 'loading'" class="author__status">正在加载作品…</view>
    <view v-else-if="more" class="author__status"><button @click="load()">加载更多</button></view>
  </view>
</template>

<style scoped>
.author {
  min-height: 100vh;
  box-sizing: border-box;
  padding-bottom: calc(20px + env(safe-area-inset-bottom));
  color: #202c42;
  background: #f7f8fa;
}
.author__profile {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 18px 20px 24px;
  background: #fff;
}
.author__avatar {
  width: 60px;
  height: 60px;
  border-radius: 50%;
  background: #ff6a00;
  color: #fff;
  text-align: center;
  font-size: 25px;
  line-height: 60px;
}
.author__info { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.author__name { display: block; font-size: 20px; font-weight: 700; }
.author__bio { display: block; margin-top: 6px; font-size: 14px; line-height: 21px; white-space: pre-wrap; }
.author__count { display: block; margin-top: 5px; color: #626f82; font-size: 13px; }
.author__grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  padding: 12px;
}
.author__status { padding: 20px; text-align: center; color: #626f82; font-size: 14px; }
.author__status button {
  margin: 12px auto 0;
  width: 124px;
  border-radius: 24px;
  font-size: 15px;
  line-height: 44px;
  color: #ba470b;
  background: #fff0e3;
}
.author__status button::after { border: 0; }
.author-tabs { display:flex; align-items:center; padding:6px 12px; gap:16px }
.author-tab { font-size:15px; padding:0 6px; margin:0; color:#707883; background:transparent; line-height:42px }
.author-tab::after { border:0 }
.author-tabs .selected { font-weight:700; color:#222; border-bottom:3px solid #ff6a00 }
</style>
