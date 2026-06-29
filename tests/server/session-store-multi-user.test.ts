import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

describe('session store multi-user ownership', () => {
  let db: any = null

  beforeEach(async () => {
    vi.resetModules()
    const { DatabaseSync } = await import('node:sqlite')
    db = new DatabaseSync(':memory:')
    vi.doMock('../../packages/server/src/db/index', () => ({
      isSqliteAvailable: () => true,
      getDb: () => db,
      getStoragePath: () => ':memory:',
    }))
  })

  afterEach(() => {
    db?.close()
    db = null
    vi.doUnmock('../../packages/server/src/db/index')
    vi.resetModules()
  })

  async function loadStore() {
    const schemas = await import('../../packages/server/src/db/parsifal/schemas')
    schemas.initAllParsifalTables()
    const store = await import('../../packages/server/src/db/parsifal/session-store')
    return { schemas, store }
  }

  it('stores an owner id when creating sessions', async () => {
    const { schemas, store } = await loadStore()

    store.createSession({ id: 'owner-session', profile: 'default', user_id: 7, title: 'Owned' })

    const row = db.prepare(`SELECT user_id FROM ${schemas.SESSIONS_TABLE} WHERE id = ?`).get('owner-session') as any
    expect(row.user_id).toBe('7')
    expect(store.getSession('owner-session', 7)?.title).toBe('Owned')
    expect(store.getSession('owner-session', 8)).toBeNull()
  })

  it('filters list, search, and detail reads by owner', async () => {
    const { store } = await loadStore()
    store.createSession({ id: 'alice-1', profile: 'default', user_id: 1, title: 'Alice Docker' })
    store.createSession({ id: 'bob-1', profile: 'default', user_id: 2, title: 'Bob Docker' })
    store.createSession({ id: 'legacy-1', profile: 'default', title: 'Legacy Docker' })
    store.addMessage({ session_id: 'alice-1', role: 'user', content: 'docker compose', timestamp: 1 })
    store.addMessage({ session_id: 'bob-1', role: 'user', content: 'docker swarm', timestamp: 2 })
    store.addMessage({ session_id: 'legacy-1', role: 'user', content: 'docker old', timestamp: 3 })

    expect(store.listSessions(undefined, undefined, 20, 1).map(s => s.id)).toEqual(['alice-1'])
    expect(store.searchSessions(undefined, 'docker', 20, 1).map(s => s.id)).toEqual(['alice-1'])
    expect(store.getSessionDetail('alice-1', 1)?.messages).toHaveLength(1)
    expect(store.getSessionDetail('bob-1', 1)).toBeNull()
    expect(store.getSessionDetail('legacy-1', 1)).toBeNull()
  })

  it('protects rename, update, clear, and delete mutations by owner', async () => {
    const { store } = await loadStore()
    store.createSession({ id: 'alice-1', profile: 'default', user_id: 1, title: 'Original' })
    store.addMessage({ session_id: 'alice-1', role: 'user', content: 'hello', timestamp: 1 })

    expect(store.renameSession('alice-1', 'Wrong user', 2)).toBe(false)
    store.updateSession('alice-1', { title: 'Wrong update' } as any, 2)
    expect(store.clearSessionMessages('alice-1', 2)).toBe(0)
    expect(store.deleteSession('alice-1', 2)).toBe(false)

    expect(store.getSession('alice-1')?.title).toBe('Original')
    expect(store.getMessageCount('alice-1')).toBe(1)

    expect(store.renameSession('alice-1', 'Right user', 1)).toBe(true)
    store.updateSession('alice-1', { workspace: 'repo' } as any, 1)
    expect(store.clearSessionMessages('alice-1', 1)).toBe(1)
    expect(store.deleteSession('alice-1', 1)).toBe(true)
  })
})
