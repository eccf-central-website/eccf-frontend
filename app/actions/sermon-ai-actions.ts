'use server'

import { revalidatePath } from 'next/cache'
import { getSession } from '@/lib/dashboard/auth'
import { canAccessSermons, requirePermission } from '@/lib/dashboard/rbac'
import { encrypt } from '@/lib/encryption'
import { SERMON_BY_ID_QUERY } from '@/lib/queries'
import { sanityPrivateClient, sanityWriteClient } from '@/lib/sanity'
import { DEFAULT_AI_SEARCH_CONFIG, mergeAiSearchConfig } from '@/lib/sermon-ai/defaults'
import { invalidatePublicAiConfigCache } from '@/lib/sermon-ai/finder'
import {
  extractSermonThemes,
  getAiSecretStatus,
  invalidateAiCredentialsCache,
} from '@/lib/sermon-ai/provider'
import { clearHotFinderCache } from '@/lib/sermon-ai/rate-limit'
import {
  MIN_TRANSCRIPT_WORDS,
  fetchYoutubeCaptionsForVideo,
  parseCaptionTextToSegments,
  type ParsedTranscriptResult,
} from '@/lib/sermon-ai/vtt'
import {
  buildSanityThemes,
  cleanDocumentId,
  deleteSermonSegmentsForSermon,
  finalizeSermonTranscript,
  replaceSermonSegments,
  SANITY_TX_BATCH_SIZE,
} from '@/lib/sermon-ai/persist-transcript'
import {
  enrichSermonTranscript,
  transcribeSermonFromAudio,
  type TranscriptSermon,
} from '@/lib/sermon-ai/transcript-pipeline'
import { resolvePodcastAudio } from '@/lib/sermonSync'
import {
  getYoutubeVideoId,
  parseDurationToSeconds,
  slugifySermonTitle,
} from '@/lib/sermonUtils'
import type {
  AiProviderPreference,
  AiSearchCacheStats,
  AiSearchConfig,
  AiSearchSecretStatus,
  SermonThemeWeight,
  SermonTranscriptSource,
  SermonTranscriptStatus,
  SermonVault,
} from '@/types'

const MAX_CAPTION_FILE_BYTES = 2 * 1024 * 1024 // 2 MB
const POLL_MAX_SERMONS = 10
// Server actions run on the sermons page (maxDuration 60s). Keep every call
// short enough that the button reports progress within seconds; the client
// immediately calls again to continue from the saved chunk cursor.
const POLL_TIME_BUDGET_MS = 18_000
/** Do not start another sermon if less time than this remains in the poll budget. */
const POLL_MIN_PER_SERMON_MS = 8_000
const ACTION_YOUTUBE_TIMEOUT_MS = 4_000
const ACTION_AUDIO_BUDGET_MS = 12_000
const POLL_YOUTUBE_TIMEOUT_MS = 4_000

const ADMIN_AI_CONFIG_DOC_QUERY = `
  coalesce(
    *[_type == "aiSearchConfig" && _id == "aiSearchConfig"][0],
    *[_type == "aiSearchConfig"][0]
  ) {
    _id,
    enabled,
    showFloatingButton,
    buttonLabel,
    heading,
    subtitle,
    placeholder,
    greeting,
    excerptWords,
    maxSuggestions,
    suggestions,
    dailyLimit,
    hourlySearchLimit,
    hourlyChatLimit,
    hiddenYears,
    providerPreference,
    dailyUsageDate,
    dailyUsageCount,
    lastContentUpdatedAt,
    contentChangesSinceOldestCache
  }
`

function isMockMode(): boolean {
  if (process.env.NODE_ENV === 'production') return false
  return process.env.DASHBOARD_DATA_SOURCE === 'mock'
}

function canFallbackToMockInDev(): boolean {
  return process.env.NODE_ENV !== 'production' && !process.env.SANITY_WRITE_TOKEN
}

function getReadClient() {
  return sanityPrivateClient.config().token ? sanityPrivateClient : sanityWriteClient
}

async function verifySermonDeskAuth() {
  const session = await getSession()
  if (!session && process.env.NODE_ENV === 'production') {
    return { ok: false, error: 'Unauthorized: Authentication required.' } as const
  }

  const role = session?.role ?? 'admin'

  if (session && !canAccessSermons(session) && process.env.NODE_ENV === 'production') {
    return {
      ok: false,
      error: 'Permission denied: Media Team, CSGB, and Chaplain accounts only.',
    } as const
  }

  try {
    requirePermission(role, 'sermons:manage', session)
  } catch (e) {
    if (process.env.NODE_ENV === 'production') {
      return { ok: false, error: (e as Error).message } as const
    }
  }

  return { ok: true, session } as const
}

function revalidateSermonRoutes(slug?: string | null) {
  revalidatePath('/dashboard/sermons')
  revalidatePath('/sermons')
  revalidatePath('/')
  if (slug && slug.trim()) {
    revalidatePath(`/sermons/${slug.trim()}`)
  }
}

async function getConfiguredProviderPreference(): Promise<AiProviderPreference> {
  try {
    const row = await getReadClient().fetch<{ providerPreference?: string } | null>(
      ADMIN_AI_CONFIG_DOC_QUERY
    )
    if (
      row?.providerPreference === 'gemini' ||
      row?.providerPreference === 'openai' ||
      row?.providerPreference === 'auto'
    ) {
      return row.providerPreference
    }
  } catch {
    // Default to 'auto' when config cannot be read
  }
  return 'auto'
}

