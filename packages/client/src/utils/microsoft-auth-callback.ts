export interface MicrosoftAuthCallbackLocation {
  pathname: string
  search: string
  hash: string
}

export interface MicrosoftAuthCallbackResult {
  token: string | null
  error: string | null
  cleanUrl: string
}

function hashParams(hash: string): URLSearchParams {
  const value = hash.startsWith('#') ? hash.slice(1) : hash
  if (!value) return new URLSearchParams()
  const queryIndex = value.indexOf('?')
  if (queryIndex >= 0) return new URLSearchParams(value.slice(queryIndex + 1))
  if (value.startsWith('_mstoken=') || value.startsWith('_mserror=')) return new URLSearchParams(value)
  return new URLSearchParams()
}

function cleanSearch(search: string): string {
  const params = new URLSearchParams(search)
  params.delete('_mstoken')
  params.delete('_mserror')
  const next = params.toString()
  return next ? `?${next}` : ''
}

function cleanHash(hash: string): string {
  const params = hashParams(hash)
  if (params.has('_mstoken') || params.has('_mserror')) return ''
  return hash
}

export function readMicrosoftAuthCallback(location: MicrosoftAuthCallbackLocation): MicrosoftAuthCallbackResult {
  const searchParams = new URLSearchParams(location.search)
  const fragmentParams = hashParams(location.hash)
  const token = fragmentParams.get('_mstoken') || searchParams.get('_mstoken')
  const error = fragmentParams.get('_mserror') || searchParams.get('_mserror')

  return {
    token,
    error,
    cleanUrl: `${location.pathname}${cleanSearch(location.search)}${cleanHash(location.hash)}`,
  }
}
