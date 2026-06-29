import type { Context } from 'koa'
import { createPublicKey, createVerify, randomBytes } from 'crypto'
import { checkPassword, recordPasswordFailure, recordPasswordSuccess, extractIp, getLockedIps, unlockIp, unlockAll } from '../services/login-limiter'
import {
  DEFAULT_PASSWORD,
  DEFAULT_USERNAME,
  bootstrapDefaultSuperAdmin,
  claimUnownedSessionsForUser,
  countActiveSuperAdmins,
  countUsers,
  createUser,
  deleteUser,
  findUserById,
  findUserByUsername,
  getUserAvatar,
  listUserProfiles,
  listUsers,
  setUserAvatar,
  updateUser,
  updateUsername,
  updateUserPassword,
  verifyPassword,
  type UserRole,
  type UserRecord,
  type UserStatus,
} from '../db/parsifal/users-store'
import { issueUserJwt } from '../middleware/user-auth'
import { listProfileNamesFromDisk } from '../services/parsifal/parsifal-profile'
import { startOutboundRelayClient } from '../services/global-agent/outbound-relay-client'
import { ensureDemoAccountWorkspace } from '../services/demo-workspace'

/**
 * GET /api/auth/status
 * Check if username/password login is configured (public).
 */
export async function authStatus(ctx: Context) {
  ctx.body = {
    hasPasswordLogin: isEffectivePasswordLoginEnabled(),
    hasUsers: countUsers() > 0,
    hasMicrosoftLogin: isMicrosoftLoginConfigured(),
  }
}

/**
 * GET /api/auth/me
 * Return the authenticated account.
 */
export async function currentUser(ctx: Context) {
  const userId = ctx.state.user?.id
  const user = userId ? findUserById(userId) : null
  if (!user) {
    ctx.status = 404
    ctx.body = { error: 'User not found' }
    return
  }
  ctx.body = {
    user: {
      id: user.id,
      username: user.username,
      role: user.role,
      status: user.status,
      created_at: user.created_at,
      updated_at: user.updated_at,
      last_login_at: user.last_login_at,
      avatar: user.avatar || '',
      requiresCredentialChange: (process.env.PARSIFAL_DESKTOP ?? process.env.HERMES_DESKTOP) === 'true'
        ? false
        : user.username === DEFAULT_USERNAME && verifyPassword(DEFAULT_PASSWORD, user.password_hash),
    },
  }
}

const MAX_AVATAR_BYTES = 500 * 1024

function isValidAvatarPayload(value: unknown): { ok: true; json: string } | { ok: false; error: string } {
  if (!value || typeof value !== 'object') return { ok: false, error: 'Invalid avatar payload' }
  const obj = value as Record<string, unknown>
  const type = obj.type
  if (type !== 'image' && type !== 'default') return { ok: false, error: 'Avatar type must be "image" or "default"' }
  if (type === 'image') {
    if (typeof obj.dataUrl !== 'string' || !obj.dataUrl.startsWith('data:image/')) {
      return { ok: false, error: 'Image avatar must include a dataUrl' }
    }
    if (obj.dataUrl.length > MAX_AVATAR_BYTES) {
      return { ok: false, error: `Avatar image is too large (max ${MAX_AVATAR_BYTES} bytes)` }
    }
  }
  if (obj.seed != null && typeof obj.seed !== 'string') {
    return { ok: false, error: 'Avatar seed must be a string' }
  }
  return { ok: true, json: JSON.stringify(value) }
}

/**
 * GET /api/auth/avatar
 * Return the authenticated user's avatar JSON string.
 */
export async function getMyAvatar(ctx: Context) {
  const userId = ctx.state.user?.id
  if (!userId) {
    ctx.status = 401
    ctx.body = { error: 'Unauthorized' }
    return
  }
  ctx.body = { avatar: getUserAvatar(userId) }
}

/**
 * PUT /api/auth/avatar
 * Update the authenticated user's avatar. Body: { avatar: <json string> } OR
 * body directly contains the avatar object { type, dataUrl?, seed? }.
 */
