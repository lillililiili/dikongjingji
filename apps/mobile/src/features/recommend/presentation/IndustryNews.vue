<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { openDiscover } from '@/app-shell/navigation/discover-entry'
import { newsLabel } from '@/features/content/application/content-view'
import { contentApi } from '@/features/content/data/content-api-client'
import type { ContentArticleCard } from '@/features/content/domain/content'
import { buildContentArticleUrl } from '@/features/content/navigation/content-routes'
import { PLATFORM_PREVIEW_ENABLED } from '@/features/platform/application/platform-preview'
import LineIcon from '@/shared/ui/LineIcon.vue'

const props = defineProps<{ city: string; active: boolean }>()
const articles = ref<ContentArticleCard[]>([])
const headline = computed(() => articles.value.find(article => article.coverImage))
const briefs = computed(() => articles.value.filter(article => article.articleId !== headline.value?.articleId))
const failed = ref(false)
let revision = 0

async function load() {
  const version = ++revision
  failed.value = false
  if (!props.active || !props.city) return
  try {
    const page = await contentApi.loadFeed('KNOWLEDGE', props.city, 1, 6, undefined, undefined, {
      spotlight: PLATFORM_PREVIEW_ENABLED ? 'PREVIEW' : 'LIVE',
    })
    if (version !== revision) return
    articles.value = page.items.filter(item => item.kind !== 'VIDEO' && !item.sponsored
      && (!item.sample || PLATFORM_PREVIEW_ENABLED) && (!item.cityCode || item.cityCode === props.city)).slice(0, 6)
  } catch {
    if (version !== revision) return
    articles.value = []
    failed.value = true
  }
}
watch(() => props.city, () => { articles.value = [] })
watch([() => props.city, () => props.active], load, { immediate: true })

function open(article: ContentArticleCard) {
  uni.navigateTo({ url: buildContentArticleUrl(article.articleId, props.city) })
}
</script>
<template>
 <view v-if="articles.length" class="news">
  <view class="news-title">行业聚焦<button data-testid="home-news-more" @click="openDiscover('KNOWLEDGE')">更多资讯 <LineIcon name="chevronRight" :size="13" color="#737b85"/></button></view>
  <button v-if="headline" class="story lead" data-testid="home-news-headline" @click="open(headline)">
   <image v-if="headline.coverImage" :src="headline.coverImage.url" :alt="headline.coverImage.alt" mode="aspectFill" class="thumb"/>
   <view class="caption">
    <text class="kicker">{{ headline.newsCategory ? newsLabel(headline.newsCategory) : '科技选读' }}</text>
    <text class="story-title">{{ headline.title }}</text>
    <text class="meta">{{[headline.author.name,headline.publishedAt?.slice(5,10)].filter(Boolean).join(' · ')}}</text>
   </view>
  </button>
  <button v-for="entry in briefs" :key="entry.articleId" class="story brief" data-testid="home-news-brief" @click="open(entry)">
   <text class="brief-title">{{entry.title}}</text>
   <LineIcon name="chevronRight" :size="14" color="#8993a1"/>
  </button>
 </view>
 <button v-else-if="failed" class="retry" @click="load">行业聚焦加载失败，点击重试</button>
</template>
<style scoped>
.retry { background: white; color: #a43d10; font-size: 13px; min-height: 44px; }
.news{border-top:7px solid #f6f7fa;border-bottom:7px solid #f6f7fa;margin:0 -16px;padding:8px 16px;color:#151b25}
.news button{font-family:inherit;background:none;padding:0;margin:0;border-radius:0;line-height:1.4;color:inherit;text-align:left;border:0}
.news button::after{border:0}
.news-title{display:flex;align-items:center;justify-content:space-between;font-weight:720;font-size:18px;margin-bottom:5px}
.news-title button{min-height:42px;font-size:12px;color:#576478;display:flex;align-items:center;gap:3px}
.news .story{position:relative;display:flex;align-items:center;flex-direction:row-reverse;width:100%;gap:14px;padding:14px 0;border-bottom:1px solid #ecedf1}
.thumb{height:80px;width:31%;border-radius:10px;flex:none;background:#e9edf3}
.caption{flex:1;min-width:0;display:flex;flex-direction:column;text-align:left;align-items:flex-start;gap:10px}
.story-title{font-size:16px;font-weight:620;line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.kicker{font-size:11px;color:#d54f00;font-weight:650;letter-spacing:.4px}
.meta{font-size:12px;color:#737d89;overflow:hidden;white-space:nowrap;max-width:100%;text-overflow:ellipsis}
.news .lead{padding:0;border:none;margin-bottom:12px}
.lead .thumb{width:37%;height:101px;border-radius:12px}
.lead .caption{gap:6px}
.news .brief{justify-content:space-between;flex-direction:row;border-top:1px solid #eff0f4;border-bottom:none;min-height:46px;padding:11px 0;font-size:14px;line-height:1.55}
.brief-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.news button:focus-visible{outline:2px solid #bd470e;outline-offset:-2px}
</style>
