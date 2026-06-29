import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSign, generateKeyPairSync } from 'crypto'

describe('user auth tables and middleware', () => {
  let db: any = null

  beforeEach(async () => {
    vi.resetModules()
    vi.stubEnv('AUTH_JWT_SECRET', 'test-secret')
    const { DatabaseSync } = await import('node:sqlite')
    db = new DatabaseSync(':memory:')
    vi.doMock('../../packages/server/src/db/index', () => ({
      getDb: () => db,
      getStoragePath: () => ':memory:',
    }))
  })

  afterEach(() => {
    db?.close()
    db = null
    vi.doUnmock('../../packages/server/src/db/index')
    vi.doUnmock('../../packages/server/src/services/parsifal/parsifal-profile')
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  async function initUsers() {
    const schemas = await import('../../packages/server/src/db/parsifal/schemas')
    schemas.initAllParsifalTables()
    return {
      schemas,
      users: await import('../../packages/server/src/db/parsifal/users-store'),
      auth: await import('../../packages/server/src/middleware/user-auth'),
    }
  }

  function makeCtx(user: any, profile: string) {
    return {
      state: { user },
      query: { profile },
      request: { body: {} },
      get: vi.fn((name: string) => name.toLowerCase() === 'x-parsifal-profile' ? '' : ''),
      status: 200,
      body: null,
    } as any
  }

  function base64UrlJson(value: unknown): string {
    return Buffer.from(JSON.stringify(value)).toString('base64url')
  }

  function signedMicrosoftIdToken(input: { clientId: string; tenantId: string; email: string }) {
    const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const kid = 'test-key-1'
    const header = base64UrlJson({ alg: 'RS256', kid, typ: 'JWT' })
    const body = base64UrlJson({
      aud: input.clientId,
      iss: `https://login.microsoftonline.com/${input.tenantId}/v2.0`,
      exp: Math.floor(Date.now() / 1000) + 600,
      nbf: Math.floor(Date.now() / 1000) - 60,
      preferred_username: input.email,
      tid: input.tenantId,
    })
    const signer = createSign('RSA-SHA256')
    signer.update(`${header}.${body}`)
    signer.end()
    const signature = signer.sign(privateKey).toString('base64url')
    return {
      idToken: `${header}.${body}.${signature}`,
      jwk: { ...(publicKey.export({ format: 'jwk' }) as Record<string, unknown>), kid, alg: 'RS256', use: 'sig' },
    }
  }

  it('creates the default super admin without profile bindings', async () => {
    const { schemas, users } = await initUsers()

    const created = users.bootstrapDefaultSuperAdmin('admin', '123456')
    expect(created?.id).toBe(1)

    const row = db.prepare(`SELECT * FROM ${schemas.USERS_TABLE} WHERE id = ?`).get(1) as any
    expect(row.username).toBe('admin')
    expect(row.role).toBe('super_admin')
    expect(row.status).toBe('active')
    expect(row.password_hash).not.toBe('123456')
    expect(users.verifyPassword('123456', row.password_hash)).toBe(true)

    const profileCount = db.prepare(`SELECT COUNT(*) as count FROM ${schemas.USER_PROFILES_TABLE} WHERE user_id = ?`).get(1) as any
    expect(profileCount.count).toBe(0)
  })

  it('allows super admin to access profiles without explicit binding', async () => {
    const { users, auth } = await initUsers()
    const created = users.bootstrapDefaultSuperAdmin('admin', '123456')
    expect(created?.role).toBe('super_admin')

    const ctx = makeCtx({ id: created?.id, username: 'admin', role: 'super_admin' }, 'research')
    const next = vi.fn(async () => {})

    await auth.resolveUserProfile(ctx, next)

    expect(ctx.state.profile).toEqual({ name: 'research' })
    expect(next).toHaveBeenCalledOnce()
  })

  it('requires regular admins to be associated with the requested profile', async () => {
    const { schemas, users, auth } = await initUsers()
    const now = Date.now()
    db.prepare(
      `INSERT INTO ${schemas.USERS_TABLE} (username, password_hash, role, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run('ops', users.hashPassword('secret'), 'admin', 'active', now, now)
    const admin = users.findUserByUsername('ops')
    expect(admin?.id).toBe(1)

    const deniedCtx = makeCtx({ id: admin!.id, username: 'ops', role: 'admin' }, 'research')
    await auth.resolveUserProfile(deniedCtx, vi.fn(async () => {}))
    expect(deniedCtx.status).toBe(403)

    db.prepare(
      `INSERT INTO ${schemas.USER_PROFILES_TABLE} (user_id, profile_name, is_default, created_at)
       VALUES (?, ?, 1, ?)`
    ).run(admin!.id, 'research', now)

    const allowedCtx = makeCtx({ id: admin!.id, username: 'ops', role: 'admin' }, 'research')
    const next = vi.fn(async () => {})
    await auth.resolveUserProfile(allowedCtx, next)

    expect(allowedCtx.state.profile).toEqual({ name: 'research' })
    expect(next).toHaveBeenCalledOnce()
  })

  it('does not infer a profile when the frontend does not send one', async () => {
    const { auth } = await initUsers()
    const ctx = makeCtx({ id: 1, username: 'admin', role: 'super_admin' }, '')
    const next = vi.fn(async () => {})

    await auth.resolveUserProfile(ctx, next)

    expect(ctx.state.profile).toBeUndefined()
    expect(next).toHaveBeenCalledOnce()

    await auth.requireUserProfile(ctx, vi.fn(async () => {}))
    expect(ctx.status).toBe(400)
    expect(ctx.body).toEqual({ error: 'Profile is required' })
  })

  it('defaults regular admins to their assigned default profile when none is requested', async () => {
    const { schemas, users, auth } = await initUsers()
    const now = Date.now()
    db.prepare(
      `INSERT INTO ${schemas.USERS_TABLE} (username, password_hash, role, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run('ops', users.hashPassword('secret'), 'admin', 'active', now, now)
    const admin = users.findUserByUsername('ops')
    expect(admin?.id).toBe(1)

    db.prepare(
      `INSERT INTO ${schemas.USER_PROFILES_TABLE} (user_id, profile_name, is_default, created_at)
       VALUES (?, ?, 0, ?)`
    ).run(admin!.id, 'research', now)
    db.prepare(
      `INSERT INTO ${schemas.USER_PROFILES_TABLE} (user_id, profile_name, is_default, created_at)
       VALUES (?, ?, 1, ?)`
    ).run(admin!.id, 'travel', now)

    const ctx = makeCtx({ id: admin!.id, username: 'ops', role: 'admin' }, '')
    const next = vi.fn(async () => {})

    await auth.resolveUserProfile(ctx, next)

    expect(ctx.state.profile).toEqual({ name: 'travel' })
    expect(next).toHaveBeenCalledOnce()
  })

  it.each([
    '/api/devices/peer-connections',
    '/api/devices/peer-connections/conn-1/terminals',
    '/api/devices/peer-connections/conn-1/exec',
  ])('rejects server token for local MCP device endpoint %s', async (path) => {
    vi.stubEnv('AUTH_TOKEN', 'server-token')
    const { auth } = await initUsers()
    const ctx = {
      path,
      headers: { authorization: 'Bearer server-token' },
      query: {},
      ip: '127.0.0.1',
      request: { ip: '127.0.0.1', body: {} },
      req: { socket: { remoteAddress: '127.0.0.1' } },
      state: {},
      status: 200,
      body: null,
    } as any
    const next = vi.fn(async () => {})

    await auth.requireUserJwt(ctx, next)

    expect(next).not.toHaveBeenCalled()
    expect(ctx.status).toBe(401)
    expect(ctx.body).toEqual({ error: 'Unauthorized' })
    expect(ctx.state.serverTokenAuth).toBeUndefined()
  })

  it.each([
    '/api/parsifal/media/apikey-image-generate',
    '/api/parsifal/media/grok-image-to-video',
  ])('still allows server token for local media agent endpoint %s', async (path) => {
    vi.stubEnv('AUTH_TOKEN', 'server-token')
    const { auth } = await initUsers()
    const ctx = {
      path,
      headers: { authorization: 'Bearer server-token' },
      query: {},
      ip: '127.0.0.1',
      request: { ip: '127.0.0.1', body: {} },
      req: { socket: { remoteAddress: '127.0.0.1' } },
      state: {},
      status: 200,
      body: null,
    } as any
    const next = vi.fn(async () => {})

    await auth.requireUserJwt(ctx, next)

    expect(next).toHaveBeenCalledOnce()
    expect(ctx.state.serverTokenAuth).toBe(true)
  })

  it.each([
    '/api/parsifal/media/apikey-image-generate',
    '/api/parsifal/media/grok-image-to-video',
    '/api/devices',
    '/api/devices/scan',
    '/api/devices/device-1/connect',
    '/api/devices/peer-connections',
    '/api/devices/peer-connections/conn-1/disconnect',
    '/api/devices/peer-connections/conn-1/terminal',
    '/api/devices/peer-connections/conn-1/terminals',
    '/api/devices/peer-connections/conn-1/terminal/term-1/read',
    '/api/devices/peer-connections/conn-1/terminal/term-1/input',
    '/api/devices/peer-connections/conn-1/terminal/term-1/resize',
    '/api/devices/peer-connections/conn-1/terminal/term-1/close',
    '/api/devices/peer-connections/conn-1/exec',
    '/api/devices/peer-connections/conn-1/download',
    '/api/devices/peer-connections/conn-1/upload',
  ])('rejects server token for local-only endpoint %s from non-loopback clients', async (path) => {
    vi.stubEnv('AUTH_TOKEN', 'server-token')
    const { auth } = await initUsers()
    const ctx = {
      path,
      headers: { authorization: 'Bearer server-token' },
      query: {},
      ip: '192.168.1.50',
      request: { ip: '192.168.1.50', body: {} },
      req: { socket: { remoteAddress: '192.168.1.50' } },
      state: {},
      status: 200,
      body: null,
    } as any
    const next = vi.fn(async () => {})

    await auth.requireUserJwt(ctx, next)

    expect(next).not.toHaveBeenCalled()
    expect(ctx.status).toBe(401)
    expect(ctx.body).toEqual({ error: 'Unauthorized' })
  })

  it('requires super admin privileges after a valid user token reaches MCP device routes', async () => {
    const { auth } = await initUsers()
    const next = vi.fn(async () => {})
    const adminCtx = {
      state: { user: { id: 1, username: 'ops', role: 'admin' } },
      status: 200,
      body: null,
    } as any
    const superCtx = {
      state: { user: { id: 2, username: 'root', role: 'super_admin' } },
      status: 200,
      body: null,
    } as any

    await auth.requireSuperAdmin(adminCtx, vi.fn(async () => {}))
    await auth.requireSuperAdmin(superCtx, next)

    expect(adminCtx.status).toBe(403)
    expect(adminCtx.body).toEqual({ error: 'Super administrator privileges are required' })
    expect(next).toHaveBeenCalledOnce()
  })

  it('ignores stale profile headers for the aggregate available-models endpoint', async () => {
    const { auth } = await initUsers()
    const ctx = {
      path: '/api/parsifal/available-models',
      state: { user: { id: 1, username: 'ops', role: 'admin' } },
      query: {},
      request: { body: {} },
      get: vi.fn((name: string) => name.toLowerCase() === 'x-parsifal-profile' ? 'private' : ''),
      status: 200,
      body: null,
    } as any
    const next = vi.fn(async () => {})

    await auth.resolveUserProfile(ctx, next)

    expect(ctx.state.profile).toBeUndefined()
    expect(next).toHaveBeenCalledOnce()
  })

  it('does not create the default super admin until first valid bootstrap login', async () => {
    const { schemas, users } = await initUsers()

    expect(users.countUsers()).toBe(0)
    expect(users.bootstrapDefaultSuperAdmin('admin', 'bad-password')).toBeNull()
    expect(users.countUsers()).toBe(0)

    const created = users.bootstrapDefaultSuperAdmin('admin', '123456')
    expect(created?.role).toBe('super_admin')
    expect(users.countUsers()).toBe(1)

    const userCount = db.prepare(`SELECT COUNT(*) as count FROM ${schemas.USERS_TABLE}`).get() as any
    expect(userCount.count).toBe(1)
  })

  it('signs and verifies user JWTs', async () => {
    const { auth } = await initUsers()
    const token = auth.signUserJwt({ id: 1, username: 'admin', role: 'super_admin' }, 'secret', 1000)

    const payload = auth.verifyUserJwt(token, 'secret', 1000)
    expect(payload?.sub).toBe('1')
    expect(payload?.username).toBe('admin')
    expect(payload?.role).toBe('super_admin')

    expect(auth.verifyUserJwt(token, 'wrong', 1000)).toBeNull()
  })

  it('signs model run JWTs with the same payload shape and a one hour expiry', async () => {
    const { auth } = await initUsers()
    const token = auth.signUserJwt(
      { id: 1, username: 'admin', role: 'super_admin' },
      'secret',
      1000,
      auth.MODEL_RUN_EXPIRES_SECONDS,
    )

    const payload = auth.verifyUserJwt(token, 'secret', 1000)
    expect(payload).toMatchObject({
      sub: '1',
      username: 'admin',
      role: 'super_admin',
      type: 'access',
      aud: 'parsifal-web-ui',
      iat: 1,
      exp: 3601,
    })
    expect(auth.verifyUserJwt(token, 'secret', 1000 + 60 * 60 * 1000)).toBeNull()
  })

  it('authenticates JWTs passed as query tokens for download and websocket URLs', async () => {
    const { users, auth } = await initUsers()
    const user = users.bootstrapDefaultSuperAdmin('admin', '123456')!
    const token = auth.signUserJwt(user, 'test-secret')
    const ctx = {
      path: '/api/parsifal/download',
      headers: {},
      query: { token },
      state: {},
      request: { body: {} },
      status: 200,
      body: null,
    } as any
    const next = vi.fn(async () => {})

    await auth.requireUserJwt(ctx, next)

    expect(ctx.state.user).toEqual({ id: user.id, username: 'admin', role: 'super_admin' })
    expect(next).toHaveBeenCalledOnce()
  })

  it('lets SPA and static asset paths pass through without a JWT', async () => {
    const { auth } = await initUsers()
    const ctx = {
      path: '/',
      headers: {},
      query: {},
      state: {},
      request: { body: {} },
      status: 200,
      body: null,
    } as any
    const next = vi.fn(async () => {})

    await auth.requireUserJwt(ctx, next)

    expect(next).toHaveBeenCalledOnce()
    expect(ctx.status).toBe(200)
    expect(ctx.body).toBeNull()
  })

  it('still requires a JWT for protected API paths', async () => {
    const { auth } = await initUsers()
    const ctx = {
      path: '/api/parsifal/sessions',
      headers: {},
      query: {},
      state: {},
      request: { body: {} },
      status: 200,
      body: null,
    } as any
    const next = vi.fn(async () => {})

    await auth.requireUserJwt(ctx, next)

    expect(next).not.toHaveBeenCalled()
    expect(ctx.status).toBe(401)
    expect(ctx.body).toEqual({ error: 'Unauthorized' })
  })

  it('reports Microsoft login availability only when OAuth client credentials are configured', async () => {
    await initUsers()
    const ctrl = await import('../../packages/server/src/controllers/auth')

    const unconfiguredCtx = { status: 200, body: null } as any
    await ctrl.authStatus(unconfiguredCtx)
    expect(unconfiguredCtx.body.hasMicrosoftLogin).toBe(false)

    vi.stubEnv('MICROSOFT_CLIENT_ID', 'client-id')
    vi.stubEnv('MICROSOFT_CLIENT_SECRET', 'client-secret')
    const configuredCtx = { status: 200, body: null } as any
    await ctrl.authStatus(configuredCtx)
    expect(configuredCtx.body.hasMicrosoftLogin).toBe(true)
  })

  it('can disable public password login for Microsoft-only deployments', async () => {
    vi.stubEnv('AUTH_PASSWORD_LOGIN_DISABLED', 'true')
    const { users } = await initUsers()
    const ctrl = await import('../../packages/server/src/controllers/auth')

    const statusCtx = { status: 200, body: null } as any
    await ctrl.authStatus(statusCtx)
    expect(statusCtx.body.hasPasswordLogin).toBe(false)

    const loginCtx = {
      request: { body: { username: 'admin', password: '123456' } },
      headers: {},
      ip: '127.0.0.1',
      status: 200,
      body: null,
    } as any
    await ctrl.login(loginCtx)

    expect(loginCtx.status).toBe(404)
    expect(loginCtx.body).toEqual({ error: 'Password login is disabled' })
    expect(users.countUsers()).toBe(0)
  })

  it('starts Microsoft login with a state cookie and configured tenant redirect', async () => {
    vi.stubEnv('MICROSOFT_CLIENT_ID', 'client-id')
    vi.stubEnv('MICROSOFT_CLIENT_SECRET', 'client-secret')
    vi.stubEnv('MICROSOFT_TENANT_ID', '11111111-1111-1111-1111-111111111111')
    vi.stubEnv('MICROSOFT_REDIRECT_URI', 'https://app.example.com/api/auth/microsoft/callback')
    await initUsers()
    const ctrl = await import('../../packages/server/src/controllers/auth')
    const cookies = new Map<string, string>()
    const ctx = {
      secure: true,
      protocol: 'https',
      host: 'app.example.com',
      query: {},
      get: vi.fn((name: string) => {
        if (name.toLowerCase() === 'x-forwarded-proto') return 'https'
        if (name.toLowerCase() === 'x-forwarded-host') return 'app.example.com'
        return ''
      }),
      cookies: {
        set: vi.fn((name: string, value: string) => cookies.set(name, value)),
      },
      redirect: vi.fn(),
    } as any

    await ctrl.microsoftAuthRedirect(ctx)

    expect(ctx.cookies.set).toHaveBeenCalledWith('hermes_ms_oauth_state', expect.any(String), expect.objectContaining({
      httpOnly: true,
      sameSite: 'lax',
      secure: true,
    }))
    const redirectUrl = new URL(ctx.redirect.mock.calls[0][0])
    expect(redirectUrl.origin + redirectUrl.pathname).toBe('https://login.microsoftonline.com/11111111-1111-1111-1111-111111111111/oauth2/v2.0/authorize')
    expect(redirectUrl.searchParams.get('client_id')).toBe('client-id')
    expect(redirectUrl.searchParams.get('redirect_uri')).toBe('https://app.example.com/api/auth/microsoft/callback')
    expect(redirectUrl.searchParams.get('state')).toBe(cookies.get('hermes_ms_oauth_state'))
  })

  it('rejects Microsoft callbacks without the matching state cookie', async () => {
    vi.stubEnv('MICROSOFT_CLIENT_ID', 'client-id')
    vi.stubEnv('MICROSOFT_CLIENT_SECRET', 'client-secret')
    vi.stubEnv('FRONTEND_URL', 'https://app.example.com')
    await initUsers()
    const ctrl = await import('../../packages/server/src/controllers/auth')
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const ctx = {
      secure: true,
      protocol: 'https',
      host: 'app.example.com',
      query: { code: 'auth-code', state: 'actual-state' },
      get: vi.fn(() => ''),
      cookies: {
        get: vi.fn(() => 'expected-state'),
        set: vi.fn(),
      },
      redirect: vi.fn(),
    } as any

    await ctrl.microsoftAuthCallback(ctx)

    expect(fetchMock).not.toHaveBeenCalled()
    expect(ctx.redirect).toHaveBeenCalledWith('https://app.example.com/#/_auth?_mserror=invalid_state')
  })

  it('provisions Microsoft 365 users only after verifying the signed id token', async () => {
    const tenantId = '22222222-2222-2222-2222-222222222222'
    const clientId = 'client-id'
    vi.stubEnv('MICROSOFT_CLIENT_ID', clientId)
    vi.stubEnv('MICROSOFT_CLIENT_SECRET', 'client-secret')
    vi.stubEnv('MICROSOFT_TENANT_ID', tenantId)
    vi.stubEnv('MICROSOFT_REDIRECT_URI', 'https://app.example.com/api/auth/microsoft/callback')
    vi.stubEnv('FRONTEND_URL', 'https://app.example.com')
    const { users } = await initUsers()
    users.createUser({ username: 'owner@example.com', password: 'owner-secret', role: 'super_admin' })
    const ctrl = await import('../../packages/server/src/controllers/auth')
    const { idToken, jwk } = signedMicrosoftIdToken({ clientId, tenantId, email: 'Alice@Example.com' })
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ id_token: idToken }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      if (url.includes('/discovery/v2.0/keys')) {
        return new Response(JSON.stringify({ keys: [jwk] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response('{}', { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)
    const ctx = {
      secure: true,
      protocol: 'https',
      host: 'app.example.com',
      query: { code: 'auth-code', state: 'oauth-state' },
      get: vi.fn(() => ''),
      cookies: {
        get: vi.fn(() => 'oauth-state'),
        set: vi.fn(),
      },
      redirect: vi.fn(),
    } as any

    await ctrl.microsoftAuthCallback(ctx)

    const created = users.findUserByUsername('alice@example.com')
    expect(created).toMatchObject({ username: 'alice@example.com', role: 'admin', status: 'active' })
    expect(users.listUserProfiles(created!.id).map(profile => profile.profile_name)).toEqual(['default'])
    expect(ctx.redirect.mock.calls[0][0]).toMatch(/^https:\/\/app\.example\.com\/#\/_auth\?_mstoken=[^.]+\.[^.]+\.[^.]+$/)
  })

  it('bootstraps the first verified Microsoft 365 user as super admin', async () => {
    const tenantId = '22222222-2222-2222-2222-222222222222'
    const clientId = 'client-id'
    vi.stubEnv('MICROSOFT_CLIENT_ID', clientId)
    vi.stubEnv('MICROSOFT_CLIENT_SECRET', 'client-secret')
    vi.stubEnv('MICROSOFT_TENANT_ID', tenantId)
    vi.stubEnv('MICROSOFT_REDIRECT_URI', 'https://app.example.com/api/auth/microsoft/callback')
    vi.stubEnv('FRONTEND_URL', 'https://app.example.com')
    const { users } = await initUsers()
    const ctrl = await import('../../packages/server/src/controllers/auth')
    const { idToken, jwk } = signedMicrosoftIdToken({ clientId, tenantId, email: 'Owner@Example.com' })
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ id_token: idToken }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      if (url.includes('/discovery/v2.0/keys')) {
        return new Response(JSON.stringify({ keys: [jwk] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      return new Response('{}', { status: 404 })
    }))
    const ctx = {
      secure: true,
      protocol: 'https',
      host: 'app.example.com',
      query: { code: 'auth-code', state: 'oauth-state' },
      get: vi.fn(() => ''),
      cookies: {
        get: vi.fn(() => 'oauth-state'),
        set: vi.fn(),
      },
      redirect: vi.fn(),
    } as any

    await ctrl.microsoftAuthCallback(ctx)

    const created = users.findUserByUsername('owner@example.com')
    expect(created).toMatchObject({ username: 'owner@example.com', role: 'super_admin', status: 'active' })
    expect(users.listUserProfiles(created!.id)).toEqual([])
    expect(ctx.redirect.mock.calls[0][0]).toMatch(/^https:\/\/app\.example\.com\/#\/_auth\?_mstoken=[^.]+\.[^.]+\.[^.]+$/)
  })

  it('requires a listed Microsoft super admin email when bootstrapping with an allowlist', async () => {
    const tenantId = '22222222-2222-2222-2222-222222222222'
    const clientId = 'client-id'
    vi.stubEnv('MICROSOFT_CLIENT_ID', clientId)
    vi.stubEnv('MICROSOFT_CLIENT_SECRET', 'client-secret')
    vi.stubEnv('MICROSOFT_TENANT_ID', tenantId)
    vi.stubEnv('MICROSOFT_SUPER_ADMIN_EMAILS', 'owner@example.com')
    vi.stubEnv('FRONTEND_URL', 'https://app.example.com')
    const { users } = await initUsers()
    const ctrl = await import('../../packages/server/src/controllers/auth')
    const { idToken, jwk } = signedMicrosoftIdToken({ clientId, tenantId, email: 'alice@example.com' })
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ id_token: idToken }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      if (url.includes('/discovery/v2.0/keys')) {
        return new Response(JSON.stringify({ keys: [jwk] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      return new Response('{}', { status: 404 })
    }))
    const ctx = {
      secure: true,
      protocol: 'https',
      host: 'app.example.com',
      query: { code: 'auth-code', state: 'oauth-state' },
      get: vi.fn(() => ''),
      cookies: {
        get: vi.fn(() => 'oauth-state'),
        set: vi.fn(),
      },
      redirect: vi.fn(),
    } as any

    await ctrl.microsoftAuthCallback(ctx)

    expect(users.findUserByUsername('alice@example.com')).toBeNull()
    expect(ctx.redirect).toHaveBeenCalledWith('https://app.example.com/#/_auth?_mserror=microsoft_super_admin_required')
  })

  it('rejects verified Microsoft users outside the configured email domains', async () => {
    const tenantId = '33333333-3333-3333-3333-333333333333'
    const clientId = 'client-id'
    vi.stubEnv('MICROSOFT_CLIENT_ID', clientId)
    vi.stubEnv('MICROSOFT_CLIENT_SECRET', 'client-secret')
    vi.stubEnv('MICROSOFT_TENANT_ID', tenantId)
    vi.stubEnv('MICROSOFT_ALLOWED_DOMAINS', 'example.com')
    vi.stubEnv('FRONTEND_URL', 'https://app.example.com')
    const { users } = await initUsers()
    const ctrl = await import('../../packages/server/src/controllers/auth')
    const { idToken, jwk } = signedMicrosoftIdToken({ clientId, tenantId, email: 'mallory@other.com' })
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ id_token: idToken }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      if (url.includes('/discovery/v2.0/keys')) {
        return new Response(JSON.stringify({ keys: [jwk] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      return new Response('{}', { status: 404 })
    }))
    const ctx = {
      secure: true,
      protocol: 'https',
      host: 'app.example.com',
      query: { code: 'auth-code', state: 'oauth-state' },
      get: vi.fn(() => ''),
      cookies: {
        get: vi.fn(() => 'oauth-state'),
        set: vi.fn(),
      },
      redirect: vi.fn(),
    } as any

    await ctrl.microsoftAuthCallback(ctx)

    expect(users.findUserByUsername('mallory@other.com')).toBeNull()
    expect(ctx.redirect).toHaveBeenCalledWith('https://app.example.com/#/_auth?_mserror=microsoft_domain_not_allowed')
  })

  it('rejects verified Microsoft users outside the configured tenant allowlist', async () => {
    const tokenTenantId = '44444444-4444-4444-4444-444444444444'
    const allowedTenantId = '55555555-5555-5555-5555-555555555555'
    const clientId = 'client-id'
    vi.stubEnv('MICROSOFT_CLIENT_ID', clientId)
    vi.stubEnv('MICROSOFT_CLIENT_SECRET', 'client-secret')
    vi.stubEnv('MICROSOFT_TENANT_ID', 'organizations')
    vi.stubEnv('MICROSOFT_ALLOWED_TENANTS', allowedTenantId)
    vi.stubEnv('FRONTEND_URL', 'https://app.example.com')
    const { users } = await initUsers()
    const ctrl = await import('../../packages/server/src/controllers/auth')
    const { idToken, jwk } = signedMicrosoftIdToken({ clientId, tenantId: tokenTenantId, email: 'alice@example.com' })
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('/oauth2/v2.0/token')) {
        return new Response(JSON.stringify({ id_token: idToken }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      if (url.includes('/discovery/v2.0/keys')) {
        return new Response(JSON.stringify({ keys: [jwk] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      return new Response('{}', { status: 404 })
    }))
    const ctx = {
      secure: true,
      protocol: 'https',
      host: 'app.example.com',
      query: { code: 'auth-code', state: 'oauth-state' },
      get: vi.fn(() => ''),
      cookies: {
        get: vi.fn(() => 'oauth-state'),
        set: vi.fn(),
      },
      redirect: vi.fn(),
    } as any

    await ctrl.microsoftAuthCallback(ctx)

    expect(users.findUserByUsername('alice@example.com')).toBeNull()
    expect(ctx.redirect).toHaveBeenCalledWith('https://app.example.com/#/_auth?_mserror=invalid_tenant')
  })

  it('bootstraps the default super admin through password login and returns a user JWT', async () => {
    await initUsers()
    const ctrl = await import('../../packages/server/src/controllers/auth')
    const ctx = {
      request: { body: { username: 'admin', password: '123456' } },
      headers: {},
      ip: '127.0.0.1',
      status: 200,
      body: null,
    } as any

    await ctrl.login(ctx)

    expect(ctx.status).toBe(200)
    expect(ctx.body.token).toMatch(/^[^.]+\.[^.]+\.[^.]+$/)
  })

  it('marks only admin with password 123456 as requiring a credential change', async () => {
    const { users } = await initUsers()
    const admin = users.bootstrapDefaultSuperAdmin('admin', '123456')!
    const ctrl = await import('../../packages/server/src/controllers/auth')

    const defaultCtx = {
      state: { user: { id: admin.id, username: 'admin', role: 'super_admin' } },
      status: 200,
      body: null,
    } as any
    await ctrl.currentUser(defaultCtx)
    expect(defaultCtx.body.user.requiresCredentialChange).toBe(true)

    users.updateUserPassword(admin.id, 'stronger-password')
    const passwordChangedCtx = {
      state: { user: { id: admin.id, username: 'admin', role: 'super_admin' } },
      status: 200,
      body: null,
    } as any
    await ctrl.currentUser(passwordChangedCtx)
    expect(passwordChangedCtx.body.user.requiresCredentialChange).toBe(false)

    users.updateUserPassword(admin.id, '123456')
    users.updateUsername(admin.id, 'owner')
    const usernameChangedCtx = {
      state: { user: { id: admin.id, username: 'owner', role: 'super_admin' } },
      status: 200,
      body: null,
    } as any
    await ctrl.currentUser(usernameChangedCtx)
    expect(usernameChangedCtx.body.user.requiresCredentialChange).toBe(false)
  })

  it('lets super admins create regular admins with profile bindings', async () => {
    const { users } = await initUsers()
    vi.doMock('../../packages/server/src/services/parsifal/parsifal-profile', () => ({
      listProfileNamesFromDisk: () => ['default', 'research'],
    }))
    const ctrl = await import('../../packages/server/src/controllers/auth')
    const ctx = {
      state: { user: { id: 1, username: 'admin', role: 'super_admin' } },
      request: {
        body: {
          username: 'ops',
          password: 'secret1',
          role: 'admin',
          status: 'active',
          profiles: ['research'],
        },
      },
      status: 200,
      body: null,
    } as any

    await ctrl.createManagedUser(ctx)

    expect(ctx.status).toBe(201)
    const created = users.findUserByUsername('ops')
    expect(created?.role).toBe('admin')
    expect(users.listUserProfiles(created!.id).map(profile => profile.profile_name)).toEqual(['research'])
  })

  it('pre-provisions Microsoft-only users by verified email without requiring a local password', async () => {
    vi.stubEnv('AUTH_PASSWORD_LOGIN_DISABLED', 'true')
    const { users } = await initUsers()
    vi.doMock('../../packages/server/src/services/parsifal/parsifal-profile', () => ({
      listProfileNamesFromDisk: () => ['default', 'research'],
    }))
    const ctrl = await import('../../packages/server/src/controllers/auth')
    const ctx = {
      state: { user: { id: 1, username: 'owner@example.com', role: 'super_admin' } },
      request: {
        body: {
          username: 'ops@example.com',
          role: 'admin',
          status: 'active',
          profiles: ['research'],
        },
      },
      status: 200,
      body: null,
    } as any

    await ctrl.createManagedUser(ctx)

    expect(ctx.status).toBe(201)
    const created = users.findUserByUsername('ops@example.com')
    expect(created).toMatchObject({ username: 'ops@example.com', role: 'admin', status: 'active' })
    expect(users.listUserProfiles(created!.id).map(profile => profile.profile_name)).toEqual(['research'])
    expect(users.verifyPassword('', created!.password_hash)).toBe(false)
  })

  it('rejects non-email managed users in Microsoft-only mode', async () => {
    vi.stubEnv('AUTH_PASSWORD_LOGIN_DISABLED', 'true')
    await initUsers()
    vi.doMock('../../packages/server/src/services/parsifal/parsifal-profile', () => ({
      listProfileNamesFromDisk: () => ['default'],
    }))
    const ctrl = await import('../../packages/server/src/controllers/auth')
    const ctx = {
      state: { user: { id: 1, username: 'owner@example.com', role: 'super_admin' } },
      request: {
        body: {
          username: 'ops',
          role: 'admin',
          status: 'active',
          profiles: ['default'],
        },
      },
      status: 200,
      body: null,
    } as any

    await ctrl.createManagedUser(ctx)

    expect(ctx.status).toBe(400)
    expect(ctx.body).toEqual({ error: 'Microsoft-only users must be created with their verified email address' })
  })

  it('blocks local username and password changes in Microsoft-only mode', async () => {
    vi.stubEnv('AUTH_PASSWORD_LOGIN_DISABLED', 'true')
    const { users } = await initUsers()
    const user = users.createUser({ username: 'ops@example.com', password: 'secret1', role: 'admin', profiles: ['default'] })!
    const ctrl = await import('../../packages/server/src/controllers/auth')

    const changePasswordCtx = {
      state: { user: { id: user.id, username: user.username, role: 'admin' } },
      request: { body: { currentPassword: 'secret1', newPassword: 'secret2' } },
      status: 200,
      body: null,
    } as any
    await ctrl.changePassword(changePasswordCtx)
    expect(changePasswordCtx.status).toBe(404)
    expect(changePasswordCtx.body).toEqual({ error: 'Password login is disabled' })

    const changeUsernameCtx = {
      state: { user: { id: user.id, username: user.username, role: 'admin' } },
      request: { body: { currentPassword: 'secret1', newUsername: 'other@example.com' } },
      status: 200,
      body: null,
    } as any
    await ctrl.changeUsername(changeUsernameCtx)
    expect(changeUsernameCtx.status).toBe(404)
    expect(changeUsernameCtx.body).toEqual({ error: 'Username is managed by Microsoft login' })

    const updateUsernameCtx = {
      state: { user: { id: 1, username: 'owner@example.com', role: 'super_admin' } },
      params: { id: String(user.id) },
      request: { body: { username: 'other@example.com' } },
      status: 200,
      body: null,
    } as any
    await ctrl.updateManagedUser(updateUsernameCtx)
    expect(updateUsernameCtx.status).toBe(400)
    expect(updateUsernameCtx.body).toEqual({ error: 'Username is managed by Microsoft login' })

    const updatePasswordCtx = {
      state: { user: { id: 1, username: 'owner@example.com', role: 'super_admin' } },
      params: { id: String(user.id) },
      request: { body: { password: 'secret2' } },
      status: 200,
      body: null,
    } as any
    await ctrl.updateManagedUser(updatePasswordCtx)
    expect(updatePasswordCtx.status).toBe(400)
    expect(updatePasswordCtx.body).toEqual({ error: 'Password login is disabled' })
  })

  it('does not allow disabling the last active super admin', async () => {
    const { users } = await initUsers()
    const admin = users.bootstrapDefaultSuperAdmin('admin', '123456')!
    vi.doMock('../../packages/server/src/services/parsifal/parsifal-profile', () => ({
      listProfileNamesFromDisk: () => ['default'],
    }))
    const ctrl = await import('../../packages/server/src/controllers/auth')
    const ctx = {
      state: { user: { id: admin.id, username: 'admin', role: 'super_admin' } },
      params: { id: String(admin.id) },
      request: { body: { status: 'disabled' } },
      status: 200,
      body: null,
    } as any

    await ctrl.updateManagedUser(ctx)

    expect(ctx.status).toBe(400)
    expect(ctx.body).toEqual({ error: 'You cannot disable your own account' })
  })

  it('requires super admin for super-admin-only middleware', async () => {
    const { auth } = await initUsers()
    const adminCtx = makeCtx({ id: 2, username: 'ops', role: 'admin' }, 'default')
    await auth.requireSuperAdmin(adminCtx, vi.fn(async () => {}))
    expect(adminCtx.status).toBe(403)

    const superCtx = makeCtx({ id: 1, username: 'admin', role: 'super_admin' }, 'default')
    const next = vi.fn(async () => {})
    await auth.requireSuperAdmin(superCtx, next)
    expect(next).toHaveBeenCalledOnce()
  })
})
