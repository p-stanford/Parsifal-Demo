import { request } from '../client'

export interface PowerBiLogEvent {
  ts?: string
  runNumber?: number
  sessionId?: string
  phase?: string
  tool?: string
  preview?: string
  error?: string | null
  status?: string
}

export interface PowerBiArtifact {
  kind: 'pbip' | 'report' | 'semanticModel' | 'zip'
  label: string
  path: string
  exists: boolean
  sizeBytes?: number
  fileCount?: number
}

export interface PowerBiVisualSummary {
  id: string
  title: string
  type: string
  x: number
  y: number
  width: number
  height: number
  fields: string[]
}

export interface PowerBiPageSummary {
  name: string
  displayName: string
  width: number
  height: number
  visualCount: number
  visuals: PowerBiVisualSummary[]
}

export interface PowerBiTableSummary {
  name: string
  columns: string[]
  measures: string[]
}

export interface PowerBiProjectSummary {
  id: string
  name: string
  pbipPath: string
  reportPath?: string
  semanticModelPath?: string
  zipPath?: string
  pageCount: number
  visualCount: number
  pages: PowerBiPageSummary[]
  tables: PowerBiTableSummary[]
  artifacts: PowerBiArtifact[]
}

export interface PowerBiRunSummary {
  id: string
  name: string
  runNumber?: number
  sessionId?: string
  outputDir: string
  status: string
  modTime: string
  outputPreview?: string
  approvalCount?: number
  clarifyCount?: number
  projectCount: number
  pageCount: number
  visualCount: number
  toolEventCount: number
  recentToolEvents: PowerBiLogEvent[]
  projects: PowerBiProjectSummary[]
}

export interface PowerBiWorkspaceSummary {
  ok: true
  workspace: string
  reportsRoots: string[]
  runs: PowerBiRunSummary[]
  latestLogEvents: PowerBiLogEvent[]
  generatedAt?: string
}

export async function fetchPowerBiReports(workspace?: string | null): Promise<PowerBiWorkspaceSummary> {
  const params = new URLSearchParams()
  if (workspace?.trim()) params.set('workspace', workspace.trim())
  const query = params.toString()
  return request<PowerBiWorkspaceSummary>(`/api/parsifal/powerbi/reports${query ? `?${query}` : ''}`)
}
