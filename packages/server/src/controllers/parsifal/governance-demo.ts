/**
 * Governance pipeline demo endpoints.
 *
 * These handlers are mounted publicly (no login required) so the visual demo can
 * run standalone. Every read/write endpoint validates the session id with the
 * `demoSession()` helper; only ids that literally start with `demo-` are accepted.
 * This prevents visitors from wiping or corrupting the real `audit_log` and
 * `masking_map` tables that the live chat pipeline writes.
 */
import type { Context } from 'koa'
import { createMasker } from '../../lib/masking'
import type { MaskKind } from '../../lib/masking/types'
import { detectAll, detectorStatus } from '../../lib/masking/pii-detector'
import { getDb } from '../../db'
import { appendAuditEntry, listAuditEntries, verifyAuditChain } from '../../db/parsifal/audit-log-store'
import { saveMaskingMap } from '../../db/parsifal/masking-map-store'
import { AUDIT_LOG_TABLE, MASKING_MAP_TABLE } from '../../db/parsifal/schemas'
import { auditPayload } from '../../services/parsifal/run-chat/governance'
import { auditReadonlyEnabled } from '../../audit-mode'
import { extractDocumentText } from '../../lib/extract'
import type { ExtractionMeta } from '../../lib/extract/types'

const DEMO_STRUCTURED = {
  cartus: [
    {
      supplier: 'Acme Relocation Ltd',
      companyCode: 'CRT-2291',
      employee: 'Sarah Boateng',
      amount: 12400,
      email: 's.boateng@acmerelo.com',
    },
    {
      supplier: 'Beta Movers GmbH',
      companyCode: 'CRT-4420',
      employee: 'James Okonkwo',
      amount: 8750,
      email: 'j.okonkwo@betamovers.de',
    },
  ],
  lodestar: [
    {
      supplier: 'Acme Relocation Ltd',
      origin: 'Chicago',
      destination: 'Berlin',
      phone: '+1-312-555-0198',
      iban: 'GB82WEST12345698765432',
    },
  ],
}

const DEMO_NOTE =
  'Analyst review: Acme Relocation Ltd processed a reimbursement for Sarah Boateng using IBAN GB82WEST12345698765432 and phone +1-312-555-0198; contact support@acmerelo.com for details.'

function requestBody(ctx: Context): Record<string, unknown> {
  return (ctx.request?.body as Record<string, unknown>) || {}
}

function demoSession(raw: unknown): string | null {
  const s = typeof raw === 'string' ? raw.trim() : ''
  return s.startsWith('demo-') ? s : null
}

function normalizeKey(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase()
}

function countOccurrences(text: string, value: string): number {
  if (!value) return 0
  const lowerText = text.toLowerCase()
  const lowerValue = value.toLowerCase()
  let count = 0
  let idx = 0
  while ((idx = lowerText.indexOf(lowerValue, idx)) !== -1) {
    count++
    idx += lowerValue.length
  }
  return count
}
async function runPipeline(opts: {
  sessionId: string
  modelInputText: string
  note: string
  structured: Record<string, unknown> | null
  appendCartusEvents: boolean
  extraction?: ExtractionMeta
}): Promise<Record<string, unknown>> {
  const { sessionId, modelInputText, note, structured, appendCartusEvents, extraction } = opts

  const masker = createMasker()
  const dictionaryReals = new Set<string>()
  if (structured) {
    masker.harvestFromJson(structured)
    for (const entity of JSON.parse(masker.toJSON()).entities) {
      dictionaryReals.add(normalizeKey(entity.real))
    }
  }

  const { detections: found } = await detectAll(modelInputText)
  const detectionSourceByReal = new Map<string, 'regex' | 'privacy-filter'>()
  for (const detection of found) {
    const key = normalizeKey(detection.value)
    if (!dictionaryReals.has(key)) {
      masker.registerEntity(detection.value, detection.kind as MaskKind)
      detectionSourceByReal.set(key, detection.source)
      dictionaryReals.add(key)
    }
  }

  const masked = masker.maskText(modelInputText)
  const unmasked = masker.unmaskText(masked)
  const roundTripOk = unmasked === modelInputText

  saveMaskingMap(sessionId, masker.toJSON())

  const now = Math.floor(Date.now() / 1000)
  appendAuditEntry({
    session_id: sessionId,
    user_id: null,
    kind: 'model_request',
    tool_name: null,
    payload: auditPayload({
      model: 'demo',
      provider: 'demo',
      historyChars: modelInputText.length,
      maskedChars: masked.length,
    }),
    created_at: now,
  })
  if (appendCartusEvents) {
    appendAuditEntry({
      session_id: sessionId,
      user_id: null,
      kind: 'tool_call',
      tool_name: 'cartus_query',
      payload: auditPayload({ query: 'list Q2 relocation spend by supplier' }),
      created_at: now,
    })
    appendAuditEntry({
      session_id: sessionId,
      user_id: null,
      kind: 'tool_result',
      tool_name: 'cartus_query',
      payload: auditPayload(masked.slice(0, 2000)),
      created_at: now,
    })
  }

  const entities = JSON.parse(masker.toJSON()).entities
  const detections = entities.map((entity: { pseudonym: string; real: string; kind: string }) => ({
    source: (detectionSourceByReal.get(normalizeKey(entity.real)) ?? 'dictionary') as 'dictionary' | 'regex' | 'privacy-filter',
    kind: entity.kind,
    real: entity.real,
    pseudonym: entity.pseudonym,
    occurrences: countOccurrences(modelInputText, entity.real),
  }))

  const input: Record<string, unknown> = {
    note,
    modelInputText,
  }
  if (structured) {
    input.structured = structured
  }

  const response: Record<string, unknown> = {
    sessionId,
    input,
    detections,
    masked,
    unmasked,
    roundTripOk,
    maskMap: JSON.parse(masker.toJSON()),
    audit: listAuditEntries({ session_id: sessionId }),
    chain: verifyAuditChain(sessionId),
    detector: detectorStatus(),
  }
  if (extraction) {
    response.extraction = extraction
  }
  return response
}

