import { spawn } from 'child_process'
import { existsSync } from 'fs'

export interface HeadlessToolRun {
  ok: boolean
  json: Record<string, unknown> | null
  exitCode: number | null
  stdout: string
  stderr: string
}

export interface HeadlessToolOptions {
  exePath: string
  args: string[]
  cwd?: string
  timeoutMs?: number
}

const DEFAULT_TIMEOUT_MS = 15 * 60 * 1000 // 15 minutes

export function runHeadlessTool(options: HeadlessToolOptions): Promise<HeadlessToolRun> {
  const { exePath, args, cwd, timeoutMs = DEFAULT_TIMEOUT_MS } = options

  if (!exePath?.trim()) {
    return Promise.reject(new Error('Executable path is required'))
  }
  if (!existsSync(exePath)) {
    return Promise.reject(new Error(`Executable not found: ${exePath}`))
  }

  const needsShell = process.platform === 'win32' && /\.(cmd|bat)$/i.test(exePath)

  const { promise, resolve, reject } = Promise.withResolvers<HeadlessToolRun>()

  const child = spawn(needsShell ? `"${exePath}"` : exePath, args, {
    cwd: cwd || process.cwd(),
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: needsShell,
  })

  let stdout = ''
  let stderr = ''
  let killed = false

  const timeout = setTimeout(() => {
    killed = true
    child.kill('SIGTERM')
    reject(new Error(`Headless tool timed out after ${timeoutMs}ms: ${exePath}`))
  }, timeoutMs)

  child.stdout.setEncoding('utf-8')
  child.stderr.setEncoding('utf-8')

  child.stdout.on('data', (chunk: string) => {
    stdout += chunk
  })

  child.stderr.on('data', (chunk: string) => {
    stderr += chunk
  })

  child.on('error', (err) => {
    clearTimeout(timeout)
    reject(err)
  })

  child.on('close', (exitCode) => {
    clearTimeout(timeout)
    if (killed) return

    const lastNonEmptyLine = stdout
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(line => line.length > 0)
      .pop()

    let json: Record<string, unknown> | null = null
    if (lastNonEmptyLine) {
      try {
        json = JSON.parse(lastNonEmptyLine) as Record<string, unknown>
      } catch {
        json = null
      }
    }

    resolve({
      ok: exitCode === 0,
      json,
      exitCode,
      stdout,
      stderr,
    })
  })

  return promise
}