export async function updateMyAvatar(ctx: Context) {
  const userId = ctx.state.user?.id
  if (!userId) {
    ctx.status = 401
    ctx.body = { error: 'Unauthorized' }
    return
  }
  const body = ctx.request.body as { avatar?: unknown } & Record<string, unknown>
  // Accept both { avatar: "<json string>" } and a direct avatar object
  const candidate = body && Object.prototype.hasOwnProperty.call(body, 'avatar') ? body.avatar : body
  if (typeof candidate === 'string') {
    if (candidate.length > MAX_AVATAR_BYTES * 2) {
      ctx.status = 400
      ctx.body = { error: 'Avatar string is too large' }
      return
    }
    try {
      const parsed = JSON.parse(candidate)
      const validation = isValidAvatarPayload(parsed)
      if (!validation.ok) {
        ctx.status = 400
        ctx.body = { error: validation.error }
        return
      }
      const ok = setUserAvatar(userId, candidate)
      if (!ok) {
        ctx.status = 500
        ctx.body = { error: 'Failed to save avatar' }
        return
      }
      ctx.body = { success: true, avatar: candidate }
      return
    } catch {
      ctx.status = 400
      ctx.body = { error: 'Avatar string is not valid JSON' }
      return
    }
  }
  const validation = isValidAvatarPayload(candidate)
  if (!validation.ok) {
    ctx.status = 400
    ctx.body = { error: validation.error }
    return
  }
  const ok = setUserAvatar(userId, validation.json)
  if (!ok) {
    ctx.status = 500
    ctx.body = { error: 'Failed to save avatar' }
    return
  }
  ctx.body = { success: true, avatar: validation.json }
}

async function passwordLogin(
  ctx: Context,
  username: string,
  password: string,
): Promise<{ ok: true; token: string; user: UserRecord } | { ok: false }> {
  if (!isEffectivePasswordLoginEnabled()) {
    ctx.status = 404
    ctx.body = { error: 'Password login is disabled' }
    return { ok: false }
  }

  const ip = extractIp(ctx)
  const result = checkPassword(ip)
  if (!result.allowed) {
    ctx.status = result.status
    ctx.body = { error: 'Too many login attempts, please try again later' }
    return { ok: false }
  }

  const existingUserCount = countUsers()
  let user = existingUserCount === 0
    ? bootstrapDefaultSuperAdmin(username, password)
    : findUserByUsername(username)

  // Auto-provision first-time login for @parsifalcorp.com emails
  if (!user && existingUserCount > 0 && username.toLowerCase().endsWith('@parsifalcorp.com')) {
    if (password.length < 6) {
      ctx.status = 400
      ctx.body = { error: 'Password must be at least 6 characters' }
      return { ok: false }
    }
    user = createUser({ username: username.toLowerCase(), password, role: 'admin', status: 'active', profiles: ['default'] }) ?? null
  }

  if (!user || user.status !== 'active' || (existingUserCount > 0 && !verifyPassword(password, user.password_hash))) {
    recordPasswordFailure(ip)
    ctx.status = 401
    ctx.body = { error: 'Invalid username or password' }
    return { ok: false }
  }

  try {
    if (countUsers() === 1) {
      claimUnownedSessionsForUser(user.id)
    }
    const token = await issueUserJwt(user)
    recordPasswordSuccess(ip)
    return { ok: true, token, user }
  } catch (err: any) {
    ctx.status = 500
    ctx.body = { error: err?.message || 'Failed to issue login token' }
    return { ok: false }
  }
}

function accessibleProfileNames(user: UserRecord): string[] {
  if (user.role === 'super_admin') return listProfileNamesFromDisk()
  return listUserProfiles(user.id).map(profile => profile.profile_name)
}

/**
 * POST /api/auth/login
 * Authenticate with username/password (public).
 * Returns a user-scoped JWT on success.
 */
export async function login(ctx: Context) {
  const { username, password } = ctx.request.body as { username?: string; password?: string }
  if (!username || !password) {
    ctx.status = 400
    ctx.body = { error: 'Username and password are required' }
    return
  }

  const result = await passwordLogin(ctx, username, password)
  if (!result.ok) return
  ctx.body = { token: result.token }
}

