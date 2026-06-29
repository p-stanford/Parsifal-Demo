import { existsSync } from 'fs'
import { readdir, readFile, stat as fsStat } from 'fs/promises'
import { basename, dirname, isAbsolute, join, resolve } from 'path'
import { homedir } from 'os'
import { isPathWithin } from './parsifal-path'

const REPORTS_DIR_NAME = 'PowerBI Chat Reports'
const MAX_RUNS = 30
const MAX_LOG_EVENTS = 120
const MAX_WALK_DEPTH = 3

type JsonRecord = Record<string, any>

export interface PowerBiLogEvent {
  ts?: string
  runNumber?: number
  sessionId?: string
  phase?: string
  tool?: string
  preview?: string
  error?: string | null
  status?: string
}

export interface PowerBiArtifact {
  kind: 'pbip' | 'report' | 'semanticModel' | 'zip'
  label: string
  path: string
  exists: boolean
  sizeBytes?: number
  fileCount?: number
}

export interface PowerBiVisualSummary {
  id: string
  title: string
  type: string
  x: number
  y: number
  width: number
  height: number
  fields: string[]
}

export interface PowerBiPageSummary {
  name: string
  displayName: string
  width: number
  height: number
  visualCount: number
  visuals: PowerBiVisualSummary[]
}

export interface PowerBiTableSummary {
  name: string
  columns: string[]
  measures: string[]
}

export interface PowerBiProjectSummary {
  id: string
  name: string
  pbipPath: string
  reportPath?: string
  semanticModelPath?: string
  zipPath?: string
  pageCount: number
  visualCount: number
  pages: PowerBiPageSummary[]
  tables: PowerBiTableSummary[]
  artifacts: PowerBiArtifact[]
}

export interface PowerBiRunSummary {
  id: string
  name: string
  runNumber?: number
  sessionId?: string
  outputDir: string
  status: string
  modTime: string
  outputPreview?: string
  approvalCount?: number
  clarifyCount?: number
  projectCount: number
  pageCount: number
  visualCount: number
  toolEventCount: number
  recentToolEvents: PowerBiLogEvent[]
  projects: PowerBiProjectSummary[]
}

export interface PowerBiWorkspaceSummary {
  ok: true
  workspace: string
  reportsRoots: string[]
  runs: PowerBiRunSummary[]
  latestLogEvents: PowerBiLogEvent[]
  generatedAt?: string
}

interface SummaryRun {
  runNumber?: number
  sessionId?: string
  outputDir?: string
  status?: string
  output?: string
  approvalCount?: number
  clarifyCount?: number
  toolEvents?: PowerBiLogEvent[]
}

interface ReportsSummary {
  generatedAt?: string
  results?: SummaryRun[]
}

function workspaceBase(): string {
  return resolve(process.env.WORKSPACE_BASE?.trim() || homedir())
}

function normalizeWorkspaceInput(value: string): string {
  if (process.platform !== 'win32') return value
  const msysDrive = value.match(/^\/([a-zA-Z])(?:\/(.*))?$/)
  if (!msysDrive) return value
  const [, drive, rest = ''] = msysDrive
  return `${drive.toUpperCase()}:\\${rest.replace(/\//g, '\\')}`
}

export function resolvePowerBiWorkspace(input?: string | null): string {
  const base = workspaceBase()
  const raw = normalizeWorkspaceInput(String(input || '').trim())
  const resolved = raw
    ? resolve(isAbsolute(raw) ? raw : join(base, raw))
    : resolve(process.cwd())

  if (raw && !isPathWithin(resolved, base)) {
    throw Object.assign(new Error('Workspace is outside the allowed workspace base'), { code: 'access_denied' })
  }

  return resolved
}

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await fsStat(path)).isDirectory()
  } catch {
    return false
  }
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await fsStat(path)).isFile()
  } catch {
    return false
  }
}

async function readJson<T = JsonRecord>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, 'utf-8')) as T
  } catch {
    return null
  }
}

