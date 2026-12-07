import { ElMessage, ElMessageBox, ElNotification } from 'element-plus'

import { errorMessage } from '@/core/http/api-error'

export interface ConfirmOptions {
  title: string
  message: string
  confirmText?: string
  /** 不可逆或影响线上展示的操作用红色确认按钮。 */
  danger?: boolean
}

/**
 * 操作确认：所有写操作提交前都先问一次，说清楚会改什么、谁能看到变化。用户取消时返回 false，不抛错。
 */
export async function confirmAction(options: ConfirmOptions): Promise<boolean> {
  try {
    await ElMessageBox.confirm(options.message, options.title, {
      confirmButtonText: options.confirmText ?? '确认',
      cancelButtonText: '取消',
      type: options.danger ? 'warning' : 'info',
      confirmButtonClass: options.danger ? 'el-button--danger' : undefined,
      distinguishCancelAndClose: false,
    })
    return true
  } catch {
    return false
  }
}

/** 写操作成功提示。 */
export function notifyRecorded(action: string, _where?: string): void {
  ElNotification({
    type: 'success',
    title: `已${action}`,
    duration: 3000,
  })
}

/** 显示操作失败的原因。 */
export function showError(error: unknown): void {
  ElMessage({ type: 'error', message: errorMessage(error), duration: 5000, showClose: true })
}