async function bumpAiSearchContentChanges() {
  try {
    const existingId = await sanityWriteClient.fetch<string | null>(
      `coalesce(*[_type == "aiSearchConfig" && _id == "aiSearchConfig"][0]._id, *[_type == "aiSearchConfig"][0]._id)`
    )
    const configId = existingId || 'aiSearchConfig'

    if (!existingId) {
      await sanityWriteClient.createIfNotExists({
        ...DEFAULT_AI_SEARCH_CONFIG,
        _id: configId,
        _type: 'aiSearchConfig',
        contentChangesSinceOldestCache: 0,
      })
    }

    await sanityWriteClient
      .patch(configId)
      .setIfMissing({ contentChangesSinceOldestCache: 0 })
      .inc({ contentChangesSinceOldestCache: 1 })
      .set({ lastContentUpdatedAt: new Date().toISOString() })
      .commit()
  } catch (err) {
    console.warn('[sermon-ai-actions] Failed to bump aiSearchConfig content change counter:', err)
  } finally {
    invalidatePublicAiConfigCache()
  }
}

async function replaceSermonSegmentsAndThemes(
  sermon: SermonVault,
  parsed: ParsedTranscriptResult,
  source: SermonTranscriptSource
): Promise<{
  aiThemes: SermonThemeWeight[]
  wordCount: number
  segmentCount: number
}> {
  await replaceSermonSegments(sermon, parsed.chunks)

  const preferred = await getConfiguredProviderPreference()
  const persisted = await finalizeSermonTranscript(sermon, parsed, source, preferred)

  await bumpAiSearchContentChanges()
  revalidateSermonRoutes(
    sermon.slug || slugifySermonTitle(sermon.title, cleanDocumentId(sermon._id))
  )

  return persisted
}

function buildFallbackSecretStatus(): AiSearchSecretStatus {
  const hasEnvGemini = Boolean(process.env.GEMINI_API_KEY?.trim())
  const hasEnvOpenAI = Boolean(process.env.OPENAI_API_KEY?.trim())
  return {
    hasEnvGemini,
    hasEnvOpenAI,
    hasDashboardOverride: false,
    activeProvider: hasEnvGemini ? 'gemini' : hasEnvOpenAI ? 'openai' : 'none',
    activeSource: hasEnvGemini || hasEnvOpenAI ? 'env' : 'none',
  }
}

async function getSafeSecretStatus(preferred: AiProviderPreference): Promise<AiSearchSecretStatus> {
  try {
    return await getAiSecretStatus(preferred)
  } catch {
    return buildFallbackSecretStatus()
  }
}

/**
 * Fetch and index a transcript for one sermon.
 *
 * All network work is bounded per call so the button responds quickly and the
 * dashboard can poll progress. When YouTube refuses captions the podcast audio
 * is transcribed in resumable chunks; `inProgress` tells the caller to invoke
 * this action again to continue from the stored chunk cursor.
 */
