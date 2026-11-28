const retryableByCategory = {
  timeout: true,
  rate_limited: true,
  auth_failed: false,
  permission_denied: false,
  network: true,
  provider_error: false,
  invalid_response: false,
  unknown_outcome: false,
} as const

export type DispatchErrorCategory = keyof typeof retryableByCategory

export interface DispatchFailure {
  category: DispatchErrorCategory
  retryable: boolean
}

export function classifyDispatchError(error: unknown): DispatchFailure {
  const details = error !== null && typeof error === 'object'
    ? error as { category?: unknown; retryable?: unknown; status?: unknown; httpStatus?: unknown; code?: unknown; name?: unknown }
    : {}
  const status = details.httpStatus ?? details.status
  let category: DispatchErrorCategory
  if (typeof details.category === 'string' && Object.hasOwn(retryableByCategory, details.category)) {
    category = details.category as DispatchErrorCategory
  } else if (details.category === 'credential_missing' || status === 401) {
    category = 'auth_failed'
  } else if (details.category === 'not_allowed' || status === 403) {
    category = 'permission_denied'
  } else if (details.category === 'response_too_large' || details.name === 'SyntaxError') {
    category = 'invalid_response'
  } else if (status === 429) {
    category = 'rate_limited'
  } else if (status === 408 || status === 504 || details.name === 'TimeoutError' || details.code === 'ETIMEDOUT') {
    category = 'timeout'
  } else if (typeof details.code === 'string' &&
    ['ECONNRESET', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH'].includes(details.code)) {
    category = 'network'
  } else {
    category = 'provider_error'
  }
  const retryable = category === 'auth_failed' || category === 'permission_denied' || category === 'invalid_response' ||
    category === 'unknown_outcome' || details.category === 'config_invalid'
    ? false
    : typeof details.retryable === 'boolean' ? details.retryable
      : retryableByCategory[category] || (category === 'provider_error' && typeof status === 'number' && status >= 500 && status < 600)
  return { category, retryable }
}
