import { describe, expect, it } from 'vitest'
import ExcelJS from 'exceljs'
import { extractDocumentText } from '../../packages/server/src/lib/extract'

describe('extractDocumentText', () => {
  it('extracts plain text and reports metadata', async () => {
    const content =
      'Contact alice@example.com or call +1-555-123-4567 for details.'
    const buffer = Buffer.from(content, 'utf-8')

    const result = await extractDocumentText(buffer, 'notes.txt')

    expect(result.kind).toBe('text')
    expect(result.text).toBe(content)
    expect(result.text).toContain('alice@example.com')
    expect(result.text).toContain('+1-555-123-4567')
    expect(result.bytes).toBe(buffer.length)
    expect(result.chars).toBe(content.length)
    expect(result.ocrUsed).toBe(false)
    expect(result.truncated).toBe(false)
  })

  it('extracts CSV as text and preserves cell content', async () => {
    const content = 'name,email\nAlice,alice@example.com\nBob,bob@example.com'
    const buffer = Buffer.from(content, 'utf-8')

    const result = await extractDocumentText(buffer, 'contacts.csv')

    expect(result.kind).toBe('csv')
    expect(result.text).toContain('name,email')
    expect(result.text).toContain('Alice')
    expect(result.text).toContain('bob@example.com')
    expect(result.ocrUsed).toBe(false)
    expect(result.truncated).toBe(false)
  })

  it('extracts an XLSX workbook built in memory', async () => {
    const workbook = new ExcelJS.Workbook()
    const sheet = workbook.addWorksheet('Sheet1')
    sheet.getCell('A1').value = 'Governance'
    sheet.getCell('B1').value = 'Demo'
    sheet.getCell('A2').value = 42
    const xlsxBuffer = Buffer.from(await workbook.xlsx.writeBuffer())

    const result = await extractDocumentText(xlsxBuffer, 'report.xlsx')

    expect(result.kind).toBe('xlsx')
    expect(result.text).toContain('Governance')
    expect(result.text).toContain('Demo')
    expect(result.text).toContain('42')
    expect(result.pages).toBe(1)
    expect(result.ocrUsed).toBe(false)
    expect(result.truncated).toBe(false)
  })

  it('rejects unsupported file extensions', async () => {
    const buffer = Buffer.from('MZ', 'utf-8')

    await expect(
      extractDocumentText(buffer, 'installer.exe'),
    ).rejects.toThrow(/UNSUPPORTED_TYPE/)
  })

  it('rejects whitespace-only text files', async () => {
    const buffer = Buffer.from('   \n\t  ', 'utf-8')

    await expect(extractDocumentText(buffer, 'empty.txt')).rejects.toThrow(
      /EXTRACT_EMPTY/,
    )
  })

  it('truncates text to maxChars', async () => {
    const content = 'abcdefghijklmnopqrstuvwxyz'
    const buffer = Buffer.from(content, 'utf-8')

    const result = await extractDocumentText(buffer, 'long.txt', undefined, {
      maxChars: 10,
    })

    expect(result.text).toBe('abcdefghij')
    expect(result.chars).toBe(10)
    expect(result.truncated).toBe(true)
  })
})
