import 'server-only'

import { sanityWriteClient } from '@/lib/sanity'
import { transcribeSermonAudio } from '@/lib/sermon-ai/audio-transcribe'
import {
  deleteSermonSegmentsForSermon,
  finalizeSermonTranscript,
  readSermonTranscriptChunks,
  replaceSermonSegments,
} from '@/lib/sermon-ai/persist-transcript'
import { MIN_TRANSCRIPT_WORDS, fetchYoutubeCaptionsForVideo } from '@/lib/sermon-ai/vtt'
import { getYoutubeVideoId, parseDurationToSeconds } from '@/lib/sermonUtils'
import type {
  AiProviderPreference,
  SermonTranscriptSource,
  SermonVault,
} from '@/types'

/**
 * Transcript enrichment orchestration.
 *
 * YouTube captions are tried first because they are free and human-authored.
 * When YouTube refuses the request — which is the normal case from a cloud host
 * — the podcast audio published with the same episode is transcribed instead,
 * so the pipeline never depends on YouTube's anti-bot decisions.
 */

export type TranscriptSermon = SermonVault

export interface EnrichmentResult {
  outcome: 'enriched' | 'partial' | 'unavailable' | 'skipped'
  source?: SermonTranscriptSource
  reason?: string
  wordCount?: number
  segmentCount?: number
  chunksDone?: number
  totalChunks?: number
}

export interface EnrichmentOptions {
  preferred?: AiProviderPreference
  /** Epoch milliseconds after which no new audio chunk is started. */
  deadlineMs?: number
  /** Hard cap for the optional YouTube caption attempt before audio fallback. */
  youtubeTimeoutMs?: number
  /** Podcast MP3 to use when the sermon document has not stored one yet. */
  audioUrl?: string
  /** Episode duration from the podcast feed, used to place chunk timestamps. */
  durationSeconds?: number
}

export async function enrichSermonTranscript(
  sermon: TranscriptSermon,
  options: EnrichmentOptions = {}
): Promise<EnrichmentResult> {
  const preferred = options.preferred ?? 'auto'

  // Resume an audio transcription directly: YouTube already failed for this
  // sermon, and retrying it every resume burns the time budget.
  const resumingAudio = (sermon.transcriptChunkCursor || 0) > 0
  if (!resumingAudio) {
    const caption = await tryYoutubeCaptions(sermon, preferred, options.youtubeTimeoutMs)
    if (caption.outcome === 'enriched') return caption
  }

  const audioUrl = options.audioUrl?.trim() || sermon.transcriptAudioUrl?.trim()
  if (!audioUrl) {
    return {
      outcome: 'unavailable',
      reason: 'This sermon has no podcast audio to transcribe.',
    }
  }

  return transcribeSermonFromAudio(sermon, audioUrl, {
    preferred,
    deadlineMs: options.deadlineMs,
    durationSeconds: options.durationSeconds,
  })
}

export async function tryYoutubeCaptions(
  sermon: TranscriptSermon,
  preferred: AiProviderPreference = 'auto',
  timeoutMs?: number
): Promise<EnrichmentResult> {
  const videoId = getYoutubeVideoId(sermon)
  if (!videoId) {
    return { outcome: 'skipped', reason: 'This sermon has no YouTube video.' }
  }

  const caption = await fetchYoutubeCaptionsForVideo(
    videoId,
    timeoutMs ? { timeoutMs } : undefined
  )
  if (!caption.ok) {
    return { outcome: 'unavailable', reason: caption.reason }
  }

  if (caption.parsed.wordCount < MIN_TRANSCRIPT_WORDS) {
    return {
      outcome: 'unavailable',
      reason: `YouTube returned only ${caption.parsed.wordCount} words, which is too short to be a transcript.`,
    }
  }

  await replaceSermonSegments(sermon, caption.parsed.chunks)
  const persisted = await finalizeSermonTranscript(
    sermon,
    caption.parsed,
    'youtube_captions',
    preferred
  )

  return {
    outcome: 'enriched',
    source: 'youtube_captions',
    wordCount: persisted.wordCount,
    segmentCount: persisted.segmentCount,
  }
}

/**
 * Transcribes the podcast MP3, resuming from the stored chunk cursor when a
 * previous run hit the function time budget or a provider rate limit.
 */
export async function transcribeSermonFromAudio(
  sermon: TranscriptSermon,
  audioUrl: string,
  options: {
    preferred?: AiProviderPreference
    deadlineMs?: number
    durationSeconds?: number
  } = {}
): Promise<EnrichmentResult> {
  const cursor = Math.max(0, Math.round(Number(sermon.transcriptChunkCursor) || 0))
  const accumulated = cursor > 0 ? await readSermonTranscriptChunks(sermon._id) : []
  const durationSeconds =
    options.durationSeconds ??
    sermon.durationSeconds ??
    parseDurationToSeconds(sermon.duration)

  if (cursor > 0 && accumulated.length === 0) {
    // Progress was lost; start clean rather than resume at an unknown offset.
    await sanityWriteClient
      .patch(sermon._id)
      .unset(['transcriptChunkCursor', 'transcriptChunkTotal', 'transcriptAudioUrl'])
      .commit()
    return transcribeSermonFromAudio(
      { ...sermon, transcriptChunkCursor: 0 },
      audioUrl,
      options
    )
  }

  const result = await transcribeSermonAudio(audioUrl, {
    durationSeconds,
    preferred: options.preferred,
    startChunk: cursor,
    accumulatedChunks: accumulated,
    deadlineMs: options.deadlineMs,
    onProgress: async ({ chunks, chunksDone, totalChunks }) => {
      await replaceSermonSegments(sermon, chunks)
      await sanityWriteClient
        .patch(sermon._id)
        .set({
          transcriptChunkCursor: chunksDone,
          transcriptChunkTotal: totalChunks,
          transcriptAudioUrl: audioUrl,
          transcriptStatus: 'waiting',
          ...(durationSeconds ? { durationSeconds } : {}),
        })
        .commit()
    },
  })

  if (result.status === 'complete') {
    if (result.parsed.wordCount < MIN_TRANSCRIPT_WORDS) {
      // Discard the unusable output so a later retry starts clean instead of
      // resuming at the end of a bad transcription.
      await deleteSermonSegmentsForSermon(sermon._id)
      await sanityWriteClient
        .patch(sermon._id)
        .unset(['transcriptChunkCursor', 'transcriptChunkTotal', 'transcriptAudioUrl'])
        .commit()
      return {
        outcome: 'unavailable',
        reason: `The audio transcript only produced ${result.parsed.wordCount} words.`,
      }
    }

    const persisted = await finalizeSermonTranscript(
      sermon,
      result.parsed,
      'audio_transcription',
      options.preferred
    )

    return {
      outcome: 'enriched',
      source: 'audio_transcription',
      wordCount: persisted.wordCount,
      segmentCount: persisted.segmentCount,
      chunksDone: result.chunksDone,
      totalChunks: result.totalChunks,
    }
  }

  if (result.status === 'partial' || (result.status === 'failed' && result.chunksDone > 0)) {
    return {
      outcome: 'partial',
      reason: result.reason,
      chunksDone: result.chunksDone,
      totalChunks: result.totalChunks,
    }
  }

  return {
    outcome: 'unavailable',
    reason: result.reason,
    chunksDone: result.chunksDone,
    totalChunks: result.totalChunks,
  }
}
