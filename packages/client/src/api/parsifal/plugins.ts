import { request } from '../client'

export type PluginConfigStatus = 'enabled' | 'disabled' | 'not-enabled' | 'auto' | 'provider-managed'
export type PluginEffectiveStatus = 'enabled' | 'disabled' | 'inactive' | 'auto-active' | 'provider-managed'

export interface ParsifalPluginInfo {
  key: string
  name: string
  kind: string
  source: string
  configStatus: PluginConfigStatus | string
  effectiveStatus: PluginEffectiveStatus | string
  version: string
  description: string
  author: string
  path: string
  providesTools: string[]
  providesHooks: string[]
  requiresEnv: Array<string | Record<string, unknown>>
}

export interface ParsifalPluginsMetadata {
  parsifalAgentRoot: string
  pythonExecutable: string
  cwd: string
  projectPluginsEnabled: boolean
}

export interface ParsifalPluginsResponse {
  plugins: ParsifalPluginInfo[]
  warnings: string[]
  metadata: ParsifalPluginsMetadata
}

export async function fetchPlugins(): Promise<ParsifalPluginsResponse> {
  return request<ParsifalPluginsResponse>('/api/parsifal/plugins')
}
