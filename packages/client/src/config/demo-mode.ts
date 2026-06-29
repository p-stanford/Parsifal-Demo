const disabledValues = new Set(['0', 'false', 'no', 'off'])

const rawDemoMode = String(import.meta.env.VITE_PARSIFAL_DEMO_MODE ?? '1')
  .trim()
  .toLowerCase()

export const parsifalDemoMode = !disabledValues.has(rawDemoMode)

const demoHiddenRouteNames = new Set([
  'parsifal.models',
  'parsifal.channels',
  'parsifal.codingAgents',
  'parsifal.devices',
  'parsifal.terminal',
  'parsifal.profiles',
  'parsifal.memory',
  'parsifal.logs',
  'parsifal.usage',
  'parsifal.skillsUsage',
  'parsifal.versionPreview',
  'parsifal.performance',
])

export function isDemoHiddenRouteName(name: unknown): boolean {
  return parsifalDemoMode && typeof name === 'string' && demoHiddenRouteNames.has(name)
}
