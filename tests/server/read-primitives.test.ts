// Dynamic imports are used intentionally so each test can re-import the services
// after changing CARTUS_NATIVE_EXE / LODESTAR_NATIVE_EXE. Static imports would
// cache the module state and the first test's executable path would be used for
// all tests.
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm, writeFile } from 'fs/promises'
import { ensureDemoAccountWorkspace } from '../../packages/server/src/services/demo-workspace'

const fixturePath = resolve(__dirname, 'fixtures', 'fake-read-primitives.cmd')

describe('read/preview primitives', () => {
  let tempRoot = ''
  const originalWorkspaceRoot = process.env.PARSIFAL_DEMO_WORKSPACE_ROOT
  const originalCartusExe = process.env.CARTUS_NATIVE_EXE
  const originalLodestarExe = process.env.LODESTAR_NATIVE_EXE

  beforeEach(async () => {
    tempRoot = await mkdtemp(join(tmpdir(), 'parsifal-read-'))
    process.env.PARSIFAL_DEMO_WORKSPACE_ROOT = tempRoot
    process.env.CARTUS_NATIVE_EXE = fixturePath
    process.env.LODESTAR_NATIVE_EXE = fixturePath
  })

  afterEach(async () => {
    if (originalWorkspaceRoot === undefined) delete process.env.PARSIFAL_DEMO_WORKSPACE_ROOT
    else process.env.PARSIFAL_DEMO_WORKSPACE_ROOT = originalWorkspaceRoot
    if (originalCartusExe === undefined) delete process.env.CARTUS_NATIVE_EXE
    else process.env.CARTUS_NATIVE_EXE = originalCartusExe
    if (originalLodestarExe === undefined) delete process.env.LODESTAR_NATIVE_EXE
    else process.env.LODESTAR_NATIVE_EXE = originalLodestarExe
    await rm(tempRoot, { recursive: true, force: true })
  })

  it('inspectCartus builds expected args and parses the stubbed JSON manifest', async () => {
    const { inspectCartus } = await import('../../packages/server/src/services/parsifal/cartus-billing')

    const result = await inspectCartus({
      user: { id: 1, username: 'alice@example.com' },
      month: '2024-01',
      status: 'Active',
      company: 'ACME',
      flag: 'duplicates',
      limit: 50,
    }) as Record<string, unknown>

    expect(result.ok).toBe(true)
    expect(result.month).toBe('2024-01')
    expect(result.receivedArgs).toEqual([
      '--inspect', '--month', '2024-01', '--no-credits', '--json',
      '--status', 'Active', '--company', 'ACME', '--flag', 'duplicates', '--limit', '50',
    ])
  })

  it('inspectCartus clamps the limit to 1000', async () => {
    const { inspectCartus } = await import('../../packages/server/src/services/parsifal/cartus-billing')

    const result = await inspectCartus({
      user: { id: 1, username: 'alice@example.com' },
      month: '2024-01',
      limit: 5000,
    }) as Record<string, unknown>

    expect(result.ok).toBe(true)
    const limitIndex = (result.receivedArgs as string[]).indexOf('--limit')
    expect(limitIndex).toBeGreaterThan(-1)
    expect((result.receivedArgs as string[])[limitIndex + 1]).toBe('1000')
  })

  it('previewCartus builds expected args and parses the stubbed JSON manifest', async () => {
    const { previewCartus } = await import('../../packages/server/src/services/parsifal/cartus-billing')

    const result = await previewCartus({
      user: { id: 1, username: 'alice@example.com' },
      month: '2024-01',
      // No internal spaces: the .cmd test stub forwards args through cmd.exe,
      // which word-splits on spaces. The real .exe is spawned without a shell,
      // so spaces are preserved in production (verified separately).
      exclude: ['EntityA', 'EntityB'],
      noCredits: true,
    }) as Record<string, unknown>

    expect(result.ok).toBe(true)
    expect(result.receivedArgs).toEqual([
      '--preview', '--month', '2024-01', '--json',
      '--exclude', 'EntityA,EntityB', '--no-credits',
    ])
  })

  it('analyzeLodestar builds expected args and parses the stubbed JSON manifest', async () => {
    const { analyzeLodestar } = await import('../../packages/server/src/services/parsifal/lodestar-scrub')

    const workspace = ensureDemoAccountWorkspace({ id: 1, username: 'alice@example.com' })
    if (!workspace) throw new Error('Demo workspace is not available.')
    const uploadsDir = join(workspace.accountDir, 'uploads')
    await mkdir(uploadsDir, { recursive: true })
    const reportPath = join(uploadsDir, 'report.xlsx')
    await writeFile(reportPath, 'fake')

    const result = await analyzeLodestar({
      user: { id: 1, username: 'alice@example.com' },
      reportPath,
      graceDays: 5,
      maxFutureDays: 30,
      exclude: 'foo,bar',
      limit: 10,
    }) as Record<string, unknown>

    expect(result.ok).toBe(true)
    expect(result.flaggedRowCount).toBe(7)
    const receivedArgs = result.receivedArgs as string[]
    expect(receivedArgs[0]).toBe(resolve(reportPath))
    expect(receivedArgs).toContain('--analyze')
    expect(receivedArgs).toContain('--grace-days')
    expect(receivedArgs[receivedArgs.indexOf('--grace-days') + 1]).toBe('5')
    expect(receivedArgs[receivedArgs.indexOf('--max-future-days') + 1]).toBe('30')
    expect(receivedArgs[receivedArgs.indexOf('--exclude') + 1]).toBe('foo,bar')
    expect(receivedArgs[receivedArgs.indexOf('--limit') + 1]).toBe('10')
  })

  it('analyzeLodestar rejects a report path outside the user account directory', async () => {
    const { analyzeLodestar } = await import('../../packages/server/src/services/parsifal/lodestar-scrub')

    const outsideFile = join(tmpdir(), 'evil-report.xlsx')
    await writeFile(outsideFile, 'fake')
    try {
      await expect(
        analyzeLodestar({ user: { id: 1, username: 'alice@example.com' }, reportPath: outsideFile }),
      ).rejects.toThrow('reportPath is outside the user\'s workspace')
    } finally {
      await rm(outsideFile, { force: true })
    }
  })
})
