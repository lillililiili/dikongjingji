import { ElMessageBox } from 'element-plus'
import { computed, ref, shallowRef, type Ref, type ShallowRef } from 'vue'

import { errorMessage } from '@/core/http/api-error'
import { describeMissing } from '@/core/ops/ops-common'
import { notifyRecorded, showError } from '@/core/ui/feedback'

import { MISSING_LABELS } from './content-rules'

export interface Editable {
  version: number
}

export interface ContentEditor<V extends Editable> {
  entity: ShallowRef<V | null>
  loading: Ref<boolean>
  dirty: Readonly<Ref<boolean>>
  markSaved: () => void
  busy: Ref<boolean>
  error: Ref<string>
  load: (id: string) => Promise<V | null>
  /** 跑一个写操作：成功后换成新数据、提示已完成；上线前缺必填时把缺的项列出来。 */
  run: (action: () => Promise<V>, done: string) => Promise<V | null>
}

/** 图文、视频、专题三个编辑页共用的读取与写操作。 */
export function useContentEditor<V extends Editable>(
  read: (id: string) => Promise<V>,
  form: object,
): ContentEditor<V> {
  const entity = shallowRef(null) as ShallowRef<V | null>
  const savedForm = ref('')
  const dirty = computed(() => entity.value !== null && JSON.stringify(form) !== savedForm.value)
  function markSaved(): void {
    savedForm.value = JSON.stringify(form)
  }

  const loading = ref(false)
  const busy = ref(false)
  const error = ref('')

  async function load(id: string): Promise<V | null> {
    loading.value = true
    error.value = ''
    try {
      entity.value = await read(id)
      return entity.value
    } catch (failure) {
      error.value = errorMessage(failure)
      return null
    } finally {
      loading.value = false
    }
  }

  async function run(action: () => Promise<V>, done: string): Promise<V | null> {
    if (busy.value) return null
    busy.value = true
    try {
      const next = await action()
      entity.value = next
      notifyRecorded(done, '改动记录')
      return next
    } catch (failure) {
      const missing = describeMissing(failure, MISSING_LABELS)
      if (missing) {
        await ElMessageBox.alert(missing, '还不能上线', { type: 'warning', confirmButtonText: '知道了' }).catch(() => undefined)
      } else {
        showError(failure)
      }
      return null
    } finally {
      busy.value = false
    }
  }

  return { entity, dirty, markSaved, loading, busy, error, load, run }
}