export async function fetchYoutubeCaptionsForSermonAction(sermonId: string): Promise<{
  success: boolean
  transcriptStatus?: SermonTranscriptStatus
  transcriptSource?: SermonTranscriptSource
  transcriptWordCount?: number
  segmentCount?: number
  aiThemes?: SermonThemeWeight[]
  error?: string
  warning?: string
  inProgress?: boolean
  chunksDone?: number
  totalChunks?: number
}> {
  const auth = await verifySermonDeskAuth()
  if (!auth.ok) {
    return { success: false, error: auth.error }
  }

  const trimmedId = typeof sermonId === 'string' ? sermonId.trim() : ''
  if (!trimmedId) {
    return { success: false, error: 'Sermon ID is required.' }
  }

  if (isMockMode()) {
    const extracted = await extractSermonThemes({
      title: 'Mock ECCF Sermon',
      transcriptExcerpt: 'Trusting God in academic pursuit, prayer, and diligence on campus.',
    })
    const aiThemes = buildSanityThemes(extracted.themes)
    revalidateSermonRoutes()
    return {
      success: true,
      transcriptStatus: 'ready',
      transcriptSource: 'youtube_captions',
      transcriptWordCount: 3840,
      segmentCount: 12,
      aiThemes,
      warning: 'Dev mock mode: Simulated YouTube caption indexing locally.',
    }
  }

  try {
    const sermon = await getReadClient().fetch<SermonVault | null>(SERMON_BY_ID_QUERY, {
      id: trimmedId,
    })
    if (!sermon) {
      return { success: false, error: 'Sermon not found.' }
    }

    const startCursor = Math.max(0, Math.round(Number(sermon.transcriptChunkCursor) || 0))
    const resumingAudio = startCursor > 0 || Boolean(sermon.transcriptAudioUrl?.trim())
    const videoId = getYoutubeVideoId(sermon)
    let captionFailureReason: string | undefined

    if (!resumingAudio) {
      if (!videoId) {
        return {
          success: false,
          error: 'This sermon does not have a valid YouTube video URL or ID.',
        }
      }

      const captionResult = await fetchYoutubeCaptionsForVideo(videoId, {
        timeoutMs: ACTION_YOUTUBE_TIMEOUT_MS,
      })
      if (captionResult.ok) {
        const persisted = await replaceSermonSegmentsAndThemes(
          sermon,
          captionResult.parsed,
          'youtube_captions'
        )
        return {
          success: true,
          transcriptStatus: 'ready',
          transcriptSource: 'youtube_captions',
          transcriptWordCount: persisted.wordCount,
          segmentCount: persisted.segmentCount,
          aiThemes: persisted.aiThemes,
          inProgress: false,
        }
      }

      captionFailureReason = captionResult.reason

      // A failed re-fetch is an access problem, not a reason to discard a
      // transcript we already have. Only mark "unavailable" when there is
      // nothing searchable to lose.
      const existingWords = sermon.transcriptWordCount || 0
      if (existingWords >= MIN_TRANSCRIPT_WORDS) {
        return {
          success: false,
          transcriptStatus: sermon.transcriptStatus || 'ready',
          error: `${
            captionResult.reason || 'YouTube captions are not available for this video.'
          } The existing transcript (${existingWords.toLocaleString()} words) was kept.`,
        }
      }
    }

    // YouTube refused captions (cloud IP, bot wall, or no track), or a previous
    // call already saved audio chunks. Fall back to / resume the podcast audio.
    const storedAudioUrl = sermon.transcriptAudioUrl?.trim()
    const knownDuration = sermon.durationSeconds ?? parseDurationToSeconds(sermon.duration)
    const hasResumeSource = resumingAudio && Boolean(storedAudioUrl)
    const podcastInfo =
      hasResumeSource && knownDuration ? null : await resolvePodcastAudio(sermon)
    const audioUrl = hasResumeSource ? storedAudioUrl : podcastInfo?.url || null

    if (audioUrl) {
      const audioResult = await transcribeSermonFromAudio(sermon as TranscriptSermon, audioUrl, {
        preferred: await getConfiguredProviderPreference(),
        deadlineMs: Date.now() + ACTION_AUDIO_BUDGET_MS,
        durationSeconds: knownDuration ?? podcastInfo?.durationSeconds,
      })

      if (audioResult.outcome === 'enriched') {
        await bumpAiSearchContentChanges()
        revalidateSermonRoutes(sermon.slug)
        return {
          success: true,
          transcriptStatus: 'ready',
          transcriptSource: 'audio_transcription',
          transcriptWordCount: audioResult.wordCount,
          segmentCount: audioResult.segmentCount,
          inProgress: false,
          chunksDone: audioResult.chunksDone,
          totalChunks: audioResult.totalChunks,
          ...(!resumingAudio
            ? {
                warning:
                  'YouTube refused the caption request, so the podcast audio was transcribed instead.',
              }
            : {}),
        }
      }

      if (audioResult.outcome === 'partial') {
        const chunksDone = audioResult.chunksDone ?? startCursor
        const progressed = chunksDone > startCursor
        if (progressed) {
          await bumpAiSearchContentChanges()
          revalidateSermonRoutes(sermon.slug)
        }
        return {
          success: false,
          transcriptStatus: 'waiting',
          transcriptSource: 'audio_transcription',
          ...(progressed
            ? {
                warning: `Transcribing podcast audio (${chunksDone} of ${
                  audioResult.totalChunks ?? '?'
                } parts saved)…`,
              }
            : {}),
          error: audioResult.reason,
          inProgress: progressed,
          chunksDone,
          totalChunks: audioResult.totalChunks,
        }
      }

      if ((sermon.transcriptWordCount || 0) < MIN_TRANSCRIPT_WORDS) {
        try {
          await sanityWriteClient
            .patch(sermon._id)
            .set({ transcriptStatus: 'unavailable' })
            .commit()
          revalidateSermonRoutes(sermon.slug)
        } catch (patchErr) {
          console.warn('[fetchYoutubeCaptionsForSermonAction] Failed to mark unavailable:', patchErr)
        }
      }

      return {
        success: false,
        transcriptStatus: 'unavailable',
        error: audioResult.reason || captionFailureReason || 'Podcast audio could not be transcribed.',
      }
    }

    try {
      await sanityWriteClient
        .patch(sermon._id)
        .set({ transcriptStatus: 'unavailable' })
        .commit()
      revalidateSermonRoutes(sermon.slug)
    } catch (patchErr) {
      console.warn('[fetchYoutubeCaptionsForSermonAction] Failed to mark unavailable:', patchErr)
    }

    return {
      success: false,
      transcriptStatus: 'unavailable',
      error:
        captionFailureReason ||
        'YouTube captions are not available for this video and no podcast audio was found.',
    }
  } catch (err) {
    console.error('[fetchYoutubeCaptionsForSermonAction] Failed:', err)
    if (canFallbackToMockInDev()) {
      return {
        success: true,
        transcriptStatus: 'ready',
        transcriptSource: 'youtube_captions',
        transcriptWordCount: 3600,
        segmentCount: 10,
        warning: 'Dev mock mode: SANITY_WRITE_TOKEN is not configured.',
      }
    }
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to fetch YouTube captions.',
    }
  }
}

function normalizeTranscriptStatus(value?: string): SermonTranscriptStatus {
  return value === 'ready' || value === 'unavailable' ? value : 'waiting'
}

/**
 * Upload and parse a `.vtt` or `.srt` caption file (max 2 MB) for a sermon.
 */
