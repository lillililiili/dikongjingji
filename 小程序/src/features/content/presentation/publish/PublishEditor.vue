<script setup lang="ts">
import { computed, ref } from 'vue'

import LineIcon from '@/shared/ui/LineIcon.vue'
import { MAX_KNOWLEDGE_BODY, MAX_KNOWLEDGE_TITLE } from '../../application/knowledge-publish'
import {
  CONTENT_VISIBILITY_OPTIONS,
  PUBLISH_CAPTION_MAX,
  PUBLISH_TITLE_MAX,
  visibilityLabel,
  type ContentVisibility,
} from '../../application/video-publish'
import CreatorHeader from './CreatorHeader.vue'

// Both composers share the editing surface. Media, validation and sending stay with their own page.
const props = withDefaults(
  defineProps<{
    kind: 'video' | 'knowledge'
    city: string
    visibility?: ContentVisibility
    citySelectable?: boolean
    pending: string
    progress?: number
    problem: string
    retry: boolean
  }>(),
  {
    visibility: 'PUBLIC',
    citySelectable: true,
  },
)
const title = defineModel<string>('title', { required: true })
const body = defineModel<string>('body', { required: true })
const emit = defineEmits<{
  back: []
  mine: []
  publish: []
  'pick-city': []
  'update:visibility': [value: ContentVisibility]
}>()

const visibilitySheetOpen = ref(false)
const video = props.kind === 'video'
const root = video ? 'video-publish' : 'knowledge-write'
const field = video ? 'video-publish' : 'knowledge'
const titleLimit = video ? PUBLISH_TITLE_MAX : MAX_KNOWLEDGE_TITLE
const bodyLimit = video ? PUBLISH_CAPTION_MAX : MAX_KNOWLEDGE_BODY
const titleCount = computed(() => Array.from(title.value.trim()).length)
const bodyCount = computed(() => Array.from(body.value.trim()).length)
const currentVisibilityText = computed(() => visibilityLabel(props.visibility))

function onPickCity(): void {
  if (props.pending || !props.citySelectable) return
  emit('pick-city')
}

function openVisibilitySheet(): void {
  if (props.pending) return
  visibilitySheetOpen.value = true
}

function chooseVisibility(next: ContentVisibility): void {
  visibilitySheetOpen.value = false
  if (next !== props.visibility) emit('update:visibility', next)
}
</script>

<template>
  <view class="editor" :data-testid="root">
    <CreatorHeader :title="video ? '发布视频' : '写资讯'" :test-id="root" @back="!pending && emit('back')">
      <button role="button" class="editor__mine" :data-testid="field + '-mine'" :disabled="!!pending" @click="emit('mine')">我的发布</button>
    </CreatorHeader>

    <view class="editor__canvas">
      <view class="editor__media"><slot /></view>
      <slot name="photos" />
      <view class="editor__headline">
        <input
          v-model="title"
          :data-testid="field + '-title'"
          :aria-label="video ? '视频标题' : '资讯标题'"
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
        :aria-label="video ? '视频简介（选填）' : '资讯正文'"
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
      <button
        role="button"
        class="editor__row"
        :data-testid="field + '-city'"
        :disabled="!!pending || !citySelectable"
        @click="onPickCity"
      >
        <LineIcon name="location" :size="21" color="#393b43" />
        <text class="editor__row-label">发布城市</text>
        <text :class="['editor__value', { 'editor__alert': !city }]">{{ city || '选择发布城市' }}</text>
        <LineIcon v-if="citySelectable" name="chevronRight" :size="16" color="#9aa0aa" />
      </button>
      <button
        role="button"
        class="editor__row"
        :data-testid="field + '-visibility'"
        :disabled="!!pending"
        @click="openVisibilitySheet"
      >
        <LineIcon d="M2 12s3.7-7 10-7 10 7 10 7-3.7 7-10 7S2 12 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z" :size="21" color="#393b43" />
        <text class="editor__row-label">可见范围</text>
        <text class="editor__value">{{ currentVisibilityText }}</text>
        <LineIcon name="chevronRight" :size="16" color="#9aa0aa" />
      </button>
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

    <view v-if="visibilitySheetOpen" class="editor__sheet-mask" @click.self="visibilitySheetOpen = false">
      <view class="editor__sheet" role="dialog" aria-label="可见范围" :data-testid="field + '-visibility-sheet'">
        <view class="editor__sheet-head">
          <text class="editor__sheet-title">设置可见范围</text>
          <button role="button" class="editor__sheet-close" aria-label="关闭" @click="visibilitySheetOpen = false">
            <LineIcon name="close" :size="18" color="#6d6f77" />
          </button>
        </view>
        <button
          v-for="option in CONTENT_VISIBILITY_OPTIONS"
          :key="option.value"
          role="radio"
          :aria-checked="visibility === option.value"
          class="editor__sheet-option"
          :class="{ 'editor__sheet-option--active': visibility === option.value }"
          :data-testid="field + '-visibility-' + option.value.toLowerCase()"
          @click="chooseVisibility(option.value)"
        >
          <view class="editor__sheet-copy">
            <text class="editor__sheet-option-title">{{ option.label }}</text>
            <text class="editor__sheet-option-desc">{{ option.description }}</text>
          </view>
          <LineIcon v-if="visibility === option.value" name="check" :size="18" color="#fb5a09" :stroke-width="2.4" />
        </button>
      </view>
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
button { padding: 0; margin: 0; line-height: 1.4; background: transparent; color: inherit; }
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
  width: 100%;
  align-items: center;
  gap: 10px;
  min-height: 54px;
  font-size: 15px;
  text-align: left;
  border-bottom: 1px solid #f1f1f2;
  border-radius: 0;
}
.editor__row:active { background: #f8f9fb; }
.editor__row[disabled] { opacity: 0.65; background: transparent; }
.editor__row-label { color: #1d2026; flex: none; }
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
.editor__sheet-mask {
  position: fixed;
  z-index: 90;
  inset: 0;
  display: flex;
  align-items: flex-end;
  background: rgba(13, 22, 37, 0.45);
}
.editor__sheet {
  width: 100%;
  padding: 16px 20px calc(22px + env(safe-area-inset-bottom));
  border-radius: 20px 20px 0 0;
  background: #fff;
  box-sizing: border-box;
}
.editor__sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}
.editor__sheet-title {
  font-size: 17px;
  font-weight: 600;
  color: #1d2026;
}
.editor__sheet-close {
  display: flex;
  width: 36px;
  height: 36px;
  align-items: center;
  justify-content: center;
}
.editor__sheet-option {
  display: flex;
  width: 100%;
  padding: 14px 12px;
  margin-top: 8px;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  border: 1px solid #eceef2;
  border-radius: 12px;
  text-align: left;
  box-sizing: border-box;
}
.editor__sheet-option--active {
  border-color: #ffbc93;
  background: #fff7f1;
}
.editor__sheet-copy {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 4px;
}
.editor__sheet-option-title {
  font-size: 15px;
  font-weight: 600;
  color: #1d2026;
}
.editor__sheet-option-desc {
  font-size: 12px;
  line-height: 17px;
  color: #6d6f77;
}
@media (max-height: 700px) {
  .editor__canvas { padding-top: 6px; }
  .editor__headline { min-height: 50px; }
  .editor__canvas textarea { min-height: 94px; }
  .editor__row { min-height: 48px; }
}
</style>
