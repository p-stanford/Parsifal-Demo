import { describe, expect, it } from 'vitest'
import { readMicrosoftAuthCallback } from '../../packages/client/src/utils/microsoft-auth-callback'

describe('Microsoft auth callback URL parsing', () => {
  it('reads tokens from the fragment so bearer tokens are not sent to the frontend server', () => {
    const result = readMicrosoftAuthCallback({
      pathname: '/',
      search: '',
      hash: '#/_auth?_mstoken=jwt-token',
    })

    expect(result).toEqual({
      token: 'jwt-token',
      error: null,
      cleanUrl: '/',
    })
  })

  it('keeps backward compatibility with old query-string callback URLs', () => {
    const result = readMicrosoftAuthCallback({
      pathname: '/',
      search: '?_mstoken=legacy-token',
      hash: '#/parsifal/chat',
    })

    expect(result).toEqual({
      token: 'legacy-token',
      error: null,
      cleanUrl: '/#/parsifal/chat',
    })
  })

  it('removes only Microsoft auth query parameters from otherwise normal URLs', () => {
    const result = readMicrosoftAuthCallback({
      pathname: '/',
      search: '?keep=1&_mserror=invalid_state',
      hash: '',
    })

    expect(result).toEqual({
      token: null,
      error: 'invalid_state',
      cleanUrl: '/?keep=1',
    })
  })
})
