import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  createMcpShimContent,
  createShimContent,
  installParsifalStudioCliShim,
  pathContainsDir,
  shimPathForPlatform,
} from '../../packages/desktop/src/main/cli-shim'

let tempDirs: string[] = []

afterEach(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true })
  }
  tempDirs = []
})

function tempHome(): string {
  const dir = mkdtempSync(join(tmpdir(), 'parsifal-studio-shim-'))
  tempDirs.push(dir)
  return dir
}

describe('Parsifal Studio CLI shim', () => {
  it('quotes Unix app paths and forwards args through --parsifal-cli', () => {
    const content = createShimContent("/Applications/Parsifal Studio's.app/Contents/MacOS/Parsifal Studio", 'darwin')

    expect(content).toContain("--parsifal-cli")
    expect(content).toContain("APP='/Applications/Parsifal Studio'\\''s.app/Contents/MacOS/Parsifal Studio'")
    expect(content).toContain('unset ELECTRON_RUN_AS_NODE')
    expect(content).toContain('exec "$APP" -- --parsifal-cli "$@"')
  })

  it('runs the bundled Python Parsifal CLI directly in Windows shims', () => {
    const content = createShimContent(
      'C:\\Users\\Example\\AppData\\Local\\Programs\\Parsifal Studio\\Parsifal Studio.exe',
      'win32',
      'x64',
    )

    expect(content).toContain('desktop-runtime\\parsifal\\0.15.2\\win-x64')
    expect(content).toContain('desktop-runtime\\active-version.json')
    expect(content).toContain("$j.platform -eq 'win-x64'")
    expect(content).toContain('[Console]::Out.Write($j.runtimeDirectory)')
    expect(content).toContain('set "PYTHON=%RUNTIME%\\python\\python.exe"')
    expect(content).toContain('"%PYTHON%" -m hermes_cli.main %*')
    expect(content).not.toContain('"%APP%" -- --parsifal-cli')
  })

  it('sets the desktop MCP URL from HERMES_DESKTOP_PORT when present', () => {
    const content = createMcpShimContent('/runtime/node', '/resources/webui/bin/parsifal-web-ui-mcp.mjs', 'http://127.0.0.1:8748', 'darwin')

    expect(content).toContain('if [ -n "${HERMES_DESKTOP_PORT:-}" ]; then')
    expect(content).toContain('HERMES_WEB_UI_URL="http://127.0.0.1:${HERMES_DESKTOP_PORT}"')
    expect(content).toContain("HERMES_WEB_UI_URL='http://127.0.0.1:8748'")
    expect(content).toContain('export HERMES_MCP_SERVER_NAME=parsifal-studio-mcp')
  })

  it('sets the desktop MCP URL from HERMES_DESKTOP_PORT in Windows shims', () => {
    const content = createMcpShimContent('C:\\runtime\\node.exe', 'C:\\resources\\webui\\bin\\parsifal-web-ui-mcp.mjs', 'http://127.0.0.1:8748', 'win32')

    expect(content).toContain('if "%HERMES_DESKTOP_PORT%"=="" (')
    expect(content).toContain('set "HERMES_WEB_UI_URL=http://127.0.0.1:8748"')
    expect(content).toContain('set "HERMES_WEB_UI_URL=http://127.0.0.1:%HERMES_DESKTOP_PORT%"')
    expect(content).toContain('set "HERMES_MCP_SERVER_NAME=parsifal-studio-mcp"')
  })

  it('detects user bin paths with platform-specific separators', () => {
    expect(pathContainsDir('/usr/bin:/Users/example/bin', '/Users/example/bin', 'darwin')).toBe(true)
    expect(pathContainsDir('C:\\Windows;C:\\Users\\Example\\bin', 'C:\\Users\\Example\\bin', 'win32')).toBe(true)
  })

  it('installs a managed Unix shim and adds ~/bin to a shell profile', async () => {
    const homeDir = tempHome()
    const result = await installParsifalStudioCliShim({
      homeDir,
      platform: 'darwin',
      executablePath: '/Applications/Parsifal Studio.app/Contents/MacOS/Parsifal Studio',
      env: { PATH: '/usr/bin', SHELL: '/bin/zsh' },
    })

    expect(result.status).toBe('installed')
    expect(result.pathUpdated).toBe(true)
    expect(result.shimPath).toBe(shimPathForPlatform(join(homeDir, 'bin'), 'darwin'))
    expect(readFileSync(result.shimPath, 'utf-8')).toContain('exec "$APP" -- --parsifal-cli "$@"')
    expect(readFileSync(join(homeDir, '.zprofile'), 'utf-8')).toContain('export PATH="$HOME/bin:$PATH"')
  })
})
