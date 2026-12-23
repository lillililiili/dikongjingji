<script setup lang="ts">
import { computed } from 'vue'

import LineIcon from '@/shared/ui/LineIcon.vue'
import { MAX_KNOWLEDGE_BODY, MAX_KNOWLEDGE_TITLE } from '../../application/knowledge-publish'
import { PUBLISH_CAPTION_MAX, PUBLISH_TITLE_MAX } from '../../application/video-publish'
import CreatorHeader from './CreatorHeader.vue'

// Both composers share the editing surface. Media, validation and sending stay with their own page.
const props = defineProps<{
  kind: 'video' | 'knowledge'
  city: string
  pending: string
  progress?: number
  problem: string
  retry: boolean
}>()
const title = defineModel<string>('title', { required: true })
const body = defineModel<string>('body', { required: true })
const emit = defineEmits<{ back: []; mine: []; publish: [] }>()
const video = props.kind === 'video'
const root = video ? 'video-publish' : 'knowledge-write'
const field = video ? 'video-publish' : 'knowledge'
const titleLimit = video ? PUBLISH_TITLE_MAX : MAX_KNOWLEDGE_TITLE
const bodyLimit = video ? PUBLISH_CAPTION_MAX : MAX_KNOWLEDGE_BODY
const titleCount = computed(() => Array.from(title.value.trim()).length)
const bodyCount = computed(() => Array.from(body.value.trim()).length)
</script>

<template>
  <view class="editor" :data-testid="root">
    <CreatorHeader :title="video ? '发布视频' : '写知识'" :test-id="root" @back="!pending && emit('back')">
      <button role="button" class="editor__mine" :data-testid="field + '-mine'" :disabled="!!pending" @click="emit('mine')">我的发布</button>
    </CreatorHeader>

    <view class="editor__canvas">
      <view class="editor__media"><slot /></view>
      <slot name="photos" />
      <view class="editor__headline">
        <input
          v-model="title"
          :data-testid="field + '-title'"
          :aria-label="video ? '视频标题' : '知识标题'"
          placeholder="添加标题"
          placeholder-style="color:#868990; font-weight:600;"
          :maxlength="video ? titleLimit + 10 : titleLimit"
          :disabled="!!pending"
        />
        <text :class="['editor__count', { 'editor__alert': titleCount > titleLimit }]">{{ titleCount }}/{{ titleLimit }}</text>
      </view>
      <textarea
        v-model="body"
        :data-testid="video ? 'video-publish-caption' : 'knowledge-body'"
        :aria-label="video ? '视频简介（选填）' : '知识正文'"
        :placeholder="video ? '聊聊这段视频背后的故事（选填）' : '分享你的经验、操作步骤或实用技巧…'"
        placeholder-style="color:#85878e; font-weight:400;"
        :maxlength="video ? bodyLimit + 20 : bodyLimit"
        :disabled="!!pending"
        auto-height
        :cursor-spacing="140"
      />
      <text :class="['editor__count', 'editor__word-count', { 'editor__alert': bodyCount > bodyLimit }]">{{ bodyCount }}/{{ bodyLimit }}</text>
    </view>

    <view class="editor__details">
      <view class="editor__row">
        <LineIcon name="location" :size="21" color="#393b43" />
        <text>发布城市</text>
        <text :class="['editor__value', { 'editor__alert': !city }]">{{ city || '请先回发现页选择城市' }}</text>
      </view>
      <view class="editor__row">
        <LineIcon d="M2 12s3.7-7 10-7 10 7 10 7-3.7 7-10 7S2 12 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z" :size="21" color="#393b43" />
        <text>可见范围</text>
        <text class="editor__value">{{ video ? '审核通过后自动在同城公开' : '审核通过后同城公开' }}</text>
      </view>
    </view>

    <view class="editor__footer">
      <text v-if="problem" role="alert" :data-testid="field + '-error'" class="editor__notice editor__alert">{{ problem }}</text>
      <text v-else-if="!pending" class="editor__notice">请勿发布广告、联系方式、他人隐私或违法内容</text>
      <view v-if="progress != null" class="editor__progress" role="progressbar" aria-valuemin="0" aria-valuemax="100"
            :aria-valuenow="progress" :aria-label="pending" :data-testid="field + '-progress'">
        <view class="editor__fill" :style="{ width: progress + '%' }" />
      </view>
      <button role="button" class="editor__publish" :data-testid="field + '-submit'" :disabled="!!pending || !city" @click="emit('publish')">
        {{ pending || (retry ? '重新发布' : '发布') }}
      </button>
    </view>
  </view>
</template>

<style scoped>
.editor {
  color: #1d2026;
  background: #fff;
  box-sizing: border-box;
  min-height: 100vh;
  padding-bottom: calc(134px + env(safe-area-inset-bottom));
}
button { padding: 0; margin: 0; line-height: 1.4; background: transparent; }
button::after { border: none; }
.editor__mine[disabled] { background: transparent; color: #85878e; }
.editor__mine { color: #393a41; padding: 0 10px; font-size: 14px; line-height: 44px; }
.editor__canvas { padding: 14px 36rpx 0; }
.editor__media { display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr); gap: 12px; }
.editor__headline {
  margin-top: 10px;
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 58px;
  border-bottom: 1px solid #efeff1;
}
.editor__headline input {
  min-width: 0;
  flex: 1;
  font-size: 19px;
  font-weight: 600;
  height: 48px;
  color: #1d2026;
}
.editor__count {
  flex: none;
  color: #777a83;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.editor__canvas textarea {
  display: block;
  width: 100%;
  min-height: clamp(122px, 20vh, 192px);
  margin-top: 16px;
  font-size: 16px;
  line-height: 1.7;
  color: #25262a;
}
.editor__word-count { display: block; padding: 10px 0 15px; text-align: right; }
.editor__details { padding: 0 36rpx; border-top: 8px solid #f7f7f8; }
.editor__row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 54px;
  font-size: 15px;
  border-bottom: 1px solid #f1f1f2;
}
.editor__value { margin-left: auto; text-align: right; font-size: 14px; color: #6d6f77; }
.editor__footer {
  position: fixed;
  z-index: 5;
  inset: auto 0 0;
  padding: 10px 36rpx calc(14px + env(safe-area-inset-bottom));
  background: #fff;
}
.editor__notice { display: block; color: #73767f; font-size: 12px; line-height: 18px; text-align: center; margin-bottom: 10px; }
.editor__alert { color: #ba361d; }
.editor__progress { height: 4px; background: #ffe8d5; border-radius: 4px; margin-bottom: 12px; overflow: hidden; }
.editor__fill { height: 100%; background: #ff650b; }
.editor__publish {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  background: #fb5a09;
  color: white;
  height: 48px;
  font-size: 17px;
  font-weight: 600;
  border-radius: 24px;
}
.editor__publish[disabled] { background: #fff0e6; color: #a54309; }
.editor__publish:active { background: #df4f08; }
@media (max-height: 700px) {
  .editor__canvas { padding-top: 6px; }
  .editor__headline { min-height: 50px; }
  .editor__canvas textarea { min-height: 94px; }
  .editor__row { min-height: 48px; }
}
</style>
