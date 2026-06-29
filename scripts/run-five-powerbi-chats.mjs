import { createHmac, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { openAsBlob } from 'node:fs'
import path from 'node:path'
import { io } from 'socket.io-client'

const BASE_URL = 'http://127.0.0.1:8647'
const USER = { id: '2', username: 'rzhou@parsifalcorp.com', role: 'admin' }
const PROFILE = 'default'
const REPORT_ROOT = 'C:\\Users\\RZHOU\\Desktop\\Parsifal Demo\\PowerBI Chat Reports'
const SCREENSHOT = 'C:\\Users\\RZHOU\\Pictures\\Screenshots\\Screenshot 2026-06-23 080304.png'
const WORKBOOK = 'C:\\Users\\RZHOU\\Downloads\\Supplier Word Association.xlsx'
const TOKEN_FILE = 'C:\\Users\\RZHOU\\.parsifal-web-ui\\.token'
const LOG_FILE = path.join(REPORT_ROOT, 'chat-run-log.jsonl')
const SUMMARY_FILE = path.join(REPORT_ROOT, 'summary.json')

const nowStamp = new Date().toISOString().replace(/[:.]/g, '-')

function ensureDir(dir) {
  mkdirSync(dir, { recursive: true })
}

function log(event) {
  appendFileSync(LOG_FILE, JSON.stringify({ ts: new Date().toISOString(), ...event }) + '\n', 'utf8')
}

function makeToken() {
  const secret = readFileSync(TOKEN_FILE, 'utf8').trim()
  const b64 = value => Buffer.from(JSON.stringify(value)).toString('base64url')
  const now = Math.floor(Date.now() / 1000)
  const header = b64({ alg: 'HS256', typ: 'JWT' })
  const body = b64({
    sub: USER.id,
    username: USER.username,
    role: USER.role,
    type: 'access',
    aud: 'parsifal-web-ui',
    iat: now,
    exp: now + 7200,
  })
  const sig = createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url')
  return `${header}.${body}.${sig}`
}

async function uploadFiles(token) {
  const form = new FormData()
  for (const filePath of [SCREENSHOT, WORKBOOK]) {
    const blob = await openAsBlob(filePath)
    form.append('file', blob, path.basename(filePath))
  }
  const res = await fetch(`${BASE_URL}/upload`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'X-Parsifal-Profile': PROFILE,
    },
    body: form,
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`upload failed ${res.status}: ${text}`)
  return JSON.parse(text).files
}

function buildPrompt(runNumber, outputDir) {
  return `Create a Power BI report for supplier suspend, billing TAT, suspend trend, region trend, and client breakout analysis.

Use the attached workbook as the word/category mapping and the attached screenshot as the requirements checklist.

Data source context:
Server Name: ME-VMDW01
Databases: PAS_DW, Relopricing_DW

Please create the actual Power BI PBIP/PBIR project in:
${outputDir}

Report name: Supplier Suspend Client Breakout ${runNumber}

Requirements:
- Build a practical report with pages for Executive Summary, Suspend Categories with Account Managers, Supplier Billing TAT, Suspend Trends, Region Trends, and Client Breakout.
- Use the warehouse tables where available; inspect schema first and use safe assumptions when exact joins need validation.
- Use the workbook's categories/word associations to classify suspend reasons.
- Include client-level breakout visuals and bill-level detail/drillthrough where possible.
- Validate the report and export a ZIP bundle if the tooling supports it.
- At the end, give the PBIP path, report folder path, ZIP path if created, and any assumptions or blockers.`
}

function contentBlocks(prompt, uploaded) {
  return [
    { type: 'text', text: prompt },
    ...uploaded.map(file => {
      const lower = file.name.toLowerCase()
      if (lower.endsWith('.png')) {
        return { type: 'image', name: file.name, path: file.path, media_type: 'image/png' }
      }
      return {
        type: 'file',
        name: file.name,
        path: file.path,
        media_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }
    }),
  ]
}

function approvalIsAllowed(command, outputDir, uploaded) {
  const text = String(command || '')
  if (!text.includes('execute_code')) return false
  const lower = text.toLowerCase()
  const destructive = [
    'remove-item',
    'rm -rf',
    'rmdir /s',
    'del /s',
    'git reset',
    'format ',
  ]
  if (destructive.some(pattern => lower.includes(pattern))) return false
  const allowedHints = [
    outputDir,
    REPORT_ROOT,
    WORKBOOK,
    SCREENSHOT,
    'ME-VMDW01',
    'PAS_DW',
    'Relopricing_DW',
    ...uploaded.map(file => file.path),
  ].map(value => String(value).toLowerCase())
  return allowedHints.some(hint => hint && lower.includes(hint))
}

function connect(token) {
  return io(`${BASE_URL}/chat-run`, {
    auth: { token },
    query: { profile: PROFILE },
    transports: ['websocket', 'polling'],
    reconnection: false,
    timeout: 30_000,
  })
}

