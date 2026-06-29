/**
 * Persistence layer for the masking engine's serialized entity map.
 */
import { getDb, isSqliteAvailable } from '../index'
import { MASKING_MAP_TABLE as TABLE } from './schemas'

export function getMaskingMap(sessionId: string): string | null {
  if (!isSqliteAvailable()) return null
  const db = getDb()!

  const row = db.prepare(`SELECT map_json FROM ${TABLE} WHERE session_id = ?`).get(sessionId) as
    | { map_json: string }
    | undefined

  return row?.map_json ?? null
}

export function saveMaskingMap(sessionId: string, mapJson: string): void {
  if (!isSqliteAvailable()) {
    throw new Error('[MaskingMap] SQLite is unavailable; cannot save masking map')
  }
  const db = getDb()!

  const now = Math.floor(Date.now() / 1000)
  db.prepare(
    `INSERT INTO ${TABLE} (session_id, map_json, updated_at) VALUES (?, ?, ?) ` +
    `ON CONFLICT(session_id) DO UPDATE SET map_json = excluded.map_json, updated_at = excluded.updated_at`
  ).run(sessionId, mapJson, now)
}