function stripPowerBiLiteral(value: unknown): string {
  const text = String(value || '').trim()
  if (text.length >= 2 && text.startsWith("'") && text.endsWith("'")) {
    return text.slice(1, -1).replace(/''/g, "'")
  }
  return text
}

function visualTypeLabel(type: string): string {
  const labels: Record<string, string> = {
    card: 'Card',
    cardVisual: 'Card',
    clusteredColumnChart: 'Column chart',
    columnChart: 'Column chart',
    barChart: 'Bar chart',
    clusteredBarChart: 'Bar chart',
    lineChart: 'Line chart',
    areaChart: 'Area chart',
    tableEx: 'Table',
    table: 'Table',
    pivotTable: 'Matrix',
    matrix: 'Matrix',
    slicer: 'Slicer',
    shape: 'Shape',
    textbox: 'Text',
  }
  return labels[type] || type || 'Visual'
}

function visualTitle(visualJson: JsonRecord, fallback: string): string {
  const titleObjects = visualJson.visual?.visualContainerObjects?.title
  if (!Array.isArray(titleObjects)) return fallback

  for (const entry of titleObjects) {
    const value = entry?.properties?.text?.expr?.Literal?.Value
    const text = stripPowerBiLiteral(value)
    if (text) return text
  }

  return fallback
}

function collectFieldRefs(value: unknown, refs: Set<string>, depth = 0): void {
  if (refs.size >= 16 || depth > 12 || value == null) return
  if (typeof value !== 'object') return

  if (Array.isArray(value)) {
    for (const item of value) collectFieldRefs(item, refs, depth + 1)
    return
  }

  const record = value as JsonRecord
  if (typeof record.queryRef === 'string' && record.queryRef.trim()) {
    refs.add(record.queryRef.trim())
  }

  const column = record.Column
  if (column?.Expression?.SourceRef?.Entity && column?.Property) {
    refs.add(`${column.Expression.SourceRef.Entity}.${column.Property}`)
  }

  const measure = record.Measure
  if (measure?.Expression?.SourceRef?.Entity && measure?.Property) {
    refs.add(`${measure.Expression.SourceRef.Entity}.${measure.Property}`)
  }

  for (const child of Object.values(record)) collectFieldRefs(child, refs, depth + 1)
}

async function readVisual(path: string): Promise<PowerBiVisualSummary | null> {
  const json = await readJson<JsonRecord>(path)
  if (!json) return null

  const position = json.position || {}
  const refs = new Set<string>()
  collectFieldRefs(json.visual?.query, refs)

  const id = String(json.name || basename(dirname(path)))
  const type = String(json.visual?.visualType || '')
  return {
    id,
    title: visualTitle(json, id),
    type: visualTypeLabel(type),
    x: Number(position.x || 0),
    y: Number(position.y || 0),
    width: Math.max(1, Number(position.width || 1)),
    height: Math.max(1, Number(position.height || 1)),
    fields: [...refs].slice(0, 8),
  }
}

async function readPage(pageDir: string, pageName: string): Promise<PowerBiPageSummary | null> {
  const pageJson = await readJson<JsonRecord>(join(pageDir, 'page.json'))
  if (!pageJson) return null

  const visualsDir = join(pageDir, 'visuals')
  const visuals: PowerBiVisualSummary[] = []
  if (await isDirectory(visualsDir)) {
    const entries = await readdir(visualsDir, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const visual = await readVisual(join(visualsDir, entry.name, 'visual.json'))
      if (visual) visuals.push(visual)
    }
  }

  visuals.sort((a, b) => (a.y - b.y) || (a.x - b.x))

  return {
    name: String(pageJson.name || pageName),
    displayName: String(pageJson.displayName || pageJson.name || pageName),
    width: Math.max(1, Number(pageJson.width || 1280)),
    height: Math.max(1, Number(pageJson.height || 720)),
    visualCount: visuals.length,
    visuals,
  }
}

