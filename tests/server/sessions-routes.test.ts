import { beforeEach, describe, expect, it, vi } from 'vitest'

const listConversationsMock = vi.fn(async (ctx: any) => { ctx.body = { sessions: [{ id: 'conversation-1' }] } })
const getConversationMessagesMock = vi.fn(async (ctx: any) => { ctx.body = { session_id: ctx.params.id, messages: [] } })
const getConversationMessagesPaginatedMock = vi.fn(async (ctx: any) => { ctx.body = { session_id: ctx.params.id, messages: [], pagination: {} } })
const listMock = vi.fn(async (ctx: any) => { ctx.body = { sessions: [{ id: 's1' }] } })
const listParsifalSessionsMock = vi.fn(async (ctx: any) => { ctx.body = { sessions: [{ id: 'parsifal-1' }] } })
const getParsifalSessionMock = vi.fn(async (ctx: any) => { ctx.body = { session: { id: ctx.params.id } } })
const importParsifalSessionMock = vi.fn(async (ctx: any) => { ctx.body = { session_id: ctx.params.id } })
const searchMock = vi.fn(async (ctx: any) => { ctx.body = { results: [{ id: 'search-1' }] } })
const getMock = vi.fn(async (ctx: any) => { ctx.body = { session: { id: ctx.params.id } } })
const removeMock = vi.fn(async (ctx: any) => { ctx.body = { ok: true } })
const renameMock = vi.fn(async (ctx: any) => { ctx.body = { ok: true } })
const setWorkspaceMock = vi.fn(async (ctx: any) => { ctx.body = { ok: true } })
const setModelMock = vi.fn(async (ctx: any) => { ctx.body = { ok: true } })
const listWorkspaceFoldersMock = vi.fn(async (ctx: any) => { ctx.body = { folders: [] } })
const createWorkspaceFolderMock = vi.fn(async (ctx: any) => { ctx.body = { ok: true } })
const renameWorkspaceFolderMock = vi.fn(async (ctx: any) => { ctx.body = { ok: true } })
const deleteWorkspaceFolderMock = vi.fn(async (ctx: any) => { ctx.body = { ok: true } })
const usageBatchMock = vi.fn(async (ctx: any) => { ctx.body = {} })
const usageSingleMock = vi.fn(async (ctx: any) => { ctx.body = { input_tokens: 0, output_tokens: 0 } })
const usageStatsMock = vi.fn(async (ctx: any) => { ctx.body = { total_input_tokens: 0, total_output_tokens: 0 } })
const contextLengthMock = vi.fn(async (ctx: any) => { ctx.body = { context_length: 256000 } })
const batchRemoveMock = vi.fn(async (ctx: any) => { ctx.body = { deleted: 1, failed: 0, errors: [] } })
const exportSessionMock = vi.fn(async (ctx: any) => { ctx.body = JSON.stringify({ id: ctx.params.id }) })
type RouteCtx = { params: Record<string, string>; query: Record<string, unknown>; request?: { body?: unknown }; body: unknown }
type RouteLayer = { path: string; stack: Array<(ctx: RouteCtx) => Promise<void>> }
const shareSessionMock = vi.fn(async (ctx: { params: Record<string, string>; body: unknown }) => { ctx.body = { ok: true, sessionId: ctx.params.id, isPublic: true } })
const unshareSessionMock = vi.fn(async (ctx: { body: unknown }) => { ctx.body = { ok: true, isPublic: false } })
const continueSessionMock = vi.fn(async (ctx: { body: unknown }) => { ctx.body = { ok: true, sessionId: 'continued-1' } })

vi.mock('../../packages/server/src/controllers/parsifal/sessions', () => ({
  listConversations: listConversationsMock,
  getConversationMessages: getConversationMessagesMock,
  getConversationMessagesPaginated: getConversationMessagesPaginatedMock,
  list: listMock,
  listParsifalSessions: listParsifalSessionsMock,
  getParsifalSession: getParsifalSessionMock,
  importParsifalSession: importParsifalSessionMock,
  search: searchMock,
  get: getMock,
  remove: removeMock,
  batchRemove: batchRemoveMock,
  rename: renameMock,
  setWorkspace: setWorkspaceMock,
  setModel: setModelMock,
  listWorkspaceFolders: listWorkspaceFoldersMock,
  createWorkspaceFolder: createWorkspaceFolderMock,
  renameWorkspaceFolder: renameWorkspaceFolderMock,
  deleteWorkspaceFolder: deleteWorkspaceFolderMock,
  usageBatch: usageBatchMock,
  usageSingle: usageSingleMock,
  usageStats: usageStatsMock,
  contextLength: contextLengthMock,
  exportSession: exportSessionMock,
  shareSession: shareSessionMock,
  unshareSession: unshareSessionMock,
  continueSession: continueSessionMock,
}))

