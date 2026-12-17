import 'server-only'

import { formatTimestamp } from '@/lib/sermonUtils'
import { resolveAiCredentials } from '@/lib/sermon-ai/provider'
import { geminiGenerateContentUrl, getGeminiTranscribeModel } from '@/lib/sermon-ai/gemini'
import {
  parseCaptionTextToSegments,
  type ParsedTranscriptChunk,
  type ParsedTranscriptResult,
} from '@/lib/sermon-ai/vtt'
import type { AiProviderPreference } from '@/types'

/**
 * Audio transcription fallback.
 *
 * YouTube refuses caption downloads from cloud IP ranges, so a sermon can fail
 * caption enrichment even though its audio is publicly available. The podcast
 * RSS feed already publishes a direct MP3 for every episode, so this module
 * transcribes that audio with the AI provider that is already configured for
 * theme extraction — no extra vendor and no extra key.
 *
 * Audio is streamed in byte ranges instead of being downloaded whole, which
 * keeps every provider request under its size limit without needing ffmpeg.
 */

const OPENAI_TRANSCRIBE_ENDPOINT = 'https://api.openai.com/v1/audio/transcriptions'

/** Aim for ~5 minutes / 3 MB per request: small enough that each provider call
 * finishes well inside a 30s action budget so progress is saved every round. */
const TARGET_CHUNK_SECONDS = 300
const MAX_CHUNK_BYTES = 3 * 1024 * 1024
const MIN_CHUNK_BYTES = 512 * 1024
const DEFAULT_BYTES_PER_SECOND = 48_000 / 8
const PREVIEW_MAX_CHARS = 3500

const PROBE_TIMEOUT_MS = 15_000
const RANGE_TIMEOUT_MS = 60_000
const TRANSCRIBE_TIMEOUT_MS = 50_000
/** Below this much remaining budget a new chunk is not started. */
const MIN_CHUNK_BUDGET_MS = 8_000

/** Word timings are grouped into caption-sized cues before being chunked. */
const MAX_CUE_SECONDS = 12
const MIN_CUE_WORDS = 6

export interface AudioChunkPlanItem {
  index: number
  startByte: number
  endByte: number
  offsetSeconds: number
  /** Length of this chunk in seconds, used when a provider omits timings. */
  chunkSeconds: number
}

export interface AudioSourceInfo {
  contentLength: number
  contentType: string
}

export type AudioTranscriptionOutcome =
  | {
      status: 'complete'
      parsed: ParsedTranscriptResult
      chunksDone: number
      totalChunks: number
    }
  | {
      status: 'partial' | 'failed'
      chunksDone: number
      totalChunks: number
      reason: string
    }

export interface AudioTranscriptionOptions {
  durationSeconds?: number
  preferred?: AiProviderPreference
  /** Chunk index to resume from (0 for a fresh run). */
  startChunk?: number
  /** Chunks already stored from earlier runs, so they are not re-transcribed. */
  accumulatedChunks?: ParsedTranscriptChunk[]
  /** Epoch milliseconds after which no new chunk is started. */
  deadlineMs?: number
  /** Called after every chunk so the caller can persist incremental progress. */
  onProgress?: (progress: {
    chunks: ParsedTranscriptChunk[]
    chunksDone: number
    totalChunks: number
  }) => Promise<void>
}

