import { request } from '../client'

const BASE = '/api/parsifal/governance-demo'

export interface Detection {
  source: 'dictionary' | 'regex' | 'privacy-filter'
  kind: string
  real: string
  pseudonym: string
  occurrences: number
}

export interface InputPayload {
  structured?: Record<string, unknown>
  note: string
  modelInputText: string
}

export interface ExtractionMeta {
  filename: string
  kind: string
  bytes: number
  chars: number
  pages?: number
  ocrUsed: boolean
  truncated: boolean
  note?: string
}

export interface MaskEntity {
  pseudonym: string
  real: string
  kind: string
}

export interface MaskMap {
  entities: MaskEntity[]
}

export interface AuditRow {
  seq: number
  session_id: string
  user_id: string
  kind: string
  tool_name: string
  payload: unknown
  created_at: string
  prev_hash: string
  hash: string
}

export interface ChainResult {
  ok: boolean
  brokenAtSeq?: number
}

export interface DetectorInfo {
  provisioned: boolean
  binaryPath: string | null
  modelPath: string | null
  note: string
}

export interface AnalyzeResponse {
  sessionId: string
  input: InputPayload
  detections: Detection[]
  masked: string
  unmasked: string
  roundTripOk: boolean
  maskMap: MaskMap
  audit: AuditRow[]
  chain: ChainResult
  detector: DetectorInfo
  extraction?: ExtractionMeta
}

export async function analyze(sessionId?: string, text?: string): Promise<AnalyzeResponse> {
  return request<AnalyzeResponse>(`${BASE}/analyze`, {
    method: 'POST',
    body: JSON.stringify({ sessionId, text }),
  })
}

export async function analyzeUpload(file: File, sessionId?: string): Promise<AnalyzeResponse> {
  const formData = new FormData()
  formData.append('file', file)
  if (sessionId) formData.append('sessionId', sessionId)
  return request<AnalyzeResponse>(`${BASE}/analyze-upload`, {
    method: 'POST',
    body: formData,
  })
}

export async function fetchAudit(sessionId: string): Promise<{ audit: AuditRow[]; chain: ChainResult }> {
  return request<{ audit: AuditRow[]; chain: ChainResult }>(`${BASE}/audit?sessionId=${encodeURIComponent(sessionId)}`)
}

export async function tamper(sessionId: string): Promise<{ chain: ChainResult }> {
  return request<{ chain: ChainResult }>(`${BASE}/tamper`, {
    method: 'POST',
    body: JSON.stringify({ sessionId }),
  })
}

export async function reset(sessionId: string): Promise<{ ok: true }> {
  return request<{ ok: true }>(`${BASE}/reset`, {
    method: 'POST',
    body: JSON.stringify({ sessionId }),
  })
}

export async function fetchDetector(): Promise<DetectorInfo> {
  return request<DetectorInfo>(`${BASE}/detector`)
}

export async function simulateExport(): Promise<{ allowed: boolean; blocked: boolean; message?: string }> {
  try {
    const res = await request<{ allowed: true; note: string }>(`${BASE}/simulate-export`, {
      method: 'POST',
    })
    return { allowed: true, blocked: false, message: res.note }
  } catch (err) {
    return {
      allowed: false,
      blocked: true,
      message: err instanceof Error ? err.message : String(err),
    }
  }
}
