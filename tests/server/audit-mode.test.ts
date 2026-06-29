import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  auditReadonlyEnabled,
  blocksAuditWrite,
  auditReadonlyGuard,
} from '../../packages/server/src/audit-mode'
import type { Context, Next } from 'koa'

describe('auditReadonlyEnabled', () => {
  const originalEnv = process.env

  beforeEach(() => {
    process.env = { ...originalEnv }
    delete process.env.PARSIFAL_AUDIT_READONLY
    delete process.env.HERMES_AUDIT_READONLY
  })

  afterEach(() => {
    process.env = originalEnv
  })

  it('returns false when unset', () => {
    expect(auditReadonlyEnabled()).toBe(false)
  })

  it('returns false when empty', () => {
    process.env.PARSIFAL_AUDIT_READONLY = ''
    expect(auditReadonlyEnabled()).toBe(false)
  })

  it('returns true for "1"', () => {
    process.env.PARSIFAL_AUDIT_READONLY = '1'
    expect(auditReadonlyEnabled()).toBe(true)
  })

  it('returns true for "true"', () => {
    process.env.PARSIFAL_AUDIT_READONLY = 'true'
    expect(auditReadonlyEnabled()).toBe(true)
  })

  it('returns true for "on"', () => {
    process.env.PARSIFAL_AUDIT_READONLY = 'on'
    expect(auditReadonlyEnabled()).toBe(true)
  })

  it('returns false for "0"', () => {
    process.env.PARSIFAL_AUDIT_READONLY = '0'
    expect(auditReadonlyEnabled()).toBe(false)
  })

  it('falls back to HERMES_AUDIT_READONLY', () => {
    process.env.HERMES_AUDIT_READONLY = 'yes'
    expect(auditReadonlyEnabled()).toBe(true)
  })
})

describe('blocksAuditWrite', () => {
  function mockCtx(method: string, path: string): Context {
    return {
      method,
      path,
    } as unknown as Context
  }

  it('blocks POST /api/parsifal/cartus/billing-runs', () => {
    expect(blocksAuditWrite(mockCtx('POST', '/api/parsifal/cartus/billing-runs'))).toBe(true)
  })

  it('blocks POST /api/parsifal/lodestar/scrub-runs', () => {
    expect(blocksAuditWrite(mockCtx('POST', '/api/parsifal/lodestar/scrub-runs'))).toBe(true)
  })

  it('blocks non-GET/HEAD/OPTIONS requests under /api/parsifal/mcp', () => {
    expect(blocksAuditWrite(mockCtx('POST', '/api/parsifal/mcp/anything'))).toBe(true)
    expect(blocksAuditWrite(mockCtx('PUT', '/api/parsifal/mcp'))).toBe(true)
    expect(blocksAuditWrite(mockCtx('DELETE', '/api/parsifal/mcp/servers/1'))).toBe(true)
  })

  it('allows POST /api/parsifal/cartus/queries', () => {
    expect(blocksAuditWrite(mockCtx('POST', '/api/parsifal/cartus/queries'))).toBe(false)
  })

  it('allows POST /api/parsifal/cartus/fee-previews', () => {
    expect(blocksAuditWrite(mockCtx('POST', '/api/parsifal/cartus/fee-previews'))).toBe(false)
  })

  it('allows POST /api/parsifal/lodestar/analyses', () => {
    expect(blocksAuditWrite(mockCtx('POST', '/api/parsifal/lodestar/analyses'))).toBe(false)
  })

  it('allows GET billing-runs and scrub-runs', () => {
    expect(blocksAuditWrite(mockCtx('GET', '/api/parsifal/cartus/billing-runs'))).toBe(false)
    expect(blocksAuditWrite(mockCtx('GET', '/api/parsifal/lodestar/scrub-runs'))).toBe(false)
  })

  it('allows GET /api/parsifal/mcp/*', () => {
    expect(blocksAuditWrite(mockCtx('GET', '/api/parsifal/mcp/servers'))).toBe(false)
  })
})

describe('auditReadonlyGuard', () => {
  const originalEnv = process.env

  beforeEach(() => {
    process.env = { ...originalEnv }
    delete process.env.PARSIFAL_AUDIT_READONLY
    delete process.env.HERMES_AUDIT_READONLY
  })

  afterEach(() => {
    process.env = originalEnv
  })

  function mockCtx(method: string, path: string) {
    return {
      method,
      path,
      status: 200,
      body: undefined,
    }
  }

  it('calls next() when flag is off even for a write endpoint', async () => {
    const ctx = mockCtx('POST', '/api/parsifal/cartus/billing-runs')
    const next = vi.fn()

    await auditReadonlyGuard(ctx as unknown as Context, next as unknown as Next)

    expect(next).toHaveBeenCalled()
    expect(ctx.status).toBe(200)
    expect(ctx.body).toBeUndefined()
  })

  it('blocks POST billing-runs when flag is on', async () => {
    process.env.PARSIFAL_AUDIT_READONLY = '1'
    const ctx = mockCtx('POST', '/api/parsifal/cartus/billing-runs')
    const next = vi.fn()

    await auditReadonlyGuard(ctx as unknown as Context, next as unknown as Next)

    expect(next).not.toHaveBeenCalled()
    expect(ctx.status).toBe(403)
    expect(ctx.body).toEqual({ error: 'audit_readonly_restricted' })
  })

  it('allows POST queries when flag is on', async () => {
    process.env.PARSIFAL_AUDIT_READONLY = '1'
    const ctx = mockCtx('POST', '/api/parsifal/cartus/queries')
    const next = vi.fn()

    await auditReadonlyGuard(ctx as unknown as Context, next as unknown as Next)

    expect(next).toHaveBeenCalled()
    expect(ctx.status).toBe(200)
  })
})
