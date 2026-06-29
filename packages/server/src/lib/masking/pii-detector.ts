import { existsSync } from 'node:fs'
import { spawn } from 'node:child_process'
import type { MaskKind } from './types'

export interface DetectorStatus {
  provisioned: boolean
  binaryPath: string | null
  modelPath: string | null
  note: string
}

export interface RegexDetection {
  source: 'regex'
  kind: string
  value: string
  start: number
  end: number
}

export interface PrivacyFilterDetection {
  source: 'privacy-filter'
  kind: string
  value: string
  start: number
  end: number
  score: number
}

export type Detection = RegexDetection | PrivacyFilterDetection

interface MatchCandidate {
  source: 'regex'
  kind: string
  value: string
  start: number
  end: number
}

export function detectorStatus(): DetectorStatus {
  const bin = process.env.PARSIFAL_PF_BIN ?? null
  const model = process.env.PARSIFAL_PF_MODEL ?? null
  if (!bin || !model) {
    return {
      provisioned: false,
      binaryPath: bin,
      modelPath: model,
      note: 'Privacy filter not provisioned: set PARSIFAL_PF_BIN and PARSIFAL_PF_MODEL.',
    }
  }
  if (!existsSync(bin) || !existsSync(model)) {
    return {
      provisioned: false,
      binaryPath: bin,
      modelPath: model,
      note: 'Privacy filter not provisioned: configured paths do not exist.',
    }
  }
  return {
    provisioned: true,
    binaryPath: bin,
    modelPath: model,
    note: 'Privacy filter provisioned.',
  }
}

function collectRegexMatches(text: string, pattern: RegExp, kind: string): MatchCandidate[] {
  const matches: MatchCandidate[] = []
  const cloned = new RegExp(pattern.source, pattern.flags.replace('g', '') + 'g')
  let m: RegExpExecArray | null
  while ((m = cloned.exec(text)) != null) {
    matches.push({
      source: 'regex',
      kind,
      value: m[0],
      start: m.index,
      end: m.index + m[0].length,
    })
    if (m[0].length === 0) cloned.lastIndex++
  }
  return matches
}

function labelToMaskKind(label: string): MaskKind {
  switch (label) {
    case 'private_person': return 'person'
    case 'private_email': return 'email'
    default: return 'generic'
  }
}

export function regexPiiFloor(text: string): RegexDetection[] {
  const email = collectRegexMatches(text, /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, 'email')
  const phone = collectRegexMatches(text, /\+?\d{1,3}[-.\s]?(?:\(\d{1,4}\)|\d{1,4})[-.\s]?\d{3,4}[-.\s]?\d{3,4}/g, 'generic')
  const creditCard = collectRegexMatches(text, /\b\d{4}[-.\s]?\d{4}[-.\s]?\d{4}[-.\s]?\d{1,4}\b/g, 'generic')
  const iban = collectRegexMatches(text, /\b[A-Z]{2}\d{2}[A-Z0-9]{4,30}\b/g, 'generic')

  const all = [...email, ...phone, ...creditCard, ...iban]
  all.sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start
    return b.end - a.end
  })

  const nonOverlapping: RegexDetection[] = []
  let lastEnd = -1
  for (const m of all) {
    if (m.start >= lastEnd) {
      nonOverlapping.push(m)
      lastEnd = m.end
    }
  }
  return nonOverlapping
}

/**
 * Real pf-cli output: a JSON array of detected entities, one object each.
 *   pf-cli --classify <model.gguf> <threshold> cpu   (raw text on stdin)
 *
 * Example stdout:
 *   [
 *    {"entity_group": "private_person", "start": 66, "end": 79, "score": 1.0, "text": "Sarah Boateng"},
 *    {"entity_group": "account_number", "start": 91, "end": 113, "score": 0.98, "text": "GB82..."}
 *   ]
 *
 * Cold start (model load + inference) on CPU runs ~10-15s for short text, so the
 * spawn timeout defaults to 30s (override with PARSIFAL_PF_TIMEOUT_MS).
 */
interface PfCliEntity {
  entity_group?: unknown
  start?: unknown
  end?: unknown
  score?: unknown
  text?: unknown
}

export async function privacyFilterDetect(text: string): Promise<PrivacyFilterDetection[]> {
  const status = detectorStatus()
  if (!status.provisioned) return []

  const bin = status.binaryPath!
  const model = status.modelPath!
  const threshold = process.env.PARSIFAL_PF_THRESHOLD ?? '0.5'
  const timeoutMs = Number(process.env.PARSIFAL_PF_TIMEOUT_MS ?? '30000') || 30000
  const { promise, resolve } = Promise.withResolvers<PrivacyFilterDetection[]>()

  const child = spawn(bin, ['--classify', model, threshold, 'cpu'], {
    stdio: ['pipe', 'pipe', 'pipe'],
  })

  const timeout = setTimeout(() => {
    child.kill('SIGTERM')
    resolve([])
  }, timeoutMs)

  const stdoutChunks: Buffer[] = []

  child.stdin?.write(text)
  child.stdin?.end()

  child.stdout?.on('data', (chunk: Buffer) => stdoutChunks.push(chunk))

  child.on('error', () => {
    clearTimeout(timeout)
    resolve([])
  })

  child.on('close', () => {
    clearTimeout(timeout)
    const raw = Buffer.concat(stdoutChunks).toString('utf-8').trim()
    if (!raw) return resolve([])
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      return resolve([])
    }
    if (!Array.isArray(parsed)) return resolve([])
    const detections: PrivacyFilterDetection[] = []
    for (const item of parsed as PfCliEntity[]) {
      if (item == null || typeof item !== 'object') continue
      const label = typeof item.entity_group === 'string' ? item.entity_group : ''
      const value = typeof item.text === 'string' ? item.text : ''
      const start = Number(item.start)
      const end = Number(item.end)
      const score = Number(item.score)
      if (!label || !value) continue
      if (Number.isNaN(start) || Number.isNaN(end) || Number.isNaN(score)) continue
      detections.push({
        source: 'privacy-filter',
        kind: labelToMaskKind(label),
        value,
        start,
        end,
        score,
      })
    }
    resolve(detections)
  })

  try {
    return await promise
  } catch {
    return []
  }
}

export async function detectAll(text: string): Promise<{ detections: Detection[]; fromDictionary: never }> {
  const regex = regexPiiFloor(text)
  const privacy = await privacyFilterDetect(text)
  return { detections: [...regex, ...privacy], fromDictionary: undefined as never }
}
