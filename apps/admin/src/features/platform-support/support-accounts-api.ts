import type { ApiClient } from '@/core/http/api-client'
import type { Page } from '@/core/ui/use-paged-list'

export interface SupportAccount {
  accountId: string
  loginName: string
  displayName: string
  status: 'ACTIVE' | 'DISABLED' | 'LOCKED'
  createdAt: string
}

export interface SupportAccountDraft {
  loginName: string
  displayName: string
  password: string
}

export function draftError({ loginName, displayName, password }: SupportAccountDraft): string {
  const login = loginName.trim()
  if (!/^[a-z][a-z0-9_-]{3,31}$/.test(login)) return '登录名为 4–32 位，以小写字母开头，可使用数字、下划线和短横线'
  if (!displayName.trim() || displayName.trim().length > 40) return '请输入 1–40 个字符的显示名'
  const classes = [/[A-Z]/, /[a-z]/, /[0-9]/, /[^A-Za-z0-9]/].filter(re => re.test(password)).length
  if (!/^[!-~]{12,64}$/.test(password) || classes < 3 || password.toLowerCase().includes(login)) {
    return '口令需为 12–64 位英文字符，大小写字母、数字和符号至少包含三类，且不能包含登录名或空格'
  }
  return ''
}

export function supportAccountsApi(http: ApiClient) {
  const path = '/api/v1/ops/support-accounts'
  return {
    list: (page: number, size: number) => http.get<Page<SupportAccount>>(path, { page, size }),
    create: (draft: SupportAccountDraft, idempotencyKey: string) =>
      http.post<{ accountId: string }>(path, draft, { idempotencyKey }),
    disable: (id: string, idempotencyKey: string) =>
      http.post<void>(`${path}/${encodeURIComponent(id)}/disable`, undefined, { idempotencyKey }),
  }
}
