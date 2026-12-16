import 'server-only'

import { formatTimestamp } from '@/lib/sermonUtils'
import { resolveAiCredentials } from '@/lib/sermon-ai/provider'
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

const GEMINI_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent'
const OPENAI_TRANSCRIBE_ENDPOINT = 'https://api.openai.com/v1/audio/transcriptions'

/** Aim for ~10 minutes of audio per request, which keeps each provider call
 * comfortably inside the serverless function budget. */
const TARGET_CHUNK_SECONDS = 600
const MAX_CHUNK_BYTES = 9 * 1024 * 1024
const MIN_CHUNK_BYTES = 512 * 1024
const DEFAULT_BYTES_PER_SECOND = 48_000 / 8
const PREVIEW_MAX_CHARS = 3500

const PROBE_TIMEOUT_MS = 15_000
const RANGE_TIMEOUT_MS = 60_000
const TRANSCRIBE_TIMEOUT_MS = 50_000

const VTT_PROMPT = `Transcribe the speech in this audio file verbatim as WebVTT subtitles.

Rules:
- Return only the WebVTT file. The first line must be exactly: WEBVTT
- Include at least one cue every 5 to 15 seconds of audio.
- Timestamps must start at 00:00.000 and increase in order, matching the audio.
- Write the spoken words exactly as heard. Do not translate, summarise, correct grammar, or add commentary.
- Write [inaudible] for speech that cannot be understood.
- Never add scene descriptions, speaker notes, or metadata.`

export interface AudioChunkPlanItem {
  index: number
  startByte: number
  endByte: number
  offsetSeconds: number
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

  const total = Math.max(1, Math.ceil(contentLength / targetBytes))
  const plan: AudioChunkPlanItem[] = []

  for (let index = 0; index < total; index += 1) {
    const startByte = index * targetBytes
    const endByte = Math.min(contentLength - 1, startByte + targetBytes - 1)
    plan.push({
      index,
      startByte,
      endByte,
      offsetSeconds: (startByte / contentLength) * safeDuration,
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
    const isFirstChunkOfWork = index === startChunk
    if (!isFirstChunkOfWork && options.deadlineMs && Date.now() >= options.deadlineMs) {
      return {
        status: 'partial',
        chunksDone,
        totalChunks: plan.length,
        reason: 'Time budget reached; continuing on the next run.',
      }
    }

    try {
      const chunk = plan[index]
      const bytes = await fetchAudioRange(audioUrl, chunk.startByte, chunk.endByte)
      const pieces = await transcribeAudioBuffer(bytes, source.contentType, credentials, chunk.offsetSeconds)
      accumulated = mergeChunks(accumulated, pieces)
      chunksDone = index + 1
      await options.onProgress?.({
        chunks: accumulated,
        chunksDone,
        totalChunks: plan.length,
      })
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Audio transcription failed.'
      const retryable =
        err instanceof ProviderHttpError && (err.status === 429 || err.status >= 500)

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

async function fetchAudioRange(audioUrl: string, startByte: number, endByte: number): Promise<Buffer> {
  const res = await fetch(audioUrl, {
    headers: { Range: `bytes=${startByte}-${endByte}` },
    redirect: 'follow',
    cache: 'no-store',
    signal: AbortSignal.timeout(RANGE_TIMEOUT_MS),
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
  offsetSeconds: number
): Promise<ParsedTranscriptChunk[]> {
  if (credentials.provider === 'gemini') {
    return transcribeWithGemini(audio, contentType, credentials.apiKey, offsetSeconds)
  }
  return transcribeWithOpenAi(audio, contentType, credentials.apiKey, offsetSeconds)
}

async function transcribeWithGemini(
  audio: Buffer,
  contentType: string,
  apiKey: string,
  offsetSeconds: number
): Promise<ParsedTranscriptChunk[]> {
  const res = await fetch(GEMINI_ENDPOINT, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(TRANSCRIBE_TIMEOUT_MS),
    body: JSON.stringify({
      generationConfig: {
        temperature: 0,
        maxOutputTokens: 65536,
        // Transcription is mechanical; thinking only adds latency and can eat
        // the output budget before the subtitles are finished.
        thinkingConfig: { thinkingBudget: 0 },
      },
      contents: [
        {
          role: 'user',
          parts: [
            { inline_data: { mime_type: contentType, data: audio.toString('base64') } },
            { text: VTT_PROMPT },
          ],
        },
      ],
    }),
  })

  if (!res.ok) {
    throw new ProviderHttpError(res.status, await describeHttpFailure(res))
  }

  const payload = (await res.json().catch(() => null)) as
    | {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
        promptFeedback?: { blockReason?: string }
      }
    | null

  if (payload?.promptFeedback?.blockReason) {
    throw new Error(`Gemini refused the audio (${payload.promptFeedback.blockReason}).`)
  }

  const text =
    payload?.candidates?.[0]?.content?.parts
      ?.map((part) => part.text || '')
      .join('')
      .trim() || ''

  if (!text) {
    throw new ProviderHttpError(502, 'Gemini returned an empty transcription.')
  }

  const vtt = extractWebVtt(text)
  if (!vtt) {
    throw new ProviderHttpError(502, 'Gemini did not return WebVTT subtitles.')
  }

  return shiftChunks(parseCaptionTextToSegments(vtt).chunks, offsetSeconds)
}

async function transcribeWithOpenAi(
  audio: Buffer,
  contentType: string,
  apiKey: string,
  offsetSeconds: number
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
    signal: AbortSignal.timeout(TRANSCRIBE_TIMEOUT_MS),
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

function extractWebVtt(raw: string): string | null {
  const withoutFences = raw.replace(/```[a-z]*\s*/gi, '').replace(/```/g, '')
  const markerIndex = withoutFences.indexOf('WEBVTT')
  if (markerIndex === -1) {
    // Some responses omit the header but still contain cues.
    return /-->/.test(withoutFences) ? withoutFences.trim() : null
  }
  return withoutFences.slice(markerIndex).trim()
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
