<script setup lang="ts">
import { ref } from 'vue'
import { onLoad, onShow, onHide } from '@dcloudio/uni-app'
import CrewRequest from '../../features/circle/CrewRequest.vue'
import { CREW_PREVIEW_ENABLED } from '../../features/circle/application/circle-preview'

const args = ref<Record<string,string>>()
const active = ref(true)
const refresh = ref(0)
onLoad(query => { args.value = query || {} })
onShow(() => { active.value = true; refresh.value++ })
onHide(() => { active.value = false })
</script>
<template>
  <CrewRequest v-if="args && CREW_PREVIEW_ENABLED" :args="args" :refresh="refresh" :active="active" />
  <view v-else-if="!CREW_PREVIEW_ENABLED">作业邀请暂未开放</view>
</template>
