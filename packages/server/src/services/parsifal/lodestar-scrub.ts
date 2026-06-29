import { mkdirSync, readdirSync } from 'fs'
import { join, resolve } from 'path'
import { ensureDemoAccountWorkspace, type DemoAccountWorkspace } from '../demo-workspace'
import { runHeadlessTool, type HeadlessToolRun } from './headless-tool'
import { getLodestarNativeExe } from '../../config'
import { isPathWithin } from './parsifal-path'

export interface LodestarScrubOptions {
  user: { id: number | string; username: string }
  reportPath: string
  drafts?: boolean
}

export interface LodestarScrubResult {
  ok: boolean
  outputDir: string
  combinedWorkbookPath: string
  zipPath: string
  supplierFileCount: number
  flaggedRowCount: number
  drafts: string[]
  files: string[]
  raw: HeadlessToolRun
}

function makeRunId(): string {
  const now = new Date()
  return `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`
}

function listFiles(dir: string): string[] {
  try {
    return readdirSync(dir)
  } catch {
    return []
  }
}

export async function runLodestarScrub(options: LodestarScrubOptions): Promise<LodestarScrubResult> {
  const { user, reportPath, drafts } = options

  const workspace = ensureDemoAccountWorkspace(user)
  if (!workspace) {
    throw new Error('Demo workspace is not available.')
  }

  const absoluteReportPath = resolve(reportPath)
  if (!isPathWithin(absoluteReportPath, workspace.accountDir)) {
    throw new Error(`reportPath is outside the user's workspace: ${reportPath}`)
  }

  const outputDir = join(workspace.accountDir, 'lodestar', makeRunId())
  mkdirSync(outputDir, { recursive: true })

  const args = [absoluteReportPath, '--json']
  if (drafts) args.push('--drafts')

  const exePath = getLodestarNativeExe()
  const run = await runHeadlessTool({ exePath, args, cwd: outputDir })

  let reportedOutputDir = outputDir
  if (run.json && typeof run.json === 'object') {
    if (typeof run.json.outputDir === 'string') reportedOutputDir = run.json.outputDir
  }

  return {
    ok: run.json?.ok === true,
    outputDir: reportedOutputDir,
    combinedWorkbookPath: (run.json?.combinedWorkbookPath as string) || '',
    zipPath: (run.json?.zipPath as string) || '',
    supplierFileCount: typeof run.json?.supplierFileCount === 'number' ? run.json.supplierFileCount : 0,
    flaggedRowCount: typeof run.json?.flaggedRowCount === 'number' ? run.json.flaggedRowCount : 0,
    drafts: Array.isArray(run.json?.drafts) ? run.json.drafts as string[] : [],
    files: listFiles(reportedOutputDir),
    raw: run,
  }
}

export function listLodestarRunDirs(workspace: DemoAccountWorkspace): Array<{ name: string; createdAt: string; fileCount: number }> {
  const root = join(workspace.accountDir, 'lodestar')
  try {
    const entries = readdirSync(root, { withFileTypes: true })
    return entries
      .filter(entry => entry.isDirectory())
      .map(entry => {
        const fullPath = join(root, entry.name)
        return {
          name: entry.name,
          createdAt: new Date().toISOString(),
          fileCount: listFiles(fullPath).length,
        }
      })
  } catch {
    return []
  }
}

export interface LodestarAnalyzeOptions {
  user: { id: number | string; username: string }
  reportPath: string
  graceDays?: number
  maxFutureDays?: number
  exclude?: string | string[]
  limit?: number
}

function clampAnalyzeLimit(limit: number | undefined): number {
  const value = typeof limit === 'number' && Number.isFinite(limit) ? limit : 200
  return Math.min(Math.max(0, Math.trunc(value)), 1000)
}

export async function analyzeLodestar(options: LodestarAnalyzeOptions): Promise<Record<string, unknown>> {
  const { user, reportPath, graceDays, maxFutureDays, exclude, limit } = options

  const workspace = ensureDemoAccountWorkspace(user)
  if (!workspace) {
    throw new Error('Demo workspace is not available.')
  }

  const absoluteReportPath = resolve(reportPath)
  if (!isPathWithin(absoluteReportPath, workspace.accountDir)) {
    throw new Error(`reportPath is outside the user's workspace: ${reportPath}`)
  }

  const args = [absoluteReportPath, '--analyze', '--json']
  if (typeof graceDays === 'number' && Number.isFinite(graceDays)) args.push('--grace-days', String(Math.trunc(graceDays)))
  if (typeof maxFutureDays === 'number' && Number.isFinite(maxFutureDays)) args.push('--max-future-days', String(Math.trunc(maxFutureDays)))
  if (exclude !== undefined) {
    const raw = Array.isArray(exclude) ? exclude : [exclude]
    const joined = raw.map(s => s.trim()).filter(Boolean).join(',')
    if (joined.length > 0) args.push('--exclude', joined)
  }
  args.push('--limit', String(clampAnalyzeLimit(limit)))

  const exePath = getLodestarNativeExe()
  const run = await runHeadlessTool({ exePath, args })
  if (!run.json || typeof run.json !== 'object') {
    throw new Error(`Lodestar analyze returned no JSON manifest. exitCode=${run.exitCode}`)
  }
  return run.json
}
