import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import type { Context } from 'koa'

interface AnalyzeUploadResponse {
  sessionId: string
  input: {
    note: string
    modelInputText: string
    structured?: Record<string, unknown>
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
  detector: { provisioned: boolean; ready: boolean }
  extraction: {
    filename: string
    kind: string
    bytes: number
    chars: number
    pages?: number
    ocrUsed: boolean
    truncated: boolean
    note?: string
  }
}

describe('Governance Demo Upload', () => {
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

  function mockCtx(overrides: {
    body?: Record<string, unknown>
    query?: Record<string, string>
    file?: { buffer: Buffer; originalname: string; mimetype: string; size: number }
    requestBody?: Record<string, unknown>
  } = {}): Context {
    return {
      request: { body: overrides.requestBody ?? {} },
      query: overrides.query ?? {},
      file: overrides.file,
      status: 200,
      body: undefined,
    } as unknown as Context
  }

  it('analyzeUpload extracts text, detects PII, and appends audit rows', async () => {
    const ctrl = await loadController()
    const txt =
      'Please contact Jane Doe at jane.doe@example.com or +1-312-555-0198. IBAN GB82WEST12345698765432'
    const ctx = mockCtx({
      file: {
        buffer: Buffer.from(txt),
        originalname: 'doc.txt',
        mimetype: 'text/plain',
        size: Buffer.byteLength(txt),
      },
      requestBody: {},
    })

    await ctrl.analyzeUpload(ctx)

    const result = ctx.body as AnalyzeUploadResponse
    expect(result.sessionId).toMatch(/^demo-/)
    expect(result.extraction).toBeDefined()
    expect(result.extraction.kind).toBe('text')
    expect(result.extraction.filename).toBe('doc.txt')
    expect(result.extraction.bytes).toBe(Buffer.byteLength(txt))
    expect(result.extraction.chars).toBe(txt.length)
    expect(result.extraction.ocrUsed).toBe(false)
    expect(result.chain.ok).toBe(true)
    expect(result.audit.length).toBeGreaterThan(0)

    const detections = result.detections
    expect(detections.length).toBeGreaterThan(0)
    expect(detections.some((d) => d.kind === 'email' && d.real === 'jane.doe@example.com')).toBe(true)
    expect(detections.some((d) => d.real === '+1-312-555-0198')).toBe(true)
    expect(result.masked).not.toContain('jane.doe@example.com')
    expect(result.masked).not.toContain('+1-312-555-0198')
    expect(result.roundTripOk).toBe(true)
  })

  it('analyzeUpload rejects unsupported file types', async () => {
    const ctrl = await loadController()
    const ctx = mockCtx({
      file: {
        buffer: Buffer.from('MZ'),
        originalname: 'x.exe',
        mimetype: 'application/octet-stream',
        size: 2,
      },
      requestBody: {},
    })

    await ctrl.analyzeUpload(ctx)

    expect(ctx.status).toBe(400)
    expect(ctx.body).toEqual(
      expect.objectContaining({
        error: 'extract_failed',
        message: expect.stringContaining('UNSUPPORTED_TYPE'),
      }),
    )
  })

  it('analyzeUpload returns no_file error when ctx.file is missing', async () => {
    const ctrl = await loadController()
    const ctx = mockCtx({ requestBody: {} })

    await ctrl.analyzeUpload(ctx)

    expect(ctx.status).toBe(400)
    expect(ctx.body).toEqual(
      expect.objectContaining({
        error: 'no_file',
      }),
    )
  })

  it('analyzeUpload preserves a valid demo session id', async () => {
    const ctrl = await loadController()
    const txt = 'Hello from alice@example.com'
    const ctx = mockCtx({
      file: {
        buffer: Buffer.from(txt),
        originalname: 'note.txt',
        mimetype: 'text/plain',
        size: Buffer.byteLength(txt),
      },
      requestBody: { sessionId: 'demo-upload-session-123' },
    })

    await ctrl.analyzeUpload(ctx)

    const result = ctx.body as AnalyzeUploadResponse
    expect(result.sessionId).toBe('demo-upload-session-123')
  })
})
