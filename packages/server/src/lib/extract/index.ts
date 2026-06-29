import { extname } from 'node:path'
import mammoth from 'mammoth'
import ExcelJS from 'exceljs'
import type { ExtractionKind, ExtractionResult } from './types'

export type { ExtractionKind, ExtractionMeta, ExtractionResult } from './types'

const DEFAULT_MAX_CHARS = 200_000
const DEFAULT_MAX_OCR_PAGES = 10
const DEFAULT_OCR_TIMEOUT_MS = 60_000

interface OcrOutput {
  text: string
  timedOut: boolean
}

function normalizeExtension(filename: string): string {
  return extname(filename).toLowerCase().replace(/^\./, '')
}

function classify(filename: string, mimeType?: string): ExtractionKind {
  const ext = normalizeExtension(filename)

  switch (ext) {
    case 'pdf':
      return 'pdf'
    case 'docx':
      return 'docx'
    case 'xlsx':
    case 'xls':
      return 'xlsx'
    case 'csv':
      return 'csv'
    case 'txt':
    case 'md':
    case 'markdown':
    case 'json':
    case 'log':
      return 'text'
    case 'png':
    case 'jpg':
    case 'jpeg':
    case 'webp':
    case 'bmp':
    case 'tif':
    case 'tiff':
    case 'gif':
      return 'image'
    default:
      break
  }

  if (mimeType) {
    const mt = mimeType.toLowerCase()
    if (mt === 'application/pdf') return 'pdf'
    if (
      mt ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ) {
      return 'docx'
    }
    if (
      mt ===
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
      mt === 'application/vnd.ms-excel'
    ) {
      return 'xlsx'
    }
    if (mt === 'text/csv') return 'csv'
    if (mt.startsWith('text/')) return 'text'
    if (mt.startsWith('image/')) return 'image'
  }

  return 'unknown'
}

function decodeTextBuffer(buffer: Buffer): string {
  return buffer.toString('utf-8')
}

async function extractDocx(buffer: Buffer): Promise<string> {
  try {
    const { value } = await mammoth.extractRawText({ buffer })
    return value
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    throw new Error(`UNSUPPORTED_TYPE: docx: ${message}`)
  }
}

async function extractXlsx(buffer: Buffer): Promise<{ text: string; pages: number }> {
  try {
    const workbook = new ExcelJS.Workbook()
    // ExcelJS ships a local `Buffer extends ArrayBuffer` declaration that
    // conflicts with Node's generic Buffer; at runtime a real Buffer works.
    // @ts-expect-error
    await workbook.xlsx.load(buffer)

    const sheetTexts: string[] = []
    for (const worksheet of workbook.worksheets) {
      const rows: string[] = []
      worksheet.eachRow((row) => {
        const cells: string[] = []
        row.eachCell({ includeEmpty: false }, (cell) => {
          cells.push(String(cell.value ?? ''))
        })
        if (cells.length > 0) {
          rows.push(cells.join('\t'))
        }
      })
      if (rows.length > 0) {
        sheetTexts.push(rows.join('\n'))
        sheetTexts.push('')
      }
    }

    return {
      text: sheetTexts.join('\n').trim(),
      pages: workbook.worksheets.length,
    }
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    throw new Error(`UNSUPPORTED_TYPE: xlsx: ${message}`)
  }
}

async function recognizeImage(
  image: Buffer,
  timeoutMs: number,
): Promise<OcrOutput> {
  // tesseract.js is heavy and downloads traineddata on first use; load it only
  // when an image or scanned PDF page actually needs OCR.
  const tesseract = await import('tesseract.js')
  const createWorker = tesseract.createWorker
  const worker = await createWorker('eng')

  const { promise, resolve, reject } = Promise.withResolvers<OcrOutput>()
  const timer = setTimeout(() => {
    resolve({ text: '', timedOut: true })
  }, timeoutMs)

  worker
    .recognize(image)
    .then((result: { data: { text: string } }) => {
      clearTimeout(timer)
      resolve({ text: result.data.text, timedOut: false })
    })
    .catch((cause: unknown) => {
      clearTimeout(timer)
      reject(cause)
    })

  try {
    return await promise
  } finally {
    await worker.terminate().catch(() => {
      // ignore cleanup failures
    })
  }
}

