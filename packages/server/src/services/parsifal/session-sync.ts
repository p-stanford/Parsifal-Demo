/**
 * Parsifal session import is intentionally disabled.
 *
 * Parsifal state.db remains a read-only source for Parsifal-specific history APIs.
 * The web-ui local sessions/messages tables must not be populated from Parsifal
 * on startup, because that can mix ownership and make data-loss incidents much
 * harder to reason about.
 */
import { logger } from '../logger'

export async function syncAllParsifalSessionsOnStartup(): Promise<void> {
  logger.info('[session-sync] Parsifal session import is disabled')
}
