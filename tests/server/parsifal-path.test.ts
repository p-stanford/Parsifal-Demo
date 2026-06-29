import { mkdirSync, mkdtempSync, rmSync } from 'fs'
import { homedir, tmpdir } from 'os'
import { join, resolve } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { detectParsifalHome } from '../../packages/server/src/services/parsifal/parsifal-path'

describe('Parsifal path detection', () => {
  const originalEnv = { ...process.env }
  const originalPlatform = process.platform
  let tempDir = ''

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'parsifal-path-'))
    process.env = { ...originalEnv }
    delete process.env.HERMES_HOME
    delete process.env.LOCALAPPDATA
    delete process.env.APPDATA
  })

  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: originalPlatform })
    process.env = { ...originalEnv }
    if (tempDir) rmSync(tempDir, { recursive: true, force: true })
    tempDir = ''
  })

  it('keeps explicit HERMES_HOME even when the path does not exist', () => {
    process.env.HERMES_HOME = join(tempDir, 'custom-home')

    expect(detectParsifalHome()).toBe(resolve(tempDir, 'custom-home'))
  })

  it('falls back to ~/.hermes on Windows when LOCALAPPDATA parsifal is missing', () => {
    Object.defineProperty(process, 'platform', { value: 'win32' })
    process.env.LOCALAPPDATA = join(tempDir, 'Local')

    expect(detectParsifalHome()).toBe(resolve(homedir(), '.hermes'))
  })

  it('uses existing Windows LOCALAPPDATA parsifal before APPDATA', () => {
    Object.defineProperty(process, 'platform', { value: 'win32' })
    const localParsifal = join(tempDir, 'Local', 'hermes')
    const roamingParsifal = join(tempDir, 'Roaming', 'hermes')
    mkdirSync(localParsifal, { recursive: true })
    mkdirSync(roamingParsifal, { recursive: true })
    process.env.LOCALAPPDATA = join(tempDir, 'Local')
    process.env.APPDATA = join(tempDir, 'Roaming')

    expect(detectParsifalHome()).toBe(resolve(localParsifal))
  })

  it('falls back to existing Windows APPDATA parsifal when LOCALAPPDATA parsifal is missing', () => {
    Object.defineProperty(process, 'platform', { value: 'win32' })
    const roamingParsifal = join(tempDir, 'Roaming', 'hermes')
    mkdirSync(roamingParsifal, { recursive: true })
    process.env.LOCALAPPDATA = join(tempDir, 'Local')
    process.env.APPDATA = join(tempDir, 'Roaming')

    expect(detectParsifalHome()).toBe(resolve(roamingParsifal))
  })
})
