<script setup lang="ts">
import { ElMessage } from 'element-plus'
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'

import { http } from '@/core/http'
import { confirmAction, showError } from '@/core/ui/feedback'
import { formatDateTime } from '@/core/ui/format'
import { formatYuan } from '@/core/ui/money'
import PagedTable from '@/core/ui/PagedTable.vue'
import PageSection from '@/core/ui/PageSection.vue'
import { usePagedList } from '@/core/ui/use-paged-list'

import CourseCreateDialog from './CourseCreateDialog.vue'
import {
  createCourseApi,
  labelOf,
  MODE_OPTIONS,
  OPS_COURSE_BASE,
  PROVIDER_COURSE_BASE,
  STATUS_OPTIONS,
  statusTag,
  TOPIC_OPTIONS,
  type CourseFilters,
  type OpsCourse,
  type OpsCourseSummary,
} from './course-api'

const props = defineProps<{
  merchant?: boolean
}>()

const router = useRouter()
const api = createCourseApi(http, props.merchant ? PROVIDER_COURSE_BASE : OPS_COURSE_BASE)
const creating = ref(false)
const removing = ref<string | null>(null)
const list = usePagedList<OpsCourseSummary, CourseFilters>((filters, page, size) => api.list(filters, page, size),
  { keyword: '', mode: '', topic: '', status: '' })

function open(courseId: string): void {
  void router.push({ name: props.merchant ? 'workbench-course-detail' : 'course-detail', params: { courseId } })
}

function created(course: OpsCourse): void {
  creating.value = false
  open(course.courseId)
}

async function removeDraft(row: OpsCourseSummary): Promise<void> {
  if (!row.deletable || removing.value) return
  removing.value = row.courseId
  const isDraft = row.status === 'DRAFT'
  try {
    const confirmed = await confirmAction({
      title: isDraft ? '删除课程草稿' : '删除课程',
      message: `确认删除“${row.title}”及其章节、课时？删除后无法恢复。`,
      confirmText: '删除',
      danger: true,
    })
    if (!confirmed) return
    await api.removeDraft(row.courseId, row.version)
    ElMessage.success(isDraft ? '课程草稿已删除' : '课程已删除')
    await list.load()
  } catch (failure) {
    showError(failure)
    await list.load()
  } finally {
    removing.value = null
  }
}

function price(row: OpsCourseSummary): string {
  if (row.mode === 'OFFLINE') return '取自活动'
  return row.priceAmountMinor === null ? '不单独出售' : formatYuan(row.priceAmountMinor)
}

onMounted(() => {
  void list.load()
})
</script>

<template>
  <PageSection
    title="课程管理"
    :description="merchant ? '管理本机构开设的线上录播课程、章节课时视频与线下实训课程。' : '管理线上录播课程、章节课时视频与线下实训课程。'"
  >
    <template #actions>
      <el-button type="primary" @click="creating = true">新建课程</el-button>
    </template>

    <el-form inline @submit.prevent="list.search()">
      <el-form-item label="课程">
        <el-input v-model="list.filters.keyword" clearable maxlength="30" placeholder="课程名称"
                  @clear="list.search()" />
      </el-form-item>
      <el-form-item label="上课方式">
        <el-select v-model="list.filters.mode" clearable placeholder="全部" style="width: 110px" @change="list.search()">
          <el-option v-for="option in MODE_OPTIONS" :key="option.value" :label="option.label" :value="option.value" />
        </el-select>
      </el-form-item>
      <el-form-item label="子类目">
        <el-select v-model="list.filters.topic" clearable placeholder="全部" style="width: 110px" @change="list.search()">
          <el-option v-for="option in TOPIC_OPTIONS" :key="option.value" :label="option.label" :value="option.value" />
        </el-select>
      </el-form-item>
      <el-form-item label="状态">
        <el-select v-model="list.filters.status" clearable placeholder="全部" style="width: 110px" @change="list.search()">
          <el-option v-for="option in STATUS_OPTIONS" :key="option.value" :label="option.label" :value="option.value" />
        </el-select>
      </el-form-item>
      <el-form-item>
        <el-button type="primary" native-type="submit">查询</el-button>
        <el-button @click="list.reset()">重置</el-button>
      </el-form-item>
    </el-form>

    <PagedTable
      :items="list.items.value"
      :total="list.total.value"
      :page="list.page.value"
      :size="list.size.value"
      :loading="list.loading.value"
      :error="list.error.value"
      row-key="courseId"
      :origin-resource="merchant ? undefined : 'COURSE'"
      empty-text="没有符合条件的课程"
      @change-page="list.changePage"
      @change-size="list.changeSize"
      @retry="list.load()"
    >
      <el-table-column label="课程" min-width="220">
        <template #default="{ row }">
          <el-button link type="primary" @click="open((row as OpsCourseSummary).courseId)">
            {{ (row as OpsCourseSummary).title }}
          </el-button>
          <div v-if="!merchant" class="sub">{{ (row as OpsCourseSummary).organizationName }}</div>
        </template>
      </el-table-column>
      <el-table-column label="上课方式" width="90">
        <template #default="{ row }">{{ labelOf(MODE_OPTIONS, (row as OpsCourseSummary).mode) }}</template>
      </el-table-column>
      <el-table-column label="子类目" width="80">
        <template #default="{ row }">{{ labelOf(TOPIC_OPTIONS, (row as OpsCourseSummary).topic) }}</template>
      </el-table-column>
      <el-table-column label="价格" width="110">
        <template #default="{ row }">{{ price(row as OpsCourseSummary) }}</template>
      </el-table-column>
      <el-table-column label="课时" width="70">
        <template #default="{ row }">
          {{ (row as OpsCourseSummary).mode === 'ONLINE' ? `${(row as OpsCourseSummary).lessonCount} 节` : '—' }}
        </template>
      </el-table-column>
      <el-table-column v-if="!merchant" prop="sortOrder" label="排序" width="70" />
      <el-table-column label="状态" width="90">
        <template #default="{ row }">
          <el-tag :type="statusTag((row as OpsCourseSummary).status)">
            {{ labelOf(STATUS_OPTIONS, (row as OpsCourseSummary).status) }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="最后修改" width="150">
        <template #default="{ row }">{{ formatDateTime((row as OpsCourseSummary).updatedAt) }}</template>
      </el-table-column>
      <el-table-column label="操作" width="145" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click="open((row as OpsCourseSummary).courseId)">编辑</el-button>
          <el-button v-if="(row as OpsCourseSummary).deletable" link type="danger"
                     :disabled="removing !== null" @click="removeDraft(row as OpsCourseSummary)">
            {{ (row as OpsCourseSummary).status === 'DRAFT' ? '删除草稿' : '删除' }}
          </el-button>
        </template>
      </el-table-column>
    </PagedTable>
  </PageSection>

  <CourseCreateDialog :api="api" :open="creating" :merchant="merchant" @close="creating = false" @created="created" />
</template>

<style scoped>
.paged-table :deep(.el-table__body td:first-child > .cell > .el-button.is-link) {
  min-width: 0;
  max-width: 100%;
}

.paged-table :deep(.el-table__body td:first-child > .cell > .el-button.is-link > span) {
  display: block;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sub {
  font-size: 12px;
  color: var(--admin-text-secondary);
}
</style>