export async function uploadSermonCaptionFileAction(formData: FormData): Promise<{
  success: boolean
  transcriptStatus?: SermonTranscriptStatus
  transcriptSource?: SermonTranscriptSource
  transcriptWordCount?: number
  segmentCount?: number
  aiThemes?: SermonThemeWeight[]
  error?: string
  warning?: string
}> {
  const auth = await verifySermonDeskAuth()
  if (!auth.ok) {
    return { success: false, error: auth.error }
  }

  if (!formData || typeof formData.get !== 'function') {
    return { success: false, error: 'Invalid upload payload.' }
  }

  const rawSermonId = formData.get('sermonId')
  const sermonId = typeof rawSermonId === 'string' ? rawSermonId.trim() : ''
  if (!sermonId) {
    return { success: false, error: 'Sermon ID is required.' }
  }

  const fileEntry = formData.get('file')
  if (
    !fileEntry ||
    typeof fileEntry !== 'object' ||
    typeof (fileEntry as File).text !== 'function' ||
    typeof (fileEntry as File).name !== 'string' ||
    typeof (fileEntry as File).size !== 'number'
  ) {
    return { success: false, error: 'Please select a .vtt or .srt caption file to upload.' }
  }

  const file = fileEntry as File
  if (!/\.(vtt|srt)$/i.test(file.name.trim())) {
    return { success: false, error: 'Only .vtt or .srt caption files are supported.' }
  }

  if (file.size <= 0) {
    return { success: false, error: 'The uploaded caption file is empty.' }
  }

  if (file.size > MAX_CAPTION_FILE_BYTES) {
    return { success: false, error: 'Caption file must be 2 MB or smaller.' }
  }

  let rawText = ''
  try {
    rawText = await file.text()
  } catch {
    return { success: false, error: 'Could not read the uploaded caption file.' }
  }

  const parsed = parseCaptionTextToSegments(rawText)
  if (parsed.chunks.length === 0 || parsed.wordCount === 0) {
    return {
      success: false,
      error: 'No readable caption cues or transcript text found in this file.',
    }
  }

  // Reject stubs ("Subscribe to my channel") so they are never stored as a
  // "Ready" transcript that AI search would then treat as real content.
  if (parsed.wordCount < MIN_TRANSCRIPT_WORDS) {
    return {
      success: false,
      error: `This caption file contains only ${parsed.wordCount} word${
        parsed.wordCount === 1 ? '' : 's'
      }, which looks like a stub rather than a sermon transcript. Upload the full captions.`,
    }
  }

  if (isMockMode()) {
    const extracted = await extractSermonThemes({
      title: 'Uploaded Sermon Transcript',
      transcriptExcerpt: parsed.fullTextPreview,
    })
    const aiThemes = buildSanityThemes(extracted.themes)
    revalidateSermonRoutes()
    return {
      success: true,
      transcriptStatus: 'ready',
      transcriptSource: 'uploaded_vtt',
      transcriptWordCount: parsed.wordCount,
      segmentCount: parsed.chunks.length,
      aiThemes,
      warning: 'Dev mock mode: Parsed caption file locally.',
    }
  }

  try {
    const sermon = await getReadClient().fetch<SermonVault | null>(SERMON_BY_ID_QUERY, {
      id: sermonId,
    })
    if (!sermon) {
      return { success: false, error: 'Sermon not found.' }
    }

    const persisted = await replaceSermonSegmentsAndThemes(sermon, parsed, 'uploaded_vtt')

    return {
      success: true,
      transcriptStatus: 'ready',
      transcriptSource: 'uploaded_vtt',
      transcriptWordCount: persisted.wordCount,
      segmentCount: persisted.segmentCount,
      aiThemes: persisted.aiThemes,
    }
  } catch (err) {
    console.error('[uploadSermonCaptionFileAction] Failed:', err)
    if (canFallbackToMockInDev()) {
      return {
        success: true,
        transcriptStatus: 'ready',
        transcriptSource: 'uploaded_vtt',
        transcriptWordCount: parsed.wordCount,
        segmentCount: parsed.chunks.length,
        warning: 'Dev mock mode: SANITY_WRITE_TOKEN is not configured.',
      }
    }
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to store uploaded captions.',
    }
  }
}

/**
 * Remove stored transcript segments and reset transcript/theme metadata for a sermon.
 */
export async function removeSermonTranscriptAction(sermonId: string): Promise<{
  success: boolean
  transcriptStatus?: SermonTranscriptStatus
  error?: string
  warning?: string
}> {
  const auth = await verifySermonDeskAuth()
  if (!auth.ok) {
    return { success: false, error: auth.error }
  }

  const trimmedId = typeof sermonId === 'string' ? sermonId.trim() : ''
  if (!trimmedId) {
    return { success: false, error: 'Sermon ID is required.' }
  }

  if (isMockMode()) {
    revalidateSermonRoutes()
    return {
      success: true,
      transcriptStatus: 'waiting',
      warning: 'Dev mock mode: Transcript cleared locally.',
    }
  }

  try {
    const sermon = await getReadClient().fetch<{ _id: string; slug?: string } | null>(
      `*[_type == "sermonVault" && _id == $id][0]{ _id, "slug": slug.current }`,
      { id: trimmedId }
    )

    await deleteSermonSegmentsForSermon(trimmedId)

    await sanityWriteClient
      .patch(trimmedId)
      .set({
        transcriptStatus: 'waiting',
        transcriptWordCount: 0,
      })
      .unset(['transcriptSource', 'transcriptUpdatedAt', 'aiThemes'])
      .commit()

    await bumpAiSearchContentChanges()
    revalidateSermonRoutes(sermon?.slug)

    return {
      success: true,
      transcriptStatus: 'waiting',
    }
  } catch (err) {
    console.error('[removeSermonTranscriptAction] Failed:', err)
    if (canFallbackToMockInDev()) {
      return {
        success: true,
        transcriptStatus: 'waiting',
        warning: 'Dev mock mode: SANITY_WRITE_TOKEN is not configured.',
      }
    }
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to remove sermon transcript.',
    }
  }
}

/**
 * Poll YouTube captions / podcast audio for up to 10 sermons that have a
 * YouTube video ID and lack a ready transcript.
 *
 * Each call is time-bounded and resumable. When an audio transcription saves
 * new chunks, `hasMore` is true and the caller should invoke this action again
 * to continue from the stored chunk cursor instead of starting over.
 */
