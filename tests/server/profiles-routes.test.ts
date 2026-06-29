import { existsSync, readFileSync } from 'fs'
import { mkdir, mkdtemp, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const agentBridgeMocks = vi.hoisted(() => ({
  destroyAll: vi.fn(),
  destroyProfile: vi.fn(),
}))

const skillInjectorMocks = vi.hoisted(() => ({
  injectMissingSkills: vi.fn(),
  resolveTargetDirForProfile: vi.fn(),
}))

const sessionDeleterMocks = vi.hoisted(() => ({
  switchProfile: vi.fn(),
}))

// Mock parsifal-cli
vi.mock('../../packages/server/src/services/parsifal/parsifal-cli', () => ({
  listProfiles: vi.fn(),
  getProfile: vi.fn(),
  createProfile: vi.fn(),
  deleteProfile: vi.fn(),
  renameProfile: vi.fn(),
  useProfile: vi.fn(),
  stopGateway: vi.fn(),
  startGateway: vi.fn(),
  startGatewayBackground: vi.fn(),
  setupReset: vi.fn(),
  exportProfile: vi.fn(),
  importProfile: vi.fn(),
}))

vi.mock('../../packages/server/src/services/parsifal/agent-bridge', () => ({
  AgentBridgeClient: vi.fn(() => ({
    destroyAll: agentBridgeMocks.destroyAll,
    destroyProfile: agentBridgeMocks.destroyProfile,
  })),
}))

vi.mock('../../packages/server/src/services/parsifal/skill-injector', () => {
  const ParsifalSkillInjector = vi.fn(() => ({
    injectMissingSkills: skillInjectorMocks.injectMissingSkills,
  })) as any
  ParsifalSkillInjector.resolveTargetDirForProfile = skillInjectorMocks.resolveTargetDirForProfile
  return { ParsifalSkillInjector }
})

vi.mock('../../packages/server/src/services/parsifal/session-deleter', () => ({
  SessionDeleter: {
    getInstance: vi.fn(() => sessionDeleterMocks),
  },
}))

import * as parsifalCli from '../../packages/server/src/services/parsifal/parsifal-cli'

describe('Profile Routes', () => {
  const originalParsifalHome = process.env.HERMES_HOME
  const originalWebUiHome = process.env.HERMES_WEB_UI_HOME
  const tempHomes: string[] = []

  beforeEach(() => {
    vi.clearAllMocks()
    agentBridgeMocks.destroyProfile.mockResolvedValue({ destroyed: 0 })
    skillInjectorMocks.injectMissingSkills.mockResolvedValue({ targets: [] })
    skillInjectorMocks.resolveTargetDirForProfile.mockImplementation((name: string) => join('/tmp/parsifal-skills', name))
  })

  afterEach(async () => {
    if (originalParsifalHome === undefined) delete process.env.HERMES_HOME
    else process.env.HERMES_HOME = originalParsifalHome
    if (originalWebUiHome === undefined) delete process.env.HERMES_WEB_UI_HOME
    else process.env.HERMES_WEB_UI_HOME = originalWebUiHome
    await Promise.all(tempHomes.splice(0).map(dir => rm(dir, { recursive: true, force: true })))
  })

  describe('route authorization', () => {
    function findLayer(router: any, method: string, path: string) {
      return router.stack.find(
        (entry: any) => Array.isArray(entry.methods) && entry.methods.includes(method) && entry.path === path,
      )
    }

    it.each([
      ['POST', '/api/parsifal/profiles'],
      ['POST', '/api/parsifal/profiles/:name/restart'],
      ['POST', '/api/parsifal/profiles/:name/gateway/restart'],
      ['DELETE', '/api/parsifal/profiles/:name'],
      ['POST', '/api/parsifal/profiles/:name/rename'],
      ['PUT', '/api/parsifal/profiles/active'],
      ['POST', '/api/parsifal/profiles/:name/export'],
      ['POST', '/api/parsifal/profiles/import'],
    ])('requires super admin for %s %s', async (method, path) => {
      const { profileRoutes } = await import('../../packages/server/src/routes/parsifal/profiles')
      const layer = findLayer(profileRoutes, method, path)
      expect(layer).toBeTruthy()

      const deniedCtx: any = { state: { user: { id: 2, username: 'ops', role: 'admin' } }, status: 200, body: null }
      const deniedNext = vi.fn(async () => {})
      await layer.stack[0](deniedCtx, deniedNext)

      expect(deniedCtx.status).toBe(403)
      expect(deniedCtx.body).toEqual({ error: 'Super administrator privileges are required' })
      expect(deniedNext).not.toHaveBeenCalled()

      const allowedCtx: any = { state: { user: { id: 1, username: 'owner', role: 'super_admin' } }, status: 200, body: null }
      const allowedNext = vi.fn(async () => {})
      await layer.stack[0](allowedCtx, allowedNext)

      expect(allowedNext).toHaveBeenCalledOnce()
    })
  })

  describe('parsifal-cli wrapper', () => {
    it('listProfiles returns array', async () => {
      const mockProfiles = [{ name: 'default', active: true }]
      vi.mocked(parsifalCli.listProfiles).mockResolvedValue(mockProfiles as any)

      const result = await parsifalCli.listProfiles()
      expect(result).toEqual(mockProfiles)
    })

    it('getProfile returns profile detail', async () => {
      const mockDetail = { name: 'default', path: '/tmp/default' }
      vi.mocked(parsifalCli.getProfile).mockResolvedValue(mockDetail as any)

      const result = await parsifalCli.getProfile('default')
      expect(result).toEqual(mockDetail)
      expect(parsifalCli.getProfile).toHaveBeenCalledWith('default')
    })

    it('createProfile calls CLI with name and clone flag', async () => {
      vi.mocked(parsifalCli.createProfile).mockResolvedValue('Profile created')

      await parsifalCli.createProfile('test', true)

      expect(parsifalCli.createProfile).toHaveBeenCalledWith('test', true)
    })

    it('deleteProfile calls CLI with name', async () => {
      vi.mocked(parsifalCli.deleteProfile).mockResolvedValue(true)

      await parsifalCli.deleteProfile('test')

      expect(parsifalCli.deleteProfile).toHaveBeenCalledWith('test')
    })

    it('renameProfile calls CLI with old and new name', async () => {
      vi.mocked(parsifalCli.renameProfile).mockResolvedValue(true)

      await parsifalCli.renameProfile('old', 'new')

      expect(parsifalCli.renameProfile).toHaveBeenCalledWith('old', 'new')
    })
  })

  describe('profile rename validation', () => {
    it('rejects reserved profile names before calling Parsifal CLI', async () => {
      vi.mocked(parsifalCli.renameProfile).mockResolvedValue(true)
      const { rename } = await import('../../packages/server/src/controllers/parsifal/profiles')
      const ctx: any = {
        params: { name: 'work' },
        request: { body: { new_name: 'hermes' } },
        status: 200,
        body: undefined,
      }

      await rename(ctx)

      expect(ctx.status).toBe(400)
      expect(ctx.body).toEqual({ error: "Profile name 'hermes' is reserved and cannot be used" })
      expect(parsifalCli.renameProfile).not.toHaveBeenCalled()
    })
  })

  describe('profile deletion fallback', () => {
    it('removes a reserved profile directory when Parsifal CLI refuses to delete it', async () => {
      const parsifalHome = await mkdtemp(join(tmpdir(), 'parsifal-profile-delete-'))
      tempHomes.push(parsifalHome)
      process.env.HERMES_HOME = parsifalHome
      const badProfileDir = join(parsifalHome, 'profiles', 'hermes')
      await mkdir(badProfileDir, { recursive: true })
      await writeFile(join(badProfileDir, 'config.yaml'), 'model:\n  default: bad\n', 'utf-8')
      await writeFile(join(parsifalHome, 'active_profile'), 'hermes\n', 'utf-8')
      vi.mocked(parsifalCli.deleteProfile).mockResolvedValue(false)
      const { remove } = await import('../../packages/server/src/controllers/parsifal/profiles')
      const ctx: any = { params: { name: 'hermes' }, status: 200, body: undefined }

      await remove(ctx)

      expect(ctx.status).toBe(200)
      expect(ctx.body).toEqual({ success: true, fallback: 'removed_reserved_profile_from_disk' })
      expect(existsSync(badProfileDir)).toBe(false)
      expect(readFileSync(join(parsifalHome, 'active_profile'), 'utf-8')).toBe('default\n')
    })

    it('does not bypass Parsifal CLI failures for normal profile names', async () => {
      const parsifalHome = await mkdtemp(join(tmpdir(), 'parsifal-profile-delete-'))
      tempHomes.push(parsifalHome)
      process.env.HERMES_HOME = parsifalHome
      const profileDir = join(parsifalHome, 'profiles', 'work')
      await mkdir(profileDir, { recursive: true })
      vi.mocked(parsifalCli.deleteProfile).mockResolvedValue(false)
      const { remove } = await import('../../packages/server/src/controllers/parsifal/profiles')
      const ctx: any = { params: { name: 'work' }, status: 200, body: undefined }

      await remove(ctx)

      expect(ctx.status).toBe(500)
      expect(ctx.body).toEqual({ error: 'Failed to delete profile' })
      expect(existsSync(profileDir)).toBe(true)
    })
  })

  describe('Parsifal CLI active profile switch', () => {
    it('only destroys bridge sessions for the target profile', async () => {
      const parsifalHome = await mkdtemp(join(tmpdir(), 'parsifal-profile-switch-'))
      tempHomes.push(parsifalHome)
      process.env.HERMES_HOME = parsifalHome
      const profileDir = join(parsifalHome, 'profiles', 'work')
      await mkdir(profileDir, { recursive: true })
      await writeFile(join(profileDir, 'config.yaml'), 'model:\n  default: gpt-test\n', 'utf-8')
      await writeFile(join(parsifalHome, 'active_profile'), 'work\n', 'utf-8')
      vi.mocked(parsifalCli.useProfile).mockResolvedValue('Switched to work')
      vi.mocked(parsifalCli.getProfile).mockResolvedValue({
        name: 'work',
        path: profileDir,
        model: 'gpt-test',
        provider: 'test',
        skills: 0,
        hasEnv: false,
        hasSoulMd: false,
      } as any)
      agentBridgeMocks.destroyProfile.mockResolvedValue({ destroyed: 2 })
      const { switchProfile } = await import('../../packages/server/src/controllers/parsifal/profiles')
      const ctx: any = {
        request: { body: { name: 'work' } },
        status: 200,
        body: undefined,
      }

      await switchProfile(ctx)

      expect(ctx.status).toBe(200)
      expect(ctx.body).toMatchObject({ success: true, active: 'work' })
      expect(agentBridgeMocks.destroyProfile).toHaveBeenCalledWith('work')
      expect(agentBridgeMocks.destroyAll).not.toHaveBeenCalled()
      expect(sessionDeleterMocks.switchProfile).toHaveBeenCalledWith('work')
    })
  })

  describe('profile avatars', () => {
    it('stores generated avatar metadata under the Web UI home', async () => {
      const webUiHome = await mkdtemp(join(tmpdir(), 'parsifal-web-ui-avatar-'))
      tempHomes.push(webUiHome)
      process.env.HERMES_WEB_UI_HOME = webUiHome
      const { updateAvatar } = await import('../../packages/server/src/controllers/parsifal/profiles')
      const ctx: any = {
        params: { name: 'work' },
        request: { body: { type: 'generated', seed: 'custom-seed' } },
        status: 200,
        body: undefined,
      }

      await updateAvatar(ctx)

      const metaPath = join(webUiHome, 'profile-metadata', Buffer.from('work', 'utf-8').toString('base64url'), 'avatar.json')
      expect(ctx.status).toBe(200)
      expect(ctx.body.avatar).toMatchObject({ type: 'generated', seed: 'custom-seed' })
      expect(JSON.parse(readFileSync(metaPath, 'utf-8'))).toMatchObject({
        type: 'generated',
        seed: 'custom-seed',
      })
    })

    it('stores uploaded image avatars and returns a data URL', async () => {
      const webUiHome = await mkdtemp(join(tmpdir(), 'parsifal-web-ui-avatar-'))
      tempHomes.push(webUiHome)
      process.env.HERMES_WEB_UI_HOME = webUiHome
      const dataUrl = `data:image/png;base64,${Buffer.from('avatar-png').toString('base64')}`
      const { updateAvatar } = await import('../../packages/server/src/controllers/parsifal/profiles')
      const ctx: any = {
        params: { name: 'work' },
        request: { body: { type: 'image', dataUrl } },
        status: 200,
        body: undefined,
      }

      await updateAvatar(ctx)

      const dir = join(webUiHome, 'profile-metadata', Buffer.from('work', 'utf-8').toString('base64url'))
      const meta = JSON.parse(readFileSync(join(dir, 'avatar.json'), 'utf-8'))
      expect(ctx.status).toBe(200)
      expect(ctx.body.avatar).toMatchObject({ type: 'image', dataUrl })
      expect(meta).toMatchObject({ type: 'image', file: 'avatar.bin', mime: 'image/png' })
      expect(readFileSync(join(dir, 'avatar.bin')).toString()).toBe('avatar-png')
    })

    it('deletes profile avatar metadata', async () => {
      const webUiHome = await mkdtemp(join(tmpdir(), 'parsifal-web-ui-avatar-'))
      tempHomes.push(webUiHome)
      process.env.HERMES_WEB_UI_HOME = webUiHome
      const metadataDir = join(webUiHome, 'profile-metadata', Buffer.from('work', 'utf-8').toString('base64url'))
      await mkdir(metadataDir, { recursive: true })
      await writeFile(join(metadataDir, 'avatar.json'), '{"type":"generated"}\n', 'utf-8')
      const { deleteAvatar } = await import('../../packages/server/src/controllers/parsifal/profiles')
      const ctx: any = { params: { name: 'work' }, status: 200, body: undefined }

      await deleteAvatar(ctx)

      expect(ctx.status).toBe(200)
      expect(ctx.body).toEqual({ success: true })
      expect(existsSync(metadataDir)).toBe(false)
    })
  })
})
