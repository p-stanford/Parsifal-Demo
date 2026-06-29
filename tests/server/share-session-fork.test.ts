import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import type { ParsifalMessageRow } from '../../packages/server/src/db/parsifal/session-store'

describe('link-based public sharing', () => {
  let db: DatabaseSync | null = null

  beforeEach(() => {
    vi.resetModules()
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

  // Dynamic import is required: the db/index module must be replaced via
  // vi.doMock BEFORE schemas/session-store load and capture getDb at import time.
  async function loadStore() {
    const schemas = await import('../../packages/server/src/db/parsifal/schemas')
    schemas.initAllParsifalTables()
    return import('../../packages/server/src/db/parsifal/session-store')
  }

  const pick = (m: ParsifalMessageRow) => ({
    role: m.role,
    content: m.content,
    tool_name: m.tool_name,
    tool_call_id: m.tool_call_id,
    tool_calls: m.tool_calls,
  })

  it('setSessionPublic is owner-gated and stamps sharing metadata', async () => {
    const store = await loadStore()

    store.createSession({
      id: 'src',
      profile: 'work',
      source: 'cli',
      user_id: 1,
      model: 'gpt',
      provider: 'openai',
      title: 'Quarterly report',
    })

    const ok = store.setSessionPublic('src', true, { id: 1, username: 'alice' })
    expect(ok).toBe(true)

    const shared = store.getSession('src', 1)
    expect(shared?.is_public).toBe(1)
    expect(shared?.shared_from_user_id).toBe('1')
    expect(shared?.shared_from_username).toBe('alice')
    expect(typeof shared?.shared_at).toBe('number')

    const wrongUser = store.setSessionPublic('src', false, { id: 2, username: 'bob' })
    expect(wrongUser).toBe(false)

    const stillShared = store.getSession('src', 1)
    expect(stillShared?.is_public).toBe(1)

    const unshareOk = store.setSessionPublic('src', false, { id: 1, username: 'alice' })
    expect(unshareOk).toBe(true)
    expect(store.getSession('src', 1)?.is_public).toBe(0)
  })

  it('getReadableSessionDetail allows public access and owner access only', async () => {
    const store = await loadStore()

    store.createSession({
      id: 'public-session',
      profile: 'work',
      source: 'cli',
      user_id: 1,
      model: 'gpt',
      provider: 'openai',
      title: 'Public',
    })
    store.addMessage({ session_id: 'public-session', role: 'user', content: 'hello', timestamp: 10 })
    store.setSessionPublic('public-session', true, { id: 1, username: 'alice' })

    store.createSession({
      id: 'private-session',
      profile: 'work',
      source: 'cli',
      user_id: 1,
      model: 'gpt',
      provider: 'openai',
      title: 'Private',
    })
    store.addMessage({ session_id: 'private-session', role: 'user', content: 'secret', timestamp: 11 })

    expect(store.getReadableSessionDetail('public-session', 2)).not.toBeNull()
    expect(store.getReadableSessionDetail('private-session', 2)).toBeNull()
    expect(store.getReadableSessionDetail('private-session', 1)).not.toBeNull()
    expect(store.getReadableSessionDetail('missing', 1)).toBeNull()

    const publicDetail = store.getReadableSessionDetail('public-session', 2)
    expect(publicDetail?.messages).toHaveLength(1)
    expect(publicDetail?.messages[0].content).toBe('hello')
  })

  it('forkSessionForUser copies the session to the caller with original-owner provenance', async () => {
    const store = await loadStore()

    store.createSession({
      id: 'src',
      profile: 'work',
      source: 'cli',
      user_id: 1,
      model: 'gpt',
      provider: 'openai',
      title: 'Quarterly report',
      workspace: 'demo-workspaces/alice/shared-files',
    })
    store.addMessage({ session_id: 'src', role: 'user', content: 'build a chart', timestamp: 10 })
    store.addMessage({ session_id: 'src', role: 'assistant', content: 'here is a chart', timestamp: 11 })
    store.addMessage({
      session_id: 'src',
      role: 'tool',
      content: '{"ok":true}',
      tool_name: 'powerbi',
      tool_call_id: 'call_1',
      tool_calls: [{ id: 'call_1', name: 'powerbi' }],
      timestamp: 12,
    })

    const source = store.getSession('src')
    expect(source).not.toBeNull()

    const newId = store.forkSessionForUser({
      sourceSession: source!,
      toUser: { id: 2, username: 'bob' },
      sharedFrom: { id: source!.user_id!, username: 'alice' },
    })
    expect(newId).toBeTruthy()
    expect(newId).not.toBe('src')

    // Fork row: recipient owns it, provenance stamped, private, no workspace leak, fresh agent session.
    const fork = store.getSession(newId)
    expect(fork?.user_id).toBe('2')
    expect(fork?.shared_from_user_id).toBe('1')
    expect(fork?.shared_from_username).toBe('alice')
    expect(typeof fork?.shared_at).toBe('number')
    expect(fork?.is_public).toBe(0)
    expect(fork?.workspace).toBeNull()
    expect(fork?.agent_session_id).toBe('')
    expect(fork?.message_count).toBe(3)
    expect(fork?.profile).toBe('work')
    expect(fork?.source).toBe('cli')

    // Ownership gates: the recipient can read the fork; the original owner cannot.
    expect(store.getSession(newId, 2)).not.toBeNull()
    expect(store.getSession(newId, 1)).toBeNull()

    // Messages copied verbatim (role order, content, tool fields) from the source.
    const srcDetail = store.getSessionDetail('src', 1)
    const forkDetail = store.getSessionDetail(newId, 2)
    expect(forkDetail?.messages).toHaveLength(3)
    expect(forkDetail?.messages.map(pick)).toEqual(srcDetail?.messages.map(pick))
    const toolMsg = forkDetail?.messages.find((m) => m.role === 'tool')
    expect(toolMsg?.tool_calls).toEqual([{ id: 'call_1', name: 'powerbi' }])

    // Source session untouched and still owned by the original owner only.
    expect(srcDetail?.messages).toHaveLength(3)
    expect(store.getSession('src', 1)).not.toBeNull()
    expect(store.getSession('src', 2)).toBeNull()
  })
})