function normalizeRelayUrl(input: string): string | null {
  try {
    const url = new URL(input)
    if (!['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol)) return null
    url.username = ''
    url.password = ''
    return url.toString()
  } catch {
    return null
  }
}

/**
 * POST /api/auth/mcu-login
 * Authenticate with the existing username/password login and connect this
 * Parsifal Studio instance to the relay URL provided by an MCU/device client.
 * Body: { token, url, id, account, password }.
 */
export async function microcontrollerLogin(ctx: Context) {
  const {
    token: relayToken,
    url,
    id,
    account,
    password,
  } = ctx.request.body as {
    token?: string
    url?: string
    id?: string
    account?: string
    password?: string
  }

  if (!relayToken || !url || !id || !account || !password) {
    ctx.status = 400
    ctx.body = { error: 'token, url, id, account and password are required' }
    return
  }

  const relayUrl = normalizeRelayUrl(url)
  if (!relayUrl) {
    ctx.status = 400
    ctx.body = { error: 'url must be a valid http, https, ws, or wss URL' }
    return
  }

  const result = await passwordLogin(ctx, account, password)
  if (!result.ok) return

  const client = startOutboundRelayClient({
    connectionId: id.trim(),
    relayUrl,
    relayToken,
    instanceId: id.trim(),
  })
  if (!client) {
    ctx.status = 400
    ctx.body = { error: 'Failed to start relay client' }
    return
  }

  ctx.body = {
    token: result.token,
    profiles: accessibleProfileNames(result.user),
    relay: {
      connected: true,
      id: id.trim(),
      url: relayUrl,
    },
  }
}

/**
 * POST /api/auth/setup
 * Set up username/password (protected).
 */
export async function setupPassword(ctx: Context) {
  ctx.status = 400
  ctx.body = { error: 'Password login is managed by user accounts' }
}

/**
 * POST /api/auth/change-password
 * Change password (protected).
 */
export async function changePassword(ctx: Context) {
  if (!isPasswordLoginEnabled()) {
    ctx.status = 404
    ctx.body = { error: 'Password login is disabled' }
    return
  }

  const { currentPassword, newPassword } = ctx.request.body as { currentPassword?: string; newPassword?: string }
  if (!currentPassword || !newPassword) {
    ctx.status = 400
    ctx.body = { error: 'Current password and new password are required' }
    return
  }
  if (newPassword.length < 6) {
    ctx.status = 400
    ctx.body = { error: 'New password must be at least 6 characters' }
    return
  }

  const userId = ctx.state.user?.id
  const user = userId ? findUserById(userId) : null
  if (!user || !verifyPassword(currentPassword, user.password_hash)) {
    ctx.status = 400
    ctx.body = { error: 'Current password is incorrect' }
    return
  }

  updateUserPassword(user.id, newPassword)
  ctx.body = { success: true }
}

/**
 * POST /api/auth/change-username
 * Change username (protected).
 */
export async function changeUsername(ctx: Context) {
  if (!isPasswordLoginEnabled()) {
    ctx.status = 404
    ctx.body = { error: 'Username is managed by Microsoft login' }
    return
  }

  const { currentPassword, newUsername } = ctx.request.body as { currentPassword?: string; newUsername?: string }
  if (!currentPassword || !newUsername) {
    ctx.status = 400
    ctx.body = { error: 'Current password and new username are required' }
    return
  }
  if (newUsername.length < 2) {
    ctx.status = 400
    ctx.body = { error: 'Username must be at least 2 characters' }
    return
  }

  const userId = ctx.state.user?.id
  const user = userId ? findUserById(userId) : null
  if (!user || !verifyPassword(currentPassword, user.password_hash)) {
    ctx.status = 400
    ctx.body = { error: 'Current password is incorrect' }
    return
  }

  const existing = findUserByUsername(newUsername)
  if (existing && existing.id !== user.id) {
    ctx.status = 409
    ctx.body = { error: 'Username already exists' }
    return
  }

  updateUsername(user.id, newUsername)
  ctx.body = { success: true }
}

/**
 * DELETE /api/auth/password
 * Remove username/password login (protected).
 */
export async function removePassword(ctx: Context) {
  ctx.status = 400
  ctx.body = { error: 'Password login cannot be removed for user accounts' }
}

function normalizeRole(value: unknown): UserRole | null {
  return value === 'super_admin' || value === 'admin' ? value : null
}

function normalizeStatus(value: unknown): UserStatus | null {
  return value === 'active' || value === 'disabled' ? value : null
}

function normalizeProfiles(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return [...new Set(value.map(item => String(item || '').trim()).filter(Boolean))]
}

function validateProfiles(profiles: string[]): string | null {
  const available = new Set(listProfileNamesFromDisk())
  const missing = profiles.find(profile => !available.has(profile))
  return missing || null
}

function isEmailUsername(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}

/**
 * GET /api/auth/users
 * Super admin user management list.
 */
export async function listManagedUsers(ctx: Context) {
  ctx.body = {
    users: listUsers(),
    profiles: listProfileNamesFromDisk(),
  }
}

/**
 * POST /api/auth/users
 * Create a user account. Super admin only.
 */
export async function createManagedUser(ctx: Context) {
  const body = ctx.request.body as {
    username?: string
    password?: string
    role?: unknown
    status?: unknown
    profiles?: unknown
    defaultProfile?: string | null
  }
  const username = String(body.username || '').trim()
  const password = String(body.password || '')
  const role = normalizeRole(body.role || 'admin')
  const status = normalizeStatus(body.status || 'active')
  const profiles = normalizeProfiles(body.profiles)

  if (username.length < 2) {
    ctx.status = 400
    ctx.body = { error: 'Username must be at least 2 characters' }
    return
  }
  if (!isPasswordLoginEnabled() && !isEmailUsername(username)) {
    ctx.status = 400
    ctx.body = { error: 'Microsoft-only users must be created with their verified email address' }
    return
  }
  if (isPasswordLoginEnabled() && password.length < 6) {
    ctx.status = 400
    ctx.body = { error: 'Password must be at least 6 characters' }
    return
  }
  if (!role || !status) {
    ctx.status = 400
    ctx.body = { error: 'Invalid role or status' }
    return
  }
  if (findUserByUsername(username)) {
    ctx.status = 409
    ctx.body = { error: 'Username already exists' }
    return
  }

  const missingProfile = validateProfiles(profiles)
  if (missingProfile) {
    ctx.status = 400
    ctx.body = { error: `Profile "${missingProfile}" does not exist` }
    return
  }

  const user = createUser({
    username,
    password: isPasswordLoginEnabled() ? password : randomBytes(32).toString('hex'),
    role,
    status,
    profiles: role === 'super_admin' ? [] : profiles,
    defaultProfile: body.defaultProfile,
  })
  ctx.status = 201
  ctx.body = { user, users: listUsers() }
}

/**
 * PUT /api/auth/users/:id
 * Update user account metadata, password, and profile bindings.
 */
export async function updateManagedUser(ctx: Context) {
  const id = Number(ctx.params.id)
  const user = Number.isInteger(id) ? findUserById(id) : null
  if (!user) {
    ctx.status = 404
    ctx.body = { error: 'User not found' }
    return
  }

  const body = ctx.request.body as {
    username?: string
    password?: string
    role?: unknown
    status?: unknown
    profiles?: unknown
    defaultProfile?: string | null
  }
  const username = body.username == null ? undefined : String(body.username).trim()
  const password = body.password == null ? undefined : String(body.password)
  const role = body.role == null ? undefined : normalizeRole(body.role)
  const status = body.status == null ? undefined : normalizeStatus(body.status)
  const profiles = body.profiles == null ? undefined : normalizeProfiles(body.profiles)

  if (username !== undefined && username.length < 2) {
    ctx.status = 400
    ctx.body = { error: 'Username must be at least 2 characters' }
    return
  }
  if (!isPasswordLoginEnabled() && username && username !== user.username) {
    ctx.status = 400
    ctx.body = { error: 'Username is managed by Microsoft login' }
    return
  }
  if (!isPasswordLoginEnabled() && password) {
    ctx.status = 400
    ctx.body = { error: 'Password login is disabled' }
    return
  }
  if (password !== undefined && password.length > 0 && password.length < 6) {
    ctx.status = 400
    ctx.body = { error: 'Password must be at least 6 characters' }
    return
  }
  if (body.role != null && !role || body.status != null && !status) {
    ctx.status = 400
    ctx.body = { error: 'Invalid role or status' }
    return
  }
  if (username && username !== user.username) {
    const existing = findUserByUsername(username)
    if (existing && existing.id !== user.id) {
      ctx.status = 409
      ctx.body = { error: 'Username already exists' }
      return
    }
  }

  const nextRole = role || user.role
  const nextStatus = status || user.status
  const currentUserId = ctx.state.user?.id
  if (user.id === currentUserId && nextStatus !== 'active') {
    ctx.status = 400
    ctx.body = { error: 'You cannot disable your own account' }
    return
  }
  if (user.role === 'super_admin' && user.status === 'active' && (nextRole !== 'super_admin' || nextStatus !== 'active') && countActiveSuperAdmins(user.id) === 0) {
    ctx.status = 400
    ctx.body = { error: 'At least one active super administrator is required' }
    return
  }

  if (profiles) {
    const missingProfile = validateProfiles(profiles)
    if (missingProfile) {
      ctx.status = 400
      ctx.body = { error: `Profile "${missingProfile}" does not exist` }
      return
    }
  }

  updateUser({
    userId: user.id,
    username,
    password: password || undefined,
    role: role || undefined,
    status: status || undefined,
    profiles: nextRole === 'super_admin' ? [] : profiles,
    defaultProfile: body.defaultProfile,
  })
  ctx.body = { user: findUserById(user.id), users: listUsers() }
}

/**
 * DELETE /api/auth/users/:id
 * Delete a user account. Super admin only.
 */
export async function deleteManagedUser(ctx: Context) {
  const id = Number(ctx.params.id)
  const user = Number.isInteger(id) ? findUserById(id) : null
  if (!user) {
    ctx.status = 404
    ctx.body = { error: 'User not found' }
    return
  }

  if (ctx.state.user?.id === user.id) {
    ctx.status = 400
    ctx.body = { error: 'You cannot delete your own account' }
    return
  }
  if (user.role === 'super_admin' && user.status === 'active' && countActiveSuperAdmins(user.id) === 0) {
    ctx.status = 400
    ctx.body = { error: 'At least one active super administrator is required' }
    return
  }

  deleteUser(user.id)
  ctx.body = { success: true, users: listUsers() }
}

/**
 * GET /api/auth/locked-ips
 * List all currently locked IPs (protected).
 */
export async function listLockedIps(ctx: Context) {
  const locks = getLockedIps()
  ctx.body = { locks }
}

/**
 * DELETE /api/auth/locked-ips?ip=xxx
 * Unlock a specific IP. No ip param = unlock all.
 */
export async function unlockIpHandler(ctx: Context) {
  const ip = ctx.query.ip as string
  if (ip) {
    const found = unlockIp(ip)
    if (!found) {
      ctx.status = 404
      ctx.body = { error: 'IP not locked' }
      return
    }
    ctx.body = { success: true }
    return
  }
  // No IP specified — unlock all
  const count = unlockAll()
  ctx.body = { success: true, count }
}

const MICROSOFT_OAUTH_STATE_COOKIE = 'hermes_ms_oauth_state'
const MICROSOFT_OAUTH_STATE_TTL_MS = 10 * 60 * 1000
const MICROSOFT_SCOPES = 'openid profile email'
const MICROSOFT_CLOCK_SKEW_SECONDS = 300

interface MicrosoftAuthConfig {
  clientId: string
  clientSecret: string
  tenantId: string
  redirectUri: string
  frontendUrl: string
  allowedDomains: string[]
  allowedTenantIds: string[]
}

interface MicrosoftJwk {
  kid: string
  kty: string
  use?: string
  n?: string
  e?: string
  alg?: string
  [key: string]: unknown
}

interface MicrosoftJwtHeader {
  alg?: string
  kid?: string
  typ?: string
}

interface MicrosoftIdTokenClaims {
  aud?: string
  iss?: string
  exp?: number
  nbf?: number
  preferred_username?: string
  email?: string
  upn?: string
  tid?: string
}

let microsoftJwksCache: { tenantId: string; keys: MicrosoftJwk[]; expiresAt: number } | null = null

function envValue(name: string): string {
  return String(process.env[name] || '').trim()
}

function envFlagEnabled(name: string): boolean {
  return ['1', 'true', 'yes', 'on'].includes(envValue(name).toLowerCase())
}

function isPasswordLoginEnabled(): boolean {
  return !envFlagEnabled('AUTH_PASSWORD_LOGIN_DISABLED')
}

function isEffectivePasswordLoginEnabled(): boolean {
  return isPasswordLoginEnabled()
}

function envList(name: string): string[] {
  return envValue(name)
    .split(/[\s,;]+/)
    .map(item => item.trim())
    .filter(Boolean)
}

function isSafeMicrosoftTenantId(value: string): boolean {
  return /^[A-Za-z0-9._-]+$/.test(value)
}

function normalizeMicrosoftTenantId(value: string): string | null {
  const tenant = value || 'organizations'
  return isSafeMicrosoftTenantId(tenant) ? tenant : null
}

function isHttpsRequest(ctx: Context): boolean {
  if (ctx.secure) return true
  return ctx.get('x-forwarded-proto').split(',')[0]?.trim().toLowerCase() === 'https'
}

function requestOrigin(ctx: Context): string {
  const proto = ctx.get('x-forwarded-proto').split(',')[0]?.trim() || ctx.protocol || (ctx.secure ? 'https' : 'http')
  const host = ctx.get('x-forwarded-host').split(',')[0]?.trim() || ctx.host
  return `${proto}://${host}`
}

function frontendUrl(ctx: Context): string {
  return envValue('FRONTEND_URL') || requestOrigin(ctx)
}

function microsoftRedirectUri(ctx: Context): string {
  return envValue('MICROSOFT_REDIRECT_URI') || `${requestOrigin(ctx)}/api/auth/microsoft/callback`
}

function getMicrosoftAuthConfig(ctx: Context): { ok: true; config: MicrosoftAuthConfig } | { ok: false; error: string } {
  const clientId = envValue('MICROSOFT_CLIENT_ID')
  const clientSecret = envValue('MICROSOFT_CLIENT_SECRET')
  const tenantId = normalizeMicrosoftTenantId(envValue('MICROSOFT_TENANT_ID'))
  const allowedDomains = envList('MICROSOFT_ALLOWED_DOMAINS')
    .map(domain => domain.toLowerCase().replace(/^@/, ''))
    .filter(domain => /^[a-z0-9*.-]+$/.test(domain))
  const allowedTenantIds = envList('MICROSOFT_ALLOWED_TENANTS')
    .map(tenant => tenant.toLowerCase())
    .filter(isGuidTenant)

  if (!clientId || !clientSecret) {
    return { ok: false, error: 'microsoft_not_configured' }
  }
  if (!tenantId) {
    return { ok: false, error: 'invalid_microsoft_tenant' }
  }

  return {
    ok: true,
    config: {
      clientId,
      clientSecret,
      tenantId,
      redirectUri: microsoftRedirectUri(ctx),
      frontendUrl: frontendUrl(ctx),
      allowedDomains,
      allowedTenantIds,
    },
  }
}

function isMicrosoftLoginConfigured(): boolean {
  return Boolean(envValue('MICROSOFT_CLIENT_ID') && envValue('MICROSOFT_CLIENT_SECRET') && normalizeMicrosoftTenantId(envValue('MICROSOFT_TENANT_ID')))
}

function microsoftAuthorizeEndpoint(tenantId: string): string {
  return `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/authorize`
}

function microsoftTokenEndpoint(tenantId: string): string {
  return `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`
}

function microsoftJwksEndpoint(tenantId: string): string {
  return `https://login.microsoftonline.com/${tenantId}/discovery/v2.0/keys`
}

function microsoftFrontendRedirect(target: string, values: Record<string, string>): string {
  const url = new URL(target)
  url.hash = `/_auth?${new URLSearchParams(values).toString()}`
  return url.toString()
}

function redirectWithMicrosoftError(ctx: Context, error: string, target = frontendUrl(ctx)): void {
  ctx.redirect(microsoftFrontendRedirect(target, { _mserror: error }))
}

function base64UrlJson<T>(value: string): T {
  return JSON.parse(Buffer.from(value, 'base64url').toString('utf-8')) as T
}

function clearMicrosoftStateCookie(ctx: Context): void {
  ctx.cookies.set(MICROSOFT_OAUTH_STATE_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: ctx.secure === true,
    expires: new Date(0),
    overwrite: true,
  })
}

async function fetchMicrosoftJwks(tenantId: string): Promise<MicrosoftJwk[]> {
  const now = Date.now()
  if (microsoftJwksCache?.tenantId === tenantId && microsoftJwksCache.expiresAt > now) {
    return microsoftJwksCache.keys
  }

  const res = await fetch(microsoftJwksEndpoint(tenantId), {
    headers: { Accept: 'application/json' },
  })
  if (!res.ok) throw new Error('microsoft_jwks_fetch_failed')
  const data = await res.json() as { keys?: MicrosoftJwk[] }
  const keys = Array.isArray(data.keys) ? data.keys : []
  microsoftJwksCache = {
    tenantId,
    keys,
    expiresAt: now + 60 * 60 * 1000,
  }
  return keys
}

function verifyMicrosoftTokenSignature(idToken: string, key: MicrosoftJwk): boolean {
  const [encodedHeader, encodedPayload, encodedSignature] = idToken.split('.')
  const verifier = createVerify('RSA-SHA256')
  verifier.update(`${encodedHeader}.${encodedPayload}`)
  verifier.end()
  const publicKey = createPublicKey({ key, format: 'jwk' } as any)
  return verifier.verify(publicKey, Buffer.from(encodedSignature, 'base64url'))
}

function isGuidTenant(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}

function validateMicrosoftClaims(claims: MicrosoftIdTokenClaims, config: MicrosoftAuthConfig): string | null {
  const nowSeconds = Math.floor(Date.now() / 1000)
  const tenantId = String(claims.tid || '').toLowerCase()

  if (claims.aud !== config.clientId) return 'invalid_audience'
  if (!claims.exp || nowSeconds > claims.exp + MICROSOFT_CLOCK_SKEW_SECONDS) return 'token_expired'
  if (claims.nbf && nowSeconds + MICROSOFT_CLOCK_SKEW_SECONDS < claims.nbf) return 'token_not_yet_valid'

  const issuer = String(claims.iss || '')
  if (isGuidTenant(config.tenantId)) {
    const expectedIssuer = `https://login.microsoftonline.com/${config.tenantId}/v2.0`
    if (issuer.toLowerCase() !== expectedIssuer.toLowerCase()) return 'invalid_issuer'
    if (tenantId !== config.tenantId.toLowerCase()) return 'invalid_tenant'
  } else if (!/^https:\/\/login\.microsoftonline\.com\/[0-9a-f-]+\/v2\.0$/i.test(issuer)) {
    return 'invalid_issuer'
  }

  if (config.allowedTenantIds.length > 0 && (!tenantId || !config.allowedTenantIds.includes(tenantId))) {
    return 'invalid_tenant'
  }

  return null
}

async function verifyMicrosoftIdToken(idToken: string, config: MicrosoftAuthConfig): Promise<MicrosoftIdTokenClaims> {
  const parts = idToken.split('.')
  if (parts.length !== 3) throw new Error('invalid_id_token')

  const header = base64UrlJson<MicrosoftJwtHeader>(parts[0])
  const claims = base64UrlJson<MicrosoftIdTokenClaims>(parts[1])
  if (header.alg !== 'RS256' || !header.kid) throw new Error('unsupported_id_token')

  const keys = await fetchMicrosoftJwks(config.tenantId)
  const key = keys.find(candidate => candidate.kid === header.kid)
  if (!key || !verifyMicrosoftTokenSignature(idToken, key)) throw new Error('invalid_id_token_signature')

  const claimError = validateMicrosoftClaims(claims, config)
  if (claimError) throw new Error(claimError)

  return claims
}

function microsoftEmailFromClaims(claims: MicrosoftIdTokenClaims): string {
  return String(claims.preferred_username || claims.email || claims.upn || '').toLowerCase().trim()
}

function microsoftEmailAllowed(email: string, config: MicrosoftAuthConfig): boolean {
  if (config.allowedDomains.length === 0) return true
  const domain = email.split('@').pop()?.toLowerCase() || ''
  return config.allowedDomains.some(allowed => {
    if (allowed.startsWith('*.')) {
      const suffix = allowed.slice(1)
      return domain.endsWith(suffix) && domain.length > suffix.length
    }
    return domain === allowed
  })
}

function microsoftSuperAdminEmails(): Set<string> {
  return new Set(envList('MICROSOFT_SUPER_ADMIN_EMAILS')
    .map(email => email.toLowerCase())
    .filter(email => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))
}

function microsoftRoleForVerifiedEmail(email: string): UserRole | null {
  const superAdminEmails = microsoftSuperAdminEmails()
  const isListedSuperAdmin = superAdminEmails.has(email)
  if (countActiveSuperAdmins() === 0) {
    if (superAdminEmails.size > 0 && !isListedSuperAdmin) return null
    return 'super_admin'
  }
  return isListedSuperAdmin ? 'super_admin' : 'admin'
}

/**
 * GET /api/auth/microsoft
 * Redirect browser to Microsoft login (public).
 */
export async function microsoftAuthRedirect(ctx: Context) {
  const configResult = getMicrosoftAuthConfig(ctx)
  if (!configResult.ok) {
    redirectWithMicrosoftError(ctx, configResult.error)
    return
  }

  const state = randomBytes(32).toString('base64url')
  ctx.cookies.set(MICROSOFT_OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: 'lax',
    secure: ctx.secure === true,
    maxAge: MICROSOFT_OAUTH_STATE_TTL_MS,
    overwrite: true,
  })

  const { config } = configResult
  const params = new URLSearchParams({
    client_id: config.clientId,
    response_type: 'code',
    redirect_uri: config.redirectUri,
    scope: MICROSOFT_SCOPES,
    response_mode: 'query',
    state,
  })
  ctx.redirect(`${microsoftAuthorizeEndpoint(config.tenantId)}?${params}`)
}

