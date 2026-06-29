/**
 * Run-chat data-governance helpers: PII/client-data masking on the model-bound
 * path (FP7) and immutable audit logging of model requests + tool I/O (FP8).
 *
 * Design:
 * - Masking is applied ONLY to data leaving toward the model (history, input).
 *   The SQLite message store stays cleartext inside the perimeter. The reversible
 *   entity map is persisted per session via masking-map-store.
 * - The audit log records RAW (unmasked) content — it is the in-perimeter,
 *   immutable ground-truth of what the AI queried and what the data layer
 *   returned. It is orthogonal to masking.
 * - Both features fail OPEN for chat continuity: any error degrades to the
 *   un-transformed value / a skipped audit row, never a thrown error.
 *
 * Flags (env): PARSIFAL_MASK_MODEL_INPUT (default ON — behaviour-changing),
 * PARSIFAL_AUDIT_LOG (default ON — additive, append-only).
 */

import { appendAuditEntry, type AuditEntry } from '../../../db/parsifal/audit-log-store'
import { getMaskingMap, saveMaskingMap } from '../../../db/parsifal/masking-map-store'
import { isSqliteAvailable } from '../../../db/index'
import { createMasker, type HarvestHints, type Masker } from '../../../lib/masking'
import { logger } from '../../logger'
import type { ChatMessage } from '../../../lib/context-compressor'

const TRUTHY: Record<string, true> = { '1': true, 'true': true, 'yes': true, 'on': true }

function envFlag(value: string | undefined, defaultOn: boolean): boolean {
  if (value == null) return defaultOn
  const v = value.trim().toLowerCase()
  if (v === '') return defaultOn
  return TRUTHY[v] === true
}

export function maskingEnabled(): boolean {
  return envFlag(process.env.PARSIFAL_MASK_MODEL_INPUT ?? process.env.HERMES_MASK_MODEL_INPUT, true)
}

export function auditLogEnabled(): boolean {
  return envFlag(process.env.PARSIFAL_AUDIT_LOG ?? process.env.HERMES_AUDIT_LOG, true)
}

const HARVEST_HINTS: HarvestHints = {
  supplierFields: ['supplier', 'suppliername', 'vendor', 'name'],
  companyFields: ['company', 'companyname', 'entity', 'client'],
  personFields: ['employee', 'person', 'contact', 'assignee'],
  codeFields: ['companycode', 'code', 'accountcode'],
}

function loadMasker(sessionId: string): Masker {
  const json = getMaskingMap(sessionId)
  return createMasker(json ?? undefined)
}

function persistMasker(sessionId: string, masker: Masker): void {
  try {
    saveMaskingMap(sessionId, masker.toJSON())
  } catch (err) {
    logger.warn(err, '[governance] failed to persist masking map for session %s', sessionId)
  }
}

function userIdToString(userId: number | string | undefined | null): string | null {
  if (userId == null) return null
  const v = String(userId).trim()
  return v ? v : null
}

/**
 * Mask a model-bound conversation history. Harvests client entities from
 * structured tool outputs, then pseudonymizes all message contents. Returns a
 * NEW array (DB rows untouched). No-op unless masking is enabled.
 */
export function maskHistoryForModel(sessionId: string | undefined, messages: ChatMessage[]): ChatMessage[] {
  if (!maskingEnabled() || !isSqliteAvailable() || !sessionId || !messages?.length) return messages
  try {
    const masker = loadMasker(sessionId)
    for (const msg of messages) {
      if ((msg as any).role === 'tool' && typeof msg.content === 'string' && msg.content) {
        try {
          masker.harvestFromJson(JSON.parse(msg.content), HARVEST_HINTS)
        } catch {
          /* tool output not JSON — emails still caught by maskText */
        }
      }
    }
    const masked = messages.map(msg => {
      if (typeof msg.content !== 'string' || !msg.content) return msg
      const next = masker.maskText(msg.content)
      return next === msg.content ? msg : { ...msg, content: next }
    })
    persistMasker(sessionId, masker)
    return masked
  } catch (err) {
    logger.warn(err, '[governance] maskHistoryForModel failed; sending unmasked history for session %s', sessionId)
    return messages
  }
}

/**
 * Mask a model-bound input payload. Accepts the responses-API / agent shapes:
 * a plain string, an array of parts ({ text }), or an array of role messages
 * ({ content: [{ text }] }). Returns the same shape with text fields masked.
 */
export function maskOutboundInput(sessionId: string | undefined, input: unknown): unknown {
  if (!maskingEnabled() || !isSqliteAvailable() || !sessionId || input == null) return input
  try {
    const masker = loadMasker(sessionId)
    const result = maskInputValue(masker, input)
    persistMasker(sessionId, masker)
    return result
  } catch (err) {
    logger.warn(err, '[governance] maskOutboundInput failed; sending unmasked input for session %s', sessionId)
    return input
  }
}

function maskInputValue(masker: Masker, input: unknown): unknown {
  if (typeof input === 'string') return masker.maskText(input)
  if (Array.isArray(input)) {
    return input.map(item => {
      if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>
        if (Array.isArray(obj.content)) {
          return { ...obj, content: maskInputValue(masker, obj.content) }
        }
        if (typeof obj.text === 'string') {
          return { ...obj, text: masker.maskText(obj.text) }
        }
      }
      return item
    })
  }
  return input
}

/**
 * Reverse pseudonyms back to real values for display/storage of model output.
 * Read-only on the entity map. No-op unless masking is enabled.
 */
export function unmaskForDisplay(sessionId: string | undefined, text: string): string {
  if (!maskingEnabled() || !isSqliteAvailable() || !sessionId || !text) return text
  try {
    return loadMasker(sessionId).unmaskText(text)
  } catch (err) {
    logger.warn(err, '[governance] unmaskForDisplay failed for session %s', sessionId)
    return text
  }
}

/**
 * Append an immutable audit entry. Never throws; skipped when disabled or when
 * SQLite is unavailable.
 */
export function recordAudit(args: {
  sessionId: string | undefined
  userId?: number | string | null
  kind: AuditEntry['kind']
  toolName?: string | null
  payload: string
}): void {
  if (!auditLogEnabled() || !isSqliteAvailable() || !args.sessionId) return
  try {
    appendAuditEntry({
      session_id: args.sessionId,
      user_id: userIdToString(args.userId),
      kind: args.kind,
      tool_name: args.toolName ?? null,
      payload: args.payload,
      created_at: Math.floor(Date.now() / 1000),
    })
  } catch (err) {
    logger.warn(err, '[governance] audit append failed (kind=%s) for session %s', args.kind, args.sessionId)
  }
}

/** Bounded JSON stringify for audit payloads (caps oversized tool outputs). */
export function auditPayload(value: unknown, maxChars = 20_000): string {
  let text: string
  try {
    text = typeof value === 'string' ? value : JSON.stringify(value)
  } catch {
    text = String(value)
  }
  if (text == null) return ''
  return text.length > maxChars ? `${text.slice(0, maxChars)}…[truncated ${text.length - maxChars} chars]` : text
}
