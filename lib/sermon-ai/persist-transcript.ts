import 'server-only'

import { sanityWriteClient } from '@/lib/sanity'
import { extractSermonThemes } from '@/lib/sermon-ai/provider'
import { getYoutubeVideoId, parseDurationToSeconds } from '@/lib/sermonUtils'
import type { ParsedTranscriptChunk, ParsedTranscriptResult } from '@/lib/sermon-ai/vtt'
import type {
  AiProviderPreference,
  SermonThemeWeight,
  SermonTranscriptSource,
  SermonVault,
} from '@/types'

/**
 * Single place that writes transcripts to Sanity.
 *
 * Both the dashboard action and the automated sync use these helpers, so a
 * caption fetch, an uploaded file and an audio transcription all produce the
 * same segment documents and the same sermon metadata.
 */

export const SANITY_TX_BATCH_SIZE = 50

export function cleanDocumentId(id: string): string {
  return id.replace(/^drafts\./, '').trim()
}

export function sanitizeSegmentIdPrefix(sermonId: string): string {
  return cleanDocumentId(sermonId).replace(/[^a-zA-Z0-9_-]/g, '_')
}

export function buildSanityThemes(themes: SermonThemeWeight[]): SermonThemeWeight[] {
  return themes.map((item, idx) => {
    const slugKey = item.theme
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '')
      .slice(0, 16)
    return {
      _key: `theme-${idx}-${slugKey || 'item'}`,
      theme: item.theme,
      weight: item.weight,
    }
  })
}

export function hasOnlyPlaceholderTopics(topics?: string[]): boolean {
  if (!Array.isArray(topics) || topics.length === 0) return true
  return topics.every((topic) => {
    const lower = topic.trim().toLowerCase()
    return lower === 'faith' || lower === 'sermon' || lower === ''
  })
}

export async function deleteSermonSegmentsForSermon(sermonId: string): Promise<number> {
  const cleanId = cleanDocumentId(sermonId)
  const segmentIds = await sanityWriteClient.fetch<string[]>(
    `*[_type == "sermonSegment" && (sermonId == $cleanId || sermonId == $rawId || sermon._ref == $cleanId || sermon._ref == $rawId)]._id`,
    { cleanId, rawId: sermonId }
  )

  if (!Array.isArray(segmentIds) || segmentIds.length === 0) {
    return 0
  }

  for (let i = 0; i < segmentIds.length; i += SANITY_TX_BATCH_SIZE) {
    const batch = segmentIds.slice(i, i + SANITY_TX_BATCH_SIZE)
    const tx = sanityWriteClient.transaction()
    for (const segId of batch) {
      tx.delete(segId)
    }
    await tx.commit()
  }

  return segmentIds.length
}

export async function writeSermonSegments(
  sermon: SermonVault,
  chunks: ParsedTranscriptChunk[]
): Promise<void> {
  const cleanId = cleanDocumentId(sermon._id)
  const isDraft = sermon._id.startsWith('drafts.')
  const idPrefix = sanitizeSegmentIdPrefix(sermon._id)
  const durationSeconds = sermon.durationSeconds ?? parseDurationToSeconds(sermon.duration)

  for (let i = 0; i < chunks.length; i += SANITY_TX_BATCH_SIZE) {
    const batch = chunks.slice(i, i + SANITY_TX_BATCH_SIZE)
    const tx = sanityWriteClient.transaction()

    for (const chunk of batch) {
      const segDocId = `sermonSegment-${idPrefix}-${String(chunk.segmentIndex).padStart(4, '0')}`
      tx.createOrReplace({
        _id: segDocId,
        _type: 'sermonSegment',
        sermon: {
          _type: 'reference',
          _ref: cleanId,
          ...(isDraft ? { _weak: true } : {}),
        },
        sermonId: cleanId,
        sermonTitle: sermon.title,
        ...(sermon.preacher ? { preacher: sermon.preacher } : {}),
        ...(sermon.series ? { series: sermon.series } : {}),
        ...(sermon.datePreached ? { datePreached: sermon.datePreached } : {}),
        ...(durationSeconds !== undefined ? { durationSeconds } : {}),
        isPublished: sermon.isPublished !== false,
        segmentIndex: chunk.segmentIndex,
        startSeconds: chunk.startSeconds,
        endSeconds: chunk.endSeconds,
        timestampLabel: chunk.timestampLabel,
        text: chunk.text,
      })
    }

    await tx.commit()
  }
}

