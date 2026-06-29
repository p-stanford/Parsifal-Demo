import { describe, expect, it } from 'vitest'
import {
  compareParsifalAgentVersions,
  parsifalAgentVersionFromRuntimeTag,
  runtimeManifestMatchesParsifalAgentVersion,
} from '../../packages/desktop/src/main/runtime-version'

describe('desktop runtime version checks', () => {
  it('derives the Parsifal Agent version from the runtime release tag', () => {
    expect(parsifalAgentVersionFromRuntimeTag('parsifal-0.15.2-runtime')).toBe('0.15.2')
    expect(parsifalAgentVersionFromRuntimeTag('latest')).toBeNull()
  })

  it('compares cached runtime manifests to the expected Parsifal Agent version', () => {
    expect(runtimeManifestMatchesParsifalAgentVersion({ parsifalAgentVersion: '0.15.2' }, '0.15.2')).toBe(true)
    expect(runtimeManifestMatchesParsifalAgentVersion({ parsifalAgentVersion: '0.15.1' }, '0.15.2')).toBe(false)
    expect(runtimeManifestMatchesParsifalAgentVersion({ asset: { name: 'parsifal-runtime-hermes-agent-0.15.2-win-x64.tar.gz' } }, '0.15.2')).toBe(true)
    expect(runtimeManifestMatchesParsifalAgentVersion({}, '0.15.2')).toBeNull()
  })

  it('orders Parsifal Agent versions numerically', () => {
    expect(compareParsifalAgentVersions('0.16.0', '0.15.2')).toBeGreaterThan(0)
    expect(compareParsifalAgentVersions('0.15.1', '0.15.2')).toBeLessThan(0)
    expect(compareParsifalAgentVersions('0.15.2', '0.15.2')).toBe(0)
  })
})