class ProviderHttpError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** Reads the real file size behind redirecting podcast URLs. */
export async function probeAudioSource(audioUrl: string): Promise<AudioSourceInfo | null> {
  try {
    const head = await fetch(audioUrl, {
      method: 'HEAD',
      redirect: 'follow',
      cache: 'no-store',
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    })
    if (head.ok) {
      const length = Number(head.headers.get('content-length') || 0)
      if (Number.isFinite(length) && length > 0) {
        return {
          contentLength: length,
          contentType: normalizeAudioMime(head.headers.get('content-type')),
        }
      }
    }
  } catch {
    // Some CDNs reject HEAD; fall through to a ranged GET.
  }

  try {
    const ranged = await fetch(audioUrl, {
      headers: { Range: 'bytes=0-1' },
      redirect: 'follow',
      cache: 'no-store',
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    })
    const contentRange = ranged.headers.get('content-range') || ''
    const total = Number(contentRange.split('/')[1] || 0)
    await ranged.body?.cancel()
    if (Number.isFinite(total) && total > 0) {
      return {
        contentLength: total,
        contentType: normalizeAudioMime(ranged.headers.get('content-type')),
      }
    }
  } catch {
    // Not reachable.
  }

  return null
}

/** Splits the file into byte ranges sized for one transcription request. */
export function planAudioChunks(contentLength: number, durationSeconds?: number): AudioChunkPlanItem[] {
  if (!Number.isFinite(contentLength) || contentLength <= 0) return []

  const safeDuration =
    durationSeconds && Number.isFinite(durationSeconds) && durationSeconds > 0
      ? durationSeconds
      : contentLength / DEFAULT_BYTES_PER_SECOND

  const bytesPerSecond = contentLength / safeDuration
  const targetBytes = clamp(
    Math.round(bytesPerSecond * TARGET_CHUNK_SECONDS),
    MIN_CHUNK_BYTES,
    MAX_CHUNK_BYTES
  )

  // Round rather than ceil so the final chunk is not a tiny leftover slice
  // (ceil(6.0000006) produced a 7th request for 2 bytes), but never round
  // below the number of chunks needed to stay under MAX_CHUNK_BYTES.
  const total = Math.max(
    Math.round(contentLength / targetBytes),
    Math.ceil(contentLength / MAX_CHUNK_BYTES),
    1
  )
  const evenBytes = Math.min(MAX_CHUNK_BYTES, Math.ceil(contentLength / total))
  const plan: AudioChunkPlanItem[] = []

  for (let index = 0; index < total; index += 1) {
    const startByte = index * evenBytes
    const endByte = Math.min(contentLength - 1, startByte + evenBytes - 1)
    plan.push({
      index,
      startByte,
      endByte,
      offsetSeconds: (startByte / contentLength) * safeDuration,
      chunkSeconds: ((endByte - startByte + 1) / contentLength) * safeDuration,
    })
  }

  return plan
}

/**
 * Transcribes the audio in resumable chunks.
 *
 * Returns `partial` when the caller's deadline is reached or a provider rate
 * limit hits, so the next sync run resumes at `chunksDone` instead of starting
 * over.
 */
