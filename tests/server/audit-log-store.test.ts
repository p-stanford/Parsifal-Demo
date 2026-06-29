import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DatabaseSync } from 'node:sqlite'

describe('Audit Log Store', () => {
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

  // Dynamic import is required: the db/index module must be replaced via
  // vi.doMock BEFORE schemas/audit-log-store load and capture getDb at import time.
  async function loadStore() {
    const schemas = await import('../../packages/server/src/db/parsifal/schemas')
    schemas.initAllParsifalTables()
    return import('../../packages/server/src/db/parsifal/audit-log-store')
  }

  it('appends entries with incrementing seqs and chaining hashes', async () => {
    const store = await loadStore()
    const sessionId = 'sess-audit-1'

    const r1 = store.appendAuditEntry({
      session_id: sessionId,
      user_id: 'u1',
      kind: 'model_request',
      payload: 'p1',
      created_at: 1000,
    })
    const r2 = store.appendAuditEntry({
      session_id: sessionId,
      user_id: 'u1',
      kind: 'tool_call',
      tool_name: 't1',
      payload: 'p2',
      created_at: 1001,
    })
    const r3 = store.appendAuditEntry({
      session_id: sessionId,
      user_id: 'u1',
      kind: 'tool_result',
      tool_name: 't1',
      payload: 'p3',
      created_at: 1002,
    })

    expect(r1.seq).toBe(1)
    expect(r2.seq).toBe(2)
    expect(r3.seq).toBe(3)
    expect(r2.hash).not.toBe(r1.hash)
    expect(r3.hash).not.toBe(r2.hash)

    const rows = store.listAuditEntries()
    expect(rows[1].prev_hash).toBe(rows[0].hash)
    expect(rows[2].prev_hash).toBe(rows[1].hash)
  })

  it('verifies an intact chain', async () => {
    const store = await loadStore()

    store.appendAuditEntry({
      session_id: 's2',
      user_id: null,
      kind: 'model_request',
      payload: 'a',
      created_at: 1,
    })
    store.appendAuditEntry({
      session_id: 's2',
      user_id: null,
      kind: 'tool_call',
      tool_name: 'x',
      payload: 'b',
      created_at: 2,
    })

    expect(store.verifyAuditChain('s2')).toEqual({ ok: true })
  })

  it('detects a corrupted row', async () => {
    const store = await loadStore()

    store.appendAuditEntry({
      session_id: 's3',
      user_id: 'u',
      kind: 'model_request',
      payload: 'a',
      created_at: 1,
    })
    store.appendAuditEntry({
      session_id: 's3',
      user_id: 'u',
      kind: 'tool_call',
      payload: 'b',
      created_at: 2,
    })

    db!.prepare(`UPDATE audit_log SET hash = ? WHERE seq = ?`).run('deadbeef', 2)

    expect(store.verifyAuditChain('s3')).toEqual({ ok: false, brokenAtSeq: 2 })
  })

  it('exports no mutation functions', async () => {
    const store = await loadStore()
    const names = Object.keys(store)
    const forbidden = names.filter((n) => /delete|clear|remove|update/i.test(n))
    expect(forbidden).toEqual([])
  })
})
