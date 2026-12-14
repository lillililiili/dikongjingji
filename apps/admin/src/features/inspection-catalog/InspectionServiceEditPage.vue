<script setup lang="ts">
/**
 * 一项巡检服务的编辑：新建（/inspection-services/new，保存后是未上架）或修改；上架、下架。
 * 整份提交（带版本号），已上架的服务改完也要齐全；缺必填项时后端回 OPS_PUBLISH_INCOMPLETE，这里翻成“还差：…”。
 */
import type { FormInstance } from 'element-plus'
import { ElMessage } from 'element-plus'
import { computed, onMounted, reactive, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { http } from '@/core/http'
import { errorMessage } from '@/core/http/api-error'
import MediaField from '@/core/ops/MediaField.vue'
import DeliverableImages from '@/features/page-content/DeliverableImages.vue'
import { describeMissing } from '@/core/ops/ops-common'
import { confirmAction, notifyRecorded, showError } from '@/core/ui/feedback'
import { formatDateTime } from '@/core/ui/format'
import PageSection from '@/core/ui/PageSection.vue'
import CityMultiSelect from '@/features/organization/CityMultiSelect.vue'
import ProviderSelect from '@/features/organization/ProviderSelect.vue'

import {
  createInspectionCatalogApi,
  OPS_INSPECTION_BASE,
  PROVIDER_INSPECTION_BASE,
  type OpsInspectionCategory,
  type OpsInspectionService,
} from './inspection-catalog-api'
import {
  AVAILABILITY_OPTIONS,
  emptyForm,
  formFromDetail,
  ITEM_SECTIONS,
  LIMITS,
  METHOD_OPTIONS,
  PRICE_MODE_OPTIONS,
  PRIMARY_ACTION_OPTIONS,
  PUBLISH_FIELD_LABELS,
  serviceRulesFor,
  serviceStatus,
  toRequest,
  type InspectionServiceForm,
} from './inspection-catalog-rules'
import InspectionItemTagEditor from './InspectionItemTagEditor.vue'

const props = defineProps<{
  merchant?: boolean
}>()

const route = useRoute()
const router = useRouter()
const api = createInspectionCatalogApi(http, props.merchant ? PROVIDER_INSPECTION_BASE : OPS_INSPECTION_BASE)
const rules = computed(() => serviceRulesFor(Boolean(props.merchant)))

const formRef = ref<FormInstance>()
const form = reactive<InspectionServiceForm>(emptyForm())
const detail = shallowRef<OpsInspectionService | null>(null)
const categories = ref<OpsInspectionCategory[]>([])
const loading = ref(false)
const loadError = ref('')
const busy = ref(false)
const problem = ref('')

const serviceId = computed(() => (typeof route.params.serviceId === 'string' ? route.params.serviceId : ''))
const creating = computed(() => serviceId.value === '')
const projectQuote = computed(() => form.priceMode === 'PROJECT_QUOTE')
const dirty = computed(() => detail.value !== null
  && JSON.stringify(formFromDetail(detail.value)) !== JSON.stringify(form))
const cityNames = computed(() => Object.fromEntries((detail.value?.cities ?? [])
  .map((city) => [city.cityCode, city.cityName])))

function show(next: OpsInspectionService): void {
  detail.value = next
  Object.assign(form, formFromDetail(next))
  formRef.value?.clearValidate()
}

async function load(): Promise<void> {
  loading.value = true
  loadError.value = ''
  try {
    categories.value = await api.categories()
    if (!creating.value) {
      show(await api.detail(serviceId.value))
    } else {
      detail.value = null
      Object.assign(form, emptyForm())
    }
  } catch (failure) {
    loadError.value = errorMessage(failure)
  } finally {
    loading.value = false
  }
}

function explain(failure: unknown): void {
  const missing = describeMissing(failure, PUBLISH_FIELD_LABELS)
  if (missing) {
    problem.value = missing
    ElMessage({ type: 'error', message: missing, duration: 6000, showClose: true })
  } else {
    showError(failure)
  }
}

async function save(): Promise<void> {
  if (!formRef.value || busy.value) return
  problem.value = ''
  if (!(await formRef.value.validate().catch(() => false))) return
  const { request, problems } = toRequest(form)
  const first = Object.values(problems)[0]
  if (first) {
    problem.value = first
    return
  }
  const current = detail.value
  const confirmed = await confirmAction({
    title: current ? '确认保存修改' : '确认新建服务',
    message: current
      ? (current.status === 'ACTIVE' ? '这项服务已上架，保存后 App 上马上看到新的内容。' : '保存后仍是未上架。')
      : '新建后是未上架，资料齐了再上架。',
    confirmText: '保存',
  })
  if (!confirmed) return
  busy.value = true
  try {
    if (current) {
      show(await api.update(current.serviceId, request, current.version))
      notifyRecorded('保存修改', '改动记录')
    } else {
      const created = await api.create(request)
      notifyRecorded('新建服务', '改动记录')
      await router.replace({
        name: props.merchant ? 'workbench-inspection-service' : 'inspection-service',
        params: { serviceId: created.serviceId },
      })
      return
    }
  } catch (failure) {
    explain(failure)
  } finally {
    busy.value = false
  }
}

async function changeStatus(publish: boolean): Promise<void> {
  const current = detail.value
  if (!current || busy.value) return
  if (dirty.value) {
    problem.value = '有没保存的修改，先保存再上架或下架。'
    return
  }
  const confirmed = await confirmAction({
    title: publish ? '确认上架' : '确认下架',
    message: publish
      ? `上架后，覆盖城市的用户在 App 巡检目录、详情和首页推荐里能看到“${current.title}”。`
      : `下架后 App 上马上看不到“${current.title}”；已有的预约、方案和订单照常进行。`,
    confirmText: publish ? '上架' : '下架',
    danger: !publish,
  })
  if (!confirmed) return
  busy.value = true
  problem.value = ''
  try {
    show(publish ? await api.publish(current.serviceId, current.version)
      : await api.offline(current.serviceId, current.version))
    notifyRecorded(publish ? '上架' : '下架', '改动记录')
  } catch (failure) {
    explain(failure)
  } finally {
    busy.value = false
  }
}

async function remove(): Promise<void> {
  const current = detail.value
  if (!current || current.status !== 'DISABLED' || busy.value) return
  if (dirty.value) {
    problem.value = '有未保存的修改，请先保存或刷新后再删除。'
    return
  }
  const confirmed = await confirmAction({
    title: '确认删除巡检服务',
    message: `确认删除“${current.title}”？删除后无法恢复。`,
    confirmText: '删除',
    danger: true,
  })
  if (!confirmed) return
  busy.value = true
  problem.value = ''
  try {
    await api.removeDraft(current.serviceId, current.version)
    ElMessage.success('巡检服务已删除')
    await router.replace({ name: props.merchant ? 'workbench-inspection-services' : 'inspection-services' })
  } catch (failure) {
    showError(failure)
  } finally {
    busy.value = false
  }
}

watch(() => route.fullPath, () => {
  void load()
})

onMounted(() => {
  void load()
})
</script>

<template>
  <PageSection
    :title="creating ? '新建巡检服务' : (detail?.title ?? '巡检服务')"
    :description="detail ? `${detail.serviceNo ?? ''} · 最后修改 ${formatDateTime(detail.updatedAt)} · 完成 ${detail.completedCount} 次` : '新建后是未上架，资料齐了再上架。'"
    traced
  >
    <template #actions>
      <el-tag v-if="detail" :type="serviceStatus(detail.status).tag" class="status">
        {{ serviceStatus(detail.status).label }}
      </el-tag>
      <el-button @click="router.push({ name: merchant ? 'workbench-inspection-services' : 'inspection-services' })">返回列表</el-button>
      <template v-if="detail">
        <el-button v-if="detail.status === 'ACTIVE'" type="danger" plain :loading="busy" @click="changeStatus(false)">
          下架
        </el-button>
        <template v-else>
          <el-button type="success" plain :loading="busy" @click="changeStatus(true)">上架</el-button>
          <el-button type="danger" plain :loading="busy" :disabled="dirty" @click="remove">删除</el-button>
        </template>
      </template>
      <el-button type="primary" :loading="busy" :disabled="loading || !!loadError" @click="save">保存</el-button>
    </template>

    <el-alert v-if="loadError" type="error" :title="loadError" :closable="false" show-icon>
      <el-button size="small" @click="load">重新加载</el-button>
    </el-alert>
    <el-alert v-if="problem" class="problem" type="warning" :title="problem" :closable="false" show-icon />

    <el-form v-if="!loadError" ref="formRef" v-loading="loading" :disabled="loading || busy" :model="form" :rules="rules" label-width="110px">
      <h2 class="group">基本信息</h2>
      <el-form-item v-if="!merchant" label="服务商" prop="providerId">
        <ProviderSelect v-model="form.providerId" :current-name="detail?.providerName" />
      </el-form-item>
      <el-form-item label="标题" prop="title">
        <el-input v-model="form.title" :maxlength="LIMITS.title" show-word-limit />
      </el-form-item>
      <el-form-item label="简介" prop="summary">
        <el-input v-model="form.summary" type="textarea" :rows="2" :maxlength="LIMITS.summary" show-word-limit
                  placeholder="卡片和详情上的一句话，如“高精度巡检 · 缺陷识别 · 报告生成”" />
      </el-form-item>
      <el-form-item label="类目">
        <el-select v-model="form.categoryCode" clearable placeholder="选类目" style="width: 240px">
          <el-option v-for="category in categories" :key="category.code" :value="category.code"
                     :disabled="category.status !== 'ACTIVE'"
                     :label="`${category.parentCode ? '　' : ''}${category.name}${category.status === 'ACTIVE' ? '' : '（已停用）'}`" />
        </el-select>
      </el-form-item>
      <el-form-item label="封面">
        <MediaField v-model="form.coverUrl" />
      </el-form-item>

      <h2 class="group">价格</h2>
      <el-form-item label="计价方式">
        <el-radio-group v-model="form.priceMode">
          <el-radio v-for="option in PRICE_MODE_OPTIONS" :key="option.value" :value="option.value">
            {{ option.label }}
          </el-radio>
        </el-radio-group>
        <span class="hint">{{ PRICE_MODE_OPTIONS.find((option) => option.value === form.priceMode)?.hint ?? '上架前要选' }}</span>
      </el-form-item>
      <template v-if="form.priceMode && !projectQuote">
        <el-form-item label="起步价（元）" prop="startingYuan">
          <el-input v-model="form.startingYuan" placeholder="如 699" style="width: 160px" />
        </el-form-item>
        <el-form-item label="计价单位">
          <el-input v-model="form.unitCode" placeholder="编码，如 KM" style="width: 140px" />
          <el-input v-model="form.unitLabel" placeholder="名称，如 公里" :maxlength="LIMITS.unitLabel"
                    style="width: 160px; margin-left: 8px" />
        </el-form-item>
      </template>
      <el-form-item label="价格说明" prop="priceNote">
        <el-input v-model="form.priceNote" :maxlength="LIMITS.priceNote" show-word-limit
                  placeholder="起步价含什么，或按项目报价时何时定价" />
      </el-form-item>
      <el-form-item label="取消说明" prop="cancellationNote">
        <el-input v-model="form.cancellationNote" :maxlength="LIMITS.cancellationNote" show-word-limit
                  placeholder="如“方案确认前可取消，不收费”（只是展示文案）" />
      </el-form-item>

      <h2 class="group">预约与筛选</h2>
      <el-form-item label="可预约状态">
        <el-select v-model="form.availability" clearable style="width: 160px">
          <el-option v-for="option in AVAILABILITY_OPTIONS" :key="option.value" :value="option.value" :label="option.label" />
        </el-select>
      </el-form-item>
      <el-form-item label="客户办理方式">
        <el-select v-model="form.primaryAction" clearable style="width: 160px">
          <el-option v-for="option in PRIMARY_ACTION_OPTIONS" :key="option.value" :value="option.value"
                     :label="option.label" />
        </el-select>
      </el-form-item>
      <el-form-item label="巡检方式">
        <el-checkbox-group v-model="form.serviceMethods">
          <el-checkbox v-for="option in METHOD_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</el-checkbox>
        </el-checkbox-group>
        <el-checkbox v-model="form.includesReport" style="margin-left: 24px">含巡检报告</el-checkbox>
      </el-form-item>
      <el-form-item label="覆盖城市" prop="cityCodes">
        <CityMultiSelect v-model="form.cityCodes" :known-names="cityNames" />
        <span class="hint">第一个是主城市；只到城市级，距离排序用已有的中心点</span>
      </el-form-item>

      <div class="group-heading">
        <h2 class="group group--inline">服务项目与详情</h2>
        <span class="group-sub">App 端均以短标签或步骤条展示名称；支持顿号分隔批量添加，点击已添加标签可直接修改名称</span>
      </div>
      <div class="item-sections-grid">
        <InspectionItemTagEditor
          v-for="section in ITEM_SECTIONS"
          :key="section.key"
          v-model="form[section.key]"
          :section="section"
          :disabled="loading || busy"
        />
      </div>
    </el-form>

    <template v-if="detail && !merchant">
      <h2 class="group">交付样图</h2>
      <DeliverableImages :service-id="detail.serviceId" :version="detail.version" :disabled="dirty || busy" @saved="load" />
    </template>
  </PageSection>
</template>

<style scoped>
.group {
  margin: 20px 0 12px;
  font-size: 15px;
  font-weight: 700;
  color: var(--admin-text);
}

.group:first-of-type {
  margin-top: 0;
}

.group-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 10px;
  margin: 22px 0 12px;
}

.group--inline {
  margin: 0;
}

.group-sub {
  font-size: 12px;
  color: var(--admin-text-secondary);
}

.item-sections-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}

@media (max-width: 1080px) {
  .item-sections-grid {
    grid-template-columns: 1fr;
  }
}

.hint {
  display: block;
  width: 100%;
  font-size: 12px;
  line-height: 18px;
  color: var(--admin-text-secondary);
}

.problem {
  margin-bottom: 12px;
}

.status {
  align-self: center;
}
</style>