/**
 * Replaces every segment for a sermon. Used while a transcription is still in
 * progress, so a resumed run never leaves half-written duplicates behind.
 */
export async function replaceSermonSegments(
  sermon: SermonVault,
  chunks: ParsedTranscriptChunk[]
): Promise<void> {
  await deleteSermonSegmentsForSermon(sermon._id)
  await writeSermonSegments(sermon, chunks)
}

/** Reads segments back so an interrupted transcription can continue. */
export async function readSermonTranscriptChunks(
  sermonId: string
): Promise<ParsedTranscriptChunk[]> {
  const cleanId = cleanDocumentId(sermonId)
  const rows = await sanityWriteClient.fetch<
    Array<{ startSeconds?: number; endSeconds?: number; text?: string; segmentIndex?: number }>
  >(
    `*[_type == "sermonSegment" && sermonId == $cleanId] | order(segmentIndex asc) {
      segmentIndex,
      startSeconds,
      endSeconds,
      text
    }`,
    { cleanId }
  )

  return (rows || [])
    .filter((row) => typeof row.text === 'string' && row.text.trim().length > 0)
    .map((row, index) => {
      const text = String(row.text)
      const startSeconds = Math.max(0, Math.round(Number(row.startSeconds) || 0))
      const words = text.trim().match(/\S+/g)
      return {
        segmentIndex: typeof row.segmentIndex === 'number' ? row.segmentIndex : index,
        startSeconds,
        endSeconds: Math.max(startSeconds, Math.round(Number(row.endSeconds) || startSeconds)),
        timestampLabel: formatChunkLabel(startSeconds),
        text,
        wordCount: words ? words.length : 0,
      }
    })
}

/**
 * Extracts themes and marks the sermon ready. Deliberately does not revalidate
 * routes, so it can run from cron jobs as well as server actions.
 */
export async function finalizeSermonTranscript(
  sermon: SermonVault,
  parsed: ParsedTranscriptResult,
  source: SermonTranscriptSource,
  preferred: AiProviderPreference = 'auto'
): Promise<{ aiThemes: SermonThemeWeight[]; wordCount: number; segmentCount: number }> {
  const extracted = await extractSermonThemes(
    {
      title: sermon.title,
      preacher: sermon.preacher,
      notes: sermon.notes,
      transcriptExcerpt: parsed.fullTextPreview,
    },
    preferred
  )
  const aiThemes = buildSanityThemes(extracted.themes)

  const extractedYoutubeId = !sermon.youtubeVideoId ? getYoutubeVideoId(sermon) : undefined
  const patchSet: Record<string, unknown> = {
    transcriptStatus: 'ready',
    transcriptSource: source,
    transcriptWordCount: parsed.wordCount,
    transcriptUpdatedAt: new Date().toISOString(),
    aiThemes,
    ...(extractedYoutubeId ? { youtubeVideoId: extractedYoutubeId } : {}),
  }

  if (extracted.topics?.length && hasOnlyPlaceholderTopics(sermon.topics)) {
    patchSet.topics = extracted.topics
  }

  if (
    extracted.scriptureReference &&
    (!sermon.scriptureReference || sermon.scriptureReference.trim() === 'Scripture Reference')
  ) {
    patchSet.scriptureReference = extracted.scriptureReference
  }

  await sanityWriteClient
    .patch(sermon._id)
    .set(patchSet)
    .unset(['transcriptChunkCursor', 'transcriptChunkTotal', 'transcriptAudioUrl'])
    .commit()

  return {
    aiThemes,
    wordCount: parsed.wordCount,
    segmentCount: parsed.chunks.length,
  }
}

function formatChunkLabel(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds || 0))
  const hours = Math.floor(safe / 3600)
  const minutes = Math.floor((safe % 3600) / 60)
  const secs = safe % 60
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
  }
  return `${minutes}:${String(secs).padStart(2, '0')}`
}
