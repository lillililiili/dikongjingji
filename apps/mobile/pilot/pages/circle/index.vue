<script setup lang="ts">
import { useCircleTab } from '../../use-circle-tab'
import { ref } from 'vue'
import { onShow, onHide, onReachBottom } from '@dcloudio/uni-app'
import CircleFeed from '../../../src/features/circle/CircleFeed.vue'
useCircleTab()
const active = ref(true)
const feed = ref<InstanceType<typeof CircleFeed>>()
onReachBottom(() => { void feed.value?.loadMore() })
onShow(() => { active.value = true })
onHide(() => { active.value = false })
</script>
<template><CircleFeed ref="feed" :active="active" /></template>
