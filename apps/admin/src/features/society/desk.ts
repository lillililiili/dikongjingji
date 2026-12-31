import { onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { http } from '@/core/http'
import { errorMessage } from '@/core/http/api-error'
import { newRequestUuid } from '@/core/http/request-id'
import { codes, labels, type Kind, type Register } from './society'

const api = '/api/v1/ops/societies'
const limit = 20
type Write = 'save' | 'publish' | 'member' | 'remove' | 'move'

export function useDesk() {
  const data = shallowRef<Register>()
  const loading = ref(false)
  const saving = ref(false)
  const failure = ref('')
  const query = ref(''), province = ref(''), status = ref(''), page = ref(1)
  let revision = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  async function read() {
    clearTimeout(timer)
    const turn = ++revision
    loading.value = true
    failure.value = ''
    try {
      const response = await http.get<Register>(api, {
        q: query.value.trim(), province: province.value, page: page.value, size: limit,
        status: status.value === '已展示' ? 'PUBLIC' : status.value === '已隐藏' ? 'HIDDEN' : 'ALL',
      })
      if (turn !== revision) return
      if (!response.items.length && page.value > 1) {
        page.value = Math.max(1, Math.ceil(response.total / limit))
        return
      }
      data.value = {...response, items: response.items.map(s => ({
        ...s, members: s.members.map(m => ({...m, kind: labels[String(m.kind)]!})),
      }))}
    } catch (e) {
      if (turn === revision) { data.value = undefined; failure.value = errorMessage(e) }
    } finally {
      if (turn === revision) loading.value = false
    }
  }

  async function write(action: Write, body: object, message: string) {
    if (saving.value) return false
    const payload = {...body} as Record<string, unknown>
    if (payload.kind) payload.kind = codes[payload.kind as Kind]
    if (action === 'member') { payload.memberId = payload.id || undefined; delete payload.id }
    if (!payload.societyId) delete payload.societyId
    const requestId = newRequestUuid()
    saving.value = true
    try {
      await http.post(api + '/' + action.toUpperCase(), {...payload, requestId}, {idempotencyKey: requestId})
      ElMessage.success(message)
      await read()
      return true
    } catch (error) {
      ElMessage.error(errorMessage(error))
      await read()
      return false
    } finally { saving.value = false }
  }
  watch([query, province, status], () => {
    revision++
    page.value = 1
    clearTimeout(timer)
    timer = setTimeout(read, 220)
  })
  watch(page, read)
  onMounted(read)
  onUnmounted(() => { clearTimeout(timer); revision++ })
  return { data, loading, saving, failure, read, write, query, province, status, page, limit }
}

export function confirmAction(question: string, title: string) {
  return ElMessageBox.confirm(question, title, {type:'warning', confirmButtonText:'确认', cancelButtonText:'取消'})
    .then(() => true, () => false)
}