async function readPages(reportPath?: string): Promise<PowerBiPageSummary[]> {
  if (!reportPath) return []
  const pagesRoot = join(reportPath, 'definition', 'pages')
  if (!(await isDirectory(pagesRoot))) return []

  const pagesMeta = await readJson<JsonRecord>(join(pagesRoot, 'pages.json'))
  const order = Array.isArray(pagesMeta?.pageOrder)
    ? pagesMeta.pageOrder.map((name: unknown) => String(name)).filter(Boolean)
    : []

  const pageNames = order.length > 0
    ? order
    : (await readdir(pagesRoot, { withFileTypes: true }))
      .filter(entry => entry.isDirectory())
      .map(entry => entry.name)

  const pages: PowerBiPageSummary[] = []
  for (const name of pageNames) {
    const page = await readPage(join(pagesRoot, name), name)
    if (page) pages.push(page)
  }
  return pages
}

function parseTmdlIdentifier(raw: string): string {
  const text = raw.trim()
  if (text.startsWith("'")) {
    const end = text.indexOf("'", 1)
    if (end > 1) return text.slice(1, end).replace(/''/g, "'")
  }
  return text.split(/\s+=\s+|\s+\{/)[0]?.trim() || text
}

async function readSemanticTables(semanticModelPath?: string): Promise<PowerBiTableSummary[]> {
  if (!semanticModelPath) return []
  const tablesDir = join(semanticModelPath, 'definition', 'tables')
  if (!(await isDirectory(tablesDir))) return []

  const entries = (await readdir(tablesDir, { withFileTypes: true }))
    .filter(entry => entry.isFile() && entry.name.toLowerCase().endsWith('.tmdl'))
    .sort((a, b) => a.name.localeCompare(b.name))

  const tables: PowerBiTableSummary[] = []
  for (const entry of entries) {
    const tablePath = join(tablesDir, entry.name)
    const content = await readFile(tablePath, 'utf-8').catch(() => '')
    const columns = new Set<string>()
    const measures = new Set<string>()

    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim()
      const column = trimmed.match(/^column\s+(.+)$/)
      if (column) {
        columns.add(parseTmdlIdentifier(column[1]))
        continue
      }

      const measure = trimmed.match(/^measure\s+(.+?)(?:\s*=|$)/)
      if (measure) measures.add(parseTmdlIdentifier(measure[1]))
    }

    tables.push({
      name: entry.name.replace(/\.tmdl$/i, ''),
      columns: [...columns],
      measures: [...measures],
    })
  }

  return tables
}

async function countFiles(path?: string): Promise<{ fileCount?: number; sizeBytes?: number }> {
  if (!path || !(await isDirectory(path))) return {}

  let fileCount = 0
  let sizeBytes = 0
  async function walk(dir: string): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      const next = join(dir, entry.name)
      if (entry.isDirectory()) {
        await walk(next)
      } else if (entry.isFile()) {
        fileCount += 1
        sizeBytes += (await fsStat(next).catch(() => ({ size: 0 }))).size
      }
    }
  }

  await walk(path)
  return { fileCount, sizeBytes }
}

async function fileSize(path?: string): Promise<number | undefined> {
  if (!path || !(await isFile(path))) return undefined
  return (await fsStat(path)).size
}

async function artifact(kind: PowerBiArtifact['kind'], label: string, path?: string): Promise<PowerBiArtifact> {
  const exists = !!path && existsSync(path)
  const isDir = exists && path ? await isDirectory(path) : false
  const counts = isDir ? await countFiles(path) : {}
  return {
    kind,
    label,
    path: path || '',
    exists,
    sizeBytes: isDir ? counts.sizeBytes : await fileSize(path),
    fileCount: counts.fileCount,
  }
}

async function hasDirectPbipFiles(dir: string): Promise<boolean> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  return entries.some(entry => entry.isFile() && entry.name.toLowerCase().endsWith('.pbip'))
}

