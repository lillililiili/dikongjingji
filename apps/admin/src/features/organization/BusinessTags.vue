<script setup lang="ts">
import { BUSINESS_STATUS, BUSINESS_TYPES } from '@/core/auth/business'
import type { OpsOrganization } from './organization-api'
defineProps<{ org: OpsOrganization }>()
</script>

<template>
  <div class="identities" data-testid="business-identities">
    <template v-for="item in BUSINESS_TYPES" :key="item.kind">
      <template v-for="entry in org.businessIdentities?.filter(b => b.kind === item.kind)" :key="entry.kind">
        <span class="tag" :style="{ color: item.color, backgroundColor: item.background }" :title="entry.reason || item.hint">
          {{ item.label }}<template v-if="entry.status !== 'ACTIVE'"> · {{ entry.status === 'PENDING' && !org.qualificationReviewedAt ? '待资质' : BUSINESS_STATUS[entry.status] }}</template>
        </span>
      </template>
    </template>
    <span v-if="org.type === 'PROVIDER' && !org.businessIdentities?.length" class="muted">待确认经营身份</span>
    <span v-if="org.procurementEnabled" class="tag">企业采购</span>
    <span v-else-if="org.type === 'CUSTOMER'" class="muted">企业客户 · 待开通采购</span>
  </div>
</template>

<style scoped>
.identities { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.tag { border-radius: 4px; padding: 1px 7px; font-size: 13px; line-height: 23px; color: #47566b; background: #eef1f5; }
.muted { font-size: 13px; color: var(--el-text-color-secondary); }
</style>
