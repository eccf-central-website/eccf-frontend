import { revalidatePath } from 'next/cache'
import { sanityWriteClient } from '@/lib/sanity'
import { DEFAULT_AI_SEARCH_CONFIG } from '@/lib/sermon-ai/defaults'
import { invalidatePublicAiConfigCache } from '@/lib/sermon-ai/finder'
import {
  enrichSermonTranscript,
  type TranscriptSermon,
} from '@/lib/sermon-ai/transcript-pipeline'
import {
  extractSpotifyEpisodeId,
  parseDurationToSeconds,
  slugifySermonTitle,
} from '@/lib/sermonUtils'
import type { AiProviderPreference } from '@/types'

export const DEFAULT_SPOTIFY_RSS_URL = 'https://anchor.fm/s/f24b9b94/podcast/rss'
export const DEFAULT_YOUTUBE_RSS_URL = 'https://www.youtube.com/feeds/videos.xml?playlist_id=PLBI5gIAk9TVM'

// The route has a 60s function budget. Keep the audio deadline well inside it
// so a slow chunk is aborted and saved as partial instead of timing out (504).
const MAX_AUTO_CAPTIONS_PER_SYNC = 1
const AUTO_CAPTION_TIMEOUT_MS = 45_000
const AUTO_CAPTION_DEADLINE_MS = 30_000
/** Retry a sermon that failed, but not on every single run. */
const AUTO_CAPTION_RETRY_COOLDOWN_MS = 6 * 60 * 60 * 1000

// Curated reference catalogue of confirmed ECCF sermon videos for instant high-accuracy resolution
const KNOWN_YOUTUBE_SERMONS: Array<{ title: string; youtubeVideoId: string; preacher?: string; series?: string }> = [
  {
    title: 'MAPPING YOUR WAY TO THE TOP',
    youtubeVideoId: 'XLqzP1qhxK0',
    preacher: 'Dr. Kunle Ogunkolati',
    series: 'SAS 2025',
  },
  {
    title: 'FROM SETBACK TO COMEBACK',
    youtubeVideoId: 'SBA_LZJmsTc',
    preacher: 'Dr. Kunle Ogunkolati',
    series: 'SAS 2025',
  },
  {
    title: 'ACHIEVING EXCELLENCE WITH AVAILABLE RESOURCES',
    youtubeVideoId: 'JxXUGqDpVKI',
    preacher: 'Dr. Kunle Ogunkolati',
    series: 'SAS 2025',
  },
  {
    title: 'FAITH, FOCUS AND FRUITFULNESS',
    youtubeVideoId: 'uhyt6YMUUWg',
    preacher: 'Dr. Sola Akinyemi',
    series: 'SAS 2025',
  },
  {
    title: 'Repentance: The Invitation to Experience the Kingdom of Heaven 2',
    youtubeVideoId: 'RcpgPLRqZ2c',
    preacher: 'Pst. Samuel Adebayo-Adesina',
    series: 'Repentance',
  },
  {
    title: 'The Power of Tamed and Untamed Tongue',
    youtubeVideoId: 'YQo2JqvxCHk',
    preacher: 'Pst. Dr. Ayodeji Aduloju',
  },
  {
    title: 'Sacntified Emotions and Feelings by Dr. Ayo Aduloju',
    youtubeVideoId: 'M5domJOhhxk',
    preacher: 'Pst. Dr. Ayodeji Aduloju',
  },
  {
    title: "Christ's Warning against 'Gen-Z' deceptions by Dr. Ayo Aduloju",
    youtubeVideoId: 'HzR1wVaSZHI',
    preacher: 'Pst. Dr. Ayodeji Aduloju',
  },
  {
    title: 'Standing Against Compromise in Academic Pursuit by Dr. Anthony Ugbenyen',
    youtubeVideoId: 'uB-Ug4ekSis',
    preacher: 'Dr. Anthony Ugbenyen',
  },
  {
    title: 'Table Water Discussion on Academic Pressure',
    youtubeVideoId: 'fC9rjQYyJ3M',
    preacher: 'Pst. Dr. Ayodeji Aduloju',
  },
  {
    title: 'There is a lifting up by Prof. Andrew Ate',
    youtubeVideoId: 'f3TFnt9shhk',
    preacher: 'Prof. Andrew Ate',
  },
  {
    title: 'Question and Answer session (Continuation from Table Water Discussion on Academic Pressure)',
    youtubeVideoId: 'i-bAMeubcRE',
    preacher: 'Pst. Dr. Ayodeji Aduloju',
  },
]

