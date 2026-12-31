/**
 * 后端统一的错误体（各契约里的 ApiError）：成功时直接返回对象（没有外层信封），失败时是
 * { code, message, traceId, details? }。code 是稳定编码，页面按 code 判断，不按中文文案判断。
 */
export interface ApiErrorBody {
  code: string
  message: string
  traceId: string
  details?: Record<string, unknown> | null
}

/** 客户端自己产生的错误码（请求没到后端、或后端没给错误体）。 */
export const CLIENT_ERROR_CODES = {
  network: 'CLIENT_NETWORK_ERROR',
  invalidResponse: 'CLIENT_INVALID_RESPONSE',
} as const

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly serverMessage: string,
    readonly traceId: string | null,
    readonly details: Record<string, unknown> | null = null,
  ) {
    super(`${status} ${code}`)
    this.name = 'ApiRequestError'
  }
}

/**
 * 给人看的说明。通用错误码和运营端各契约里的 OPS_ 错误码在这里统一翻译；没登记的用后端给的中文说明。
 * 新增一块运营功能、契约里加了新的 OPS_ 错误码时，在这里补一行。
 */
const MESSAGES: Record<string, string> = {
  COMMON_UNAUTHORIZED: '登录已失效，请重新登录',
  COMMON_FORBIDDEN: '你的账号没有这项操作的权限',
  COMMON_NOT_FOUND: '要操作的数据不存在，可能已被删除',
  COMMON_INVALID_ARGUMENT: '填写的内容不符合要求，请检查后重试',
  COMMON_RATE_LIMITED: '操作太频繁，请稍后再试',
  COMMON_SERVICE_UNAVAILABLE: '服务暂不可用，请稍后再试',
  OPS_VERSION_CONFLICT: '数据刚被别人修改过，请刷新后重试',
  OPS_IDEMPOTENCY_KEY_REUSED: '重复提交的内容不一致，请关闭弹窗重新填写',
  OPS_CITY_STATUS_UNCHANGED: '城市已经是这个状态了',
  OPS_CITY_UNKNOWN: '城市不在平台城市目录里',
  OPS_LOGIN_NAME_TAKEN: '用户名已被占用，换一个试试',
  OPS_ROLE_NOT_GRANTABLE: '这类机构不能授这个角色',
  OPS_CUSTOMER_ROLE_IN_USE: '此账号仍是企业采购成员，请先移除采购授权，再收回客户角色',
  OPS_LAST_ADMIN_REQUIRED: '该机构仍有在用员工，请至少保留一名在用机构管理员',
  // 工作台员工账号管理（openapi-provider-staff.yaml）
  STAFF_VERSION_CONFLICT: '员工资料刚刚有变动，请刷新后重试',
  STAFF_IDEMPOTENCY_KEY_REUSED: '重复提交的内容不一致，请关闭弹窗后重试',
  STAFF_LOGIN_NAME_TAKEN: '该登录账号名已被占用，请换一个',
  STAFF_LIMIT_EXCEEDED: '本机构员工账号已达 50 人上限',
  STAFF_LAST_ADMIN: '本机构至少需保留一名在用的机构管理员',
  STAFF_CANNOT_DISABLE_SELF: '不能停用当前正在登录的本人账号',
  STAFF_CANNOT_DELETE_SELF: '不能删除当前正在登录的本人账号',
  STAFF_MUST_DISABLE_FIRST: '请先停用该员工账号，再执行删除',
  STAFF_NOT_ACTIVE: '请先启用该员工账号，再重置密码',
  OPS_QUALIFICATION_NOT_PENDING: '资质资料不是待审核状态，请刷新后再看',
  OPS_QUALIFICATION_INCOMPLETE: '请先上传营业执照，再提交审核',
  OPS_QUALIFICATION_LOCKED: '此版本只读，请刷新后按当前状态办理',
  OPS_QUALIFICATION_SELF_REVIEW: '本版申请由当前账号提交，请由另一位平台运营人员审核',
  OPS_ATTACHMENT_LIMIT: '附件数量已到上限（10 份）',
  OPS_FILE_STORE_UNAVAILABLE: '附件存储暂不可用，请稍后再试',
  OPS_QUALIFICATION_NOT_APPROVED: '请先通过企业资质审核，再开通经营身份或服务商资料',
  OPS_BUSINESS_NOT_ALLOWED: '当前机构或经营身份状态不允许此操作，请刷新后查看',
  OPS_PROVIDER_PROFILE_NOT_APPLICABLE: '只有在用的经营机构能开通服务商资料',
  OPS_FEEDBACK_ALREADY_HANDLED: '这条反馈已经被处理过了',
  OPS_STATUS_UNCHANGED: '已经是这个状态了，请刷新后再看',
  OPS_PRODUCT_INCOMPLETE: '上架前还有必填项没补齐',
  OPS_OFFER_INCOMPLETE: '这条供给还不能启用：规格已停用，或购买、租赁商品还没填价格',
  OPS_OFFER_DUPLICATE: '这个规格、商家、城市已经有一条供给了',
  OPS_SKU_LIMIT: '规格已到上限（20 个）',
  OPS_MERCHANT_UNKNOWN: '选的商家不是在用的经营机构',
  OPS_MERCHANT_NOT_COLLECTING: '这家商家还没有有效的收款账户，标价商品不能启用；请先在“收款账户”里登记',
  OPS_MERCHANT_NOT_QUALIFIED: '商家的资质还没审核通过，暂时不能上架：商家在“入驻资料”里补齐资质附件，平台在“机构与资质”里审核通过后再上架',
  OPS_PRODUCT_NOT_DELETABLE: '请先下架商品，并确认没有未完结订单、售后、有效询价、锁库或关联业务内容后再删除',
  OPS_SKU_NOT_DELETABLE: '请先停用规格、删除该规格下的供给，并确认没有未完结订单或有效报价后再删除',
  OPS_OFFER_NOT_DELETABLE: '请先停用供给，并确认没有未完结订单、售后、有效报价或库存占用后再删除',
  OPS_OFFER_OWNER_MISMATCH: '商家自建商品仅可配置该创建商家自身的供给，不允许其他商家合售',
  // 账号模块（手机号、验证码）的码不带前缀：自助入驻的发码和申请会答这些。
  SMS_TOO_FREQUENT: '验证码发送太频繁，请稍后再试',
  PHONE_LOCKED: '验证码错误次数太多，请 30 分钟后再试',
  SMS_UNAVAILABLE: '短信服务暂不可用，请稍后再试',
  SMS_CODE_INVALID: '验证码不正确或已失效',
  PHONE_TAKEN: '这个手机号已绑定其他账号',
  OPS_MEDIA_URL_UNCONTROLLED: '图片地址只能用上传得到的地址或 https 地址',
  OPS_SUB_MCHID_PLACEHOLDER: '这是开发用的占位商户号（1900000xxx），这个环境不能登记，请填真实的二级商户号',
  OPS_IMPORT_HAS_ISSUES: '这批文件有问题，不能导入：请看问题列表，改好后重新预检',
  OPS_IMPORT_NOT_WRITABLE: '这一类这一版只能预检，还不能导入',
  // S3-1 第三部分：素材上传（openapi-ops-media.yaml）和各块共用的上线前校验
  OPS_PUBLISH_INCOMPLETE: '上线前还有必填项没填',
  OPS_MEDIA_TYPE_UNSUPPORTED: '只能上传 JPEG、PNG、WebP 图片或 MP4 视频',
  OPS_MEDIA_TOO_LARGE: '图片不能超过 5 MB，视频不能超过 50 MB',
  OPS_MEDIA_STORE_UNAVAILABLE: '素材存储暂不可用，请稍后再试',
  // 活动与场次（openapi-ops-activity.yaml）
  OPS_ACTIVITY_STATUS_CONFLICT: '活动现在的状态不能这样操作，请刷新后再看',
  OPS_ACTIVITY_ORGANIZER_NOT_QUALIFIED: '主办机构的资质还没审核通过，暂时不能上线；请先在“机构与资质”里审核',
  OPS_ACTIVITY_ORGANIZER_UNKNOWN: '主办或承办机构不存在、已停用，或不是经营机构',
  OPS_ACTIVITY_HAS_ENROLLMENTS: '活动已有报名，不能改收费方式、主办机构和城市',
  OPS_ACTIVITY_SESSION_HAS_ENROLLMENTS: '这一场已有报名：不能删除，也不能改开始、结束时间，只能停售',
  OPS_ACTIVITY_SESSION_STARTED: '场次已经开始，不能再改',
  OPS_ACTIVITY_CAPACITY_BELOW_ENROLLED: '名额不能少于已报名人数',
  OPS_ACTIVITY_SALE_STATUS_UNCHANGED: '场次已经是这个售卖状态了',
  OPS_ACTIVITY_SESSION_LIMIT: '一个活动最多 50 个场次',
  // 场馆与设备（openapi-ops-venue.yaml）
  OPS_VENUE_STATUS_CONFLICT: '当前状态不能做这个操作，请刷新后再看',
  OPS_VENUE_HAS_ACTIVE_BOOKINGS: '场馆还有待付款或未结束的预约。请在“预约与核销”查看，待预约结束或取消后再删除。',
  OPS_VENUE_REFERENCED: '还有业务内容关联了这家场馆。请联系平台运营解除关联后再删除。',
  OPS_VENUE_OPERATOR_NOT_QUALIFIED: '场馆运营机构的资质还没审核通过，暂时不能上线；请先在“机构与资质”里审核',
  OPS_VENUE_OPERATOR_INVALID: '运营机构不存在、已停用或不是服务商机构',
  OPS_VENUE_PRODUCT_UNKNOWN: '关联的商品不存在，或在场馆所在城市没有在售',
  OPS_VENUE_SESSION_STARTED: '场次已经开始，不能再改',
  OPS_VENUE_SESSION_HAS_BOOKINGS: '这一场已有预约：不能取消，也不能改开始、结束时间，只能停售或调名额',
  OPS_VENUE_SESSION_DUPLICATE: '同一项目在这个开始时间已经有一场了',
  OPS_VENUE_CAPACITY_BELOW_BOOKED: '名额不能少于已约人数',
  OPS_VENUE_TOO_MANY_SESSIONS: '一次最多生成 200 场，请缩短日期范围或减少开始时间',
  OPS_VENUE_PROJECT_NOT_DELETABLE: '请先停用该项目，并确认没有待付款或未结束的预约后再删除',
  OPS_VENUE_DEVICE_NOT_DELETABLE: '请先停用该展示设备后再删除',
  OPS_EXPERIENCE_DRAFT_NOT_DELETABLE: '请先下线体验项目，并确认未被未删除的课程作为试听入口关联后再删除',
  OPS_SOFTWARE_TRIAL_RETIRED: '仅计时的软件试用已停止开放，您可以查看历史项目。',
  OPS_MAP_PLACE_NOT_DELETABLE: '请先停用常用地点后再删除',
  // 发现内容与首页轮播（openapi-ops-content.yaml、openapi-ops-home-promotions.yaml）
  OPS_CONTENT_AUTHOR_INVALID: '请检查作者署名或所选的服务商、商家是否有效',
  OPS_CONTENT_AUTHOR_NOT_QUALIFIED: '作者、发布方或发布商家的资质还没审核通过，暂时不能上线；请先在“机构与资质”里审核',
  OPS_CONTENT_STATUS_CONFLICT: '内容当前的状态不能做这个操作，请刷新后再看',
  OPS_CONTENT_SELECTION_MANAGED: '授权稿件仅可下线，请到 AI 选稿查看授权与审核记录',
  OPS_CONTENT_NOT_DELETABLE: '请先下线内容后再删除',
  OPS_PROMOTION_NOT_DELETABLE: '展示中或待开始的轮播不能直接删除，请先下线',
  // 巡检和专业服务目录（openapi-ops-inspection-catalog.yaml、openapi-ops-proservice.yaml）
  OPS_PROVIDER_NOT_QUALIFIED: '服务商的资质还没审核通过，暂时不能上架；请先在“机构与资质”里审核',
  OPS_PROVIDER_UNKNOWN: '服务商不存在、已停用或不是服务商机构',
  OPS_INSPECTION_CATEGORY_UNKNOWN: '类目不存在或已停用',
  OPS_INSPECTION_CATEGORY_CODE_TAKEN: '类目编码已被占用，换一个试试',
  OPS_INSPECTION_CATEGORY_IN_USE: '类目下还有上架的服务，先下架或给服务换类目',
  OPS_INSPECTION_CATEGORY_NOT_DELETABLE: '请先停用类目，并确认类目下没有子类目或巡检服务后再删除',
  OPS_INSPECTION_SERVICE_NOT_DELETABLE: '请先下架服务，并确认没有进行中的预约、服务单或内容引用后再删除',
  OPS_PRO_SERVICE_NOT_DELETABLE: '请先下架服务，并确认没有进行中的服务订单或内容引用后再删除',
  // 课程（openapi-ops-course.yaml）
  OPS_COURSE_STATUS_CONFLICT: '课程状态已变化，请刷新后再试',
  OPS_COURSE_NOT_DELETABLE: '请先下架课程，并确认没有未到期学习中的学员或上线中的试听入口后再删除',
  OPS_COURSE_ORGANIZATION_NOT_QUALIFIED: '开课机构的资质还没审核通过，暂时不能上架；请先在“机构与资质”里审核',
  OPS_COURSE_ORGANIZATION_UNKNOWN: '开课机构不存在、已停用，或不是服务商、平台机构',
  OPS_COURSE_EXPERIENCE_TAKEN: '这个试听记录项目已经绑定到其他课程',
  OPS_COURSE_LESSON_IN_USE: '要删的课时已经有人学过，不能删；可以改标题、时长和视频',
  // 商家资料审核（openapi-ops-merchant-profile.yaml）
  OPS_MERCHANT_PROFILE_REVIEW_CLOSED: '这一版已经审核过或被新提交的一版替换了，请刷新后再看',
  // 商品售后（openapi-trade-aftersale.yaml，商家工作台的“售后”）
  TRADE_AFTERSALE_NOT_ELIGIBLE: '这张订单现在不能申请这类售后',
  TRADE_AFTERSALE_ALREADY_OPEN: '这张订单已经有一张没结束的售后单',
  TRADE_AFTERSALE_AMOUNT_EXCEEDS: '退款金额超过了申请金额或订单还能退的钱，请刷新后重新填写',
  TRADE_AFTERSALE_STATE_INVALID: '售后单的状态已经变了（买家撤销、系统自动处理等），请刷新后再看',
  TRADE_AFTERSALE_VERSION_CONFLICT: '售后单刚刚有变化，请刷新后重试',
  TRADE_AFTERSALE_RETURN_ADDRESS_REQUIRED: '请填写寄回地址（还没有设置默认寄回地址）',
  TRADE_AFTERSALE_IMAGE_INVALID: '凭证图片无效：不是本人上传的、已经用过或超过了数量',
  TRADE_AFTERSALE_UPLOAD_LIMITED: '一小时内上传的图片太多，请稍后再试',
  TRADE_AFTERSALE_STORAGE_UNAVAILABLE: '凭证图片存储暂不可用，请稍后再试',
  // 服务订单（openapi-service-order.yaml 1.0.0，工作台“服务订单”）：VERSION_CONFLICT 是 412，FILE_INVALID 422，
  // FILE_STORE_UNAVAILABLE 503，其余 409
  SERVICE_ORDER_STATE_INVALID: '订单现在的状态不能做这个操作，请刷新后再看',
  SERVICE_ORDER_VERSION_CONFLICT: '订单刚有变化（比如客户刚确认方案、付款或验收），请刷新后再操作',
  SERVICE_ORDER_PLAN_CHANGED: '方案已经改过，客户确认的不是最新一版，请刷新后再看',
  SERVICE_ORDER_DELIVERY_CHANGED: '这次交付已经被验收或退回了，请刷新后再看',
  SERVICE_ORDER_TERMS_NOT_AGREED: '客户还没勾选“已核对方案”',
  SERVICE_ORDER_PAYMENT_UNAVAILABLE: '本机构还没有有效的收款账户，客户不能在线付款；请联系平台运营登记',
  SERVICE_ORDER_REFUND_NOT_ALLOWED: '这张订单现在不能退款（比如退款金额超过实付），请刷新后再看',
  SERVICE_ORDER_FILE_INVALID: '文件不符合要求：只能是 PDF、JPEG、PNG、ZIP、Office 文档或 MP4，每个不超过 20 MB，'
    + '还没交付的文件最多 10 个',
  SERVICE_ORDER_FILE_STORE_UNAVAILABLE: '文件存储暂不可用，请稍后再试',
  // 服务商主页资料（openapi-proservice.yaml 1.2.0，工作台“服务商资料”）
  PRO_PROVIDER_PROFILE_VERSION_CONFLICT: '资料在此期间有变化（比如刚审核过），请刷新后再提交',
  [CLIENT_ERROR_CODES.network]: '网络异常，请检查网络后重试',
  [CLIENT_ERROR_CODES.invalidResponse]: '服务返回的数据无法识别，请稍后再试',
}

/**
 * 各功能块自己的业务错误码说明（TRADE_、MALL_INQUIRY_、RENTAL_、DEMAND_、LIVE_、SUPPORT_、INS_ 等）：
 * 在功能块的 *-api.ts 里调一次，和契约里的错误码一一对应。和上面的通用说明重复时以上面为准。
 */
const FEATURE_MESSAGES: Record<string, string> = {}

export function registerErrorMessages(messages: Record<string, string>): void {
  for (const [code, message] of Object.entries(messages)) {
    if (!(code in MESSAGES)) FEATURE_MESSAGES[code] = message
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) {
    return MESSAGES[error.code] ?? FEATURE_MESSAGES[error.code]
      ?? (error.serverMessage || `请求失败（${error.status}）`)
  }
  if (error instanceof Error && error.message) return error.message
  return '操作失败，请稍后再试'
}

/** @deprecated 页面展示错误时统一使用 errorMessage。 */
export { errorMessage as errorMessageWithTrace }

export function isApiError(error: unknown, code: string): boolean {
  return error instanceof ApiRequestError && error.code === code
}