describe('session routes', () => {
  beforeEach(() => {
    vi.resetModules()
    listConversationsMock.mockClear()
    getConversationMessagesMock.mockClear()
    getConversationMessagesPaginatedMock.mockClear()
    listMock.mockClear()
    listParsifalSessionsMock.mockClear()
    getParsifalSessionMock.mockClear()
    importParsifalSessionMock.mockClear()
    searchMock.mockClear()
    getMock.mockClear()
    removeMock.mockClear()
    renameMock.mockClear()
    setModelMock.mockClear()
    listWorkspaceFoldersMock.mockClear()
    createWorkspaceFolderMock.mockClear()
    deleteWorkspaceFolderMock.mockClear()
    shareSessionMock.mockClear()
    unshareSessionMock.mockClear()
    continueSessionMock.mockClear()
  })

  it('registers conversations, session list, and search routes', async () => {
    const { sessionRoutes } = await import('../../packages/server/src/routes/parsifal/sessions')
    const paths = sessionRoutes.stack.map((entry: any) => entry.path)

    expect(paths).toEqual(expect.arrayContaining([
      '/api/parsifal/sessions/conversations',
      '/api/parsifal/sessions/conversations/:id/messages',
      '/api/parsifal/sessions/conversations/:id/messages/paginated',
      '/api/parsifal/sessions',
      '/api/parsifal/sessions/parsifal',
      '/api/parsifal/sessions/parsifal/:id',
      '/api/parsifal/sessions/parsifal/:id/import',
      '/api/parsifal/search/sessions',
      '/api/parsifal/sessions/search',
      '/api/parsifal/sessions/usage',
      '/api/parsifal/usage/stats',
      '/api/parsifal/sessions/:id',
      '/api/parsifal/sessions/:id/export',
      '/api/parsifal/sessions/:id/share',
      '/api/parsifal/sessions/:id/unshare',
      '/api/parsifal/sessions/:id/continue',
      '/api/parsifal/sessions/:id/usage',
      '/api/parsifal/sessions/:id/rename',
      '/api/parsifal/sessions/:id/model',
      '/api/parsifal/workspace/folders',
      '/api/parsifal/workspace/folders/rename',
    ]))
  })

  it('delegates workspace folder routes to the controller', async () => {
    const { sessionRoutes } = await import('../../packages/server/src/routes/parsifal/sessions')
    const listLayer = sessionRoutes.stack.find((entry: any) => entry.path === '/api/parsifal/workspace/folders' && entry.methods.includes('HEAD'))
    const createLayer = sessionRoutes.stack.find((entry: any) => entry.path === '/api/parsifal/workspace/folders' && entry.methods.includes('POST'))
    const renameLayer = sessionRoutes.stack.find((entry: any) => entry.path === '/api/parsifal/workspace/folders/rename')
    const deleteLayer = sessionRoutes.stack.find((entry: any) => entry.path === '/api/parsifal/workspace/folders' && entry.methods.includes('DELETE'))

    const listCtx: any = { query: {}, request: { body: {} }, body: null, params: {} }
    await listLayer.stack[0](listCtx)
    expect(listWorkspaceFoldersMock).toHaveBeenCalledWith(listCtx)

    const createCtx: any = { query: {}, request: { body: { parentPath: '', name: 'new-folder' } }, body: null, params: {} }
    await createLayer.stack[0](createCtx)
    expect(createWorkspaceFolderMock).toHaveBeenCalledWith(createCtx)

    const renameCtx: any = { query: {}, request: { body: { path: 'old-folder', name: 'new-folder' } }, body: null, params: {} }
    await renameLayer.stack[0](renameCtx)
    expect(renameWorkspaceFolderMock).toHaveBeenCalledWith(renameCtx)

    const deleteCtx: any = { query: {}, request: { body: { path: 'new-folder' } }, body: null, params: {} }
    await deleteLayer.stack[0](deleteCtx)
    expect(deleteWorkspaceFolderMock).toHaveBeenCalledWith(deleteCtx)
  })

  it('delegates session search to the controller', async () => {
    const { sessionRoutes } = await import('../../packages/server/src/routes/parsifal/sessions')
    const layer = sessionRoutes.stack.find((entry: any) => entry.path === '/api/parsifal/search/sessions')
    const handler = layer.stack[0]
    const ctx: any = { query: { q: 'docker', limit: '8' }, body: null, params: {} }

    await handler(ctx)

    expect(searchMock).toHaveBeenCalledWith(ctx)
    expect(ctx.body).toEqual({ results: [{ id: 'search-1' }] })
  })

  it('keeps the legacy search path wired to the same controller', async () => {
    const { sessionRoutes } = await import('../../packages/server/src/routes/parsifal/sessions')
    const layer = sessionRoutes.stack.find((entry: any) => entry.path === '/api/parsifal/sessions/search')
    const handler = layer.stack[0]
    const ctx: any = { query: { q: 'docker' }, body: null, params: {} }

    await handler(ctx)

    expect(searchMock).toHaveBeenCalledWith(ctx)
    expect(ctx.body).toEqual({ results: [{ id: 'search-1' }] })
  })

  it('delegates conversations list and detail routes', async () => {
    const { sessionRoutes } = await import('../../packages/server/src/routes/parsifal/sessions')
    const listLayer = sessionRoutes.stack.find((entry: any) => entry.path === '/api/parsifal/sessions/conversations')
    const detailLayer = sessionRoutes.stack.find((entry: any) => entry.path === '/api/parsifal/sessions/conversations/:id/messages')

    const listCtx: any = { query: {}, body: null, params: {} }
    await listLayer.stack[0](listCtx)
    expect(listConversationsMock).toHaveBeenCalledWith(listCtx)
    expect(listCtx.body).toEqual({ sessions: [{ id: 'conversation-1' }] })

    const detailCtx: any = { params: { id: 'child-session' }, query: {}, body: null }
    await detailLayer.stack[0](detailCtx)
    expect(getConversationMessagesMock).toHaveBeenCalledWith(detailCtx)
    expect(detailCtx.body).toEqual({ session_id: 'child-session', messages: [] })
  })

  it('delegates Parsifal session import to the controller', async () => {
    const { sessionRoutes } = await import('../../packages/server/src/routes/parsifal/sessions')
    const layer = sessionRoutes.stack.find((entry: any) => entry.path === '/api/parsifal/sessions/parsifal/:id/import')
    const handler = layer.stack[0]
    const ctx: any = { params: { id: 'parsifal-abc' }, query: {}, request: { body: { profile: 'default' } }, body: null }

    await handler(ctx)

    expect(importParsifalSessionMock).toHaveBeenCalledWith(ctx)
    expect(ctx.body).toEqual({ session_id: 'parsifal-abc' })
  })

  it('delegates session export to the controller', async () => {
    const { sessionRoutes } = await import('../../packages/server/src/routes/parsifal/sessions')
    const layer = sessionRoutes.stack.find((entry: any) => entry.path === '/api/parsifal/sessions/:id/export')
    const handler = layer.stack[0]
    const ctx: any = { params: { id: 'session-abc' }, query: {}, body: null, set: vi.fn() }

    await handler(ctx)

    expect(exportSessionMock).toHaveBeenCalledWith(ctx)
  })

  it('delegates share, unshare, and continue routes to the controller', async () => {
    // Fresh import after vi.resetModules so the mocked controller is wired into the routes.
    const { sessionRoutes } = await import('../../packages/server/src/routes/parsifal/sessions')
    const invoke = (path: string, ctx: RouteCtx) => {
      const layer = (sessionRoutes.stack as unknown as RouteLayer[]).find(entry => entry.path === path)
      expect(layer).toBeDefined()
      return layer!.stack[0](ctx)
    }

    const shareCtx: RouteCtx = { params: { id: 'session-abc' }, query: {}, request: { body: {} }, body: null }
    await invoke('/api/parsifal/sessions/:id/share', shareCtx)
    expect(shareSessionMock).toHaveBeenCalledWith(shareCtx)
    expect(shareCtx.body).toEqual({ ok: true, sessionId: 'session-abc', isPublic: true })

    const unshareCtx: RouteCtx = { params: { id: 'session-abc' }, query: {}, request: { body: {} }, body: null }
    await invoke('/api/parsifal/sessions/:id/unshare', unshareCtx)
    expect(unshareSessionMock).toHaveBeenCalledWith(unshareCtx)
    expect(unshareCtx.body).toEqual({ ok: true, isPublic: false })

    const continueCtx: RouteCtx = { params: { id: 'session-abc' }, query: {}, request: { body: {} }, body: null }
    await invoke('/api/parsifal/sessions/:id/continue', continueCtx)
    expect(continueSessionMock).toHaveBeenCalledWith(continueCtx)
    expect(continueCtx.body).toEqual({ ok: true, sessionId: 'continued-1' })
  })
})