export interface FeedItem {
  type: 'youtube' | 'podcast'
  title: string
  link: string
  guid: string
  pubDate: string
  author: string
  thumbnailUrl: string
  videoId?: string
  description?: string
  /** Direct audio enclosure from the podcast feed, used for transcription. */
  audioUrl?: string
  /** Episode duration from `<itunes:duration>` in seconds. */
  durationSeconds?: number
}

/** Parses an iTunes duration value (seconds or HH:MM:SS) into seconds. */
function parseFeedDurationSeconds(raw?: string | null): number | undefined {
  if (!raw) return undefined
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed)
    return Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds) : undefined
  }
  return parseDurationToSeconds(trimmed)
}

export function decodeHtmlEntities(str: string): string {
  if (!str) return ''
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
    })
}

function cleanFeedDescription(raw?: string): string | undefined {
  if (!raw) return undefined
  const pass1 = decodeHtmlEntities(raw)
  const decoded = pass1.includes('&') ? decodeHtmlEntities(pass1) : pass1
  const stripped = decoded
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/p>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!stripped) return undefined
  if (stripped.length <= 800) return stripped
  return `${stripped.slice(0, 797).trimEnd()}...`
}

export function normalizeTitle(t: string): string {
  if (!t) return ''
  return t
    .toLowerCase()
    .replace(/&amp;/g, 'and')
    .replace(/&/g, 'and')
    .replace(/['"“”‘’]/g, '')
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function titlesMatch(t1: string, t2: string): boolean {
  const n1 = normalizeTitle(t1)
  const n2 = normalizeTitle(t2)
  if (!n1 || !n2) return false
  if (n1 === n2) return true
  if (n1.length > 8 && n2.length > 8) {
    if (n1.startsWith(n2) || n2.startsWith(n1)) return true
    if (n1.includes(n2) || n2.includes(n1)) return true
  }
  return false
}

export function parseFeedXml(xml: string): FeedItem[] {
  const items: FeedItem[] = []

  // Check for Atom entries (<entry>...</entry>) — used by YouTube
  const entryMatches = xml.match(/<entry[\s\S]*?<\/entry>/g)
  if (entryMatches && entryMatches.length > 0) {
    for (const match of entryMatches) {
      const titleMatch =
        match.match(/<title[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i) ||
        match.match(/<media:title[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/media:title>/i)
      const linkMatch = match.match(/<link[^>]*href=["'](.*?)["']/i)
      const videoIdMatch =
        match.match(/<yt:videoId>(.*?)<\/yt:videoId>/i) || match.match(/<id>yt:video:(.*?)<\/id>/i)
      const pubDateMatch =
        match.match(/<published>(.*?)<\/published>/i) || match.match(/<updated>(.*?)<\/updated>/i)
      const authorMatch = match.match(/<author>[\s\S]*?<name>(.*?)<\/name>/i)
      const thumbMatch = match.match(/<media:thumbnail[^>]*url=["'](.*?)["']/i)

      const videoId = videoIdMatch ? videoIdMatch[1].trim() : ''
      const link = linkMatch
        ? linkMatch[1].trim()
        : videoId
        ? `https://www.youtube.com/watch?v=${videoId}`
        : ''
      const rawTitle = titleMatch ? titleMatch[1].trim() : ''
      const title = decodeHtmlEntities(rawTitle)

      if (title) {
        items.push({
          type: 'youtube',
          title,
          link,
          guid: videoId,
          pubDate: pubDateMatch ? pubDateMatch[1].trim() : '',
          author: authorMatch ? decodeHtmlEntities(authorMatch[1].trim()) : '',
          thumbnailUrl: thumbMatch
            ? thumbMatch[1].trim()
            : videoId
            ? `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`
            : '',
          videoId,
        })
      }
    }
    return items
  }

  // Parse standard RSS items (<item>...</item>) — used by Spotify/Anchor
  const itemMatches = xml.match(/<item[\s\S]*?<\/item>/g) || []
  for (const match of itemMatches) {
    const titleMatch = match.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i)
    const linkMatch = match.match(/<link>(.*?)<\/link>/i)
    const guidMatch = match.match(/<guid.*?>(.*?)<\/guid>/i)
    const pubDateMatch = match.match(/<pubDate>(.*?)<\/pubDate>/i)
    const authorMatch = match.match(/<itunes:author>(.*?)<\/itunes:author>/i)
    const imageMatch = match.match(/<itunes:image[^>]*href=["'](.*?)["']/i)
    const itunesSummaryMatch = match.match(
      /<itunes:summary[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/itunes:summary>/i
    )
    const descriptionMatch = match.match(
      /<description[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/description>/i
    )
    const enclosureMatch =
      match.match(/<enclosure[^>]*url=["']([^"']+)["'][^>]*>/i) ||
      match.match(/<media:content[^>]*url=["']([^"']+)["'][^>]*>/i)
    const enclosureType = match.match(/<enclosure[^>]*type=["']([^"']+)["']/i)?.[1] || ''
    const durationMatch = match.match(
      /<itunes:duration[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/itunes:duration>/i
    )
    const durationSeconds = parseFeedDurationSeconds(durationMatch?.[1])
    const audioUrl =
      enclosureMatch && (!enclosureType || /audio|mpeg|mp3|m4a/i.test(enclosureType))
        ? decodeHtmlEntities(enclosureMatch[1].trim())
        : ''

    const rawTitle = titleMatch ? titleMatch[1].trim() : ''
    const title = decodeHtmlEntities(rawTitle)
    const description =
      cleanFeedDescription(itunesSummaryMatch?.[1]) ||
      cleanFeedDescription(descriptionMatch?.[1])

    if (title) {
      items.push({
        type: 'podcast',
        title,
        link: linkMatch ? linkMatch[1].trim() : '',
        guid: guidMatch ? guidMatch[1].trim() : '',
        pubDate: pubDateMatch ? pubDateMatch[1].trim() : '',
        author: authorMatch ? decodeHtmlEntities(authorMatch[1].trim()) : '',
        thumbnailUrl: imageMatch ? imageMatch[1].trim() : '',
        ...(description ? { description } : {}),
        ...(audioUrl ? { audioUrl } : {}),
        ...(durationSeconds ? { durationSeconds } : {}),
      })
    }
  }

  return items
}

export function extractSpotifyId(urlStr: string): string | null {
  if (!urlStr) return null
  return extractSpotifyEpisodeId(urlStr) ?? null
}

export function extractYoutubeId(urlStr: string): string | null {
  if (!urlStr) return null
  const match = urlStr.match(/(?:v=|\/embed\/|\/watch\?v=|youtu\.be\/|\/shorts\/)([a-zA-Z0-9_-]{11})/)
  return match ? match[1] : null
}

let podcastAudioCache: { at: number; items: FeedItem[] } | null = null
const PODCAST_AUDIO_CACHE_TTL_MS = 5 * 60 * 1000

/**
 * Finds the podcast MP3 that belongs to a sermon.
 *
 * The RSS feed is the source of truth for audio, so the URL is resolved on
 * demand instead of being copied onto every sermon document.
 */
export async function resolvePodcastAudio(sermon: {
  title?: string
  spotifyUrl?: string
}): Promise<{ url: string; durationSeconds?: number } | null> {
  if (!sermon?.title) return null

  try {
    const now = Date.now()
    if (!podcastAudioCache || now - podcastAudioCache.at > PODCAST_AUDIO_CACHE_TTL_MS) {
      const feedUrl = process.env.SPOTIFY_RSS_URL || DEFAULT_SPOTIFY_RSS_URL
      const res = await fetch(feedUrl, {
        cache: 'no-store',
        signal: AbortSignal.timeout(8_000),
      })
      if (!res.ok) return null
      const xml = await res.text()
      podcastAudioCache = { at: now, items: parseFeedXml(xml) }
    }

    const items = podcastAudioCache.items
    const byLink = sermon.spotifyUrl
      ? items.find((item) => item.link && item.link === sermon.spotifyUrl)
      : undefined
    const match = byLink || items.find((item) => titlesMatch(item.title, sermon.title || ''))
    if (!match?.audioUrl) return null

    return {
      url: match.audioUrl,
      ...(match.durationSeconds ? { durationSeconds: match.durationSeconds } : {}),
    }
  } catch {
    return null
  }
}

export async function resolvePodcastAudioUrl(sermon: {
  title?: string
  spotifyUrl?: string
}): Promise<string | null> {
  const info = await resolvePodcastAudio(sermon)
  return info?.url ?? null
}

/**
 * Searches YouTube for a sermon using the YouTube Data API v3.
 * Falls back to the curated KNOWN_YOUTUBE_SERMONS list first (exact match only)
 * to avoid API calls for known sermons and prevent false-positive video matches.
 */
export async function searchYouTubeForSermon(
  title: string,
  preacher?: string
): Promise<string | null> {
  // First check curated reference catalogue (exact match only to prevent wrong videos)
  const known = KNOWN_YOUTUBE_SERMONS.find((k) => {
    if (normalizeTitle(k.title) !== normalizeTitle(title)) return false
    if (preacher && k.preacher) {
      return k.preacher.toLowerCase() === preacher.toLowerCase()
    }
    return true
  })
  if (known) {
    return known.youtubeVideoId
  }

  // Fall back to YouTube Data API v3
  const apiKey = process.env.YOUTUBE_API_KEY
  if (!apiKey) return null

  try {
    const cleanTitle = title
      .replace(/['"“”‘’]/g, '')
      .replace(/[^\w\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    const query = `ESUI Christian Campus Fellowship ${cleanTitle}`

    const params = new URLSearchParams({
      part: 'snippet',
      q: query,
      type: 'video',
      maxResults: '1',
      channelId: 'UCMaqmdr3Wrvx5rLWUlAsChw',
      key: apiKey,
    })

    const url = `https://www.googleapis.com/youtube/v3/search?${params.toString()}`

    const res = await fetch(url, { cache: 'no-store' })
    if (!res.ok) return null

    const data = await res.json()
    const item = data?.items?.[0]
    const videoId = item?.id?.videoId
    if (!videoId) return null

    // Verify the returned video title actually matches our search to prevent wrong videos
    const returnedTitle = item?.snippet?.title
    if (returnedTitle && !titlesMatch(returnedTitle, title)) {
      return null
    }

    return videoId
  } catch {
    return null
  }
}

interface SanitySermonDoc {
  _id: string
  title: string
  slug?: string
  preacher?: string
  series?: string
  topics?: string[]
  datePreached?: string
  scriptureReference?: string
  duration?: string
  durationSeconds?: number
  isPublished?: boolean
  spotifyUrl?: string
  spotifyEmbedId?: string
  youtubeUrl?: string
  youtubeVideoId?: string
  youtubeMusicUrl?: string
  thumbnailUrl?: string
  notes?: string
  isAutoSynced?: boolean
  transcriptStatus?: string
  transcriptWordCount?: number
  transcriptChunkCursor?: number
  transcriptAudioUrl?: string
  transcriptLastAttemptAt?: string
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${timeoutMs}ms`))
    }, timeoutMs)

    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (err) => {
        clearTimeout(timer)
        reject(err)
      }
    )
  })
}

function attemptRecentlyFailed(lastAttemptAt?: string): boolean {
  if (!lastAttemptAt) return false
  const attempted = Date.parse(lastAttemptAt)
  if (!Number.isFinite(attempted)) return false
  return Date.now() - attempted < AUTO_CAPTION_RETRY_COOLDOWN_MS
}

async function getConfiguredProviderPreference(): Promise<AiProviderPreference> {
  try {
    const pref = await sanityWriteClient.fetch<string | null>(
      `coalesce(*[_type == "aiSearchConfig" && _id == "aiSearchConfig"][0].providerPreference, *[_type == "aiSearchConfig"][0].providerPreference)`
    )
    if (pref === 'gemini' || pref === 'openai' || pref === 'auto') {
      return pref
    }
  } catch {
    // Fallback to auto
  }
  return 'auto'
}

async function enrichRecentSermonCaptions(
  sermon: SanitySermonDoc,
  preferred: AiProviderPreference
): Promise<'enriched' | 'partial' | 'unavailable'> {
  const attemptedAt = new Date().toISOString()
  try {
    await sanityWriteClient
      .patch(sermon._id)
      .set({ transcriptLastAttemptAt: attemptedAt })
      .commit()
    sermon.transcriptLastAttemptAt = attemptedAt
  } catch (err) {
    console.warn('[runSermonSync] Could not record transcript attempt time:', err)
  }

  // Captions first (free and human-authored), then the podcast audio for the
  // same episode. Audio progress is saved per chunk, so a long sermon can
  // finish across several runs instead of being abandoned.
  const podcastInfo = await resolvePodcastAudio(sermon)
  const result = await enrichSermonTranscript(sermon as unknown as TranscriptSermon, {
    audioUrl: podcastInfo?.url || undefined,
    durationSeconds:
      sermon.durationSeconds ??
      parseDurationToSeconds(sermon.duration) ??
      podcastInfo?.durationSeconds,
    preferred,
    deadlineMs: Date.now() + AUTO_CAPTION_DEADLINE_MS,
    youtubeTimeoutMs: 5_000,
  })

  if (result.outcome === 'enriched') {
    sermon.transcriptStatus = 'ready'
    return 'enriched'
  }

  if (result.outcome === 'partial') {
    sermon.transcriptStatus = 'waiting'
    return 'partial'
  }

  // A failed attempt must not discard a transcript we already have.
  if (!(sermon.transcriptWordCount || 0) && sermon.transcriptStatus !== 'unavailable') {
    await sanityWriteClient
      .patch(sermon._id)
      .set({ transcriptStatus: 'unavailable' })
      .commit()
    sermon.transcriptStatus = 'unavailable'
  }

  return 'unavailable'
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
    console.warn('[runSermonSync] Failed to bump aiSearchConfig change counter:', err)
  } finally {
    invalidatePublicAiConfigCache()
  }
}

/**
 * Main Sermon Sync Engine.
 * Ingests Spotify for Podcasters & YouTube feeds, guarantees that every sermon
 * receives its YouTube video ID and high-resolution thumbnail automatically,
 * and enriches up to 2 recent sermons with YouTube captions & AI themes.
 */
export async function runSermonSync() {
  const spotifyUrl = process.env.SPOTIFY_RSS_URL || DEFAULT_SPOTIFY_RSS_URL
  const youtubeUrl = process.env.YOUTUBE_RSS_URL || DEFAULT_YOUTUBE_RSS_URL

  const results = {
    spotify: { itemsFetched: 0, created: 0, updated: 0, skipped: 0 },
    youtube: { itemsFetched: 0, created: 0, updated: 0, skipped: 0 },
    resolvedFromYouTube: 0,
    captionsEnriched: 0,
    captionsPartial: 0,
  }

  // Fetch all existing sermons from Sanity to allow fast in-memory normalized title matching
  const existingSermons: SanitySermonDoc[] = await sanityWriteClient.fetch(
    `*[_type == "sermonVault"]{
      _id,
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
      spotifyUrl,
      spotifyEmbedId,
      youtubeUrl,
      youtubeVideoId,
      youtubeMusicUrl,
      thumbnailUrl,
      notes,
      isAutoSynced,
      transcriptStatus,
      transcriptWordCount,
      transcriptChunkCursor,
      transcriptAudioUrl,
      transcriptLastAttemptAt
    }`
  )

  // -------------------------------------------------------------------------
  // 1. Process YouTube Feed
  // -------------------------------------------------------------------------
  const parsedYouTubeItems: FeedItem[] = []
  if (youtubeUrl) {
    try {
      const res = await fetch(youtubeUrl, {
        cache: 'no-store',
        signal: AbortSignal.timeout(10_000),
      })
      if (res.ok) {
        const xml = await res.text()
        const items = parseFeedXml(xml)
        results.youtube.itemsFetched = items.length
        parsedYouTubeItems.push(...items)

        for (const item of items) {
          const videoId = item.videoId || extractYoutubeId(item.link || item.guid)
          if (!videoId) continue

          const ytUrl = `https://www.youtube.com/watch?v=${videoId}`
          const ytMusicUrl = `https://music.youtube.com/watch?v=${videoId}`
          const ytThumb = `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`

          // Match by video ID or fuzzy title
          const existing = existingSermons.find(
            (s) => s.youtubeVideoId === videoId || titlesMatch(s.title, item.title)
          )

          if (!existing) {
            const slugCurrent = slugifySermonTitle(item.title)
            const datePreached = item.pubDate
              ? new Date(item.pubDate).toISOString().split('T')[0]
              : new Date().toISOString().split('T')[0]
            const created = await sanityWriteClient.create({
              _type: 'sermonVault',
              title: item.title,
              slug: { _type: 'slug', current: slugCurrent },
              preacher: item.author || 'ECCF Media',
              series: 'Sermon Series',
              topics: ['Faith', 'Sermon'],
              datePreached,
              scriptureReference: 'Scripture Reference',
              isPublished: true,
              youtubeUrl: ytUrl,
              youtubeVideoId: videoId,
              youtubeMusicUrl: ytMusicUrl,
              thumbnailUrl: ytThumb,
              isAutoSynced: true,
              transcriptStatus: 'waiting',
              transcriptWordCount: 0,
              ...(item.description ? { notes: item.description } : {}),
            })
            existingSermons.push({
              ...(created as unknown as SanitySermonDoc),
              slug: slugCurrent,
              datePreached,
              isPublished: true,
              transcriptStatus: 'waiting',
            })
            results.youtube.created++
          } else if (existing.isAutoSynced !== false) {
            const patchObj: Record<string, unknown> = {
              youtubeUrl: ytUrl,
              youtubeVideoId: videoId,
              youtubeMusicUrl: ytMusicUrl,
              thumbnailUrl: existing.thumbnailUrl || ytThumb,
            }
            if (!existing.slug) {
              const slugCurrent = slugifySermonTitle(item.title, existing._id)
              patchObj.slug = { _type: 'slug', current: slugCurrent }
              existing.slug = slugCurrent
            }
            if (!existing.notes && item.description) {
              patchObj.notes = item.description
              existing.notes = item.description
            }

            await sanityWriteClient.patch(existing._id).set(patchObj).commit()
            existing.youtubeUrl = ytUrl
            existing.youtubeVideoId = videoId
            existing.youtubeMusicUrl = ytMusicUrl
            if (!existing.thumbnailUrl) existing.thumbnailUrl = ytThumb
            results.youtube.updated++
          } else {
            results.youtube.skipped++
          }
        }
      }
    } catch (err) {
      console.error('[runSermonSync] Failed to fetch or process YouTube feed:', err)
    }
  }

  // -------------------------------------------------------------------------
  // 2. Process Spotify Feed
  // -------------------------------------------------------------------------
  if (spotifyUrl) {
    try {
      const res = await fetch(spotifyUrl, {
        cache: 'no-store',
        signal: AbortSignal.timeout(10_000),
      })
      if (res.ok) {
        const xml = await res.text()
        const items = parseFeedXml(xml)
        results.spotify.itemsFetched = items.length

        for (const item of items) {
          const spotifyEmbedId = extractSpotifyId(item.link || item.guid)

          // Match by spotifyUrl, spotifyEmbedId, or title
          const existing = existingSermons.find(
            (s) =>
              (item.link && s.spotifyUrl === item.link) ||
              (spotifyEmbedId && s.spotifyEmbedId === spotifyEmbedId) ||
              titlesMatch(s.title, item.title)
          )

          // Automatic YouTube Video & Thumbnail Resolution
          let ytVideoId = existing?.youtubeVideoId
          if (!ytVideoId) {
            // First check if any already parsed YouTube item matches
            const matchingYt = parsedYouTubeItems.find((yt) => titlesMatch(yt.title, item.title))
            if (matchingYt?.videoId) {
              ytVideoId = matchingYt.videoId
            } else {
              // Otherwise dynamically search YouTube
              const foundId = await searchYouTubeForSermon(item.title, item.author)
              if (foundId) {
                ytVideoId = foundId
                results.resolvedFromYouTube++
              }
            }
          }

          const ytUrl = ytVideoId ? `https://www.youtube.com/watch?v=${ytVideoId}` : undefined
          const ytMusicUrl = ytVideoId ? `https://music.youtube.com/watch?v=${ytVideoId}` : undefined
          const finalThumb = ytVideoId
            ? `https://img.youtube.com/vi/${ytVideoId}/hqdefault.jpg`
            : item.thumbnailUrl || undefined

          if (!existing) {
            const slugCurrent = slugifySermonTitle(item.title)
            const datePreached = item.pubDate
              ? new Date(item.pubDate).toISOString().split('T')[0]
              : new Date().toISOString().split('T')[0]
            const created = await sanityWriteClient.create({
              _type: 'sermonVault',
              title: item.title,
              slug: { _type: 'slug', current: slugCurrent },
              preacher: item.author || 'ECCF Media',
              series: 'Sermon Series',
              topics: ['Faith', 'Sermon'],
              datePreached,
              scriptureReference: 'Scripture Reference',
              isPublished: true,
              spotifyUrl: item.link,
              spotifyEmbedId: spotifyEmbedId || undefined,
              youtubeUrl: ytUrl,
              youtubeVideoId: ytVideoId,
              youtubeMusicUrl: ytMusicUrl,
              thumbnailUrl: finalThumb,
              isAutoSynced: true,
              transcriptStatus: 'waiting',
              transcriptWordCount: 0,
              ...(item.durationSeconds ? { durationSeconds: item.durationSeconds } : {}),
              ...(item.description ? { notes: item.description } : {}),
            })
            existingSermons.push({
              ...(created as unknown as SanitySermonDoc),
              slug: slugCurrent,
              datePreached,
              isPublished: true,
              transcriptStatus: 'waiting',
              ...(item.durationSeconds ? { durationSeconds: item.durationSeconds } : {}),
            })
            results.spotify.created++
          } else if (existing.isAutoSynced !== false) {
            const patchObj: Record<string, unknown> = {
              spotifyUrl: item.link,
              ...(spotifyEmbedId ? { spotifyEmbedId } : {}),
            }

            if (!existing.slug) {
              const slugCurrent = slugifySermonTitle(item.title, existing._id)
              patchObj.slug = { _type: 'slug', current: slugCurrent }
              existing.slug = slugCurrent
            }

            if (!existing.notes && item.description) {
              patchObj.notes = item.description
              existing.notes = item.description
            }

            if (item.durationSeconds && !existing.durationSeconds) {
              patchObj.durationSeconds = item.durationSeconds
              existing.durationSeconds = item.durationSeconds
            }

            if (ytVideoId && !existing.youtubeVideoId) {
              patchObj.youtubeVideoId = ytVideoId
              patchObj.youtubeUrl = ytUrl
              patchObj.youtubeMusicUrl = ytMusicUrl
              existing.youtubeVideoId = ytVideoId
              existing.youtubeUrl = ytUrl
              existing.youtubeMusicUrl = ytMusicUrl
            }

            if (!existing.thumbnailUrl && finalThumb) {
              patchObj.thumbnailUrl = finalThumb
              existing.thumbnailUrl = finalThumb
            } else if (ytVideoId && existing.thumbnailUrl?.includes('cloudfront.net')) {
              // Upgrade Spotify low-res podcast image to official YouTube video thumbnail
              patchObj.thumbnailUrl = `https://img.youtube.com/vi/${ytVideoId}/hqdefault.jpg`
              existing.thumbnailUrl = patchObj.thumbnailUrl as string
            }

            await sanityWriteClient.patch(existing._id).set(patchObj).commit()
            results.spotify.updated++
          } else {
            results.spotify.skipped++
          }
        }
      }
    } catch (err) {
      console.error('[runSermonSync] Failed to fetch or process Spotify feed:', err)
    }
  }

  // -------------------------------------------------------------------------
  // 3. Final Sweep: Ensure any remaining sermon lacking a YouTube thumbnail is resolved
  // -------------------------------------------------------------------------
  for (const s of existingSermons) {
    if (!s.youtubeVideoId || !s.thumbnailUrl) {
      const foundId = await searchYouTubeForSermon(s.title, s.preacher)
      if (foundId) {
        const ytThumb = `https://img.youtube.com/vi/${foundId}/hqdefault.jpg`
        const ytWatch = `https://www.youtube.com/watch?v=${foundId}`
        const ytMusic = `https://music.youtube.com/watch?v=${foundId}`
        await sanityWriteClient
          .patch(s._id)
          .set({
            youtubeVideoId: foundId,
            youtubeUrl: ytWatch,
            youtubeMusicUrl: ytMusic,
            thumbnailUrl: ytThumb,
          })
          .commit()
        s.youtubeVideoId = foundId
        s.youtubeUrl = ytWatch
        s.youtubeMusicUrl = ytMusic
        s.thumbnailUrl = ytThumb
        results.resolvedFromYouTube++
      }
    }
  }

  // -------------------------------------------------------------------------
  // 4. Transcript enrichment (one sermon per run)
  //
  // There used to be a 10-day window here. Anything that failed inside the
  // window was silently abandoned forever, which is how four sermons lost their
  // transcripts. Now every sermon without a transcript stays eligible until it
  // succeeds, with a cooldown so one permanently broken video cannot block the
  // queue.
  // -------------------------------------------------------------------------
  const captionCandidates = existingSermons
    .filter((s) => {
      if (s.transcriptStatus === 'ready') return false
      // A transcription that already saved chunks is always resumed first.
      if ((s.transcriptChunkCursor || 0) > 0) return true
      // Only back off from sermons that hard-failed; "waiting" means a
      // transient problem (rate limit, timeout) that deserves an immediate retry.
      if (s.transcriptStatus === 'unavailable') {
        return !attemptRecentlyFailed(s.transcriptLastAttemptAt)
      }
      return true
    })
    .sort((a, b) => {
      const aResume = (a.transcriptChunkCursor || 0) > 0 ? 0 : 1
      const bResume = (b.transcriptChunkCursor || 0) > 0 ? 0 : 1
      if (aResume !== bResume) return aResume - bResume
      return (b.datePreached || '').localeCompare(a.datePreached || '')
    })
    .slice(0, MAX_AUTO_CAPTIONS_PER_SYNC)

  if (captionCandidates.length > 0) {
    const preferred = await getConfiguredProviderPreference()
    for (const candidate of captionCandidates) {
      try {
        const outcome = await withTimeout(
          enrichRecentSermonCaptions(candidate, preferred),
          AUTO_CAPTION_TIMEOUT_MS,
          `caption-enrich:${candidate._id}`
        )
        if (outcome === 'enriched') {
          results.captionsEnriched++
        } else if (outcome === 'partial') {
          results.captionsPartial++
        }
      } catch (err) {
        console.warn(`[runSermonSync] Caption enrichment skipped/timed out for ${candidate._id}:`, err)
      }
    }
  }

  const hasContentMutation =
    results.youtube.created > 0 ||
    results.youtube.updated > 0 ||
    results.spotify.created > 0 ||
    results.spotify.updated > 0 ||
    results.resolvedFromYouTube > 0 ||
    results.captionsEnriched > 0 ||
    results.captionsPartial > 0

  if (hasContentMutation) {
    await bumpAiSearchContentChanges()
  }

  // Revalidate public pages
  try {
    revalidatePath('/')
    revalidatePath('/sermons')
    revalidatePath('/dashboard')
    revalidatePath('/dashboard/sermons')
  } catch {
    // Revalidation may fail if called outside request context; safe to ignore
  }

  return {
    status: 'success',
    syncedAt: new Date().toISOString(),
    results,
  }
}

// In-memory timestamp to throttle background auto-sync checks
let lastBackgroundSyncTime = 0

/**
 * Triggers a non-blocking background sync if more than 15 minutes have elapsed since the last check.
 * This guarantees that whenever visitors or admins access the site after a new sermon was uploaded
 * to Spotify, the new message is ingested and enriched with its YouTube thumbnail automatically.
 */
export function triggerBackgroundSyncIfNeeded() {
  const now = Date.now()
  if (now - lastBackgroundSyncTime < 15 * 60 * 1000) {
    return
  }
  lastBackgroundSyncTime = now
  // Run asynchronously without awaiting so the current request is not delayed
  runSermonSync().catch((err) => {
    console.error('[triggerBackgroundSyncIfNeeded] Error in background sermon sync:', err)
  })
}
