import { join } from 'path'
import { readFileSync, existsSync, readdirSync } from 'fs'
import { detectParsifalRootHome } from './parsifal-path'

export function getParsifalBaseDir(): string {
  return detectParsifalRootHome()
}

/**
 * Get the active profile's home directory.
 * default → ~/.hermes/
 * other   → ~/.hermes/profiles/{name}/
 */
export function getActiveProfileDir(): string {
  const parsifalBase = getParsifalBaseDir()
  const activeFile = join(parsifalBase, 'active_profile')
  try {
    const name = readFileSync(activeFile, 'utf-8').trim()
    if (name && name !== 'default') {
      const dir = join(parsifalBase, 'profiles', name)
      if (existsSync(dir)) return dir
    }
  } catch { }
  return parsifalBase
}

/**
 * Get the active profile's config.yaml path.
 */
export function getActiveConfigPath(): string {
  return join(getActiveProfileDir(), 'config.yaml')
}

/**
 * Get the active profile's auth.json path.
 */
export function getActiveAuthPath(): string {
  return join(getActiveProfileDir(), 'auth.json')
}

/**
 * Get the active profile's .env path.
 */
export function getActiveEnvPath(): string {
  return join(getActiveProfileDir(), '.env')
}

/**
 * Get the active profile name.
 */
export function getActiveProfileName(): string {
  const activeFile = join(getParsifalBaseDir(), 'active_profile')
  try {
    const name = readFileSync(activeFile, 'utf-8').trim()
    return name || 'default'
  } catch {
    return 'default'
  }
}

/**
 * Get profile directory by name.
 * default → ~/.hermes/
 * other   → ~/.hermes/profiles/{name}/
 */
export function getProfileDir(name: string): string {
  const parsifalBase = getParsifalBaseDir()
  if (!name || name === 'default') return parsifalBase
  const dir = join(parsifalBase, 'profiles', name)
  return existsSync(dir) ? dir : parsifalBase
}

export function listProfileNamesFromDisk(): string[] {
  const parsifalBase = getParsifalBaseDir()
  const names = new Set<string>(['default'])
  const profilesDir = join(parsifalBase, 'profiles')
  try {
    for (const entry of readdirSync(profilesDir, { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name.trim()) {
        names.add(entry.name)
      }
    }
  } catch {}
  return [...names].sort((a, b) => {
    if (a === 'default') return -1
    if (b === 'default') return 1
    return a.localeCompare(b)
  })
}