export async function analyze(ctx: Context) {
  const body = requestBody(ctx)
  const sessionId = demoSession(body.sessionId) ?? `demo-${Date.now()}`
  const note = typeof body.text === 'string' && body.text ? body.text : DEMO_NOTE
  const modelInputText = `${JSON.stringify(DEMO_STRUCTURED, null, 2)}\n\n${note}`

  ctx.body = await runPipeline({
    sessionId,
    modelInputText,
    note,
    structured: DEMO_STRUCTURED,
    appendCartusEvents: true,
  })
}

export async function analyzeUpload(ctx: Context) {
  const file = (ctx as any).file

  if (
    !file ||
    typeof file !== 'object' ||
    !Buffer.isBuffer(file.buffer) ||
    typeof file.originalname !== 'string'
  ) {
    ctx.status = 400
    ctx.body = { error: 'no_file', message: 'Missing uploaded file in field "file".' }
    return
  }

  const body = requestBody(ctx)
  const sessionId = demoSession(body.sessionId) ?? `demo-${Date.now()}`

  try {
    const result = await extractDocumentText(
      file.buffer,
      file.originalname,
      file.mimetype,
    )

    const extraction: ExtractionMeta = {
      filename: file.originalname,
      kind: result.kind,
      bytes: file.size ?? result.bytes,
      chars: result.chars,
      pages: result.pages,
      ocrUsed: result.ocrUsed,
      truncated: result.truncated,
      note: result.note,
    }

    ctx.body = await runPipeline({
      sessionId,
      modelInputText: result.text,
      note: result.text,
      structured: null,
      appendCartusEvents: false,
      extraction,
    })
  } catch (err: any) {
    const message = err?.message ?? String(err)
    if (message.startsWith('UNSUPPORTED_TYPE:') || message.startsWith('EXTRACT_EMPTY:')) {
      ctx.status = 400
      ctx.body = { error: 'extract_failed', message }
      return
    }
    throw err
  }
}

export async function getAudit(ctx: Context) {
  const sessionId = String(ctx.query.sessionId || '')
  if (!demoSession(sessionId)) {
    ctx.status = 400
    ctx.body = { error: 'invalid_demo_session' }
    return
  }
  ctx.body = {
    audit: listAuditEntries({ session_id: sessionId }),
    chain: verifyAuditChain(sessionId),
  }
}

export async function tamper(ctx: Context) {
  const sessionId = demoSession(requestBody(ctx).sessionId)
  if (!sessionId) {
    ctx.status = 400
    ctx.body = { error: 'invalid_demo_session' }
    return
  }
  getDb()!.prepare(
    `UPDATE ${AUDIT_LOG_TABLE} SET payload = ? WHERE session_id = ? AND seq = (SELECT MIN(seq) FROM ${AUDIT_LOG_TABLE} WHERE session_id = ?)`
  ).run('TAMPERED', sessionId, sessionId)
  ctx.body = { chain: verifyAuditChain(sessionId) }
}

export async function reset(ctx: Context) {
  const sessionId = demoSession(requestBody(ctx).sessionId)
  if (!sessionId) {
    ctx.status = 400
    ctx.body = { error: 'invalid_demo_session' }
    return
  }
  const db = getDb()!
  db.prepare(`DELETE FROM ${AUDIT_LOG_TABLE} WHERE session_id = ?`).run(sessionId)
  db.prepare(`DELETE FROM ${MASKING_MAP_TABLE} WHERE session_id = ?`).run(sessionId)
  ctx.body = { ok: true }
}

export async function getDetector(ctx: Context) {
  ctx.body = detectorStatus()
}

export async function simulateExport(ctx: Context) {
  if (auditReadonlyEnabled()) {
    ctx.status = 403
    ctx.body = { error: 'audit_readonly', message: 'Read-only audit mode: exports are blocked.' }
    return
  }
  ctx.body = { allowed: true, note: 'would export (demo no-op)' }
}