async function runChat(runNumber) {
  const token = makeToken()
  const sessionId = `powerbi-report-${runNumber}-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`
  const outputDir = path.join(REPORT_ROOT, `Run ${runNumber} - ${nowStamp}`)
  ensureDir(outputDir)
  const uploaded = await uploadFiles(token)
  const prompt = buildPrompt(runNumber, outputDir)
  const input = contentBlocks(prompt, uploaded)
  const toolEvents = []
  let output = ''
  let approvalCount = 0
  let clarifyCount = 0

  log({ runNumber, sessionId, outputDir, phase: 'started', uploaded })

  return await new Promise((resolve) => {
    const socket = connect(token)
    let settled = false
    const finish = (status, extra = {}) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.removeAllListeners()
      socket.disconnect()
      const result = { runNumber, sessionId, outputDir, status, output, approvalCount, clarifyCount, toolEvents, ...extra }
      writeFileSync(path.join(outputDir, 'chat-result.json'), JSON.stringify(result, null, 2), 'utf8')
      log({ runNumber, sessionId, phase: 'finished', status, approvalCount, clarifyCount, error: extra.error || null })
      resolve(result)
    }

    const timer = setTimeout(() => finish('timeout', { error: 'run timed out' }), 1_200_000)

    socket.on('connect_error', err => finish('connect_error', { error: err.message }))
    socket.on('connect', () => {
      socket.emit('run', {
        session_id: sessionId,
        profile: PROFILE,
        source: 'cli',
        input,
        workspace: outputDir,
      })
    })
    socket.on('message.delta', event => {
      if (event?.session_id && event.session_id !== sessionId) return
      if (typeof event?.delta === 'string') output += event.delta
    })
    socket.on('tool.started', event => {
      if (event?.session_id && event.session_id !== sessionId) return
      toolEvents.push({
        event: 'tool.started',
        tool: event?.tool || event?.name || '',
        preview: event?.preview || '',
      })
      log({ runNumber, sessionId, phase: 'tool.started', tool: event?.tool || event?.name || '', preview: event?.preview || '' })
    })
    socket.on('tool.completed', event => {
      if (event?.session_id && event.session_id !== sessionId) return
      toolEvents.push({
        event: 'tool.completed',
        tool: event?.tool || event?.name || '',
        output: typeof event?.output === 'string' ? event.output.slice(0, 2000) : undefined,
        error: event?.error || null,
      })
      log({ runNumber, sessionId, phase: 'tool.completed', tool: event?.tool || event?.name || '', error: event?.error || null })
    })
    socket.on('approval.requested', event => {
      if (event?.session_id && event.session_id !== sessionId) return
      const approvalId = event?.approval_id
      const allowed = approvalIsAllowed(event?.command, outputDir, uploaded)
      const choice = allowed ? 'once' : 'deny'
      approvalCount += 1
      toolEvents.push({
        event: 'approval.requested',
        approval_id: approvalId,
        choice,
        command: String(event?.command || '').slice(0, 2000),
      })
      log({ runNumber, sessionId, phase: 'approval.requested', approval_id: approvalId, choice })
      if (approvalId) {
        socket.emit('approval.respond', { session_id: sessionId, approval_id: approvalId, choice })
      }
    })
    socket.on('approval.resolved', event => {
      if (event?.session_id && event.session_id !== sessionId) return
      log({ runNumber, sessionId, phase: 'approval.resolved', approval_id: event?.approval_id, resolved: event?.resolved, error: event?.error || null })
    })
    socket.on('clarify.requested', event => {
      if (event?.session_id && event.session_id !== sessionId) return
      clarifyCount += 1
      const clarifyId = event?.clarify_id
      toolEvents.push({
        event: 'clarify.requested',
        clarify_id: clarifyId,
        question: String(event?.question || '').slice(0, 1000),
      })
      log({ runNumber, sessionId, phase: 'clarify.requested', clarify_id: clarifyId })
      if (clarifyId) {
        socket.emit('clarify.respond', {
          session_id: sessionId,
          clarify_id: clarifyId,
          response: `Proceed with the best available assumptions. Create the report in ${outputDir}. Use ME-VMDW01, PAS_DW, and Relopricing_DW as the data source context.`,
        })
      }
    })
    socket.on('run.completed', event => {
      if (event?.session_id && event.session_id !== sessionId) return
      if (typeof event?.output === 'string' && event.output) output = event.output
      finish('completed', { finalEvent: event || null })
    })
    socket.on('run.failed', event => {
      if (event?.session_id && event.session_id !== sessionId) return
      finish('failed', { error: event?.error || 'run failed', finalEvent: event || null })
    })
  })
}

async function main() {
  ensureDir(REPORT_ROOT)
  writeFileSync(LOG_FILE, '', 'utf8')
  const results = []
  for (let i = 1; i <= 5; i += 1) {
    try {
      results.push(await runChat(i))
    } catch (error) {
      const failed = {
        runNumber: i,
        status: 'script_error',
        error: error instanceof Error ? error.message : String(error),
      }
      results.push(failed)
      log({ runNumber: i, phase: 'script_error', error: failed.error })
    }
  }
  writeFileSync(SUMMARY_FILE, JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2), 'utf8')
  log({ phase: 'all_done', summaryFile: SUMMARY_FILE })
}

main().catch(error => {
  ensureDir(REPORT_ROOT)
  log({ phase: 'fatal', error: error instanceof Error ? error.stack || error.message : String(error) })
  process.exit(1)
})
