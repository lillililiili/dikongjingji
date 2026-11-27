<script setup lang="ts">
import { onShow, onReady, onPullDownRefresh, onReachBottom } from '@dcloudio/uni-app'
import { ref } from 'vue'
import PilotList from '../../src/features/pilot/PilotList.vue'
const list = ref<InstanceType<typeof PilotList>>()
let ready = false
onReady(() => {
  ready = true
  void list.value?.load()
})
onShow(() => {
  if (ready) void list.value?.load()
})
onPullDownRefresh(() => void list.value?.load())
onReachBottom(() => void list.value?.load(true))
</script>
<template><PilotList ref="list" scope="MINE" /></template>
