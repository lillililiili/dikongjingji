// The fields of the HTTP client's ApiRequestError, read by shape so this module stays testable
// without the uni-app client. Used by the trial and records pages to send the user to sign in.
function apiFailure(error: unknown): { status: number | null; code: string | null } {
  if (!error || typeof error !== 'object') return { status: null, code: null }
  const { status, code } = error as { status?: unknown; code?: unknown }
  return {
    status: typeof status === 'number' ? status : null,
    code: typeof code === 'string' ? code : null,
  }
}

export function isUnauthorizedError(error: unknown): boolean {
  const failure = apiFailure(error)
  return failure.status === 401 || failure.code === 'COMMON_UNAUTHORIZED'
}
