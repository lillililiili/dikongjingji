<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { http } from '@/core/http'
import PageSection from '@/core/ui/PageSection.vue'
import ConversationThread from '@/features/support-desk/ConversationThread.vue'
import { createSupportDeskApi } from '@/features/support-desk/support-desk-api'

const route = useRoute()
const router = useRouter()
const api = createSupportDeskApi(http, 'platform')
const conversationId = computed(() => String(route.params.conversationId ?? ''))
</script>

<template>
  <PageSection
    title="回复客户"
    description="客户在 App 中看到的回复方为「平台客服」。"
  >
    <template #actions>
      <el-button @click="router.push({ name: 'support-conversations' })">返回会话列表</el-button>
    </template>
    <ConversationThread :key="conversationId" :api="api" :conversation-id="conversationId" />
  </PageSection>
</template>
