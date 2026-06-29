import { describe, expect, it } from 'vitest'
import { join, resolve } from 'path'
import { runHeadlessTool } from '../../packages/server/src/services/parsifal/headless-tool'

const fixturePath = resolve(__dirname, 'fixtures', 'fake-engine.mjs')

describe('headless-tool runner', () => {
  it('parses the last non-empty stdout line as JSON', async () => {
    const result = await runHeadlessTool({
      exePath: process.execPath,
      args: [fixturePath, '--headless', '--month', '2024-01', '--out', 'C:/fake/output', '--json'],
    })

    expect(result.ok).toBe(true)
    expect(result.exitCode).toBe(0)
    expect(result.json).toEqual(expect.objectContaining({
      ok: true,
      month: '2024-01',
      includedRowCount: 42,
    }))
    expect(result.stderr).toContain('diagnostic stderr')
    expect(result.stdout).toContain('Starting fake engine')
  })

  it('reflects a non-zero exit code and keeps parsed JSON when present', async () => {
    const result = await runHeadlessTool({
      exePath: process.execPath,
      args: [fixturePath, '--fail', '--json'],
    })

    expect(result.ok).toBe(false)
    expect(result.exitCode).toBe(1)
    expect(result.json).toEqual(expect.objectContaining({ ok: false }))
  })

  it('rejects when the executable path is missing', async () => {
    await expect(runHeadlessTool({ exePath: '', args: [] })).rejects.toThrow('Executable path is required')
  })

  it('rejects when the executable does not exist', async () => {
    await expect(runHeadlessTool({ exePath: join(__dirname, 'does-not-exist.exe'), args: [] })).rejects.toThrow('Executable not found')
  })
})
