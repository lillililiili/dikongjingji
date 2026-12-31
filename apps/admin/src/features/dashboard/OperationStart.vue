<script setup lang="ts">
import { computed } from 'vue'
import { ArrowRight, Reading, Picture, Calendar, VideoCamera, Goods } from '@element-plus/icons-vue'
import { useInjectedPendingNotices } from '@/features/ops-notices/pending-notices'

const pending = useInjectedPendingNotices()
const queues = computed(() => (pending?.allItems.value ?? []).map(item => ({
  path: item.to,
  label: item.label,
  n: pending?.counts.value ? item.count : undefined,
})))

function refresh() {
  void pending?.refresh()
}
defineExpose({ refresh })
</script>
<template>
<section class="daily" aria-label="运营工作">
  <div class="inbox">
    <h2>运营待办</h2>
    <div class="jobs">
      <router-link v-for="q in queues" :key="q.path" :to="q.path" :class="{open:q.n}">
        <strong>{{ q.n ?? '—' }}</strong><span>{{ q.label }}</span><el-icon v-if="q.n"><ArrowRight/></el-icon>
      </router-link>
    </div>
  </div>
  <div v-if="pending?.failed.value" class="warn">部分待办未更新 <el-button link type="primary" @click="refresh" :loading="pending?.loading.value">重新加载</el-button></div>
  <nav class="links" aria-label="常用操作">
    <h2>常用操作</h2>
    <router-link to="/home-carousel"><el-icon><Picture/></el-icon>管理首页轮播</router-link>
    <router-link to="/home-carousel/new"><el-icon><Calendar/></el-icon>新增轮播</router-link>
    <router-link to="/content/articles/new"><el-icon><Reading/></el-icon>发布图文</router-link>
    <router-link to="/content/videos/new"><el-icon><VideoCamera/></el-icon>发布视频</router-link>
    <router-link to="/catalog/products"><el-icon><Goods/></el-icon>管理商品</router-link>
  </nav>
</section>
</template>
<style scoped>
.daily{margin-bottom:14px;background:white;border:1px solid var(--admin-border);border-radius:10px;padding:0 20px;color:var(--admin-heading)}
.inbox,.links{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
h2{font-size:15px;margin:0;flex:0 0 88px}
.jobs{flex:1;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));padding:9px 0;gap:5px}
.daily a{display:flex;align-items:center;gap:9px;text-decoration:none;color:var(--admin-text-secondary);font-size:14px;border-radius:6px;padding:10px;white-space:nowrap}
.jobs a.open{color:var(--admin-heading)}
.jobs strong{font:650 23px/1.2 'Segoe UI',sans-serif}
.jobs .open strong,.links .el-icon{color:var(--el-color-primary)}
.jobs .el-icon{font-size:12px;color:#7187a3}
.links{border-top:1px solid var(--admin-border);padding:7px 0;gap:4px 12px}
.links a{flex:1;color:var(--admin-text);padding-block:8px}
.links .el-icon{font-size:17px}
.daily a:hover,.daily a:focus-visible{background:var(--el-color-primary-light-9);color:var(--el-color-primary)}
.warn{padding-bottom:10px;color:#9c4b0d}
@media(max-width:1300px){.daily{padding-inline:14px}.daily a{font-size:13px;gap:5px;padding-inline:5px}h2{flex-basis:68px}.jobs strong{font-size:20px}.links,.inbox{gap:5px}}
@media(max-width:1050px){h2{flex-basis:100%;padding-top:10px}.jobs{padding-top:0}.jobs .el-icon{display:none}.links h2{display:none}}
@media(max-width:760px){.jobs{grid-template-columns:repeat(auto-fit,minmax(130px,1fr))}.links a{flex:1 0 125px}}
</style>