export async function transcribeSermonAudio(
  audioUrl: string,
  options: AudioTranscriptionOptions = {}
): Promise<AudioTranscriptionOutcome> {
  const credentials = await resolveAiCredentials(options.preferred ?? 'auto')
  if (!credentials) {
    return {
      status: 'failed',
      chunksDone: options.startChunk ?? 0,
      totalChunks: 0,
      reason: 'No AI provider key is configured for transcription.',
    }
  }

  const source = await probeAudioSource(audioUrl)
  if (!source) {
    return {
      status: 'failed',
      chunksDone: options.startChunk ?? 0,
      totalChunks: 0,
      reason: 'The podcast audio file could not be reached.',
    }
  }

  const plan = planAudioChunks(source.contentLength, options.durationSeconds)
  if (plan.length === 0) {
    return {
      status: 'failed',
      chunksDone: 0,
      totalChunks: 0,
      reason: 'The podcast audio file is empty.',
    }
  }

  const startChunk = Math.max(0, Math.round(options.startChunk ?? 0))
  let accumulated = [...(options.accumulatedChunks ?? [])]
  if (startChunk >= plan.length) {
    if (accumulated.length > 0) {
      return {
        status: 'complete',
        parsed: buildTranscriptResult(accumulated),
        chunksDone: plan.length,
        totalChunks: plan.length,
      }
    }
    return {
      status: 'failed',
      chunksDone: 0,
      totalChunks: plan.length,
      reason: 'The stored transcription cursor is past the end of the audio.',
    }
  }
  let chunksDone = startChunk
  let lastError = ''

  for (let index = startChunk; index < plan.length; index += 1) {
    // Never start a chunk that cannot finish inside the caller's time budget:
    // a serverless function killed mid-request loses the whole run.
    if (options.deadlineMs) {
      const remainingMs = options.deadlineMs - Date.now()
      if (remainingMs <= 0 || remainingMs < MIN_CHUNK_BUDGET_MS) {
        return {
          status: 'partial',
          chunksDone,
          totalChunks: plan.length,
          reason: 'Time budget reached; continuing on the next run.',
        }
      }
    }

    // Abort the provider request when the budget runs out so the function
    // returns a resumable partial result instead of being killed by the host.
    const chunkTimeoutMs = options.deadlineMs
      ? Math.max(
          1_000,
          Math.min(TRANSCRIBE_TIMEOUT_MS, options.deadlineMs - Date.now())
        )
      : TRANSCRIBE_TIMEOUT_MS

    try {
      const chunk = plan[index]
      const bytes = await fetchAudioRange(audioUrl, chunk.startByte, chunk.endByte, chunkTimeoutMs)
      const pieces = await transcribeAudioBuffer(
        bytes,
        source.contentType,
        credentials,
        chunk.offsetSeconds,
        chunk.chunkSeconds,
        chunkTimeoutMs
      )
      accumulated = mergeChunks(accumulated, pieces)
      chunksDone = index + 1
      // Re-index before persisting. Each provider call numbers its own chunks
      // from 0, so saving raw pieces would overwrite earlier segment documents
      // and silently drop everything except the last chunk from the transcript.
      const normalized = buildTranscriptResult(accumulated)
      accumulated = normalized.chunks
      await options.onProgress?.({
        chunks: normalized.chunks,
        chunksDone,
        totalChunks: plan.length,
      })
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Audio transcription failed.'
      // Timeouts and network failures are transient; only a definite HTTP 4xx
      // rejection (bad key, unsupported model) should leave the retry queue.
      const isHttpRejection = err instanceof ProviderHttpError
      const retryable =
        !isHttpRejection || err.status === 429 || err.status >= 500

      return {
        status: retryable ? 'partial' : 'failed',
        chunksDone,
        totalChunks: plan.length,
        reason: lastError,
      }
    }
  }

  return {
    status: 'complete',
    parsed: buildTranscriptResult(accumulated),
    chunksDone,
    totalChunks: plan.length,
  }
}

async function fetchAudioRange(
  audioUrl: string,
  startByte: number,
  endByte: number,
  timeoutMs: number = RANGE_TIMEOUT_MS
): Promise<Buffer> {
  const res = await fetch(audioUrl, {
    headers: { Range: `bytes=${startByte}-${endByte}` },
    redirect: 'follow',
    cache: 'no-store',
    signal: AbortSignal.timeout(Math.min(RANGE_TIMEOUT_MS, timeoutMs)),
  })

  if (!res.ok && res.status !== 206) {
    throw new Error(`Audio range request failed with HTTP ${res.status}.`)
  }

  const expected = endByte - startByte + 1
  const buffer = Buffer.from(await res.arrayBuffer())

  // Some CDNs ignore Range and stream the entire file. Refuse that, otherwise a
  // transcription request would silently blow the provider's size limit.
  if (buffer.length > expected * 1.25) {
    throw new Error('The podcast host returned the whole file instead of the requested range.')
  }

  return buffer
}

