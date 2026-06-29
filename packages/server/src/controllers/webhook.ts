import { timingSafeEqual } from 'crypto'
import { logger } from '../services/logger'

function configuredWebhookSecret(): string {
  return String(process.env.WEBHOOK_SECRET || '').trim()
}

function requestWebhookSecret(ctx: any): string {
  const headerSecret = typeof ctx.get === 'function' ? ctx.get('x-webhook-secret').trim() : ''
  if (headerSecret) return headerSecret
  const authHeader = typeof ctx.get === 'function' ? ctx.get('authorization').trim() : ''
  const match = authHeader.match(/^Bearer\s+(.+)$/i)
  return match?.[1]?.trim() || ''
}

function safeEqual(left: string, right: string): boolean {
  try {
    const leftBuffer = Buffer.from(left)
    const rightBuffer = Buffer.from(right)
    return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer)
  } catch {
    return false
  }
}

export async function handleWebhook(ctx: any) {
  const secret = configuredWebhookSecret()
  if (!secret) {
    ctx.status = 404
    ctx.body = { error: 'Webhook is not configured' }
    return
  }
  if (!safeEqual(requestWebhookSecret(ctx), secret)) {
    ctx.status = 401
    ctx.body = { error: 'Unauthorized' }
    return
  }

  const payload = ctx.request.body
  if (!payload || !payload.event) {
    ctx.status = 400
    ctx.body = { error: 'Missing event field' }
    return
  }
  logger.info('Received webhook event: %s', payload.event)
  ctx.body = { ok: true }
}
