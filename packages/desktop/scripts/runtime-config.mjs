export const DEFAULT_HERMES_VERSION = '0.16.0'

export function parsifalVersion(env = process.env) {
  return env.PARSIFAL_VERSION || env.HERMES_VERSION || DEFAULT_HERMES_VERSION
}

export function runtimeReleaseTag(env = process.env) {
  const version = parsifalVersion(env)
  return env.PARSIFAL_DESKTOP_RUNTIME_RELEASE_TAG
    || env.HERMES_DESKTOP_RUNTIME_RELEASE_TAG
    || env.RUNTIME_RELEASE_TAG
    || `parsifal-${version}-runtime`
}