/**
 * GET /api/auth/microsoft/callback
 * Exchange OAuth code, provision user, issue JWT, redirect to frontend (public).
 */
export async function microsoftAuthCallback(ctx: Context) {
  const configResult = getMicrosoftAuthConfig(ctx)
  const frontend = configResult.ok ? configResult.config.frontendUrl : frontendUrl(ctx)
  const { code, error, state } = ctx.query as { code?: string; error?: string; state?: string }

  if (error || !code) {
    clearMicrosoftStateCookie(ctx)
    redirectWithMicrosoftError(ctx, error || 'no_code', frontend)
    return
  }
  if (!configResult.ok) {
    clearMicrosoftStateCookie(ctx)
    redirectWithMicrosoftError(ctx, configResult.error, frontend)
    return
  }

  const expectedState = ctx.cookies.get(MICROSOFT_OAUTH_STATE_COOKIE)
  clearMicrosoftStateCookie(ctx)
  if (!state || !expectedState || state !== expectedState) {
    redirectWithMicrosoftError(ctx, 'invalid_state', frontend)
    return
  }

  const { config } = configResult
  let tokenData: Record<string, any>
  try {
    const res = await fetch(microsoftTokenEndpoint(config.tenantId), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        code,
        redirect_uri: config.redirectUri,
        grant_type: 'authorization_code',
        scope: MICROSOFT_SCOPES,
      }).toString(),
    })
    tokenData = await res.json() as Record<string, any>
    if (!res.ok) {
      redirectWithMicrosoftError(ctx, String(tokenData.error || 'token_exchange_failed'), frontend)
      return
    }
  } catch {
    redirectWithMicrosoftError(ctx, 'token_exchange_failed', frontend)
    return
  }

  if (!tokenData.id_token) {
    redirectWithMicrosoftError(ctx, String(tokenData.error || 'no_id_token'), frontend)
    return
  }

  let email: string
  try {
    const claims = await verifyMicrosoftIdToken(String(tokenData.id_token), config)
    email = microsoftEmailFromClaims(claims)
  } catch (err: any) {
    redirectWithMicrosoftError(ctx, err?.message || 'token_decode_failed', frontend)
    return
  }

  if (!email) {
    redirectWithMicrosoftError(ctx, 'no_email', frontend)
    return
  }
  if (!microsoftEmailAllowed(email, config)) {
    redirectWithMicrosoftError(ctx, 'microsoft_domain_not_allowed', frontend)
    return
  }

  const role = microsoftRoleForVerifiedEmail(email)
  if (!role) {
    redirectWithMicrosoftError(ctx, 'microsoft_super_admin_required', frontend)
    return
  }

  let user = findUserByUsername(email)
  if (user && user.status !== 'active') {
    redirectWithMicrosoftError(ctx, 'account_disabled', frontend)
    return
  }
  if (!user) {
    user = createUser({
      username: email,
      password: randomBytes(32).toString('hex'),
      role,
      status: 'active',
      profiles: role === 'super_admin' ? [] : ['default'],
    }) ?? null
  } else if (role === 'super_admin' && user.role !== 'super_admin') {
    updateUser({
      userId: user.id,
      role: 'super_admin',
      profiles: [],
    })
    user = findUserById(user.id)
  }

  if (!user) {
    redirectWithMicrosoftError(ctx, 'account_create_failed', frontend)
    return
  }
  ensureDemoAccountWorkspace(user)

  let token: string
  try {
    if (countUsers() === 1) {
      claimUnownedSessionsForUser(user.id)
    }
    token = await issueUserJwt(user)
  } catch {
    redirectWithMicrosoftError(ctx, 'token_issue_failed', frontend)
    return
  }

  ctx.redirect(microsoftFrontendRedirect(frontend, { _mstoken: token }))
}
