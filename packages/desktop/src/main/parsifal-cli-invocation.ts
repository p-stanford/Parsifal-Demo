export interface DesktopParsifalCliInvocation {
  command: string
  argsPrefix: string[]
}

export function resolveDesktopParsifalCliInvocation(
  platform: NodeJS.Platform,
  parsifalBin: string,
  python: string,
): DesktopParsifalCliInvocation {
  if (platform === 'win32') {
    return { command: python, argsPrefix: ['-m', 'hermes_cli.main'] }
  }
  return { command: parsifalBin, argsPrefix: [] }
}
