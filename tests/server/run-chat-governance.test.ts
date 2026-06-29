import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DatabaseSync } from 'node:sqlite'

/**
 * Integration tests for run-chat governance helpers (FP7 masking, FP8 audit).
 * Mirrors the audit-log-store test harness: in-memory sqlite, db/index mocked,
 * dynamic import after schema init so stores capture getDb at load time.
 */
describe('run-chat governance', () => {
  let db: DatabaseSync | null = null
  const savedEnv: Record<string, string | undefined> = {}

  beforeEach(() => {
    vi.resetModules()
    db = new DatabaseSync(':memory:')
    vi.doMock('../../packages/server/src/db/index', () => ({
      isSqliteAvailable: () => true,
      getDb: () => db,
      getStoragePath: () => ':memory:',
      closeDb: () => {},
    }))
    for (const key of ['PARSIFAL_MASK_MODEL_INPUT', 'HERMES_MASK_MODEL_INPUT', 'PARSIFAL_AUDIT_LOG', 'HERMES_AUDIT_LOG']) {
      savedEnv[key] = process.env[key]
      delete process.env[key]
    }
  })

  afterEach(() => {
    db?.close()
    db = null
    vi.doUnmock('../../packages/server/src/db/index')
    vi.resetModules()
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })

  async function load() {
    const schemas = await import('../../packages/server/src/db/parsifal/schemas')
    schemas.initAllParsifalTables()
    const gov = await import('../../packages/server/src/services/parsifal/run-chat/governance')
    const audit = await import('../../packages/server/src/db/parsifal/audit-log-store')
    return { gov, audit }
  }

  it('parses feature flags (masking on by default, audit on by default)', async () => {
    const { gov } = await load()
    expect(gov.maskingEnabled()).toBe(true)

    process.env.PARSIFAL_MASK_MODEL_INPUT = '0'
    expect(gov.maskingEnabled()).toBe(false)
    process.env.PARSIFAL_MASK_MODEL_INPUT = 'on'
    expect(gov.maskingEnabled()).toBe(true)
    process.env.PARSIFAL_AUDIT_LOG = '0'
    expect(gov.auditLogEnabled()).toBe(false)
  })

  it('masks history harvested from tool output and round-trips on display', async () => {
    process.env.PARSIFAL_MASK_MODEL_INPUT = '1'
    const { gov } = await load()
    const sessionId = 'sess-mask-1'
    const toolJson = JSON.stringify({ rows: [{ supplier: 'Acme Relocation Ltd', companyCode: '257', amount: 100 }] })
    const messages = [
      { role: 'tool', content: toolJson } as any,
      { role: 'assistant', content: 'Acme Relocation Ltd was billed under 257.' } as any,
    ]

    const masked = gov.maskHistoryForModel(sessionId, messages)
    const maskedAssistant = masked[1].content as string

    expect(maskedAssistant).not.toContain('Acme Relocation Ltd')
    expect(maskedAssistant).not.toContain('257')
    // original input array is not mutated
    expect(messages[1].content).toContain('Acme Relocation Ltd')

    const restored = gov.unmaskForDisplay(sessionId, maskedAssistant)
    expect(restored).toContain('Acme Relocation Ltd')
    expect(restored).toContain('257')
  })

  it('masks outbound input strings and parts arrays', async () => {
    process.env.PARSIFAL_MASK_MODEL_INPUT = '1'
    const { gov } = await load()
    const sessionId = 'sess-mask-2'
    // seed the entity map from tool output
    gov.maskHistoryForModel(sessionId, [{ role: 'tool', content: JSON.stringify({ supplier: 'Beta Movers GmbH' }) } as any])

    const maskedString = gov.maskOutboundInput(sessionId, 'Please review Beta Movers GmbH and bob@client.com') as string
    expect(maskedString).not.toContain('Beta Movers GmbH')
    expect(maskedString).not.toContain('bob@client.com')

    const parts = gov.maskOutboundInput(sessionId, [{ role: 'user', content: [{ type: 'input_text', text: 'Beta Movers GmbH owes money' }] }]) as any[]
    expect(parts[0].content[0].text).not.toContain('Beta Movers GmbH')
  })

  it('is a no-op when masking is disabled (returns the same reference)', async () => {
    process.env.PARSIFAL_MASK_MODEL_INPUT = '0'
    const { gov } = await load()
    const messages = [{ role: 'assistant', content: 'Acme Relocation Ltd' } as any]
    expect(gov.maskHistoryForModel('sess-off', messages)).toBe(messages)
    expect(gov.maskOutboundInput('sess-off', 'Acme Relocation Ltd')).toBe('Acme Relocation Ltd')
  })

  it('records audit entries when enabled and skips them when disabled', async () => {
    const { gov, audit } = await load()
    const sessionId = 'sess-audit-gov'

    gov.recordAudit({ sessionId, userId: 42, kind: 'model_request', payload: gov.auditPayload({ model: 'm', historyMessages: 3 }) })
    gov.recordAudit({ sessionId, kind: 'tool_call', toolName: 'relo_query', payload: '{"month":"2026-06"}' })

    const rows = audit.listAuditEntries({ session_id: sessionId })
    expect(rows).toHaveLength(2)
    expect(rows[0].kind).toBe('model_request')
    expect(rows[0].user_id).toBe('42')
    expect(rows[1].tool_name).toBe('relo_query')

    process.env.PARSIFAL_AUDIT_LOG = 'false'
    gov.recordAudit({ sessionId, kind: 'tool_result', payload: 'ignored' })
    expect(audit.listAuditEntries({ session_id: sessionId })).toHaveLength(2)
  })

  it('caps oversized audit payloads', async () => {
    const { gov } = await load()
    const big = 'x'.repeat(50_000)
    const capped = gov.auditPayload(big, 100)
    expect(capped.length).toBeLessThan(200)
    expect(capped).toContain('truncated')
  })
})
