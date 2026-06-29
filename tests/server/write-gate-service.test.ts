import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'

const originalParsifalHome = process.env.HERMES_HOME
const originalParsifalAgentRoot = process.env.HERMES_AGENT_ROOT
const originalParsifalBin = process.env.HERMES_BIN
const originalParsifalAgentCliPython = process.env.HERMES_AGENT_CLI_PYTHON
let parsifalHome = ''

async function loadService() {
  vi.resetModules()
  process.env.HERMES_HOME = parsifalHome
  return import('../../packages/server/src/services/parsifal/write-gate')
}

beforeEach(async () => {
  parsifalHome = await mkdtemp(join(tmpdir(), 'parsifal-write-gate-'))
})

afterEach(async () => {
  vi.resetModules()
  if (originalParsifalHome === undefined) delete process.env.HERMES_HOME
  else process.env.HERMES_HOME = originalParsifalHome
  if (originalParsifalAgentRoot === undefined) delete process.env.HERMES_AGENT_ROOT
  else process.env.HERMES_AGENT_ROOT = originalParsifalAgentRoot
  if (originalParsifalBin === undefined) delete process.env.HERMES_BIN
  else process.env.HERMES_BIN = originalParsifalBin
  if (originalParsifalAgentCliPython === undefined) delete process.env.HERMES_AGENT_CLI_PYTHON
  else process.env.HERMES_AGENT_CLI_PYTHON = originalParsifalAgentCliPython
  await rm(parsifalHome, { recursive: true, force: true })
  parsifalHome = ''
})

describe('write gate service', () => {
  it('lists pending memory and skill records from the active profile', async () => {
    await mkdir(join(parsifalHome, 'pending', 'memory'), { recursive: true })
    await mkdir(join(parsifalHome, 'pending', 'skills'), { recursive: true })
    await writeFile(join(parsifalHome, 'pending', 'memory', 'mem123.json'), JSON.stringify({
      id: 'mem123',
      subsystem: 'memory',
      action: 'add',
      summary: 'remember concise answers',
      origin: 'foreground',
      created_at: 2,
      payload: { target: 'user' },
    }), 'utf-8')
    await writeFile(join(parsifalHome, 'pending', 'skills', 'skill123.json'), JSON.stringify({
      id: 'skill123',
      subsystem: 'skills',
      action: 'patch',
      summary: 'patch demo skill',
      origin: 'background_review',
      created_at: 1,
      payload: { name: 'demo' },
    }), 'utf-8')

    const { listPendingWrites } = await loadService()
    const result = await listPendingWrites('default')

    expect(result.counts).toEqual({ memory: 1, skills: 1 })
    expect(result.records.map(record => record.id)).toEqual(['skill123', 'mem123'])
    expect(result.records[0]).toMatchObject({
      subsystem: 'skills',
      summary: 'patch demo skill',
      payload: { name: 'demo' },
    })
  })

  it('rejects unsafe subsystem and pending ids before running Parsifal Python', async () => {
    const { getPendingWriteDiff } = await loadService()

    await expect(getPendingWriteDiff('default', 'files', 'abc123')).rejects.toThrow('Invalid write gate subsystem')
    await expect(getPendingWriteDiff('default', 'memory', '../abc')).rejects.toThrow('Invalid pending write id')
  })

  it('detects write approval support from a uv-backed Parsifal venv shebang', async () => {
    const agentRoot = join(parsifalHome, 'agent')
    const venvBin = join(agentRoot, 'venv', 'bin')
    const externalPythonDir = join(parsifalHome, 'uv-python', 'bin')
    await mkdir(join(agentRoot, 'tools'), { recursive: true })
    await mkdir(join(agentRoot, 'hermes_cli'), { recursive: true })
    await mkdir(venvBin, { recursive: true })
    await mkdir(externalPythonDir, { recursive: true })
    await writeFile(join(agentRoot, 'tools', 'write_approval.py'), '', 'utf-8')
    await writeFile(join(agentRoot, 'hermes_cli', 'write_approval_commands.py'), '', 'utf-8')
    await writeFile(join(externalPythonDir, 'python3'), '', 'utf-8')
    await symlink(join(externalPythonDir, 'python3'), join(venvBin, 'python3'))

    const parsifalBin = join(venvBin, 'hermes')
    await writeFile(parsifalBin, `#!${join(venvBin, 'python3')}\n`, 'utf-8')
    process.env.HERMES_BIN = parsifalBin
    delete process.env.HERMES_AGENT_ROOT

    const { isWriteGateSupported } = await loadService()

    expect(isWriteGateSupported()).toBe(true)
  })

  it('detects write approval support from a Windows-style venv Scripts executable path', async () => {
    const agentRoot = join(parsifalHome, 'agent-win')
    const scriptsDir = join(agentRoot, 'venv', 'Scripts')
    await mkdir(join(agentRoot, 'tools'), { recursive: true })
    await mkdir(join(agentRoot, 'hermes_cli'), { recursive: true })
    await mkdir(scriptsDir, { recursive: true })
    await writeFile(join(agentRoot, 'tools', 'write_approval.py'), '', 'utf-8')
    await writeFile(join(agentRoot, 'hermes_cli', 'write_approval_commands.py'), '', 'utf-8')

    const parsifalBin = join(scriptsDir, 'parsifal.exe')
    await writeFile(parsifalBin, '', 'utf-8')
    process.env.HERMES_BIN = parsifalBin
    delete process.env.HERMES_AGENT_ROOT

    const { isWriteGateSupported } = await loadService()

    expect(isWriteGateSupported()).toBe(true)
  })

  it('detects write approval support from a pip-installed runtime Python', async () => {
    const fakePython = join(parsifalHome, 'python')
    await writeFile(fakePython, [
      '#!/bin/sh',
      'case "$2" in',
      '  *"tools.write_approval"*"hermes_cli.write_approval_commands"*) exit 0 ;;',
      '  *) exit 1 ;;',
      'esac',
      '',
    ].join('\n'), 'utf-8')
    await chmod(fakePython, 0o755)
    process.env.HERMES_AGENT_CLI_PYTHON = fakePython
    process.env.HERMES_BIN = join(parsifalHome, 'missing-parsifal')
    delete process.env.HERMES_AGENT_ROOT

    const { isWriteGateSupported } = await loadService()

    expect(isWriteGateSupported()).toBe(true)
  })
})
