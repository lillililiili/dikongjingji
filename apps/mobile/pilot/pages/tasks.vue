<script setup lang="ts">
import { useCircleTab } from '../use-circle-tab'
import { onHide, onShow, onReady, onUnload, onPullDownRefresh, onReachBottom } from '@dcloudio/uni-app'
import { ref } from 'vue'
import PilotList from '../../src/features/pilot/PilotList.vue'
useCircleTab()
const list = ref<InstanceType<typeof PilotList>>()
let ready = false
onReady(() => {
  ready = true
  void list.value?.activate()
})
onShow(() => {
  if (ready) void list.value?.activate()
})
onPullDownRefresh(() => void list.value?.load())
onHide(() => list.value?.deactivate())
onUnload(() => list.value?.deactivate())
onReachBottom(() => void list.value?.load(true))
</script>
<template><PilotList ref="list" scope="MINE" /></template>
