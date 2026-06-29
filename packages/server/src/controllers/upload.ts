import { randomBytes } from 'crypto'
import { access, mkdir, writeFile } from 'fs/promises'
import { extname, join } from 'path'
import { getActiveProfileName } from '../services/parsifal/parsifal-profile'
import { getProfileUploadDir } from '../services/parsifal/upload-paths'
import { ensureDemoAccountWorkspaceForContext } from '../services/demo-workspace'
import { withSniffedExtension } from '../services/parsifal/file-sniffer'
import { MultipartParseError, parseMultipartBoundary, parseMultipartFilename, splitMultipart } from '../lib/multipart'

const MAX_UPLOAD_SIZE = 50 * 1024 * 1024 // 50MB

function requestedProfile(ctx: any): string {
  return ctx.state?.profile?.name || getActiveProfileName() || 'default'
}

const UNSAFE_FILE_CHARS = /[\\/:|*?"<>\x00-\x1f]/g

function sanitizeFileName(name: string): string {
  const base = name
    .replace(UNSAFE_FILE_CHARS, '_')
    .replace(/^\.+/, '_')
    .slice(0, 200)
  return base || 'upload'
}

async function resolveUniqueUploadPath(uploadDir: string, originalName: string, data: Buffer): Promise<string> {
  // If the uploaded file has no extension, try to infer one from content so it
  // remains usable after download (browsers often append .file otherwise).
  const nameWithExt = withSniffedExtension(sanitizeFileName(originalName), data)
  const candidate = join(uploadDir, nameWithExt)
  try {
    await access(candidate)
  } catch {
    return candidate
  }
  // Collision: append a short random suffix before the extension.
  const ext = extname(nameWithExt)
  const stem = ext.length > 0 ? nameWithExt.slice(0, -ext.length) : nameWithExt
  const suffix = randomBytes(4).toString('hex')
  return join(uploadDir, `${stem}_${suffix}${ext}`)
}

export async function handleUpload(ctx: any) {
  const contentType = ctx.get('content-type') || ''
  if (!contentType.startsWith('multipart/form-data')) {
    ctx.status = 400; ctx.body = { error: 'Expected multipart/form-data' }; return
  }
  const boundaryBuf = parseMultipartBoundary(contentType)
  if (!boundaryBuf) {
    ctx.status = 400; ctx.body = { error: 'Missing boundary' }; return
  }
  const chunks: Buffer[] = []
  let totalSize = 0
  for await (const chunk of ctx.req) {
    totalSize += chunk.length
    if (totalSize > MAX_UPLOAD_SIZE) {
      ctx.status = 413; ctx.body = { error: `File too large (max ${MAX_UPLOAD_SIZE / 1024 / 1024}MB)` }; return
    }
    chunks.push(chunk)
  }
  const raw = Buffer.concat(chunks)
  const parts = splitMultipart(raw, boundaryBuf)
  const results: { name: string; path: string }[] = []
  const uploadDir = ensureDemoAccountWorkspaceForContext(ctx)?.uploadsDir || getProfileUploadDir(requestedProfile(ctx))
  await mkdir(uploadDir, { recursive: true })
  for (const part of parts) {
    const headerEnd = part.indexOf(Buffer.from('\r\n\r\n'))
    if (headerEnd === -1) continue
    const headerBuf = part.subarray(0, headerEnd)
    const header = headerBuf.toString('utf-8')
    const data = part.subarray(headerEnd + 4, part.length - 2)
    let filename: string | null
    try {
      filename = parseMultipartFilename(header)
    } catch (error) {
      if (error instanceof MultipartParseError) {
        ctx.status = 400; ctx.body = { error: error.message }; return
      }
      throw error
    }
    if (!filename) continue
    const savedPath = await resolveUniqueUploadPath(uploadDir, filename, data)
    await writeFile(savedPath, data)
    results.push({ name: filename, path: savedPath })
  }
  ctx.body = { files: results }
}
