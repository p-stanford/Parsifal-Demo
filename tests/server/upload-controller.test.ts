import { Readable } from 'stream'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mkdirMock = vi.hoisted(() => vi.fn())
const writeFileMock = vi.hoisted(() => vi.fn())
const accessMock = vi.hoisted(() => vi.fn())

vi.mock('fs/promises', async () => {
  const actual = await vi.importActual<typeof import('fs/promises')>('fs/promises')
  return {
    ...actual,
    mkdir: mkdirMock,
    writeFile: writeFileMock,
    access: accessMock,
  }
})

vi.mock('../../packages/server/src/services/parsifal/parsifal-profile', () => ({
  getActiveProfileName: vi.fn(() => 'default'),
}))

vi.mock('../../packages/server/src/services/parsifal/upload-paths', () => ({
  getProfileUploadDir: vi.fn((profile: string) => `/tmp/parsifal-web-ui/upload/${profile}`),
}))

function multipartBody(
  boundary: string,
  part: { filename?: string; filenameStar?: string; content: string },
): Buffer {
  const filename = part.filename ? `; filename="${part.filename}"` : ''
  const filenameStar = part.filenameStar ? `; filename*=UTF-8''${part.filenameStar}` : ''
  return Buffer.from([
    `--${boundary}`,
    `Content-Disposition: form-data; name="file"${filename}${filenameStar}`,
    'Content-Type: text/plain',
    '',
    part.content,
    `--${boundary}--`,
    '',
  ].join('\r\n'))
}

function normalizePath(value: unknown): string {
  return String(value).replace(/\\/g, '/')
}

describe('upload controller', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mkdirMock.mockResolvedValue(undefined)
    writeFileMock.mockResolvedValue(undefined)
    accessMock.mockRejectedValue(new Error('ENOENT'))
  })

  it('stores chat uploads under the request-scoped profile upload directory using the original filename', async () => {
    const boundary = 'test-boundary'
    const { handleUpload } = await import('../../packages/server/src/controllers/upload')
    const ctx: any = {
      get: vi.fn((header: string) => header === 'content-type' ? `multipart/form-data; boundary=${boundary}` : ''),
      req: Readable.from([multipartBody(boundary, { filename: 'note.txt', content: 'hello' })]),
      state: { profile: { name: 'research' } },
      body: undefined,
      status: 200,
    }

    await handleUpload(ctx)

    expect(mkdirMock).toHaveBeenCalledWith('/tmp/parsifal-web-ui/upload/research', { recursive: true })
    expect(writeFileMock).toHaveBeenCalledOnce()
    const [savedPath, data] = writeFileMock.mock.calls[0]
    expect(normalizePath(savedPath)).toBe('/tmp/parsifal-web-ui/upload/research/note.txt')
    expect(data.toString('utf-8')).toBe('hello')
    expect(ctx.body.files[0]).toMatchObject({ name: 'note.txt', path: savedPath })
  })

  it('parses boundary parameters and RFC 5987 filenames for chat uploads', async () => {
    const boundary = 'test-boundary'
    const { handleUpload } = await import('../../packages/server/src/controllers/upload')
    const ctx: any = {
      get: vi.fn((header: string) => header === 'content-type'
        ? `multipart/form-data; boundary=${boundary}; charset=utf-8`
        : ''),
      req: Readable.from([multipartBody(boundary, { filenameStar: 'daily%20report.txt', content: 'hello' })]),
      state: { profile: { name: 'research' } },
      body: undefined,
      status: 200,
    }

    await handleUpload(ctx)

    expect(writeFileMock).toHaveBeenCalledOnce()
    const [savedPath, data] = writeFileMock.mock.calls[0]
    expect(normalizePath(savedPath)).toBe('/tmp/parsifal-web-ui/upload/research/daily report.txt')
    expect(data.toString('utf-8')).toBe('hello')
    expect(ctx.body.files[0]).toMatchObject({ name: 'daily report.txt', path: savedPath })
  })

  it('returns 400 for malformed RFC 5987 filenames', async () => {
    const boundary = 'test-boundary'
    const { handleUpload } = await import('../../packages/server/src/controllers/upload')
    const ctx: any = {
      get: vi.fn((header: string) => header === 'content-type' ? `multipart/form-data; boundary=${boundary}` : ''),
      req: Readable.from([multipartBody(boundary, { filenameStar: 'bad%ZZname.txt', content: 'hello' })]),
      state: { profile: { name: 'research' } },
      body: undefined,
      status: 200,
    }

    await handleUpload(ctx)

    expect(ctx.status).toBe(400)
    expect(ctx.body).toEqual({ error: 'Malformed multipart filename' })
    expect(writeFileMock).not.toHaveBeenCalled()
  })

  it('appends a random suffix when the target filename already exists', async () => {
    accessMock.mockResolvedValue(undefined)
    const boundary = 'test-boundary'
    const { handleUpload } = await import('../../packages/server/src/controllers/upload')
    const ctx: any = {
      get: vi.fn((header: string) => header === 'content-type' ? `multipart/form-data; boundary=${boundary}` : ''),
      req: Readable.from([multipartBody(boundary, { filename: 'note.txt', content: 'hello' })]),
      state: { profile: { name: 'research' } },
      body: undefined,
      status: 200,
    }

    await handleUpload(ctx)

    expect(writeFileMock).toHaveBeenCalledOnce()
    const [savedPath] = writeFileMock.mock.calls[0]
    expect(normalizePath(savedPath)).toMatch(/^\/tmp\/parsifal-web-ui\/upload\/research\/note_[a-f0-9]+\.txt$/)
  })

  it('sanitizes unsafe filename characters', async () => {
    const boundary = 'test-boundary'
    const { handleUpload } = await import('../../packages/server/src/controllers/upload')
    const ctx: any = {
      get: vi.fn((header: string) => header === 'content-type' ? `multipart/form-data; boundary=${boundary}` : ''),
      req: Readable.from([multipartBody(boundary, { filename: 'foo/bar<baz>.txt', content: 'hello' })]),
      state: { profile: { name: 'research' } },
      body: undefined,
      status: 200,
    }

    await handleUpload(ctx)

    const [savedPath] = writeFileMock.mock.calls[0]
    expect(normalizePath(savedPath)).toBe('/tmp/parsifal-web-ui/upload/research/foo_bar_baz_.txt')
  })

  it('sniffs a binary extension for extensionless uploads', async () => {
    const boundary = 'test-boundary'
    const { handleUpload } = await import('../../packages/server/src/controllers/upload')
    // Minimal ZIP header so the file is sniffed as .zip
    const content = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00, 0x00, 0x00])
    const body = Buffer.from([
      `--${boundary}`,
      'Content-Disposition: form-data; name="file"; filename="noext"',
      'Content-Type: application/octet-stream',
      '',
      '',
    ].join('\r\n'))
    const end = Buffer.from(`\r\n--${boundary}--\r\n`)
    const ctx: any = {
      get: vi.fn((header: string) => header === 'content-type' ? `multipart/form-data; boundary=${boundary}` : ''),
      req: Readable.from([Buffer.concat([body, content, end])]),
      state: { profile: { name: 'research' } },
      body: undefined,
      status: 200,
    }

    await handleUpload(ctx)

    const [savedPath] = writeFileMock.mock.calls[0]
    expect(normalizePath(savedPath)).toBe('/tmp/parsifal-web-ui/upload/research/noext.zip')
  })
})
