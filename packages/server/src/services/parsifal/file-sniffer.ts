import AdmZip from 'adm-zip'

export interface SniffResult {
  ext: string
  mime: string
}

const MIME_TYPES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.zip': 'application/zip',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
}

function isZip(buf: Buffer): boolean {
  return buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04
}

function sniffOfficeOpenXml(data: Buffer): SniffResult | null {
  if (!isZip(data)) return null
  try {
    const zip = new AdmZip(data)
    const entries = zip.getEntries().map(e => e.entryName.toLowerCase())
    if (entries.some(e => e.startsWith('xl/'))) return { ext: '.xlsx', mime: MIME_TYPES['.xlsx'] }
    if (entries.some(e => e.startsWith('word/'))) return { ext: '.docx', mime: MIME_TYPES['.docx'] }
    if (entries.some(e => e.startsWith('ppt/'))) return { ext: '.pptx', mime: MIME_TYPES['.pptx'] }
    return { ext: '.zip', mime: MIME_TYPES['.zip'] }
  } catch {
    return { ext: '.zip', mime: MIME_TYPES['.zip'] }
  }
}

/**
 * Infer a file extension and MIME type from file content magic bytes.
 * Returns null when no known signature matches.
 */
export function sniffExtensionAndMime(data: Buffer): SniffResult | null {
  if (data.length < 4) return null

  const prefix = data.slice(0, 16)

  if (data.slice(0, 4).toString('ascii') === '%PDF') {
    return { ext: '.pdf', mime: MIME_TYPES['.pdf'] }
  }

  if (prefix[0] === 0x89 && prefix[1] === 0x50 && prefix[2] === 0x4e && prefix[3] === 0x47) {
    return { ext: '.png', mime: MIME_TYPES['.png'] }
  }

  if (prefix[0] === 0xff && prefix[1] === 0xd8 && prefix[2] === 0xff) {
    return { ext: '.jpg', mime: MIME_TYPES['.jpg'] }
  }

  if (data.slice(0, 4).toString('ascii').startsWith('GIF8')) {
    return { ext: '.gif', mime: MIME_TYPES['.gif'] }
  }

  if (data.slice(0, 4).toString('ascii') === 'RIFF' && data.slice(8, 12).toString('ascii') === 'WEBP') {
    return { ext: '.webp', mime: MIME_TYPES['.webp'] }
  }

  if (data.slice(0, 4).toString('ascii') === 'RIFF' && data.slice(8, 12).toString('ascii') === 'WAVE') {
    return { ext: '.wav', mime: MIME_TYPES['.wav'] }
  }

  if (data.slice(0, 3).toString('ascii') === 'ID3' || (prefix[0] === 0xff && (prefix[1] & 0xe0) === 0xe0)) {
    return { ext: '.mp3', mime: MIME_TYPES['.mp3'] }
  }

  if (data.length >= 12 && data.slice(4, 8).toString('ascii') === 'ftyp') {
    return { ext: '.mp4', mime: MIME_TYPES['.mp4'] }
  }

  const office = sniffOfficeOpenXml(data)
  if (office) return office

  return null
}

/**
 * Append a sniffed extension to a filename that has none.
 */
export function withSniffedExtension(fileName: string, data: Buffer): string {
  const hasExtension = /\.[^./\\]+$/.test(fileName)
  if (hasExtension) return fileName
  const sniffed = sniffExtensionAndMime(data)
  if (!sniffed) return fileName
  return `${fileName}${sniffed.ext}`
}
