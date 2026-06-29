import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import type { Context } from 'koa'

interface AnalyzeResponse {
  sessionId: string
  input: {
    structured: unknown
    note: string
    modelInputText: string
  }
  detections: Array<{
    source: 'dictionary' | 'regex' | 'privacy-filter'
    kind: string
    real: string
    pseudonym: string
    occurrences: number
  }>
  masked: string
  unmasked: string
  roundTripOk: boolean
  maskMap: {
    entities: Array<{ pseudonym: string; real: string; kind: string }>
  }
  audit: Array<unknown>
  chain: { ok: boolean; brokenAtSeq?: number }
  detector: {
    provisioned: boolean
    binaryPath: string | null
    modelPath: string | null
    note: string
  }
}

interface AuditResponse {
  audit: Array<unknown>
  chain: { ok: boolean; brokenAtSeq?: number }
}

interface ChainResponse {
  chain: { ok: boolean; brokenAtSeq?: number }
}

describe('Governance Demo', () => {
  let db: DatabaseSync | null = null

  beforeEach(() => {
    vi.resetModules()
    db = new DatabaseSync(':memory:')
    vi.doMock('../../packages/server/src/db/index', () => ({
      isSqliteAvailable: () => true,
      getDb: () => db,
      getStoragePath: () => ':memory:',
      closeDb: () => {},
    }))
  })

  afterEach(() => {
    db?.close()
    db = null
    vi.doUnmock('../../packages/server/src/db/index')
    vi.resetModules()
  })

  async function loadController() {
    const schemas = await import('../../packages/server/src/db/parsifal/schemas')
    schemas.initAllParsifalTables()
    return import('../../packages/server/src/controllers/parsifal/governance-demo')
  }

  async function loadDetector() {
    return import('../../packages/server/src/lib/masking/pii-detector')
  }

  function mockCtx(overrides: { body?: Record<string, unknown>; query?: Record<string, string> } = {}): Context {
    return {
      request: { body: overrides.body ?? {} },
      query: overrides.query ?? {},
      status: 200,
      body: undefined,
    } as unknown as Context
  }

  it('analyze produces dictionary and regex detections, masks raw values, and round-trips', async () => {
    const ctrl = await loadController()
    const ctx = mockCtx({ body: {} })
    await ctrl.analyze(ctx)

    const result = ctx.body as AnalyzeResponse
    expect(result.sessionId).toMatch(/^demo-/)
    expect(result.roundTripOk).toBe(true)
    expect(result.masked).not.toContain('Acme Relocation Ltd')
    expect(result.masked).not.toContain('Sarah Boateng')
    expect(result.masked).not.toContain('GB82WEST12345698765432')

    const dictionary = result.detections.filter((d) => d.source === 'dictionary')
    const regexEmails = result.detections.filter((d) => d.source === 'regex' && d.kind === 'email')
    expect(dictionary.length).toBeGreaterThan(0)
    expect(dictionary.some((d) => d.kind === 'company' || d.kind === 'supplier')).toBe(true)
    expect(regexEmails.length).toBeGreaterThan(0)
  })

  it('analyze records audit entries with an intact chain', async () => {
    const ctrl = await loadController()
    const ctx = mockCtx({ body: {} })
    await ctrl.analyze(ctx)

    const result = ctx.body as AnalyzeResponse
    expect(result.audit.length).toBeGreaterThanOrEqual(3)
    expect(result.chain.ok).toBe(true)
  })

  it('tamper breaks the audit chain', async () => {
    const ctrl = await loadController()
    const analyzeCtx = mockCtx({ body: {} })
    await ctrl.analyze(analyzeCtx)
    const sessionId = (analyzeCtx.body as AnalyzeResponse).sessionId

    const tamperCtx = mockCtx({ body: { sessionId } })
    await ctrl.tamper(tamperCtx)
    const result = tamperCtx.body as ChainResponse
    expect(result.chain.ok).toBe(false)
    expect(result.chain.brokenAtSeq).toBeDefined()
  })

  it('reset empties the session audit', async () => {
    const ctrl = await loadController()
    const analyzeCtx = mockCtx({ body: {} })
    await ctrl.analyze(analyzeCtx)
    const sessionId = (analyzeCtx.body as AnalyzeResponse).sessionId

    const resetCtx = mockCtx({ body: { sessionId } })
    await ctrl.reset(resetCtx)
    expect(resetCtx.body).toEqual({ ok: true })

    const auditCtx = mockCtx({ query: { sessionId } })
    await ctrl.getAudit(auditCtx)
    const result = auditCtx.body as AuditResponse
    expect(result.audit.length).toBe(0)
  })

  it('detector reports not provisioned when env is unset', async () => {
    const ctrl = await loadController()
    const ctx = mockCtx()
    await ctrl.getDetector(ctx)
    const result = ctx.body as AnalyzeResponse['detector']
    expect(result.provisioned).toBe(false)
  })

  it('regexPiiFloor finds an email and an IBAN', async () => {
    const { regexPiiFloor } = await loadDetector()
    const text =
      'Reach support@acmerelo.com to verify IBAN GB82WEST12345698765432 before transfer.'
    const matches = regexPiiFloor(text)
    expect(matches.some((m) => m.kind === 'email' && m.value === 'support@acmerelo.com')).toBe(true)
    expect(matches.some((m) => m.value === 'GB82WEST12345698765432')).toBe(true)
  })

  it('simulateExport returns 403 in read-only mode and 200 otherwise', async () => {
    const ctrl = await loadController()

    const original = process.env.PARSIFAL_AUDIT_READONLY
    process.env.PARSIFAL_AUDIT_READONLY = '1'
    const blockedCtx = mockCtx()
    await ctrl.simulateExport(blockedCtx)
    expect(blockedCtx.status).toBe(403)
    expect(blockedCtx.body).toEqual({
      error: 'audit_readonly',
      message: 'Read-only audit mode: exports are blocked.',
    })

    process.env.PARSIFAL_AUDIT_READONLY = '0'
    const allowedCtx = mockCtx()
    await ctrl.simulateExport(allowedCtx)
    expect(allowedCtx.status).toBe(200)
    expect(allowedCtx.body).toEqual({ allowed: true, note: 'would export (demo no-op)' })

    process.env.PARSIFAL_AUDIT_READONLY = original
  })

  it('tamper rejects a non-demo session id and does not mutate real audit rows', async () => {
    const ctrl = await loadController()
    const { appendAuditEntry, listAuditEntries } = await import('../../packages/server/src/db/parsifal/audit-log-store')

    appendAuditEntry({
      session_id: 'real-session',
      user_id: null,
      kind: 'model_request',
      tool_name: null,
      payload: 'real payload',
      created_at: Math.floor(Date.now() / 1000),
    })

    const tamperCtx = mockCtx({ body: { sessionId: 'real-session' } })
    await ctrl.tamper(tamperCtx)
    expect(tamperCtx.status).toBe(400)
    expect(tamperCtx.body).toEqual({ error: 'invalid_demo_session' })

    const rows = listAuditEntries({ session_id: 'real-session' })
    expect(rows.length).toBe(1)
    expect(rows[0].payload).toBe('real payload')
  })

  it('reset rejects a non-demo session id and does not delete real audit rows', async () => {
    const ctrl = await loadController()
    const { appendAuditEntry, listAuditEntries } = await import('../../packages/server/src/db/parsifal/audit-log-store')

    appendAuditEntry({
      session_id: 'real-session',
      user_id: null,
      kind: 'model_request',
      tool_name: null,
      payload: 'real payload',
      created_at: Math.floor(Date.now() / 1000),
    })

    const resetCtx = mockCtx({ body: { sessionId: 'real-session' } })
    await ctrl.reset(resetCtx)
    expect(resetCtx.status).toBe(400)
    expect(resetCtx.body).toEqual({ error: 'invalid_demo_session' })

    const rows = listAuditEntries({ session_id: 'real-session' })
    expect(rows.length).toBe(1)
    expect(rows[0].payload).toBe('real payload')
  })

  it('getAudit rejects a non-demo session id', async () => {
    const ctrl = await loadController()
    const ctx = mockCtx({ query: { sessionId: 'real-session' } })
    await ctrl.getAudit(ctx)
    expect(ctx.status).toBe(400)
    expect(ctx.body).toEqual({ error: 'invalid_demo_session' })
  })

  it('analyze ignores a non-demo session id and generates a demo session id', async () => {
    const ctrl = await loadController()
    const ctx = mockCtx({ body: { sessionId: 'real-session' } })
    await ctrl.analyze(ctx)
    const result = ctx.body as AnalyzeResponse
    expect(result.sessionId).toMatch(/^demo-/)
  })
})
