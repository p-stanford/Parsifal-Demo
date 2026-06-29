import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DatabaseSync } from 'node:sqlite'

describe('Masking Map Store', () => {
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
  // vi.doMock BEFORE schemas/masking-map-store load and capture getDb at import time.
  async function loadStore() {
    const schemas = await import('../../packages/server/src/db/parsifal/schemas')
    schemas.initAllParsifalTables()
    return import('../../packages/server/src/db/parsifal/masking-map-store')
  }

  it('round-trips a masking map', async () => {
    const store = await loadStore()
    const sessionId = 'sess-mask-1'
    const map = JSON.stringify({
      entities: [{ pseudonym: 'SUPPLIER_1', real: 'Acme Relocation Ltd', kind: 'supplier' }],
    })

    store.saveMaskingMap(sessionId, map)

    expect(store.getMaskingMap(sessionId)).toBe(map)
  })

  it('upserts on repeated saves for the same session', async () => {
    const store = await loadStore()
    const sessionId = 'sess-mask-2'
    const first = JSON.stringify({ version: 1 })
    const second = JSON.stringify({ version: 2 })

    store.saveMaskingMap(sessionId, first)
    store.saveMaskingMap(sessionId, second)

    expect(store.getMaskingMap(sessionId)).toBe(second)

    const row = db!.prepare(`SELECT COUNT(*) AS c FROM masking_map WHERE session_id = ?`).get(sessionId) as { c: number }
    expect(row.c).toBe(1)
  })
})
