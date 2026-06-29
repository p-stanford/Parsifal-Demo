// Dynamic imports are used intentionally so each test can re-import the service
// after changing PARSIFAL_DEMO_WORKSPACE_ROOT. Static imports would cache the
// module state and the first test's workspace root would be used for all tests.
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm, writeFile } from 'fs/promises'

describe('lodestar scrub path containment', () => {
  let tempRoot = ''
  const originalWorkspaceRoot = process.env.PARSIFAL_DEMO_WORKSPACE_ROOT
  const originalExe = process.env.LODESTAR_NATIVE_EXE

  beforeEach(async () => {
    tempRoot = await mkdtemp(join(tmpdir(), 'parsifal-lodestar-'))
    process.env.PARSIFAL_DEMO_WORKSPACE_ROOT = tempRoot
    // Force a guaranteed-missing engine so containment-valid paths fail at the
    // executable lookup rather than spawning a real (possibly built) engine.
    process.env.LODESTAR_NATIVE_EXE = join(tempRoot, 'no-such-engine.exe')
  })

  afterEach(async () => {
    if (originalWorkspaceRoot === undefined) delete process.env.PARSIFAL_DEMO_WORKSPACE_ROOT
    else process.env.PARSIFAL_DEMO_WORKSPACE_ROOT = originalWorkspaceRoot
    if (originalExe === undefined) delete process.env.LODESTAR_NATIVE_EXE
    else process.env.LODESTAR_NATIVE_EXE = originalExe
    await rm(tempRoot, { recursive: true, force: true })
  })

  it('rejects a report path outside the user account directory', async () => {
    const { runLodestarScrub } = await import('../../packages/server/src/services/parsifal/lodestar-scrub')

    const outsideFile = join(tmpdir(), 'evil-report.xlsx')
    await writeFile(outsideFile, 'fake')
    try {
      await expect(
        runLodestarScrub({ user: { id: 1, username: 'alice@example.com' }, reportPath: outsideFile }),
      ).rejects.toThrow('reportPath is outside the user\'s workspace')
    } finally {
      await rm(outsideFile, { force: true })
    }
  })

  it('accepts a report path inside the user account uploads directory', async () => {
    const { runLodestarScrub } = await import('../../packages/server/src/services/parsifal/lodestar-scrub')

    const accountDir = join(tempRoot, 'alice@example.com')
    const uploadsDir = join(accountDir, 'uploads')
    await mkdir(uploadsDir, { recursive: true })
    const insideFile = join(uploadsDir, 'report.xlsx')
    await writeFile(insideFile, 'fake')

    // It should fail at the executable lookup, not at path validation.
    await expect(
      runLodestarScrub({ user: { id: 1, username: 'alice@example.com' }, reportPath: insideFile }),
    ).rejects.toThrow(/Executable|not found|Executable path is required/)
  })
})
