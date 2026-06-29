import type { Context } from 'koa'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { assertToolAllowed } from '../../packages/server/src/services/parsifal/tool-access'

function makeCtx(role: 'super_admin' | 'admin', username: string): Context {
  const ctx = {
    state: { user: { id: 1, username, role } },
    status: 200,
    body: undefined,
  }
  return ctx as unknown as Context
}

describe('tool access authorization', () => {
  const originalCartusEmails = process.env.CARTUS_ALLOWED_EMAILS
  const originalLodestarEmails = process.env.LODESTAR_ALLOWED_EMAILS

  beforeEach(() => {
    delete process.env.CARTUS_ALLOWED_EMAILS
    delete process.env.LODESTAR_ALLOWED_EMAILS
  })

  afterEach(() => {
    if (originalCartusEmails === undefined) delete process.env.CARTUS_ALLOWED_EMAILS
    else process.env.CARTUS_ALLOWED_EMAILS = originalCartusEmails
    if (originalLodestarEmails === undefined) delete process.env.LODESTAR_ALLOWED_EMAILS
    else process.env.LODESTAR_ALLOWED_EMAILS = originalLodestarEmails
  })

  it('allows super_admin regardless of allowlist', () => {
    process.env.CARTUS_ALLOWED_EMAILS = 'other@example.com'
    const ctx = makeCtx('super_admin', 'admin@example.com')
    expect(assertToolAllowed(ctx, 'cartus')).toBe(true)
    expect(ctx.status).toBe(200)
  })

  it('allows a regular user whose email is in the allowlist', () => {
    process.env.CARTUS_ALLOWED_EMAILS = 'alice@example.com, bob@example.com'
    const ctx = makeCtx('admin', 'Bob@example.com')
    expect(assertToolAllowed(ctx, 'cartus')).toBe(true)
    expect(ctx.status).toBe(200)
  })

  it('denies a regular user whose email is not in a non-empty allowlist', () => {
    process.env.CARTUS_ALLOWED_EMAILS = 'alice@example.com'
    const ctx = makeCtx('admin', 'bob@example.com')
    expect(assertToolAllowed(ctx, 'cartus')).toBe(false)
    expect(ctx.status).toBe(403)
    expect(ctx.body).toEqual(expect.objectContaining({ error: expect.stringContaining('Cartus billing') }))
  })

  it('allows any authenticated user when the allowlist env is unset', () => {
    const ctx = makeCtx('admin', 'random@example.com')
    expect(assertToolAllowed(ctx, 'cartus')).toBe(true)
    expect(ctx.status).toBe(200)
  })

  it('allows any authenticated user when the allowlist env is explicitly empty', () => {
    process.env.LODESTAR_ALLOWED_EMAILS = '   '
    const ctx = makeCtx('admin', 'random@example.com')
    expect(assertToolAllowed(ctx, 'lodestar')).toBe(true)
    expect(ctx.status).toBe(200)
  })
})
