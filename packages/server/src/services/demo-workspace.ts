import { appendFileSync, mkdirSync } from 'fs'
import { join, resolve } from 'path'
import { demoModeEnabled } from '../demo-mode'
import { findUserById, type UserRecord, type UserId } from '../db/parsifal/users-store'

export interface DemoAccountWorkspace {
  rootDir: string
  accountDir: string
  sharedFilesDir: string
  uploadsDir: string
  chatHistoryDir: string
}

type DemoWorkspaceUser = Pick<UserRecord, 'id' | 'username'> | { id: number | string; username: string }

export function demoWorkspaceRoot(): string {
  return resolve(process.env.PARSIFAL_DEMO_WORKSPACE_ROOT?.trim() || join(process.cwd(), 'demo-workspaces'))
}

function safePathSegment(value: string, fallback: string): string {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/^\.+/, '_')
    .replace(/\.+$/, '')
    .slice(0, 120)
  return normalized || fallback
}

function accountFolderName(user: DemoWorkspaceUser): string {
  return safePathSegment(user.username || '', `user-${user.id}`)
}

function sessionHistoryFileName(sessionId: string): string {
  return `${safePathSegment(sessionId, 'session')}.jsonl`
}

export function ensureDemoAccountWorkspace(user: DemoWorkspaceUser | null | undefined): DemoAccountWorkspace | null {
  if (!demoModeEnabled() || !user) return null
  const rootDir = demoWorkspaceRoot()
  const accountDir = join(rootDir, accountFolderName(user))
  const sharedFilesDir = join(accountDir, 'shared-files')
  const uploadsDir = join(accountDir, 'uploads')
  const chatHistoryDir = join(accountDir, 'chat-history')

  mkdirSync(sharedFilesDir, { recursive: true })
  mkdirSync(uploadsDir, { recursive: true })
  mkdirSync(chatHistoryDir, { recursive: true })

  return { rootDir, accountDir, sharedFilesDir, uploadsDir, chatHistoryDir }
}

export function ensureDemoAccountWorkspaceForContext(ctx: { state?: { user?: DemoWorkspaceUser } }): DemoAccountWorkspace | null {
  return ensureDemoAccountWorkspace(ctx.state?.user)
}

export function appendDemoChatHistoryMessage(
  userId: UserId | null | undefined,
  sessionId: string,
  message: Record<string, unknown>,
): void {
  if (!demoModeEnabled() || userId == null) return
  try {
    const user = findUserById(userId)
    const workspace = ensureDemoAccountWorkspace(user)
    if (!workspace) return
    const historyPath = join(workspace.chatHistoryDir, sessionHistoryFileName(sessionId))
    appendFileSync(historyPath, `${JSON.stringify({ session_id: sessionId, ...message })}\n`, 'utf-8')
  } catch {
    // Demo folder mirroring is best-effort; the SQLite history remains authoritative.
  }
}
