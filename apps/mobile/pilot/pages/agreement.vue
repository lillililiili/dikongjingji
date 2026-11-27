<script setup lang="ts">
import { onLoad } from '@dcloudio/uni-app'
import { ref } from 'vue'
import UniIcons from '@dcloudio/uni-ui/lib/uni-icons/uni-icons.vue'
import { getAgreement } from '../../src/features/pilot/pilot-api'
import { ApiRequestError } from '../../src/features/inspection/data/service-flow/uni-booking-http-client'
import { AGREEMENT_DOCUMENTS, type PublishedAgreement } from '../../src/features/settings/domain/agreement'
const doc = ref<'USER_AGREEMENT' | 'PRIVACY_POLICY'>('USER_AGREEMENT')
const agreement = ref<PublishedAgreement | null>(null),
  error = ref(''),
  loading = ref(false),
  unpublished = ref(false)
async function load() {
  loading.value = true
  error.value = ''
  unpublished.value = false
  agreement.value = null
  try {
    agreement.value = await getAgreement(doc.value)
  } catch (e) {
    if (e instanceof ApiRequestError && e.status === 404) {
      unpublished.value = true
    } else {
      error.value = e instanceof Error ? e.message : '协议加载失败'
    }
  } finally {
    loading.value = false
  }
}
onLoad((q) => {
  doc.value = q?.doc === 'PRIVACY_POLICY' ? 'PRIVACY_POLICY' : 'USER_AGREEMENT'
  void load()
})
</script>
<template>
  <view class="work">
    <view class="document">
      <view class="document-head">
        <view class="document-icon" aria-hidden="true">
          <UniIcons :type="doc === 'PRIVACY_POLICY' ? 'locked' : 'list'" :size="23" color="#00776b" />
        </view>
        <text class="document-title">{{ agreement?.title || AGREEMENT_DOCUMENTS[doc].title }}</text>
        <view v-if="agreement" class="metadata">
          <text>版本 {{ agreement.version }}</text>
          <text>发布于 {{ agreement.publishedOn }}</text>
        </view>
      </view>
      <view v-if="loading" class="document-body" role="status">正在读取协议…</view>
      <view v-else-if="unpublished || error" class="document-body">
        <text v-if="unpublished" class="section-body" role="status">协议尚未发布，请稍后查看。</text>
        <text v-else class="error" role="alert">{{ error }}</text>
        <button role="button" tabindex="0" class="link retry" @click="load">重新加载</button>
      </view>
      <view v-else-if="agreement" class="document-body">
        <view v-for="section in agreement.sections" :key="section.title" class="document-section">
          <text class="section-title">{{ section.title }}</text>
          <text class="section-body">{{ section.body }}</text>
        </view>
        <text v-if="!agreement.sections.length" class="section-body">暂无已发布的协议正文。</text>
      </view>
    </view>
  </view>
</template>
<style scoped>
.document {
  border: 1px solid var(--pilot-line);
  border-radius: 18px;
  background: #fff;
  overflow: hidden;
  overflow-wrap: anywhere;
}
.document-head {
  padding: 22px 20px 19px;
  background: var(--pilot-soft);
  border-bottom: 1px solid var(--pilot-line);
}
.document-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  background: #fff;
  border-radius: 11px;
  margin-bottom: 11px;
}
.document-title { display: block; color: var(--pilot-ink); font-size: 25px; font-weight: 750; line-height: 1.35; }
.metadata {
  display: flex;
  flex-wrap: wrap;
  gap: 3px 15px;
  margin-top: 10px;
  color: var(--pilot-muted);
  font-size: 13px;
  line-height: 1.5;
}
.document-body { padding: 22px 20px; }
.retry { width: fit-content; margin-top: 10px; }
.document-section + .document-section { margin-top: 24px; }
.section-title {
  display: block;
  font-size: 17px;
  font-weight: 700;
  color: var(--pilot-ink);
  line-height: 1.5;
  margin-bottom: 6px;
}
.section-body { display: block; color: #354d50; font-size: 15px; line-height: 1.85; white-space: pre-line; }
</style>
