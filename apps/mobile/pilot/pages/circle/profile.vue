<script setup lang="ts">
import { ref } from 'vue'
import { onLoad, onShow, onHide } from '@dcloudio/uni-app'
import CirclePage from '../../../src/features/circle/CirclePage.vue'
const args = ref<Record<string, string>>()
const active = ref(true)
onLoad(query => { args.value = query || {} })
onShow(() => { active.value = true })
onHide(() => { active.value = false })
</script>
<template><CirclePage v-if="args" page="profile" :args="args" :active="active" /></template>
