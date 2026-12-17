import {
  fetchYoutubeCaptionsForSermonAction,
  pollMissingCaptionsAction,
} from '@/app/actions/sermon-ai-actions'

/**
 * Client-side continuation for the resumable caption/audio server actions.
 *
 * Every server action call is deliberately short so Vercel never kills it
 * mid-request. These loops stitch the bounded calls together, reporting chunk
 * progress between calls and stopping safely on no progress, a round cap, or
 * an aborted (unmounted) component.
 */

export type SermonCaptionFetchResult = Awaited<
  ReturnType<typeof fetchYoutubeCaptionsForSermonAction>
>

export const MAX_CAPTION_AUTO_ROUNDS = 45
const ROUND_GAP_MS = 120

export interface TranscriptChunkProgress {
  chunksDone?: number
  totalChunks?: number
  round: number
}

export interface PollCaptionsProgress extends TranscriptChunkProgress {
  activeSermonId?: string
  activeTitle?: string
  checked: number
  ready: number
  unavailable: number
}

export interface PollCaptionsRunResult {
  success: boolean
  checked: number
  ready: number
  waiting: number
  unavailable: number
  rounds: number
  sampleReason?: string
  warning?: string
  error?: string
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function runSermonTranscriptFetch(
  sermonId: string,
  options: {
    onProgress?: (progress: TranscriptChunkProgress) => void
    signal?: AbortSignal
    maxRounds?: number
  } = {}
): Promise<{ result: SermonCaptionFetchResult; rounds: number }> {
  const maxRounds = Math.max(1, options.maxRounds ?? MAX_CAPTION_AUTO_ROUNDS)
  let rounds = 1
  let result = await fetchYoutubeCaptionsForSermonAction(sermonId)

  while (true) {
    if (result.success || !result.inProgress) break

    options.onProgress?.({
      chunksDone: result.chunksDone,
      totalChunks: result.totalChunks,
      round: rounds,
    })

    if (rounds >= maxRounds || options.signal?.aborted) break
    await wait(ROUND_GAP_MS)
    if (options.signal?.aborted) break
    result = await fetchYoutubeCaptionsForSermonAction(sermonId)
    rounds += 1
  }

  return { result, rounds }
}

export async function runPollMissingCaptions(
  options: {
    onProgress?: (progress: PollCaptionsProgress) => void
    signal?: AbortSignal
    maxRounds?: number
  } = {}
): Promise<PollCaptionsRunResult> {
  const maxRounds = Math.max(1, options.maxRounds ?? MAX_CAPTION_AUTO_ROUNDS)
  const checkedIds = new Set<string>()
  const readyIds = new Set<string>()
  const unavailableIds = new Set<string>()
  let sampleReason: string | undefined
  let warning: string | undefined
  let rounds = 0
  let result = await pollMissingCaptionsAction()

  while (true) {
    rounds += 1
    if (!result.success) {
      return {
        success: false,
        checked: checkedIds.size,
        ready: readyIds.size,
        waiting: 0,
        unavailable: unavailableIds.size,
        rounds,
        error: result.error || 'Failed to check for captions.',
      }
    }

    for (const id of result.checkedIds ?? []) checkedIds.add(id)
    for (const id of result.readyIds ?? []) readyIds.add(id)
    for (const id of result.unavailableIds ?? []) unavailableIds.add(id)
    if (!sampleReason && result.sampleReason) sampleReason = result.sampleReason
    if (!warning && result.warning) warning = result.warning

    const progress: PollCaptionsProgress = {
      round: rounds,
      activeSermonId: result.activeSermonId,
      activeTitle: result.activeTitle,
      chunksDone: result.chunksDone,
      totalChunks: result.totalChunks,
      checked: checkedIds.size,
      ready: readyIds.size,
      unavailable: unavailableIds.size,
    }
    options.onProgress?.(progress)

    if (!result.hasMore) break
    if (rounds >= maxRounds || options.signal?.aborted) break
    await wait(ROUND_GAP_MS)
    if (options.signal?.aborted) break
    result = await pollMissingCaptionsAction()
  }

  const waiting = Array.from(checkedIds).filter(
    (id) => !readyIds.has(id) && !unavailableIds.has(id)
  ).length

  return {
    success: true,
    checked: checkedIds.size,
    ready: readyIds.size,
    waiting,
    unavailable: unavailableIds.size,
    rounds,
    ...(sampleReason ? { sampleReason } : {}),
    ...(warning ? { warning } : {}),
  }
}
