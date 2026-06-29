import type { MaskEntity, MaskKind, MaskMap } from './types'

export type { MaskEntity, MaskKind, MaskMap }

const DEFAULT_SUPPLIER_FIELDS = ['supplier', 'suppliername', 'vendor', 'name']
const DEFAULT_COMPANY_FIELDS = ['company', 'companyname', 'entity', 'client']
const DEFAULT_PERSON_FIELDS = ['employee', 'person', 'contact', 'assignee']
const DEFAULT_CODE_FIELDS = ['companycode', 'code', 'accountcode']

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g

const KIND_LABEL: Record<MaskKind, string> = {
  company: 'COMPANY',
  supplier: 'SUPPLIER',
  person: 'PERSON',
  email: 'EMAIL',
  code: 'CODE',
  generic: 'GENERIC',
}

function normalizeReal(real: string): string {
  return real.trim().replace(/\s+/g, ' ')
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export interface HarvestHints {
  supplierFields?: string[]
  companyFields?: string[]
  personFields?: string[]
  codeFields?: string[]
}

/**
 * Reversible pseudonymization engine for PII/client names.
 *
 * The engine is dictionary-driven: callers register or harvest known entities,
 * and the engine produces stable, per-kind pseudonyms such as SUPPLIER_1.
 * It is deliberately conservative and does not attempt free-form NER.
 */
export class Masker {
  private byPseudo = new Map<string, MaskEntity>()
  private byReal = new Map<string, MaskEntity>()
  private counters: Record<MaskKind, number> = {
    company: 0,
    supplier: 0,
    person: 0,
    email: 0,
    code: 0,
    generic: 0,
  }

  constructor(json?: string) {
    if (json) {
      this.loadJSON(json)
    }
  }

  private loadJSON(json: string): void {
    const parsed: MaskMap = JSON.parse(json)
    for (const entry of parsed.entities) {
      const normalized = normalizeReal(entry.real)
      const key = normalized.toLowerCase()
      if (this.byReal.has(key)) {
        continue
      }
      const entity: MaskEntity = {
        pseudonym: entry.pseudonym,
        real: normalized,
        kind: entry.kind,
      }
      this.byReal.set(key, entity)
      this.byPseudo.set(entry.pseudonym, entity)

      const label = KIND_LABEL[entry.kind] ?? 'GENERIC'
      const match = entry.pseudonym.match(new RegExp(`^${label}_(\\d+)$`))
      if (match) {
        const n = parseInt(match[1], 10)
        this.counters[entry.kind] = Math.max(this.counters[entry.kind], n)
      }
    }
  }

  /**
   * Returns a stable pseudonym for `real`. The same real value (case-insensitive,
   * whitespace-normalized) always receives the same pseudonym. Empty or very
   * short (< 2 character) values are ignored and return an empty string.
   */
  registerEntity(real: string, kind: MaskKind): string {
    const normalized = normalizeReal(real)
    if (normalized.length < 2) {
      return ''
    }

    const key = normalized.toLowerCase()
    const existing = this.byReal.get(key)
    if (existing) {
      return existing.pseudonym
    }

    const label = KIND_LABEL[kind] ?? 'GENERIC'
    const next = ++this.counters[kind]
    const pseudonym = `${label}_${next}`
    const entity: MaskEntity = { pseudonym, real: normalized, kind }

    this.byReal.set(key, entity)
    this.byPseudo.set(pseudonym, entity)
    return pseudonym
  }

  /**
   * Recursively walks JSON-like values and registers string values whose keys
   * match the supplied field hints. Emails are auto-detected anywhere and
   * registered as kind 'email'.
   */
  harvestFromJson(value: unknown, hints?: HarvestHints): void {
    const supplierFields = (hints?.supplierFields ?? DEFAULT_SUPPLIER_FIELDS).map(k => k.toLowerCase())
    const companyFields = (hints?.companyFields ?? DEFAULT_COMPANY_FIELDS).map(k => k.toLowerCase())
    const personFields = (hints?.personFields ?? DEFAULT_PERSON_FIELDS).map(k => k.toLowerCase())
    const codeFields = (hints?.codeFields ?? DEFAULT_CODE_FIELDS).map(k => k.toLowerCase())

    const visited = new WeakSet<object>()

    const walkNode = (node: unknown, key?: string): void => {
      if (typeof node === 'string') {
        this.harvestString(node, key, { supplierFields, companyFields, personFields, codeFields })
        return
      }

      if (Array.isArray(node)) {
        if (visited.has(node)) {
          return
        }
        visited.add(node)
        for (const item of node) {
          walkNode(item, key)
        }
        return
      }

      if (isPlainObject(node)) {
        if (visited.has(node)) {
          return
        }
        visited.add(node)
        for (const [childKey, childValue] of Object.entries(node)) {
          walkNode(childValue, childKey)
        }
      }
    }

    walkNode(value)
  }

  private harvestString(
    value: string,
    key: string | undefined,
    fields: {
      supplierFields: string[]
      companyFields: string[]
      personFields: string[]
      codeFields: string[]
    },
  ): void {
    const normalized = normalizeReal(value)
    if (normalized.length < 2) {
      return
    }

    const emailMatches = normalized.match(EMAIL_REGEX)
    if (emailMatches) {
      for (const email of emailMatches) {
        this.registerEntity(email, 'email')
      }
    }

    if (!key) {
      return
    }

    const lowerKey = key.toLowerCase()
    if (fields.supplierFields.includes(lowerKey)) {
      this.registerEntity(value, 'supplier')
    } else if (fields.companyFields.includes(lowerKey)) {
      this.registerEntity(value, 'company')
    } else if (fields.personFields.includes(lowerKey)) {
      this.registerEntity(value, 'person')
    } else if (fields.codeFields.includes(lowerKey)) {
      this.registerEntity(value, 'code')
    }
  }

  /**
   * Replaces every registered real value with its pseudonym. Also masks any
   * email address matching the email regex, registering it on the fly.
   * Longest values are replaced first to avoid partial overlaps, with word
   * boundaries applied where sensible.
   */
  maskText(text: string): string {
    if (typeof text !== 'string' || text.length === 0) {
      return text
    }

    const emails = text.match(EMAIL_REGEX) ?? []
    for (const email of emails) {
      this.registerEntity(email, 'email')
    }

    const entries = Array.from(this.byReal.values())
    entries.sort((a, b) => b.real.length - a.real.length)

    let masked = text
    for (const entry of entries) {
      const re = this.buildRealRegex(entry.real)
      masked = masked.replace(re, entry.pseudonym)
    }

    return masked
  }

  private buildRealRegex(real: string): RegExp {
    const escaped = escapeRegExp(real)
    const start = /^\w/.test(real) ? '(?<!\\w)' : ''
    const end = /\w$/.test(real) ? '(?!\\w)' : ''
    return new RegExp(`${start}${escaped}${end}`, 'gi')
  }

  /**
   * Reverses `maskText`: replaces pseudonyms with the original real values.
   * Longest pseudonyms are replaced first to avoid partial matches.
   */
  unmaskText(text: string): string {
    if (typeof text !== 'string' || text.length === 0) {
      return text
    }

    const entries = Array.from(this.byPseudo.values())
    entries.sort((a, b) => b.pseudonym.length - a.pseudonym.length)

    let unmasked = text
    for (const entry of entries) {
      const re = new RegExp(`\\b${escapeRegExp(entry.pseudonym)}\\b`, 'g')
      unmasked = unmasked.replace(re, entry.real)
    }

    return unmasked
  }

  /**
   * Convenience helper: parses JSON text, harvests entities from the parsed
   * value, then masks the raw string. If parsing fails the string is still
   * masked best-effort.
   */
  maskJsonString(jsonText: string): string {
    if (typeof jsonText !== 'string' || jsonText.length === 0) {
      return jsonText
    }
    try {
      const parsed = JSON.parse(jsonText)
      this.harvestFromJson(parsed)
    } catch {
      // best-effort: fall through to text masking
    }
    return this.maskText(jsonText)
  }

  /**
   * Serializes the mapping to the shared stable JSON shape.
   */
  toJSON(): string {
    const entities = Array.from(this.byReal.values()).sort((a, b) => {
      if (a.pseudonym < b.pseudonym) return -1
      if (a.pseudonym > b.pseudonym) return 1
      return 0
    })
    return JSON.stringify({ entities })
  }

  /**
   * Deserializes a mapping from the shared stable JSON shape.
   */
  static fromJSON(json: string): Masker {
    return new Masker(json)
  }
}

/**
 * Factory that creates a Masker, optionally hydrated from a serialized map.
 */
export function createMasker(json?: string): Masker {
  return new Masker(json)
}
