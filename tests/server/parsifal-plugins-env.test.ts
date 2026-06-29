import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

describe('Parsifal plugin discovery environment', () => {
  const originalEnv = { ...process.env }
  let tempDir = ''

  beforeEach(() => {
    vi.resetModules()
    tempDir = mkdtempSync(join(tmpdir(), 'parsifal-plugins-env-'))
    process.env = { ...originalEnv }
  })

  afterEach(() => {
    process.env = { ...originalEnv }
    if (tempDir) rmSync(tempDir, { recursive: true, force: true })
  })

  it('uses the same venv python and agent root resolved from the parsifal binary as the bridge', async () => {
    const agentRoot = join(tempDir, 'agent')
    const venvBin = join(agentRoot, '.venv', 'bin')
    const parsifalCliDir = join(agentRoot, 'hermes_cli')
    const captureFile = join(tempDir, 'capture.txt')
    const fakePython = join(venvBin, 'python')
    const fakeParsifal = join(venvBin, 'hermes')

    mkdirSync(venvBin, { recursive: true })
    mkdirSync(parsifalCliDir, { recursive: true })
    writeFileSync(join(agentRoot, 'run_agent.py'), '')
    writeFileSync(join(parsifalCliDir, 'plugins.py'), '')
    writeFileSync(fakePython, [
      '#!/bin/sh',
      'printf "%s\\n%s\\n%s\\n%s\\n" "$0" "$1" "$2" "$HERMES_AGENT_ROOT_RESOLVED" > "$CAPTURE_FILE"',
      'printf "%s\\n" \'{"plugins":[],"warnings":[],"metadata":{"parsifalAgentRoot":"","pythonExecutable":"","cwd":"","projectPluginsEnabled":false}}\'',
      '',
    ].join('\n'))
    chmodSync(fakePython, 0o755)
    writeFileSync(fakeParsifal, `#!${fakePython}\n`)
    chmodSync(fakeParsifal, 0o755)

    delete process.env.HERMES_AGENT_ROOT
    delete process.env.HERMES_AGENT_BRIDGE_PYTHON
    delete process.env.HERMES_AGENT_BRIDGE_UV
    delete process.env.HERMES_PYTHON
    process.env.HERMES_HOME = join(tempDir, 'home')
    process.env.HERMES_BIN = fakeParsifal
    process.env.CAPTURE_FILE = captureFile

    const { listParsifalPlugins } = await import('../../packages/server/src/services/parsifal/plugins')
    await expect(listParsifalPlugins()).resolves.toMatchObject({ plugins: [] })

    const [command, firstArg, secondArg, resolvedRoot] = readFileSync(captureFile, 'utf8').trim().split('\n')
    expect(command).toBe(fakePython)
    expect(firstArg).toBe('-I')
    expect(secondArg).toBe('-c')
    expect(resolvedRoot).toBe(agentRoot)
  })

  it('uses package Python without isolated mode when no source root is resolved', async () => {
    const binDir = join(tempDir, 'bin')
    const captureFile = join(tempDir, 'capture-package.txt')
    const fakePython = join(binDir, 'python')
    const fakeParsifal = join(binDir, 'hermes')

    mkdirSync(binDir, { recursive: true })
    writeFileSync(fakePython, [
      '#!/bin/sh',
      'printf "%s\\n%s\\n%s\\n%s\\n" "$0" "$1" "${PYTHONPATH-unset}" "${PYTHONHOME-unset}" > "$CAPTURE_FILE"',
      'printf "%s\\n" \'{"plugins":[],"warnings":[],"metadata":{"parsifalAgentRoot":"","pythonExecutable":"","cwd":"","projectPluginsEnabled":false}}\'',
      '',
    ].join('\n'))
    chmodSync(fakePython, 0o755)
    writeFileSync(fakeParsifal, `#!${fakePython}\n`)
    chmodSync(fakeParsifal, 0o755)

    delete process.env.HERMES_AGENT_ROOT
    delete process.env.HERMES_AGENT_BRIDGE_PYTHON
    delete process.env.HERMES_AGENT_BRIDGE_UV
    delete process.env.UV
    delete process.env.HERMES_PYTHON
    process.env.HERMES_HOME = join(tempDir, 'home')
    process.env.HERMES_BIN = fakeParsifal
    process.env.CAPTURE_FILE = captureFile
    process.env.PYTHONPATH = join(tempDir, 'shadow-path')
    process.env.PYTHONHOME = join(tempDir, 'shadow-home')

    const { listParsifalPlugins } = await import('../../packages/server/src/services/parsifal/plugins')
    await expect(listParsifalPlugins()).resolves.toMatchObject({ plugins: [] })

    const [command, firstArg, pythonPath, pythonHome] = readFileSync(captureFile, 'utf8').trim().split('\n')
    expect(command).toBe(fakePython)
    expect(firstArg).toBe('-c')
    expect(pythonPath).toBe('unset')
    expect(pythonHome).toBe('unset')
  })
})
