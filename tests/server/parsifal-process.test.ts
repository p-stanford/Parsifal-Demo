import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const execFileCalls = vi.hoisted(() => [] as Array<{ command: string; args: string[]; options: any }>)
const spawnCalls = vi.hoisted(() => [] as Array<{ command: string; args: string[]; options: any }>)

vi.mock('child_process', () => ({
  execFile: vi.fn((command: string, args: string[], options: any, callback: (error: Error | null, stdout: string, stderr: string) => void) => {
    execFileCalls.push({ command, args, options })
    callback(null, 'ok\n', '')
  }),
  spawn: vi.fn((command: string, args: string[], options: any) => {
    spawnCalls.push({ command, args, options })
    return {} as any
  }),
}))

const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform')

function setPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', { value: platform })
}

afterEach(() => {
  execFileCalls.length = 0
  spawnCalls.length = 0
  delete process.env.HERMES_AGENT_BRIDGE_PYTHON
  delete process.env.HERMES_AGENT_CLI_PYTHON
  if (originalPlatform) Object.defineProperty(process, 'platform', originalPlatform)
  vi.resetModules()
})

describe('Parsifal process invocation', () => {
  it('bypasses the uv parsifal.exe trampoline on Windows packaged installs', async () => {
    setPlatform('win32')
    process.env.HERMES_AGENT_CLI_PYTHON = 'C:\\Users\\me\\AppData\\Local\\Programs\\Parsifal Studio\\resources\\python\\python.exe'
    const { execParsifalWithBin } = await import('../../packages/server/src/services/parsifal/parsifal-process')

    const result = await execParsifalWithBin(
      'C:\\Users\\me\\AppData\\Local\\Programs\\Parsifal Studio\\resources\\python\\Scripts\\parsifal.exe',
      ['kanban', '--board', 'default', 'create', 'demo', '--json'],
      { windowsHide: true },
    )

    expect(result.stdout).toBe('ok\n')
    expect(execFileCalls[0]).toMatchObject({
      command: process.env.HERMES_AGENT_CLI_PYTHON,
      args: ['-m', 'hermes_cli.main', 'kanban', '--board', 'default', 'create', 'demo', '--json'],
      options: expect.objectContaining({ windowsHide: true }),
    })
  })

  it('discovers sibling python.exe for a Windows parsifal.exe launcher', async () => {
    setPlatform('win32')
    const root = mkdtempSync(join(tmpdir(), 'parsifal-process-'))
    try {
      const scripts = join(root, 'Scripts')
      mkdirSync(scripts)
      writeFileSync(join(root, 'python.exe'), '')
      writeFileSync(join(scripts, 'parsifal.exe'), '')
      const { execParsifalWithBin } = await import('../../packages/server/src/services/parsifal/parsifal-process')

      await execParsifalWithBin(join(scripts, 'parsifal.exe'), ['--version'])

      expect(execFileCalls[0]).toMatchObject({
        command: join(root, 'python.exe'),
        args: ['-m', 'hermes_cli.main', '--version'],
        options: expect.objectContaining({ windowsHide: true }),
      })
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('keeps normal Parsifal command execution unchanged on non-Windows platforms', async () => {
    setPlatform('darwin')
    const { execParsifalWithBin } = await import('../../packages/server/src/services/parsifal/parsifal-process')

    await execParsifalWithBin('/opt/parsifal/bin/parsifal', ['--version'], { windowsHide: true })

    expect(execFileCalls[0]).toMatchObject({
      command: '/opt/parsifal/bin/parsifal',
      args: ['--version'],
    })
  })

  it('defaults spawned Windows Parsifal processes to hidden windows', async () => {
    setPlatform('win32')
    process.env.HERMES_AGENT_CLI_PYTHON = 'C:\\Parsifal Studio\\resources\\python\\python.exe'
    const { spawnParsifalWithBin } = await import('../../packages/server/src/services/parsifal/parsifal-process')

    spawnParsifalWithBin('C:\\Parsifal Studio\\resources\\python\\Scripts\\parsifal.exe', ['gateway', 'run'])

    expect(spawnCalls[0]).toMatchObject({
      command: process.env.HERMES_AGENT_CLI_PYTHON,
      args: ['-m', 'hermes_cli.main', 'gateway', 'run'],
      options: expect.objectContaining({ windowsHide: true }),
    })
  })
})
