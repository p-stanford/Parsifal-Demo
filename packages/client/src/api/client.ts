import router from '@/router'

const DEFAULT_BASE_URL = ''
const AUTH_USER_STORAGE_KEY = 'hermes_auth_user_id'
const USER_SCOPED_STORAGE_KEYS = [
  'hermes_active_profile_name',
  'hermes_active_session',
  'hermes_chat_input_drafts_v1',
  'gc_user_id',
  'gc_user_name',
  'gc_user_description',
]
const USER_SCOPED_STORAGE_PREFIXES = [
  'hermes_active_session_',
  'hermes_session_pins_v1_',
  'hermes_human_only_v1_',
  'parsifal:reasoning_effort:',
]

function isDesktopShell(): boolean {
  return typeof window !== 'undefined' &&
    (window as typeof window & { parsifalDesktop?: { isDesktop?: boolean } }).parsifalDesktop?.isDesktop === true
}

function getBaseUrl(): string {
  if ((import.meta.env.VITE_PARSIFAL_PREVIEW ?? import.meta.env.VITE_HERMES_PREVIEW) === '1') return DEFAULT_BASE_URL
  if (isDesktopShell()) return DEFAULT_BASE_URL
  return localStorage.getItem('hermes_server_url') || DEFAULT_BASE_URL
}

export function getApiKey(): string {
  return localStorage.getItem('hermes_api_key') || ''
}

export function setServerUrl(url: string) {
  localStorage.setItem('hermes_server_url', url)
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const payload = token.split('.')[1]
  if (!payload) return null
  try {
    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/')
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')
    return JSON.parse(atob(padded)) as Record<string, unknown>
  } catch {
    return null
  }
}

function userIdFromToken(token: string): string | null {
  const payload = decodeJwtPayload(token)
  const sub = payload?.sub
  return typeof sub === 'string' && sub.trim() ? sub.trim() : null
}

function clearUserScopedStorage() {
  for (const key of USER_SCOPED_STORAGE_KEYS) {
    localStorage.removeItem(key)
  }
  const keysToRemove: string[] = []
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i)
    if (key && USER_SCOPED_STORAGE_PREFIXES.some(prefix => key.startsWith(prefix))) {
      keysToRemove.push(key)
    }
  }
  keysToRemove.forEach(key => localStorage.removeItem(key))
}

export function getStoredUserId(): string | null {
  return userIdFromToken(getApiKey()) || localStorage.getItem(AUTH_USER_STORAGE_KEY)
}

export function setApiKey(key: string) {
  const previousUserId = getStoredUserId()
  const nextUserId = userIdFromToken(key)
  if (previousUserId && nextUserId && previousUserId !== nextUserId) {
    clearUserScopedStorage()
  }
  localStorage.setItem('hermes_api_key', key)
  if (nextUserId) {
    localStorage.setItem(AUTH_USER_STORAGE_KEY, nextUserId)
  }
}

export function clearApiKey() {
  localStorage.removeItem('hermes_api_key')
}

export function hasApiKey(): boolean {
  return !!getApiKey()
}

export type StoredUserRole = 'super_admin' | 'admin'

export function getStoredUserRole(): StoredUserRole | null {
  const data = decodeJwtPayload(getApiKey())
  const role = data?.role
  return role === 'super_admin' || role === 'admin' ? role : null
}

export function isStoredSuperAdmin(): boolean {
  return getStoredUserRole() === 'super_admin'
}

export function getStoredUsername(): string | null {
  const data = decodeJwtPayload(getApiKey())
  return typeof data?.username === 'string' && data.username.length > 0 ? data.username : null
}

export function getActiveProfileName(): string | null {
  return localStorage.getItem('hermes_active_profile_name')
}

function bodyHasProfileSelector(body: BodyInit | null | undefined): boolean {
  if (typeof body !== 'string') return false
  try {
    const parsed = JSON.parse(body) as { profile?: unknown }
    return typeof parsed?.profile === 'string' && parsed.profile.trim().length > 0
  } catch {
    return false
  }
}

function shouldAttachProfileHeader(path: string, options: RequestInit): boolean {
  try {
    const url = new URL(path, 'http://parsifal.local')
    if (url.searchParams.has('profile')) return false
    if (url.pathname.startsWith('/api/parsifal/profiles')) return false
    if (isProfileWideSessionCollection(url.pathname)) return false
  } catch {
    if (path.startsWith('/api/parsifal/profiles')) return false
    if (isProfileWideSessionCollection(path.split('?')[0] || path)) return false
  }
  return !bodyHasProfileSelector(options.body)
}

function isProfileWideSessionCollection(pathname: string): boolean {
  return pathname === '/api/parsifal/sessions' ||
    pathname === '/api/parsifal/sessions/batch-delete' ||
    pathname === '/api/parsifal/search/sessions' ||
    pathname === '/api/parsifal/sessions/search' ||
    pathname === '/api/parsifal/sessions/conversations'
}

function emitAuthNotice(kind: 'expired' | 'forbidden') {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent('parsifal-auth-notice', { detail: { kind } }))
}

function messageFromErrorValue(value: unknown): string {
  if (typeof value === 'string') return value
  if (value == null) return ''
  if (typeof value !== 'object') return String(value)

  const record = value as Record<string, unknown>
  for (const key of ['message', 'error', 'detail', 'description']) {
    const message = messageFromErrorValue(record[key])
    if (message) return message
  }

  if (Array.isArray(value)) {
    return value.map(messageFromErrorValue).filter(Boolean).join('\n')
  }

  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

function responseErrorMessage(text: string, statusText: string): string {
  const trimmed = text.trim()
  if (!trimmed) return statusText
  try {
    const parsed = JSON.parse(trimmed)
    return messageFromErrorValue(parsed) || trimmed
  } catch {
    return trimmed
  }
}

export async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const base = getBaseUrl()
  const url = `${base}${path}`
  const isFormDataBody = typeof FormData !== 'undefined' && options.body instanceof FormData
  const headers: Record<string, string> = {
    ...(isFormDataBody ? {} : { 'Content-Type': 'application/json' }),
    ...options.headers as Record<string, string>,
  }

  const apiKey = getApiKey()
  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`
  }

  // Inject active profile header for request-scoped endpoints. Explicit profile
  // selectors in the URL/body and profile-name routes are validated directly.
  const profileName = getActiveProfileName()
  if (profileName && shouldAttachProfileHeader(path, options)) {
    headers['X-Parsifal-Profile'] = profileName
  }

  const res = await fetch(url, { ...options, headers })

  // Global 401 handler — only redirect to login for local BFF endpoints
  // Proxied gateway requests should not trigger logout
  const isLocalBff = !path.startsWith('/api/parsifal/v1/') &&
    !path.startsWith('/v1/')

  if (res.status === 401 && isLocalBff) {
    clearApiKey()
    emitAuthNotice('expired')
    if (router.currentRoute.value.name !== 'login') {
      router.replace({ name: 'login' })
    }
    throw new Error('Unauthorized')
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '')
    if (res.status === 403 && isLocalBff) {
      if (text.includes('User is disabled or does not exist')) {
        clearApiKey()
        emitAuthNotice('expired')
        if (router.currentRoute.value.name !== 'login') {
          router.replace({ name: 'login' })
        }
      } else {
        emitAuthNotice('forbidden')
      }
    }
    throw new Error(`API Error ${res.status}: ${responseErrorMessage(text, res.statusText)}`)
  }

  return res.json()
}

export function getBaseUrlValue(): string {
  return getBaseUrl()
}