async function findPbipFiles(runDir: string): Promise<string[]> {
  const results: string[] = []

  async function walk(dir: string, depth: number): Promise<void> {
    if (depth > MAX_WALK_DEPTH) return
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      const next = join(dir, entry.name)
      if (entry.isFile() && entry.name.toLowerCase().endsWith('.pbip')) {
        results.push(next)
      } else if (entry.isDirectory() && !entry.name.endsWith('.Report') && !entry.name.endsWith('.SemanticModel')) {
        await walk(next, depth + 1)
      }
    }
  }

  await walk(runDir, 0)
  return [...new Set(results)].sort((a, b) => a.localeCompare(b))
}

async function readProject(pbipPath: string): Promise<PowerBiProjectSummary> {
  const name = basename(pbipPath).replace(/\.pbip$/i, '')
  const projectDir = dirname(pbipPath)
  const reportPath = join(projectDir, `${name}.Report`)
  const semanticModelPath = join(projectDir, `${name}.SemanticModel`)
  const zipPath = join(projectDir, `${name}.zip`)
  const existingReportPath = (await isDirectory(reportPath)) ? reportPath : undefined
  const existingSemanticModelPath = (await isDirectory(semanticModelPath)) ? semanticModelPath : undefined
  const existingZipPath = (await isFile(zipPath)) ? zipPath : undefined
  const pages = await readPages(existingReportPath)
  const tables = await readSemanticTables(existingSemanticModelPath)
  const visualCount = pages.reduce((sum, page) => sum + page.visualCount, 0)

  return {
    id: pbipPath,
    name,
    pbipPath,
    reportPath: existingReportPath,
    semanticModelPath: existingSemanticModelPath,
    zipPath: existingZipPath,
    pageCount: pages.length,
    visualCount,
    pages,
    tables,
    artifacts: [
      await artifact('pbip', 'PBIP file', pbipPath),
      await artifact('report', 'Report folder', existingReportPath),
      await artifact('semanticModel', 'Semantic model', existingSemanticModelPath),
      await artifact('zip', 'ZIP bundle', existingZipPath),
    ],
  }
}

async function directoryHasProject(dir: string): Promise<boolean> {
  return (await findPbipFiles(dir)).length > 0
}

async function findRunDirs(root: string): Promise<string[]> {
  const runDirs = new Set<string>()
  const rootName = basename(root).toLowerCase()
  if (await hasDirectPbipFiles(root) || (rootName.startsWith('run ') && await directoryHasProject(root))) {
    runDirs.add(root)
  }

  const entries = await readdir(root, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const child = join(root, entry.name)
    if (entry.name.toLowerCase().startsWith('run ') || await directoryHasProject(child)) {
      runDirs.add(child)
    }
  }

  return [...runDirs]
    .sort((a, b) => b.localeCompare(a))
    .slice(0, MAX_RUNS)
}

function parseRunNumber(name: string): number | undefined {
  const match = name.match(/\bRun\s+(\d+)/i)
  if (!match) return undefined
  const value = Number(match[1])
  return Number.isFinite(value) ? value : undefined
}

function outputPreview(text?: string): string | undefined {
  const clean = String(text || '').replace(/\r/g, '').trim()
  if (!clean) return undefined
  return clean.length > 640 ? `${clean.slice(0, 640)}...` : clean
}

function normalizePathKey(path?: string): string {
  return resolve(String(path || '')).toLowerCase()
}

function recentToolEvents(summary?: SummaryRun, logs: PowerBiLogEvent[] = []): PowerBiLogEvent[] {
  const fromSummary = Array.isArray(summary?.toolEvents) ? summary.toolEvents : []
  const runNumber = summary?.runNumber
  const fromLogs = runNumber
    ? logs.filter(event => event.runNumber === runNumber)
    : []
  return [...fromSummary, ...fromLogs].slice(-20)
}

