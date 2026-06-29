import { describe, expect, it } from 'vitest'
import { resolveDesktopParsifalCliInvocation } from '../../packages/desktop/src/main/parsifal-cli-invocation'

describe('desktop Parsifal CLI invocation', () => {
  it('bypasses the uv parsifal.exe trampoline on Windows', () => {
    expect(resolveDesktopParsifalCliInvocation(
      'win32',
      'C:\\Users\\Administrator\\.parsifal-web-ui\\desktop-runtime\\parsifal\\0.15.2\\win-x64\\python\\Scripts\\parsifal.exe',
      'C:\\Users\\Administrator\\.parsifal-web-ui\\desktop-runtime\\parsifal\\0.15.2\\win-x64\\python\\python.exe',
    )).toEqual({
      command: 'C:\\Users\\Administrator\\.parsifal-web-ui\\desktop-runtime\\parsifal\\0.15.2\\win-x64\\python\\python.exe',
      argsPrefix: ['-m', 'hermes_cli.main'],
    })
  })

  it('keeps normal launcher execution on non-Windows platforms', () => {
    expect(resolveDesktopParsifalCliInvocation(
      'darwin',
      '/Users/example/.parsifal-web-ui/desktop-runtime/parsifal/0.15.2/mac-arm64/python/bin/parsifal',
      '/Users/example/.parsifal-web-ui/desktop-runtime/parsifal/0.15.2/mac-arm64/python/bin/python3',
    )).toEqual({
      command: '/Users/example/.parsifal-web-ui/desktop-runtime/parsifal/0.15.2/mac-arm64/python/bin/parsifal',
      argsPrefix: [],
    })
  })
})
