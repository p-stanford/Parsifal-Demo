import { afterEach, describe, expect, it } from 'vitest'
import { handleWebhook } from '../../packages/server/src/controllers/webhook'

function makeCtx(headers: Record<string, string> = {}, body: unknown = { event: 'ping' }) {
  const normalized = new Map(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]))
  return {
    request: { body },
    status: 200,
    body: undefined as unknown,
    get(name: string) {
      return normalized.get(name.toLowerCase()) || ''
    },
  }
}

describe('webhook controller', () => {
  const originalSecret = process.env.WEBHOOK_SECRET

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.WEBHOOK_SECRET
    } else {
      process.env.WEBHOOK_SECRET = originalSecret
    }
  })

  it('does not accept public webhook events when no secret is configured', async () => {
    delete process.env.WEBHOOK_SECRET
    const ctx = makeCtx({ 'x-webhook-secret': 'test-secret' })

    await handleWebhook(ctx)

    expect(ctx.status).toBe(404)
    expect(ctx.body).toEqual({ error: 'Webhook is not configured' })
  })

  it('rejects webhook events with a missing or invalid secret', async () => {
    process.env.WEBHOOK_SECRET = 'test-secret'
    const ctx = makeCtx({ 'x-webhook-secret': 'wrong-secret' })

    await handleWebhook(ctx)

    expect(ctx.status).toBe(401)
    expect(ctx.body).toEqual({ error: 'Unauthorized' })
  })

  it('accepts webhook events with the configured shared secret', async () => {
    process.env.WEBHOOK_SECRET = 'test-secret'
    const ctx = makeCtx({ 'x-webhook-secret': 'test-secret' })

    await handleWebhook(ctx)

    expect(ctx.status).toBe(200)
    expect(ctx.body).toEqual({ ok: true })
  })

  it('accepts webhook events with a bearer shared secret', async () => {
    process.env.WEBHOOK_SECRET = 'test-secret'
    const ctx = makeCtx({ authorization: 'Bearer test-secret' })

    await handleWebhook(ctx)

    expect(ctx.status).toBe(200)
    expect(ctx.body).toEqual({ ok: true })
  })
})