async function readRun(runDir: string, summary: SummaryRun | undefined, logs: PowerBiLogEvent[]): Promise<PowerBiRunSummary> {
  const projects = await Promise.all((await findPbipFiles(runDir)).map(readProject))
  const stats = await fsStat(runDir)
  const pageCount = projects.reduce((sum, project) => sum + project.pageCount, 0)
  const visualCount = projects.reduce((sum, project) => sum + project.visualCount, 0)
  const events = recentToolEvents(summary, logs)
  const runNumber = summary?.runNumber ?? parseRunNumber(basename(runDir))

  return {
    id: runDir,
    name: basename(runDir),
    runNumber,
    sessionId: summary?.sessionId,
    outputDir: runDir,
    status: summary?.status || (projects.length > 0 ? 'available' : 'pending'),
    modTime: stats.mtime.toISOString(),
    outputPreview: outputPreview(summary?.output),
    approvalCount: summary?.approvalCount,
    clarifyCount: summary?.clarifyCount,
    projectCount: projects.length,
    pageCount,
    visualCount,
    toolEventCount: events.length,
    recentToolEvents: events,
    projects,
  }
}

async function readSummary(root: string): Promise<ReportsSummary | null> {
  return readJson<ReportsSummary>(join(root, 'summary.json'))
}

async function readLatestLogEvents(root: string): Promise<PowerBiLogEvent[]> {
  const logPath = join(root, 'chat-run-log.jsonl')
  const raw = await readFile(logPath, 'utf-8').catch(() => '')
  if (!raw.trim()) return []

  return raw
    .split(/\r?\n/)
    .filter(Boolean)
    .slice(-MAX_LOG_EVENTS)
    .map(line => {
      try {
        return JSON.parse(line) as PowerBiLogEvent
      } catch {
        return null
      }
    })
    .filter((event): event is PowerBiLogEvent => !!event)
}

async function candidateReportRoots(workspace: string): Promise<string[]> {
  const roots: string[] = []

  const reportsRoot = join(workspace, REPORTS_DIR_NAME)
  if (
    await isDirectory(reportsRoot) &&
    ((await isFile(join(reportsRoot, 'summary.json'))) || await directoryHasProject(reportsRoot))
  ) {
    roots.push(reportsRoot)
  }

  if (
    await isDirectory(workspace) &&
    !workspace.endsWith('.Report') &&
    !workspace.endsWith('.SemanticModel') &&
    (
      await hasDirectPbipFiles(workspace) ||
      await isFile(join(workspace, 'summary.json')) ||
      (roots.length === 0 && await directoryHasProject(workspace))
    )
  ) {
    roots.push(workspace)
  }

  return [...new Set(roots)]
}

export async function inspectPowerBiWorkspace(input?: string | null): Promise<PowerBiWorkspaceSummary> {
  const workspace = resolvePowerBiWorkspace(input)
  const roots = await candidateReportRoots(workspace)
  const runs: PowerBiRunSummary[] = []
  const latestLogEvents: PowerBiLogEvent[] = []
  let generatedAt: string | undefined

  for (const root of roots) {
    const summary = await readSummary(root)
    if (summary?.generatedAt) generatedAt = summary.generatedAt
    const logs = await readLatestLogEvents(root)
    latestLogEvents.push(...logs)

    const summaryByOutputDir = new Map<string, SummaryRun>()
    for (const result of summary?.results || []) {
      if (result.outputDir) summaryByOutputDir.set(normalizePathKey(result.outputDir), result)
    }

    for (const runDir of await findRunDirs(root)) {
      const run = await readRun(runDir, summaryByOutputDir.get(normalizePathKey(runDir)), logs)
      if (run.projectCount > 0) runs.push(run)
    }
  }

  const uniqueRuns = new Map<string, PowerBiRunSummary>()
  for (const run of runs) uniqueRuns.set(normalizePathKey(run.outputDir), run)

  return {
    ok: true,
    workspace,
    reportsRoots: roots,
    runs: [...uniqueRuns.values()].sort((a, b) => {
      const aRun = a.runNumber ?? 0
      const bRun = b.runNumber ?? 0
      if (aRun !== bRun) return bRun - aRun
      return b.modTime.localeCompare(a.modTime)
    }),
    latestLogEvents: latestLogEvents
      .sort((a, b) => String(a.ts || '').localeCompare(String(b.ts || '')))
      .slice(-MAX_LOG_EVENTS),
    generatedAt,
  }
}
