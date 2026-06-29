import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { buildConnectSrc, securityHeaders } from '../../packages/server/src/security'

describe('buildConnectSrc', () => {
  it('defaults to self-only when the allowlist is empty', () => {
    expect(buildConnectSrc([])).toBe("'self'")
  })

  it('keeps self and adds the origin, plus wss equivalent for https', () => {
    const directive = buildConnectSrc(['https://x.example'])
    expect(directive).toContain("'self'")
    expect(directive).toContain('https://x.example')
    expect(directive).toContain('wss://x.example')
    // It must not contain the blanket scheme wildcards from the old CSP.
    expect(directive).not.toMatch(/\bhttp:($|\s)/)
    expect(directive).not.toMatch(/\bhttps:($|\s)/)
    expect(directive).not.toMatch(/\bws:($|\s)/)
    expect(directive).not.toMatch(/\bwss:($|\s)/)
  })

  it('adds ws equivalent for http origins', () => {
    const directive = buildConnectSrc(['http://x.example'])
    expect(directive).toContain('http://x.example')
    expect(directive).toContain('ws://x.example')
  })

  it('deduplicates entries', () => {
    const directive = buildConnectSrc(['https://x.example', 'https://x.example'])
    expect(directive.split('https://x.example').length - 1).toBe(1)
  })
})

describe('securityHeaders connect-src', () => {
  const originalEnv = process.env

  beforeEach(() => {
    process.env = { ...originalEnv }
  })

  afterEach(() => {
    process.env = originalEnv
  })

  function createMockCtx() {
    const headers: Record<string, string> = {}
    return {
      request: { hostname: 'localhost', headers: {} },
      get: (_name: string) => '',
      set: (name: string, value: string) => {
        headers[name] = value
      },
      headers,
      state: {},
    }
  }

  it('emits self-only connect-src when PARSIFAL_EGRESS_ALLOWLIST is unset', async () => {
    delete process.env.PARSIFAL_EGRESS_ALLOWLIST
    const middleware = securityHeaders()
    const ctx = createMockCtx()
    let nextCalled = false
    await middleware(ctx as unknown as Parameters<typeof middleware>[0], async () => {
      nextCalled = true
    })
    expect(nextCalled).toBe(true)
    const csp = ctx.headers['Content-Security-Policy']
    const connectSrcMatch = csp.match(/connect-src ([^;]+)/)
    expect(connectSrcMatch).toBeTruthy()
    const connectSrc = connectSrcMatch![1]
    expect(connectSrc.trim()).toBe("'self'")
    expect(connectSrc).not.toMatch(/\bhttp:($|\s)/)
    expect(connectSrc).not.toMatch(/\bhttps:($|\s)/)
  })

  it('emits configured origins when PARSIFAL_EGRESS_ALLOWLIST is set', async () => {
    process.env.PARSIFAL_EGRESS_ALLOWLIST = 'https://api.example.com, https://ws.example.com'
    const middleware = securityHeaders()
    const ctx = createMockCtx()
    await middleware(ctx as unknown as Parameters<typeof middleware>[0], async () => {})
    const csp = ctx.headers['Content-Security-Policy']
    expect(csp).toContain("connect-src 'self' https://api.example.com wss://api.example.com https://ws.example.com wss://ws.example.com")
  })
})