export async function pollMissingCaptionsAction(): Promise<{
  success: boolean
  checked: number
  updated: number
  unavailable: number
  hasMore?: boolean
  checkedIds: string[]
  readyIds: string[]
  unavailableIds: string[]
  activeSermonId?: string
  activeTitle?: string
  chunksDone?: number
  totalChunks?: number
  sampleReason?: string
  error?: string
  warning?: string
}> {
  const auth = await verifySermonDeskAuth()
  if (!auth.ok) {
    return {
      success: false,
      checked: 0,
      updated: 0,
      unavailable: 0,
      checkedIds: [],
      readyIds: [],
      unavailableIds: [],
      error: auth.error,
    }
  }

  if (isMockMode()) {
    return {
      success: true,
      checked: 0,
      updated: 0,
      unavailable: 0,
      checkedIds: [],
      readyIds: [],
      unavailableIds: [],
      hasMore: false,
      warning: 'Dev mock mode: Caption polling skipped.',
    }
  }

  try {
    const candidates = await getReadClient().fetch<SermonVault[]>(
      `*[_type == "sermonVault" && ((defined(youtubeVideoId) && youtubeVideoId != "") || (defined(youtubeUrl) && youtubeUrl != "")) && coalesce(transcriptStatus, "waiting") != "ready"] | order(select(coalesce(transcriptChunkCursor, 0) > 0 => 0, coalesce(transcriptStatus, "waiting") == "waiting" => 1, 2) asc, datePreached desc)[0...${POLL_MAX_SERMONS}] {
        _id,
        _type,
        title,
        "slug": slug.current,
        preacher,
        series,
        topics,
        datePreached,
        scriptureReference,
        duration,
        durationSeconds,
        "isPublished": coalesce(isPublished, true),
        youtubeUrl,
        youtubeVideoId,
        notes,
        transcriptWordCount,
        transcriptChunkCursor,
        transcriptAudioUrl,
        "transcriptStatus": coalesce(transcriptStatus, "waiting")
      }`
    )

    const sermons = Array.isArray(candidates) ? candidates : []
    const checkedIds: string[] = []
    const readyIds: string[] = []
    const unavailableIds: string[] = []
    let updated = 0
    let sampleReason: string | undefined
    let activeSermonId: string | undefined
    let activeTitle: string | undefined
    let chunksDone: number | undefined
    let totalChunks: number | undefined
    let hasMore = false
    const startedAt = Date.now()
    const callDeadline = startedAt + POLL_TIME_BUDGET_MS
    const preferred = await getConfiguredProviderPreference()

    for (let index = 0; index < sermons.length; index += 1) {
      if (callDeadline - Date.now() < POLL_MIN_PER_SERMON_MS) {
        const waitingLeft = sermons
          .slice(index)
          .some((s) => normalizeTranscriptStatus(s.transcriptStatus) === 'waiting')
        if (waitingLeft) hasMore = true
        break
      }

      const sermon = sermons[index]
      const videoId = getYoutubeVideoId(sermon)
      if (!videoId) continue

      checkedIds.push(sermon._id)
      const startCursor = Math.max(0, Math.round(Number(sermon.transcriptChunkCursor) || 0))
      const resumingAudio =
        startCursor > 0 || Boolean(sermon.transcriptAudioUrl?.trim())
      try {
        // Captions first, then the podcast audio for the same episode. While
        // resuming saved chunks the YouTube attempt is skipped entirely. The
        // audio path saves progress per chunk, so a long sermon finishes
        // across several bounded polling calls without starting over.
        const storedAudioUrl = sermon.transcriptAudioUrl?.trim()
        const knownDuration = sermon.durationSeconds ?? parseDurationToSeconds(sermon.duration)
        const hasResumeSource = resumingAudio && Boolean(storedAudioUrl)
        const podcastInfo =
          hasResumeSource && knownDuration ? null : await resolvePodcastAudio(sermon)
        const audioUrl = hasResumeSource ? storedAudioUrl : podcastInfo?.url
        const result = await enrichSermonTranscript(sermon as TranscriptSermon, {
          audioUrl: audioUrl || undefined,
          durationSeconds: knownDuration ?? podcastInfo?.durationSeconds,
          preferred,
          deadlineMs: callDeadline,
          youtubeTimeoutMs: POLL_YOUTUBE_TIMEOUT_MS,
        })

        if (result.outcome === 'enriched') {
          readyIds.push(sermon._id)
          updated += 1
        } else if (result.outcome === 'partial') {
          const done = Math.max(0, Math.round(Number(result.chunksDone) || 0))
          const total = result.totalChunks
          const progressed = done > startCursor
          activeSermonId = sermon._id
          activeTitle = sermon.title
          chunksDone = done
          totalChunks = total
          if (!sampleReason && result.reason) sampleReason = result.reason

          if (progressed) {
            updated += 1
            // New chunks are stored; keep going on this sermon next call
            // rather than retrying YouTube or moving on.
            hasMore = total === undefined || done < total
            break
          }

          // Transient failure (timeout / rate limit) that saved nothing new.
          // Stop automatic retries here; the stored cursor is preserved.
          break
        } else {
          if (!sampleReason && result.reason) sampleReason = result.reason
          if (
            normalizeTranscriptStatus(sermon.transcriptStatus) !== 'unavailable' &&
            !(sermon.transcriptWordCount || 0)
          ) {
            await sanityWriteClient
              .patch(sermon._id)
              .set({ transcriptStatus: 'unavailable' })
              .commit()
          }
          unavailableIds.push(sermon._id)
        }
      } catch (itemErr) {
        console.warn(`[pollMissingCaptionsAction] Failed polling sermon ${sermon._id}:`, itemErr)
        if (!sampleReason && itemErr instanceof Error) {
          sampleReason = itemErr.message
        }
        unavailableIds.push(sermon._id)
      }
    }

    if (updated > 0 || unavailableIds.length > 0) {
      revalidateSermonRoutes()
    }

    return {
      success: true,
      checked: checkedIds.length,
      updated,
      unavailable: unavailableIds.length,
      hasMore,
      checkedIds,
      readyIds,
      unavailableIds,
      ...(activeSermonId ? { activeSermonId } : {}),
      ...(activeTitle ? { activeTitle } : {}),
      ...(chunksDone !== undefined ? { chunksDone } : {}),
      ...(totalChunks !== undefined ? { totalChunks } : {}),
      ...(sampleReason ? { sampleReason } : {}),
    }
  } catch (err) {
    console.error('[pollMissingCaptionsAction] Failed:', err)
    if (canFallbackToMockInDev()) {
      return {
        success: true,
        checked: 0,
        updated: 0,
        unavailable: 0,
        checkedIds: [],
        readyIds: [],
        unavailableIds: [],
        hasMore: false,
        warning: 'Dev mock mode: SANITY_WRITE_TOKEN is not configured.',
      }
    }
    return {
      success: false,
      checked: 0,
      updated: 0,
      unavailable: 0,
      checkedIds: [],
      readyIds: [],
      unavailableIds: [],
      error: err instanceof Error ? err.message : 'Failed to poll missing captions.',
    }
  }
}

