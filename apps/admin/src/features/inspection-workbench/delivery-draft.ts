import { newIdempotencyKey } from '@/core/http/api-client'

import { deliveryPointCountError, fileMatchesType } from './inspection-rules'
import {
  DELIVERY_FILE_TYPES, type CurrentProviderPlan, type DeliveryFileType, type PendingDeliveryFile,
} from './inspection-workbench-api'

const quantities = {
  IMAGE_ARCHIVE: ['影像张数', '张'],
  DEFECT_LIST: ['清单项数', '项'],
  POINT_KML: ['点位数量', '个'],
  INSPECTION_REPORT: ['报告页数', '页'],
} as const

export interface DeliverySlot {
  type: DeliveryFileType
  label: string
  extension: string
  quantity: string
  unit: string
  count: number | null
  pending: PendingDeliveryFile | null
  fileId: string | null
  error: string
}

/** 与服务端 requiredFileTypes 一致，同类文件只交一份，全部未指定格式时才使用四类默认文件。 */
export function deliverySlots(deliverables: CurrentProviderPlan['deliverables']): DeliverySlot[] {
  const specified = deliverables.some(item => item.fileType)
  return DELIVERY_FILE_TYPES.flatMap(({ type, extension, label }) => {
    const matches = deliverables.filter(item => item.fileType === type)
    if (specified && !matches.length) return []
    const [quantity, unit] = quantities[type]
    return [{
      type, extension, quantity, unit, count: null, pending: null, fileId: null, error: '',
      label: matches.map(item => item.label).join('、') || label.split('（')[0] || label,
    }]
  })
}

export function fileProblem(file: File, extension: string): string | null {
  if (!fileMatchesType(file.name, extension)) return `请选择 .${extension} 文件`
  if (!file.size) return '文件为空，请重新选择'
  if (file.size > 1024 ** 3) return '单个文件不能超过 1 GB'
  // 发布时原文件名同时用作客户可见的 displayName，限制比上传意图更严格。
  if (file.name.length > 120) return '文件名含扩展名不能超过 120 个字符'
  if (/[/\\]/.test(file.name)) return '文件名不能含路径分隔符'
  return null
}

export function setFile(slot: DeliverySlot, file: File | null) {
  // 允许先填数量再选文件。替换或移除文件时，旧文件的数量不应跟到下一份。
  if (slot.pending) slot.count = null
  slot.pending = file && {
    type: slot.type, file, originalName: file.name,
    idempotencyKey: newIdempotencyKey(), completeKey: newIdempotencyKey(),
  }
  slot.fileId = null
  slot.error = ''
}

export function countValid(value: number | null): value is number {
  return value !== null && Number.isInteger(value) && value >= 0 && value <= 2_147_483_647
}

export function quantityError(slot: DeliverySlot, towerCount: number | null): string | null {
  if (slot.count !== null && !countValid(slot.count)) return `${slot.quantity}请填写非负整数，最多 2,147,483,647`
  if (slot.type === 'POINT_KML' && countValid(towerCount)) return deliveryPointCountError(towerCount, slot.count)
  return null
}

export interface ResultMetric {
  code: string
  label: string
  value: number | null
  unit: string
}

export function metricError({ label, value, unit }: ResultMetric): string | null {
  if (!label.trim()) return '请填写指标名称'
  if (value === null || !Number.isFinite(value) || value < 0 || value > 999_999_999_999_999) {
    return '请填写非负数值，整数部分最多 15 位'
  }
  if (Number(value.toFixed(6)) !== value) return '指标数值最多保留 6 位小数'
  if (!unit.trim()) return '请填写指标单位'
  return null
}
