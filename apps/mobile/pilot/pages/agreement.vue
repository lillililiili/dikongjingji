<script setup lang="ts">
import { onLoad } from '@dcloudio/uni-app'
import { ref } from 'vue'
import { getAgreement } from '../../src/features/pilot/pilot-api'
import type { PublishedAgreement } from '../../src/features/settings/domain/agreement'
const doc = ref<'USER_AGREEMENT' | 'PRIVACY_POLICY'>('USER_AGREEMENT')
const agreement = ref<PublishedAgreement | null>(null),
  error = ref(''),
  loading = ref(false)
async function load() {
  loading.value = true
  error.value = ''
  try {
    agreement.value = await getAgreement(doc.value)
  } catch (e) {
    error.value = e instanceof Error ? e.message : '协议加载失败'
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
    <view v-if="loading" class="empty">正在读取协议…</view>
    <view v-else-if="error" class="card">
      <text class="error">{{ error }}</text>
      <button role="button" tabindex="0" class="link" @click="load">重新加载</button>
    </view>
    <view v-else-if="agreement" class="card">
      <text class="title">{{ agreement.title }}</text>
      <text class="small">{{ agreement.version }} · {{ agreement.publishedOn }}</text>
      <view v-for="section in agreement.sections" :key="section.title" class="srmsg">
        <text class="label">{{ section.title }}</text>
        {{ section.body }}
      </view>
    </view>
  </view>
</template>
