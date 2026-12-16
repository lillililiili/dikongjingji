// 客户选择与服务商报价共用。服务对象（例如要维修的无人机）不参与选项计算。
export const SERVICE_METHOD_LABELS = {
  ROBOT: '机器人',
  ROBOT_DOG: '机器狗',
  UAV: '无人机',
  // 仅用于既有协同订单和已锁定方式的历史需求。
  UAV_ROBOT: '无人机＋机器人协同',
  ON_SITE_REPAIR: '上门维护',
  MAIL_IN: '寄送维护',
  REMOTE_GUIDANCE: '远程指导',
  REMOTE_SUPPORT: '远程支持',
  ON_SITE_SUPPORT: '现场支持',
  HYBRID_SUPPORT: '线上线下结合',
  UAV_SURVEY: '无人机测绘',
  GROUND_SURVEY: '地面测绘',
  HYBRID_SURVEY: '空地协同测绘',
  UAV_AERIAL: '无人机航拍',
} as const

export type ServiceMethod = keyof typeof SERVICE_METHOD_LABELS

const BY_TYPE = {
  INSPECTION: ['ROBOT', 'ROBOT_DOG', 'UAV'],
  MAINTENANCE: ['ON_SITE_REPAIR', 'MAIL_IN', 'REMOTE_GUIDANCE'],
  TECH_SUPPORT: ['REMOTE_SUPPORT', 'ON_SITE_SUPPORT', 'HYBRID_SUPPORT'],
  SURVEY: ['UAV_SURVEY', 'GROUND_SURVEY', 'HYBRID_SURVEY'],
  AERIAL: ['UAV_AERIAL'],
} as const satisfies Record<string, readonly ServiceMethod[]>

export function methodsFor(type: keyof typeof BY_TYPE): readonly ServiceMethod[] {
  return BY_TYPE[type]
}

export function fixedMethod(type: keyof typeof BY_TYPE): ServiceMethod | null {
  const methods = methodsFor(type)
  return methods.length === 1 ? methods[0]! : null
}

export function methodLabel(method: ServiceMethod | null | undefined, fallback = '未标明'): string {
  return (method && SERVICE_METHOD_LABELS[method]) || fallback
}