async function transcribeAudioBuffer(
  audio: Buffer,
  contentType: string,
  credentials: { provider: 'gemini' | 'openai'; apiKey: string },
  offsetSeconds: number,
  chunkSeconds: number,
  timeoutMs: number
): Promise<ParsedTranscriptChunk[]> {
  if (credentials.provider === 'gemini') {
    return transcribeWithGemini(
      audio,
      contentType,
      credentials.apiKey,
      offsetSeconds,
      chunkSeconds,
      timeoutMs
    )
  }
  return transcribeWithOpenAi(audio, contentType, credentials.apiKey, offsetSeconds, timeoutMs)
}

interface TranscriptionWord {
  text: string
  startSeconds: number
  endSeconds: number
}

interface TranscriptionCue {
  startSeconds: number
  endSeconds: number
  lines: string[]
}

interface GeminiTranscriptionPart {
  audioTranscription?: {
    text?: string
    words?: Array<{ word?: string; startOffset?: string; endOffset?: string }>
  }
}

interface GeminiTranscriptionPayload {
  candidates?: Array<{ content?: { parts?: GeminiTranscriptionPart[] } }>
  promptFeedback?: { blockReason?: string }
}

async function transcribeWithGemini(
  audio: Buffer,
  contentType: string,
  apiKey: string,
  offsetSeconds: number,
  chunkSeconds: number,
  timeoutMs: number
): Promise<ParsedTranscriptChunk[]> {
  const model = getGeminiTranscribeModel()
  const res = await fetch(geminiGenerateContentUrl(model), {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                mimeType: contentType,
                data: audio.toString('base64'),
              },
            },
          ],
        },
      ],
      generationConfig: {
        // Dedicated speech-to-text model: no prompt and no thinking budget,
        // plus word timings so each saved segment deep-links into playback.
        audioTranscriptionConfig: {
          languageCodes: ['en-US'],
          wordTimestamp: true,
        },
      },
    }),
  })

  if (!res.ok) {
    throw new ProviderHttpError(res.status, await describeTranscriptionFailure(res, model))
  }

  const payload = (await res.json().catch(() => null)) as GeminiTranscriptionPayload | null

  if (payload?.promptFeedback?.blockReason) {
    throw new Error(`Gemini refused the audio (${payload.promptFeedback.blockReason}).`)
  }

  const parts = payload?.candidates?.[0]?.content?.parts
  const words = collectTranscriptionWords(parts)
  const text = (parts ?? [])
    .map((part) => part.audioTranscription?.text || '')
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()

  if (words.length === 0 && !text) {
    throw new ProviderHttpError(502, 'Gemini returned an empty transcription.')
  }

  const cues =
    words.length > 0 ? groupWordsIntoCues(words) : distributeTextIntoCues(text, chunkSeconds)
  if (cues.length === 0) {
    throw new ProviderHttpError(502, 'Gemini returned no usable transcript text.')
  }

  return shiftCuesToChunks(cues, offsetSeconds)
}

function collectTranscriptionWords(parts?: GeminiTranscriptionPart[]): TranscriptionWord[] {
  const words: TranscriptionWord[] = []
  for (const part of parts ?? []) {
    for (const word of part.audioTranscription?.words ?? []) {
      const text = (word.word || '').trim()
      const startSeconds = parseOffsetSeconds(word.startOffset)
      const endSeconds = parseOffsetSeconds(word.endOffset)
      if (!text || startSeconds === null || endSeconds === null) continue
      words.push({
        text,
        startSeconds,
        endSeconds: Math.max(startSeconds, endSeconds),
      })
    }
  }
  return words.sort((a, b) => a.startSeconds - b.startSeconds)
}

/** Reads Gemini offsets such as "12.340s" (the API always appends the unit). */
function parseOffsetSeconds(value?: string): number | null {
  if (!value) return null
  const match = value.trim().match(/^(\d+(?:\.\d+)?)\s*s?$/i)
  if (!match) return null
  const seconds = Number(match[1])
  return Number.isFinite(seconds) ? seconds : null
}

