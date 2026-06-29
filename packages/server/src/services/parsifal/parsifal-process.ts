import { execFile, spawn } from 'child_process'
import type { ChildProcess, ExecFileOptions, SpawnOptions } from 'child_process'
import { existsSync } from 'fs'
import { basename, dirname, resolve } from 'path'

export interface ParsifalInvocation {
  command: string
  argsPrefix: string[]
}

export interface ParsifalExecResult {
  stdout: string
  stderr: string
}

export function resolveParsifalBin(customBin?: string): string {
  return customBin?.trim() || (process.env.PARSIFAL_BIN ?? process.env.HERMES_BIN)?.trim() || 'hermes'
}

function bundledCliPythonForWindows(parsifalBin: string): string | null {
  const envPython = (process.env.PARSIFAL_AGENT_CLI_PYTHON ?? process.env.HERMES_AGENT_CLI_PYTHON)?.trim()
  if (envPython) return envPython

  if (basename(parsifalBin).toLowerCase() !== 'parsifal.exe') return null
  const python = resolve(dirname(parsifalBin), '..', 'python.exe')
  return existsSync(python) ? python : null
}

function withWindowsHide<T extends ExecFileOptions | SpawnOptions>(options?: T): T {
  if (process.platform !== 'win32') return (options || {}) as T
  return { windowsHide: true, ...(options || {}) } as T
}

export function resolveParsifalInvocation(parsifalBin = resolveParsifalBin()): ParsifalInvocation {
  if (process.platform === 'win32') {
    const python = bundledCliPythonForWindows(parsifalBin)
    if (python) return { command: python, argsPrefix: ['-m', 'hermes_cli.main'] }
  }

  return { command: parsifalBin, argsPrefix: [] }
}

export function execParsifalWithBin(
  parsifalBin: string,
  args: readonly string[],
  options?: ExecFileOptions,
): Promise<ParsifalExecResult> {
  const invocation = resolveParsifalInvocation(parsifalBin)
  return new Promise((resolveExec, rejectExec) => {
    execFile(
      invocation.command,
      [...invocation.argsPrefix, ...args],
      { ...withWindowsHide(options), encoding: 'utf8' },
      (error, stdout, stderr) => {
        if (error) {
          rejectExec(Object.assign(error, { stdout, stderr }))
          return
        }
        resolveExec({ stdout: String(stdout || ''), stderr: String(stderr || '') })
      },
    )
  })
}

export function execParsifal(args: readonly string[], options?: ExecFileOptions) {
  return execParsifalWithBin(resolveParsifalBin(), args, options)
}

export function spawnParsifalWithBin(
  parsifalBin: string,
  args: readonly string[],
  options?: SpawnOptions,
): ChildProcess {
  const invocation = resolveParsifalInvocation(parsifalBin)
  return spawn(invocation.command, [...invocation.argsPrefix, ...args], withWindowsHide(options))
}

export function spawnParsifal(args: readonly string[], options?: SpawnOptions): ChildProcess {
  return spawnParsifalWithBin(resolveParsifalBin(), args, options)
}
