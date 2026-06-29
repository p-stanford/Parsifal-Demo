import { describe, expect, it } from 'vitest'
import { createMasker, Masker } from '../../packages/server/src/lib/masking'

describe('Masker', () => {
  it('assigns stable, idempotent pseudonyms per kind', () => {
    const masker = createMasker()

    expect(masker.registerEntity('Acme Relocation Ltd', 'supplier')).toBe('SUPPLIER_1')
    expect(masker.registerEntity('  acme relocation ltd  ', 'supplier')).toBe('SUPPLIER_1')
    expect(masker.registerEntity('acme\t\nrelocation ltd', 'supplier')).toBe('SUPPLIER_1')
    expect(masker.registerEntity('BetaCorp', 'company')).toBe('COMPANY_1')
    expect(masker.registerEntity('BetaCorp', 'company')).toBe('COMPANY_1')

    expect(masker.registerEntity('', 'supplier')).toBe('')
    expect(masker.registerEntity('x', 'supplier')).toBe('')
  })

  it('harvests suppliers and codes from a nested Cartus-like JSON payload', () => {
    const masker = createMasker()
    const payload = {
      rows: [
        { supplier: 'Acme Ltd', companyCode: '257', amount: 100 },
        { supplier: 'Globex Moving', companyCode: '42', amount: 250 },
      ],
    }

    masker.harvestFromJson(payload)

    expect(masker.maskText('Invoice from Acme Ltd (code 257)')).toBe('Invoice from SUPPLIER_1 (code CODE_1)')
    expect(masker.maskText('Globex Moving uses code 42')).toBe('SUPPLIER_2 uses code CODE_2')
  })

  it('replaces all occurrences including those embedded in larger strings', () => {
    const masker = createMasker()
    masker.registerEntity('Acme Relocation Ltd', 'supplier')
    masker.registerEntity('Acme', 'company')

    const text = 'We used Acme Relocation Ltd last year. A former Acme employee called.'
    const masked = masker.maskText(text)

    expect(masked).toContain('SUPPLIER_1')
    expect(masked).not.toContain('Acme Relocation Ltd')
    expect(masked).not.toContain('Acme employee')
  })

  it('auto-masks emails and registers them as email entities', () => {
    const masker = createMasker()
    const text = 'Please contact alice@example.com or bob@acme.com for details.'

    const masked = masker.maskText(text)

    expect(masked).toContain('EMAIL_1')
    expect(masked).toContain('EMAIL_2')
    expect(masked).not.toContain('alice@example.com')
    expect(masked).not.toContain('bob@acme.com')
  })

  it('round-trips text through maskText and unmaskText', () => {
    const masker = createMasker()
    masker.registerEntity('Acme Relocation Ltd', 'supplier')
    masker.registerEntity('alice@example.com', 'email')

    const original = 'alice@example.com from Acme Relocation Ltd sent the report.'
    const masked = masker.maskText(original)
    const unmasked = masker.unmaskText(masked)

    expect(unmasked).toBe(original)
  })

  it('round-trips through toJSON / fromJSON and continues assigning non-colliding pseudonyms', () => {
    const masker = createMasker()
    masker.registerEntity('Acme Ltd', 'supplier')
    masker.registerEntity('BetaCorp', 'company')

    const json = masker.toJSON()
    const restored = Masker.fromJSON(json)

    expect(restored.maskText('Acme Ltd and BetaCorp')).toBe('SUPPLIER_1 and COMPANY_1')

    expect(restored.registerEntity('Acme Ltd', 'supplier')).toBe('SUPPLIER_1')
    expect(restored.registerEntity('Globex Moving', 'supplier')).toBe('SUPPLIER_2')
    expect(restored.registerEntity('NewCo', 'company')).toBe('COMPANY_2')

    expect(JSON.parse(restored.toJSON()).entities).toHaveLength(4)
  })

  it('masks a JSON string after harvesting entities from it', () => {
    const masker = createMasker()
    const json = JSON.stringify({ supplier: 'Acme Ltd', contact: 'alice@example.com' })

    const masked = masker.maskJsonString(json)

    expect(masked).toContain('SUPPLIER_1')
    expect(masked).toContain('EMAIL_1')
    expect(masked).not.toContain('Acme Ltd')
    expect(masked).not.toContain('alice@example.com')
  })

  it('handles empty and non-string inputs gracefully', () => {
    const masker = createMasker()

    expect(masker.maskText('')).toBe('')
    expect(masker.unmaskText('')).toBe('')
    expect(masker.maskText(undefined as unknown as string)).toBe(undefined)
    expect(masker.maskJsonString('')).toBe('')
  })
})
