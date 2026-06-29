import { mkdirSync, readdirSync } from 'fs'
import { join, resolve } from 'path'
import { ensureDemoAccountWorkspace, type DemoAccountWorkspace } from '../demo-workspace'
import { runHeadlessTool, type HeadlessToolRun } from './headless-tool'
import { getCartusNativeExe } from '../../config'

const MONTH_REGEX = /^\d{4}-\d{2}$/

export interface CartusBillingOptions {
  user: { id: number | string; username: string }
  month: string
  invoice?: string
  noCredits?: boolean
}

export interface CartusBillingResult {
  ok: boolean
  outputDir: string
  manifestPath: string
  invoiceCount: number
  includedRowCount: number
  creditRowCount: number
  warnings: string[]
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

export async function runCartusBilling(options: CartusBillingOptions): Promise<CartusBillingResult> {
  const { user, month, invoice, noCredits } = options

  if (!MONTH_REGEX.test(month)) {
    throw new Error(`Invalid month format: ${month}. Expected YYYY-MM.`)
  }

  const workspace = ensureDemoAccountWorkspace(user)
  if (!workspace) {
    throw new Error('Demo workspace is not available.')
  }

  const outputDir = join(workspace.accountDir, 'cartus', makeRunId())
  mkdirSync(outputDir, { recursive: true })

  const args = ['--headless', '--month', month, '--out', resolve(outputDir), '--json']
  if (invoice?.trim()) args.push('--invoice', invoice.trim())
  if (noCredits) args.push('--no-credits')

  const exePath = getCartusNativeExe()
  const run = await runHeadlessTool({ exePath, args })

  if (run.json && typeof run.json === 'object') {
    const manifestPath = typeof run.json.manifestPath === 'string' ? run.json.manifestPath : ''
    return {
      ok: run.json.ok === true,
      outputDir,
      manifestPath,
      invoiceCount: typeof run.json.invoiceCount === 'number' ? run.json.invoiceCount : 0,
      includedRowCount: typeof run.json.includedRowCount === 'number' ? run.json.includedRowCount : 0,
      creditRowCount: typeof run.json.creditRowCount === 'number' ? run.json.creditRowCount : 0,
      warnings: Array.isArray(run.json.warnings) ? run.json.warnings as string[] : [],
      files: listFiles(outputDir),
      raw: run,
    }
  }

  return {
    ok: false,
    outputDir,
    manifestPath: '',
    invoiceCount: 0,
    includedRowCount: 0,
    creditRowCount: 0,
    warnings: [],
    files: listFiles(outputDir),
    raw: run,
  }
}

export interface CartusInspectOptions {
  user: { id: number | string; username: string }
  month: string
  status?: string
  company?: string
  flag?: 'duplicates' | 'reassigned' | 'credits' | 'missing'
  limit?: number
}

export interface CartusPreviewOptions {
  user: { id: number | string; username: string }
  month: string
  exclude?: string | string[]
  noCredits?: boolean
}

function clampInspectLimit(limit: number | undefined): number {
  const value = typeof limit === 'number' && Number.isFinite(limit) ? limit : 200
  return Math.min(Math.max(0, Math.trunc(value)), 1000)
}

export async function inspectCartus(options: CartusInspectOptions): Promise<Record<string, unknown>> {
  const { user, month, status, company, flag, limit } = options

  if (!MONTH_REGEX.test(month)) {
    throw new Error(`Invalid month format: ${month}. Expected YYYY-MM.`)
  }

  const workspace = ensureDemoAccountWorkspace(user)
  if (!workspace) {
    throw new Error('Demo workspace is not available.')
  }

  const args = ['--inspect', '--month', month, '--no-credits', '--json']
  if (status?.trim()) args.push('--status', status.trim())
  if (company?.trim()) args.push('--company', company.trim())
  if (flag) args.push('--flag', flag)
  args.push('--limit', String(clampInspectLimit(limit)))

  const exePath = getCartusNativeExe()
  const run = await runHeadlessTool({ exePath, args })
  if (!run.json || typeof run.json !== 'object') {
    throw new Error(`Cartus inspect returned no JSON manifest. exitCode=${run.exitCode}`)
  }
  return run.json
}

export async function previewCartus(options: CartusPreviewOptions): Promise<Record<string, unknown>> {
  const { user, month, exclude, noCredits } = options

  if (!MONTH_REGEX.test(month)) {
    throw new Error(`Invalid month format: ${month}. Expected YYYY-MM.`)
  }

  const workspace = ensureDemoAccountWorkspace(user)
  if (!workspace) {
    throw new Error('Demo workspace is not available.')
  }

  const args = ['--preview', '--month', month, '--json']
  if (exclude !== undefined) {
    const raw = Array.isArray(exclude) ? exclude : [exclude]
    const joined = raw.map(s => s.trim()).filter(Boolean).join(',')
    if (joined.length > 0) args.push('--exclude', joined)
  }
  if (noCredits) args.push('--no-credits')

  const exePath = getCartusNativeExe()
  const run = await runHeadlessTool({ exePath, args })
  if (!run.json || typeof run.json !== 'object') {
    throw new Error(`Cartus preview returned no JSON manifest. exitCode=${run.exitCode}`)
  }
  return run.json
}

export function listCartusRunDirs(workspace: DemoAccountWorkspace): Array<{ name: string; createdAt: string; fileCount: number }> {
  const root = join(workspace.accountDir, 'cartus')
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