/**
 * Validate and persist the public-safe AI Search configuration singleton (`_id: 'aiSearchConfig'`).
 */
export async function updateAiSearchConfigAction(
  input: Partial<AiSearchConfig>
): Promise<{
  success: boolean
  aiConfig?: AiSearchConfig
  error?: string
  warning?: string
}> {
  const auth = await verifySermonDeskAuth()
  if (!auth.ok) {
    return { success: false, error: auth.error }
  }

  if (!input || typeof input !== 'object') {
    return { success: false, error: 'Configuration payload is required.' }
  }

  if (input.excerptWords !== undefined) {
    if (
      typeof input.excerptWords !== 'number' ||
      !Number.isFinite(input.excerptWords) ||
      input.excerptWords < 0 ||
      input.excerptWords > 64
    ) {
      return { success: false, error: 'Excerpt word count must be between 0 and 64.' }
    }
  }

  if (input.maxSuggestions !== undefined) {
    if (
      typeof input.maxSuggestions !== 'number' ||
      !Number.isFinite(input.maxSuggestions) ||
      input.maxSuggestions < 1 ||
      input.maxSuggestions > 200
    ) {
      return { success: false, error: 'Maximum suggestions must be between 1 and 200.' }
    }
  }

  if (input.dailyLimit !== undefined) {
    if (
      typeof input.dailyLimit !== 'number' ||
      !Number.isFinite(input.dailyLimit) ||
      input.dailyLimit < 0 ||
      input.dailyLimit > 50_000
    ) {
      return { success: false, error: 'Daily global AI search limit must be 0 or greater (max 50,000).' }
    }
  }

  if (input.hourlySearchLimit !== undefined) {
    if (
      typeof input.hourlySearchLimit !== 'number' ||
      !Number.isFinite(input.hourlySearchLimit) ||
      input.hourlySearchLimit < 1 ||
      input.hourlySearchLimit > 500
    ) {
      return { success: false, error: 'Hourly page search limit must be at least 1 (max 500).' }
    }
  }

  if (input.hourlyChatLimit !== undefined) {
    if (
      typeof input.hourlyChatLimit !== 'number' ||
      !Number.isFinite(input.hourlyChatLimit) ||
      input.hourlyChatLimit < 1 ||
      input.hourlyChatLimit > 500
    ) {
      return { success: false, error: 'Hourly modal search limit must be at least 1 (max 500).' }
    }
  }

  if (
    input.providerPreference !== undefined &&
    input.providerPreference !== 'auto' &&
    input.providerPreference !== 'gemini' &&
    input.providerPreference !== 'openai'
  ) {
    return { success: false, error: 'Invalid AI provider preference.' }
  }

  let existingRaw: Partial<AiSearchConfig> | null = null
  if (!isMockMode()) {
    try {
      existingRaw = await getReadClient().fetch<Partial<AiSearchConfig> | null>(
        ADMIN_AI_CONFIG_DOC_QUERY
      )
    } catch {
      existingRaw = null
    }
  }

  const base = mergeAiSearchConfig(existingRaw)
  const nextMaxSuggestions =
    input.maxSuggestions !== undefined ? Math.round(input.maxSuggestions) : base.maxSuggestions

  let cleanedSuggestions = base.suggestions
  if (input.suggestions !== undefined) {
    if (!Array.isArray(input.suggestions)) {
      return { success: false, error: 'Suggestions must be an array of prompts.' }
    }
    const seen = new Set<string>()
    const nextList: string[] = []
    for (const entry of input.suggestions) {
      if (typeof entry !== 'string') continue
      const trimmed = entry.trim()
      if (!trimmed) continue
      const key = trimmed.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      nextList.push(trimmed)
      if (nextList.length >= nextMaxSuggestions) break
    }
    cleanedSuggestions = nextList
  } else {
    cleanedSuggestions = base.suggestions.slice(0, nextMaxSuggestions)
  }

  const nextHiddenYears =
    input.hiddenYears !== undefined
      ? Array.from(
          new Set(
            (Array.isArray(input.hiddenYears) ? input.hiddenYears : []).filter(
              (yr): yr is number =>
                typeof yr === 'number' && Number.isInteger(yr) && yr >= 1900 && yr <= 2100
            )
          )
        ).sort((a, b) => b - a)
      : base.hiddenYears

  const nextConfig = mergeAiSearchConfig({
    ...base,
    ...input,
    _id: 'aiSearchConfig',
    maxSuggestions: nextMaxSuggestions,
    suggestions: cleanedSuggestions,
    hiddenYears: nextHiddenYears,
    dailyUsageDate: base.dailyUsageDate,
    dailyUsageCount: base.dailyUsageCount,
    lastContentUpdatedAt: base.lastContentUpdatedAt,
    contentChangesSinceOldestCache: base.contentChangesSinceOldestCache,
  })

  if (isMockMode()) {
    invalidatePublicAiConfigCache()
    revalidateSermonRoutes()
    return {
      success: true,
      aiConfig: nextConfig,
      warning: 'Dev mock mode: AI Search configuration validated locally.',
    }
  }

  try {
    const configDoc = {
      _id: 'aiSearchConfig',
      _type: 'aiSearchConfig',
      enabled: nextConfig.enabled,
      showFloatingButton: nextConfig.showFloatingButton,
      buttonLabel: nextConfig.buttonLabel,
      heading: nextConfig.heading,
      subtitle: nextConfig.subtitle,
      placeholder: nextConfig.placeholder,
      greeting: nextConfig.greeting,
      excerptWords: nextConfig.excerptWords,
      maxSuggestions: nextConfig.maxSuggestions,
      suggestions: nextConfig.suggestions,
      dailyLimit: nextConfig.dailyLimit,
      hourlySearchLimit: nextConfig.hourlySearchLimit,
      hourlyChatLimit: nextConfig.hourlyChatLimit,
      hiddenYears: nextConfig.hiddenYears,
      providerPreference: nextConfig.providerPreference,
      dailyUsageCount: nextConfig.dailyUsageCount ?? 0,
      contentChangesSinceOldestCache: nextConfig.contentChangesSinceOldestCache ?? 0,
      ...(nextConfig.dailyUsageDate ? { dailyUsageDate: nextConfig.dailyUsageDate } : {}),
      ...(nextConfig.lastContentUpdatedAt
        ? { lastContentUpdatedAt: nextConfig.lastContentUpdatedAt }
        : {}),
    }

    await sanityWriteClient.createOrReplace(configDoc)
    invalidatePublicAiConfigCache()
    revalidateSermonRoutes()

    return {
      success: true,
      aiConfig: nextConfig,
    }
  } catch (err) {
    console.error('[updateAiSearchConfigAction] Failed:', err)
    if (canFallbackToMockInDev()) {
      return {
        success: true,
        aiConfig: nextConfig,
        warning: 'Dev mock mode: SANITY_WRITE_TOKEN is not configured.',
      }
    }
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to save AI Search configuration.',
    }
  }
}