async function extractImage(
  buffer: Buffer,
  timeoutMs: number,
): Promise<{ text: string; note?: string }> {
  try {
    const { text, timedOut } = await recognizeImage(buffer, timeoutMs)
    return timedOut
      ? { text: '', note: 'image OCR timeout' }
      : { text }
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause)
    throw new Error(`UNSUPPORTED_TYPE: image: ${message}`)
  }
}

async function extractPdf(
  buffer: Buffer,
  maxOcrPages: number,
  ocrTimeoutMs: number,
): Promise<{ text: string; pages: number; ocrUsed: boolean; note?: string }> {
  // unpdf is ESM-only; a static import would fail in this CommonJS module.
  const unpdf = await import('unpdf')
  const pdf = await unpdf.getDocumentProxy(new Uint8Array(buffer))
  const extracted = await unpdf.extractText(pdf, { mergePages: true })
  const totalPages = extracted.totalPages
  let text = extracted.text
  let ocrUsed = false
  let note: string | undefined

  const trimmed = text.trim()
  if (trimmed.length < 20 * totalPages && maxOcrPages > 0) {
    const ocrPageTexts: string[] = []
    let ocrFailed = false

    for (let page = 1; page <= Math.min(totalPages, maxOcrPages); page++) {
      try {
        // @napi-rs/canvas is only needed for rasterizing scanned pages; keep
        // it lazy so the server does not pay the load cost for normal PDFs.
        const imageData = await unpdf.renderPageAsImage(pdf, page, {
          canvasImport: () => import('@napi-rs/canvas'),
          scale: 2,
        })
        const { text: pageText } = await recognizeImage(
          Buffer.from(imageData),
          ocrTimeoutMs,
        )
        if (pageText.trim().length > 0) {
          ocrPageTexts.push(pageText)
        }
      } catch {
        ocrFailed = true
        break
      }
    }

    if (ocrPageTexts.length > 0) {
      text = ocrPageTexts.join('\n\n')
      ocrUsed = true
    }
    if (ocrFailed) {
      note = 'scanned PDF; OCR unavailable'
    }
  }

  return { text, pages: totalPages, ocrUsed, note }
}

function truncateText(text: string, maxChars: number): { text: string; truncated: boolean } {
  if (text.length <= maxChars) {
    return { text, truncated: false }
  }
  return { text: text.slice(0, maxChars), truncated: true }
}

export async function extractDocumentText(
  buffer: Buffer,
  filename: string,
  mimeType?: string,
  opts?: {
    maxChars?: number
    maxOcrPages?: number
    ocrTimeoutMs?: number
  },
): Promise<ExtractionResult> {
  const kind = classify(filename, mimeType)
  if (kind === 'unknown') {
    throw new Error(`UNSUPPORTED_TYPE: ${normalizeExtension(filename)}`)
  }

  const maxChars = opts?.maxChars ?? DEFAULT_MAX_CHARS
  const maxOcrPages = opts?.maxOcrPages ?? DEFAULT_MAX_OCR_PAGES
  const ocrTimeoutMs = opts?.ocrTimeoutMs ?? DEFAULT_OCR_TIMEOUT_MS

  let rawText = ''
  let pages: number | undefined
  let ocrUsed = false
  let note: string | undefined

  switch (kind) {
    case 'text':
    case 'csv': {
      try {
        rawText = decodeTextBuffer(buffer)
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : String(cause)
        throw new Error(`UNSUPPORTED_TYPE: ${kind}: ${message}`)
      }
      break
    }
    case 'docx': {
      rawText = await extractDocx(buffer)
      break
    }
    case 'xlsx': {
      const result = await extractXlsx(buffer)
      rawText = result.text
      pages = result.pages
      break
    }
    case 'pdf': {
      const result = await extractPdf(buffer, maxOcrPages, ocrTimeoutMs)
      rawText = result.text
      pages = result.pages
      ocrUsed = result.ocrUsed
      note = result.note
      break
    }
    case 'image': {
      const result = await extractImage(buffer, ocrTimeoutMs)
      rawText = result.text
      ocrUsed = true
      note = result.note
      break
    }
    default: {
      throw new Error(`UNSUPPORTED_TYPE: ${normalizeExtension(filename)}`)
    }
  }

  if (rawText.trim() === '') {
    throw new Error(`EXTRACT_EMPTY: ${filename}`)
  }

  const { text, truncated } = truncateText(rawText, maxChars)

  return {
    filename,
    kind,
    bytes: buffer.length,
    chars: text.length,
    pages,
    ocrUsed,
    truncated,
    note,
    text,
  }
}