function groupWordsIntoCues(words: TranscriptionWord[]): TranscriptionCue[] {
  const cues: TranscriptionCue[] = []
  let current: TranscriptionWord[] = []

  const flush = () => {
    if (current.length === 0) return
    cues.push({
      startSeconds: current[0].startSeconds,
      endSeconds: current[current.length - 1].endSeconds,
      lines: [current.map((word) => word.text).join(' ')],
    })
    current = []
  }

  for (const word of words) {
    if (current.length > 0) {
      const first = current[0]
      const previous = current[current.length - 1]
      const endsSentence = /[.!?]["')\]]?$/.test(previous.text)
      if (
        word.endSeconds - first.startSeconds > MAX_CUE_SECONDS ||
        (endsSentence && current.length >= MIN_CUE_WORDS)
      ) {
        flush()
      }
    }
    current.push(word)
  }
  flush()
  return cues
}

/** Used when a provider returns text without word timings. */
function distributeTextIntoCues(text: string, chunkSeconds: number): TranscriptionCue[] {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return []

  const sentences = clean.match(/[^.!?]+[.!?]*/g) ?? [clean]
  const totalWords = countWords(clean) || sentences.length
  const safeSeconds = Math.max(1, chunkSeconds)
  const cues: TranscriptionCue[] = []
  let elapsed = 0

  for (const sentence of sentences) {
    const words = countWords(sentence)
    if (words === 0) continue
    const duration = Math.max(1, (words / totalWords) * safeSeconds)
    cues.push({
      startSeconds: elapsed,
      endSeconds: Math.min(safeSeconds, elapsed + duration),
      lines: [sentence.trim()],
    })
    elapsed += duration
  }

  return cues
}

async function transcribeWithOpenAi(
  audio: Buffer,
  contentType: string,
  apiKey: string,
  offsetSeconds: number,
  timeoutMs: number = TRANSCRIBE_TIMEOUT_MS
): Promise<ParsedTranscriptChunk[]> {
  const form = new FormData()
  form.append('file', new Blob([new Uint8Array(audio)], { type: contentType }), 'sermon-chunk.mp3')
  form.append('model', 'whisper-1')
  form.append('response_format', 'verbose_json')
  form.append('timestamp_granularities[]', 'segment')

  const res = await fetch(OPENAI_TRANSCRIBE_ENDPOINT, {
    method: 'POST',
    headers: { authorization: `Bearer ${apiKey}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs),
    body: form,
  })

  if (!res.ok) {
    throw new ProviderHttpError(res.status, await describeHttpFailure(res))
  }

  const payload = (await res.json().catch(() => null)) as
    | { segments?: Array<{ start?: number; end?: number; text?: string }>; text?: string }
    | null

  const segments = payload?.segments ?? []
  if (segments.length === 0) {
    const plain = (payload?.text || '').trim()
    if (!plain) throw new ProviderHttpError(502, 'Whisper returned an empty transcription.')
    return shiftCuesToChunks([{ startSeconds: 0, endSeconds: 0, lines: [plain] }], offsetSeconds)
  }

  return shiftCuesToChunks(
    segments.map((segment) => ({
      startSeconds: Math.max(0, Number(segment.start) || 0),
      endSeconds: Math.max(0, Number(segment.end) || 0),
      lines: [String(segment.text || '').trim()],
    })),
    offsetSeconds
  )
}

/** Converts raw cue text into the same 300-word chunks YouTube captions produce. */
function shiftCuesToChunks(
  cues: Array<{ startSeconds: number; endSeconds: number; lines: string[] }>,
  offsetSeconds: number
): ParsedTranscriptChunk[] {
  const vttLines = ['WEBVTT', '']
  for (const cue of cues) {
    if (!cue.lines.join(' ').trim()) continue
    vttLines.push(`${formatVttTimestamp(cue.startSeconds)} --> ${formatVttTimestamp(cue.endSeconds)}`)
    vttLines.push(...cue.lines)
    vttLines.push('')
  }

  const parsed = parseCaptionTextToSegments(vttLines.join('\n'))
  return shiftChunks(parsed.chunks, offsetSeconds)
}

function shiftChunks(chunks: ParsedTranscriptChunk[], offsetSeconds: number): ParsedTranscriptChunk[] {
  if (!offsetSeconds) return chunks
  return chunks.map((chunk) => {
    const startSeconds = Math.max(0, Math.round(chunk.startSeconds + offsetSeconds))
    return {
      ...chunk,
      startSeconds,
      endSeconds: Math.max(startSeconds, Math.round(chunk.endSeconds + offsetSeconds)),
      timestampLabel: formatTimestamp(startSeconds),
    }
  })
}

function mergeChunks(
  base: ParsedTranscriptChunk[],
  next: ParsedTranscriptChunk[]
): ParsedTranscriptChunk[] {
  // De-duplicate by start time so a resumed run cannot store the same audio twice.
  const byStart = new Map<number, ParsedTranscriptChunk>()
  for (const chunk of [...base, ...next]) {
    byStart.set(chunk.startSeconds, chunk)
  }
  return Array.from(byStart.values()).sort((a, b) => a.startSeconds - b.startSeconds)
}

/** Normalises ordering, indexes, word counts and preview for storage. */
export function buildTranscriptResult(chunks: ParsedTranscriptChunk[]): ParsedTranscriptResult {
  const ordered = [...chunks]
    .sort((a, b) => a.startSeconds - b.startSeconds)
    .map((chunk, index) => ({
      ...chunk,
      segmentIndex: index,
      timestampLabel: formatTimestamp(chunk.startSeconds),
      wordCount: countWords(chunk.text),
    }))

  const wordCount = ordered.reduce((sum, chunk) => sum + chunk.wordCount, 0)
  const joined = ordered
    .map((chunk) => chunk.text)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()

  const fullTextPreview =
    joined.length <= PREVIEW_MAX_CHARS
      ? joined
      : `${joined.slice(0, PREVIEW_MAX_CHARS).replace(/\s+\S*$/, '')}…`

  return { wordCount, chunks: ordered, fullTextPreview }
}

function formatVttTimestamp(seconds: number): string {
  const safe = Math.max(0, seconds || 0)
  const hours = Math.floor(safe / 3600)
  const minutes = Math.floor((safe % 3600) / 60)
  const secs = Math.floor(safe % 60)
  const millis = Math.round((safe - Math.floor(safe)) * 1000)
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(
    secs
  ).padStart(2, '0')}.${String(Math.min(999, millis)).padStart(3, '0')}`
}

async function describeHttpFailure(res: Response): Promise<string> {
  const body = await res.text().catch(() => '')
  const detail = body.replace(/\s+/g, ' ').slice(0, 240)
  return `Transcription provider returned HTTP ${res.status}${detail ? `: ${detail}` : ''}.`
}

async function describeTranscriptionFailure(res: Response, model: string): Promise<string> {
  const body = await res.text().catch(() => '')
  const detail = body.replace(/\s+/g, ' ').slice(0, 240)

  // Google retires model IDs on a schedule; make that failure self-explanatory.
  if (
    res.status === 404 ||
    /not found|not supported|no longer available|does not exist/i.test(detail)
  ) {
    return `Gemini model "${model}" is unavailable (HTTP ${res.status}). Set GEMINI_TRANSCRIBE_MODEL to a current speech-to-text model.${detail ? ` ${detail}` : ''}`
  }

  return `Transcription provider returned HTTP ${res.status}${detail ? `: ${detail}` : ''}.`
}

function normalizeAudioMime(value: string | null): string {
  const mime = (value || '').split(';')[0].trim().toLowerCase()
  if (mime.startsWith('audio/')) return mime
  if (mime === 'application/octet-stream' || !mime) return 'audio/mpeg'
  return mime
}

function countWords(text: string): number {
  const matches = text.trim().match(/\S+/g)
  return matches ? matches.length : 0
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, Math.round(value)))
}