/**
 * Encrypt and store an optional AI provider API key override strictly inside
 * unpublished draft document `drafts.aiSearchSecret`. Plaintext keys are never
 * written unencrypted or returned to any client.
 */
export async function saveAiKeyOverrideAction({
  provider,
  apiKey,
}: {
  provider: 'gemini' | 'openai'
  apiKey: string
}): Promise<{
  success: boolean
  secretStatus?: AiSearchSecretStatus
  error?: string
  warning?: string
}> {
  const auth = await verifySermonDeskAuth()
  if (!auth.ok) {
    return { success: false, error: auth.error }
  }

  if (provider !== 'gemini' && provider !== 'openai') {
    return { success: false, error: 'Provider must be either Gemini or OpenAI.' }
  }

  const trimmedKey = typeof apiKey === 'string' ? apiKey.trim() : ''
  if (trimmedKey.length < 16 || /\s/.test(trimmedKey)) {
    return {
      success: false,
      error: 'API key must be at least 16 characters with no spaces.',
    }
  }

  let encryptedApiKey = ''
  try {
    encryptedApiKey = encrypt(trimmedKey)
  } catch (encErr) {
    console.error('[saveAiKeyOverrideAction] Encryption failed:', encErr)
    return {
      success: false,
      error: 'Server encryption is not configured properly.',
    }
  }

  if (!encryptedApiKey) {
    return { success: false, error: 'Failed to encrypt API key.' }
  }

  const keyTail = trimmedKey.slice(-4)
  const updatedBy =
    auth.session?.name?.trim() ||
    auth.session?.email?.trim() ||
    auth.session?.id ||
    'Media Leader'
  const updatedAt = new Date().toISOString()

  if (isMockMode()) {
    const baseStatus = await getSafeSecretStatus('auto')
    const hasEnv = baseStatus.hasEnvGemini || baseStatus.hasEnvOpenAI
    return {
      success: true,
      secretStatus: {
        ...baseStatus,
        hasDashboardOverride: true,
        overrideProvider: provider,
        maskedOverrideTail: keyTail,
        overrideUpdatedAt: updatedAt,
        activeProvider: hasEnv ? baseStatus.activeProvider : provider,
        activeSource: hasEnv ? baseStatus.activeSource : 'dashboard_override',
      },
      warning: 'Dev mock mode: Encrypted API key override simulated locally.',
    }
  }

  try {
    await sanityWriteClient.createOrReplace({
      _id: 'drafts.aiSearchSecret',
      _type: 'aiSearchSecret',
      provider,
      encryptedApiKey,
      keyTail,
      updatedBy,
      updatedAt,
    })

    // Ensure no published copy of aiSearchSecret ever exists
    await sanityWriteClient.delete('aiSearchSecret').catch(() => {})

    invalidateAiCredentialsCache()
    const preferred = await getConfiguredProviderPreference()
    const secretStatus = await getSafeSecretStatus(preferred)
    revalidatePath('/dashboard/sermons')

    return {
      success: true,
      secretStatus,
    }
  } catch (err) {
    console.error('[saveAiKeyOverrideAction] Failed:', err)
    if (canFallbackToMockInDev()) {
      const baseStatus = await getSafeSecretStatus('auto')
      return {
        success: true,
        secretStatus: {
          ...baseStatus,
          hasDashboardOverride: true,
          overrideProvider: provider,
          maskedOverrideTail: keyTail,
          overrideUpdatedAt: updatedAt,
        },
        warning: 'Dev mock mode: SANITY_WRITE_TOKEN is not configured.',
      }
    }
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to save encrypted AI key override.',
    }
  }
}

