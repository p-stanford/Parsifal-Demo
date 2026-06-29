export type ExtractionKind = 'pdf' | 'docx' | 'xlsx' | 'csv' | 'text' | 'image' | 'unknown'

export interface ExtractionMeta {
  filename: string
  kind: ExtractionKind
  bytes: number
  chars: number
  pages?: number
  ocrUsed: boolean
  truncated: boolean
  note?: string
}

export interface ExtractionResult extends ExtractionMeta {
  text: string
}
