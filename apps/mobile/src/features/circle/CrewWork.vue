<script setup lang="ts">
import CrewPanel from './CrewPanel.vue'
import {back,pilot} from './circle'
defineProps<{active:boolean;refresh:number;args:Record<string,string>}>()
</script>
<template><view class="work"><view class="top"><text class="arrow" aria-label="返回" @click="back">‹</text>{{pilot?'主飞手安排':'作业邀请'}}</view>
<view class="desc">{{pilot?'确认档期后由服务商排期。已排期的作业可在「我的任务」查看。':'查看服务商的人员安排。更换主飞手时，需要你在此确认。'}}</view>
<CrewPanel list :active="active" :refresh="refresh" /></view></template>
<style scoped>.work{padding:0 14px 30px;box-sizing:border-box;min-height:100vh;background:#f4f6f9;color:#162336}.top{padding-top:var(--status-bar-height,0px);position:sticky;top:0;z-index:3;margin:0 -14px;text-align:center;font-size:18px;font-weight:700;line-height:54px;background:white}.arrow{position:absolute;left:0;width:48px;font-size:31px;font-weight:400}.desc{padding:16px 5px;line-height:1.6;color:#606d80;font-size:13px}</style>
