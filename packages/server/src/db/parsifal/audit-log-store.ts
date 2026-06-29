/**
 * Immutable append-only audit log.
 *
 * Invariant: this module intentionally exports NO functions that delete,
 * update, clear, or otherwise mutate existing rows. The audit log is append-only.
 */
import { createHash } from 'node:crypto'
import { getDb, isSqliteAvailable } from '../index'
import { AUDIT_LOG_TABLE as TABLE } from './schemas'

export interface AuditEntry {
  session_id: string
  user_id: string | null
  kind: 'model_request' | 'tool_call' | 'tool_result'
  tool_name?: string | null
  payload: string
  created_at: number
}

export interface AuditRow extends AuditEntry {
  seq: number
  prev_hash: string | null
  hash: string
}

function canonicalJson(entry: AuditEntry): string {
  return JSON.stringify({
    session_id: entry.session_id,
    user_id: entry.user_id ?? null,
    kind: entry.kind,
    tool_name: entry.tool_name ?? null,
    payload: entry.payload,
    created_at: entry.created_at,
  })
}

export function appendAuditEntry(entry: AuditEntry): { seq: number; hash: string } {
  if (!isSqliteAvailable()) {
    throw new Error('[AuditLog] SQLite is unavailable; cannot append audit entry')
  }
  const db = getDb()!

  const latest = db.prepare(`SELECT hash FROM ${TABLE} ORDER BY seq DESC LIMIT 1`).get() as { hash: string } | undefined
  const prevHash = latest?.hash ?? null

  const canonical = canonicalJson(entry)
  const hash = createHash('sha256').update(`${prevHash ?? ''}|${canonical}`).digest('hex')

  const result = db.prepare(
    `INSERT INTO ${TABLE} (session_id, user_id, kind, tool_name, payload, created_at, prev_hash, hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    entry.session_id,
    entry.user_id ?? null,
    entry.kind,
    entry.tool_name ?? null,
    entry.payload,
    entry.created_at,
    prevHash,
    hash
  )

  const seq = typeof result.lastInsertRowid === 'bigint'
    ? Number(result.lastInsertRowid)
    : (result.lastInsertRowid as number)

  return { seq, hash }
}

export function listAuditEntries(filter?: { session_id?: string; limit?: number; offset?: number }): AuditRow[] {
  if (!isSqliteAvailable()) return []
  const db = getDb()!

  const params: (string | number)[] = []
  let sql = `SELECT * FROM ${TABLE}`

  if (filter?.session_id) {
    sql += ` WHERE session_id = ?`
    params.push(filter.session_id)
  }

  sql += ` ORDER BY seq ASC`

  if (filter?.limit !== undefined) {
    sql += ` LIMIT ?`
    params.push(filter.limit)
  }

  if (filter?.offset !== undefined) {
    sql += ` OFFSET ?`
    params.push(filter.offset)
  }

  return db.prepare(sql).all(...params) as unknown as AuditRow[]
}

export function verifyAuditChain(session_id?: string): { ok: boolean; brokenAtSeq?: number } {
  if (!isSqliteAvailable()) return { ok: true }
  const db = getDb()!

  const params: string[] = []
  let sql = `SELECT * FROM ${TABLE}`

  if (session_id) {
    sql += ` WHERE session_id = ?`
    params.push(session_id)
  }

  sql += ` ORDER BY seq ASC`

  const rows = db.prepare(sql).all(...params) as unknown as AuditRow[]
  let previousHash = ''

  for (const row of rows) {
    const canonical = canonicalJson(row)
    const expectedHash = createHash('sha256').update(`${previousHash}|${canonical}`).digest('hex')

    if (expectedHash !== row.hash) {
      return { ok: false, brokenAtSeq: row.seq }
    }

    previousHash = expectedHash
  }

  return { ok: true }
}