/**
 * Remove any stored dashboard AI key override (`drafts.aiSearchSecret` and `aiSearchSecret`).
 */
export async function clearAiKeyOverrideAction(): Promise<{
  success: boolean
  secretStatus?: AiSearchSecretStatus
  error?: string
  warning?: string
}> {
  const auth = await verifySermonDeskAuth()
  if (!auth.ok) {
    return { success: false, error: auth.error }
  }

  if (isMockMode()) {
    invalidateAiCredentialsCache()
    const secretStatus = await getSafeSecretStatus('auto')
    return {
      success: true,
      secretStatus: {
        ...secretStatus,
        hasDashboardOverride: false,
        overrideProvider: undefined,
        maskedOverrideTail: undefined,
        overrideUpdatedAt: undefined,
      },
      warning: 'Dev mock mode: AI key override cleared locally.',
    }
  }

  try {
    await sanityWriteClient
      .transaction()
      .delete('drafts.aiSearchSecret')
      .delete('aiSearchSecret')
      .commit()

    invalidateAiCredentialsCache()
    const preferred = await getConfiguredProviderPreference()
    const secretStatus = await getSafeSecretStatus(preferred)
    revalidatePath('/dashboard/sermons')

    return {
      success: true,
      secretStatus,
    }
  } catch (err) {
    console.error('[clearAiKeyOverrideAction] Failed:', err)
    if (canFallbackToMockInDev()) {
      const secretStatus = await getSafeSecretStatus('auto')
      return {
        success: true,
        secretStatus,
        warning: 'Dev mock mode: SANITY_WRITE_TOKEN is not configured.',
      }
    }
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to clear AI key override.',
    }
  }
}

/**
 * Purge all persistent `aiSearchCache` documents in Sanity, clear the in-memory hot LRU cache,
 * and reset `contentChangesSinceOldestCache` to 0.
 */
export async function clearAiSearchCacheAction(): Promise<{
  success: boolean
  clearedCount: number
  cacheStats: AiSearchCacheStats
  error?: string
  warning?: string
}> {
  const emptyStats: AiSearchCacheStats = {
    totalEntries: 0,
    totalReuses: 0,
    staleChangeCount: 0,
  }

  const auth = await verifySermonDeskAuth()
  if (!auth.ok) {
    return {
      success: false,
      clearedCount: 0,
      cacheStats: emptyStats,
      error: auth.error,
    }
  }

  if (isMockMode()) {
    clearHotFinderCache()
    invalidatePublicAiConfigCache()
    revalidatePath('/dashboard/sermons')
    return {
      success: true,
      clearedCount: 0,
      cacheStats: emptyStats,
      warning: 'Dev mock mode: Hot AI Search cache cleared.',
    }
  }

  try {
    const cacheIds = await sanityWriteClient.fetch<string[]>(
      `*[_type == "aiSearchCache"]._id`
    )
    const ids = Array.isArray(cacheIds) ? cacheIds : []

    for (let i = 0; i < ids.length; i += SANITY_TX_BATCH_SIZE) {
      const batch = ids.slice(i, i + SANITY_TX_BATCH_SIZE)
      const tx = sanityWriteClient.transaction()
      for (const id of batch) {
        tx.delete(id)
      }
      await tx.commit()
    }

    const configId = await sanityWriteClient.fetch<string | null>(
      `coalesce(*[_type == "aiSearchConfig" && _id == "aiSearchConfig"][0]._id, *[_type == "aiSearchConfig"][0]._id)`
    )
    if (configId) {
      await sanityWriteClient
        .patch(configId)
        .set({ contentChangesSinceOldestCache: 0 })
        .commit()
    }

    clearHotFinderCache()
    invalidatePublicAiConfigCache()
    revalidatePath('/dashboard/sermons')

    return {
      success: true,
      clearedCount: ids.length,
      cacheStats: emptyStats,
    }
  } catch (err) {
    console.error('[clearAiSearchCacheAction] Failed:', err)
    if (canFallbackToMockInDev()) {
      clearHotFinderCache()
      return {
        success: true,
        clearedCount: 0,
        cacheStats: emptyStats,
        warning: 'Dev mock mode: SANITY_WRITE_TOKEN is not configured.',
      }
    }
    return {
      success: false,
      clearedCount: 0,
      cacheStats: emptyStats,
      error: err instanceof Error ? err.message : 'Failed to clear AI Search cache.',
    }
  }
}
