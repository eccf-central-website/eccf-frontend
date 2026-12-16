/**
 * YouTube OAuth 2.0 helper — lib/sermon-ai/youtube-oauth.ts
 *
 * The Data API key (`YOUTUBE_API_KEY`) authenticates public reads only.
 * `captions.download` is an owner operation and rejects API keys outright
 * ("API keys are not supported by this API"), so it needs an OAuth 2.0 access
 * token belonging to an account that owns the channel, granted the
 * `youtube.force-ssl` scope.
 *
 * The refresh token is minted once through a consent flow and stored as an
 * environment variable. It never reaches the browser; every call here runs on
 * the server.
 */

const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token'
const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3'

/** Refresh slightly early so a slow request never races the real expiry. */
const TOKEN_EXPIRY_SKEW_MS = 60_000

interface CachedToken {
  accessToken: string
  expiresAt: number
}

let cachedToken: CachedToken | null = null

export interface YoutubeOAuthStatus {
  configured: boolean
  missing: string[]
}

/** Reports which environment variables are still needed, without exposing values. */
export function getYoutubeOAuthStatus(): YoutubeOAuthStatus {
  const required: Array<[string, string | undefined]> = [
    ['YOUTUBE_OAUTH_CLIENT_ID', process.env.YOUTUBE_OAUTH_CLIENT_ID],
    ['YOUTUBE_OAUTH_CLIENT_SECRET', process.env.YOUTUBE_OAUTH_CLIENT_SECRET],
    ['YOUTUBE_REFRESH_TOKEN', process.env.YOUTUBE_REFRESH_TOKEN],
  ]

  const missing = required
    .filter(([, value]) => !value || !value.trim())
    .map(([name]) => name)

  return { configured: missing.length === 0, missing }
}

export function isYoutubeOAuthConfigured(): boolean {
  return getYoutubeOAuthStatus().configured
}

/**
 * Exchanges the stored refresh token for a short-lived access token.
 *
 * Returns `null` when OAuth is not configured or the exchange fails, so callers
 * can fall back to the public caption scraper instead of throwing.
 */
export async function getYoutubeAccessToken(): Promise<string | null> {
  if (cachedToken && cachedToken.expiresAt - TOKEN_EXPIRY_SKEW_MS > Date.now()) {
    return cachedToken.accessToken
  }

  const { configured } = getYoutubeOAuthStatus()
  if (!configured) return null

  try {
    const res = await fetch(TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: (process.env.YOUTUBE_OAUTH_CLIENT_ID || '').trim(),
        client_secret: (process.env.YOUTUBE_OAUTH_CLIENT_SECRET || '').trim(),
        refresh_token: (process.env.YOUTUBE_REFRESH_TOKEN || '').trim(),
        grant_type: 'refresh_token',
      }).toString(),
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    })

    const payload = (await res.json().catch(() => null)) as
      | {
          access_token?: string
          expires_in?: number
          error?: string
          error_description?: string
        }
      | null

    if (!res.ok || !payload?.access_token) {
      // `invalid_grant` means the refresh token was revoked, expired, or belongs
      // to a different client. Google expires refresh tokens after 7 days for
      // projects left in "Testing" publishing status.
      console.error('[youtube-oauth] Could not refresh the YouTube access token:', {
        error: payload?.error || `HTTP ${res.status}`,
        description: payload?.error_description,
      })
      cachedToken = null
      return null
    }

    const expiresInSeconds = Number(payload.expires_in) || 3600
    cachedToken = {
      accessToken: payload.access_token,
      expiresAt: Date.now() + expiresInSeconds * 1000,
    }
    return cachedToken.accessToken
  } catch (err) {
    console.error('[youtube-oauth] Token request failed:', err)
    return null
  }
}

export type YoutubeApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; message: string }

function buildApiUrl(path: string, params: Record<string, string>): URL {
  const url = new URL(`${YOUTUBE_API_BASE}/${path.replace(/^\/+/, '')}`)
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value)
  }
  return url
}

function extractApiError(status: number, payload: unknown): string {
  const body = payload as {
    error?: { message?: string; errors?: Array<{ reason?: string }> }
  } | null
  return body?.error?.message || `YouTube API returned HTTP ${status}.`
}

/** GET a JSON resource from the YouTube Data API using an OAuth access token. */
export async function youtubeApiGetJson<T>(
  path: string,
  params: Record<string, string>,
  accessToken: string
): Promise<YoutubeApiResult<T>> {
  try {
    const res = await fetch(buildApiUrl(path, params), {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    })

    const payload = await res.json().catch(() => null)

    if (!res.ok) {
      return { ok: false, status: res.status, message: extractApiError(res.status, payload) }
    }

    return { ok: true, data: payload as T }
  } catch (err) {
    return {
      ok: false,
      status: 0,
      message: err instanceof Error ? err.message : 'YouTube API request failed.',
    }
  }
}

/** GET a text body (caption files are returned as text, not JSON). */
export async function youtubeApiGetText(
  path: string,
  params: Record<string, string>,
  accessToken: string
): Promise<YoutubeApiResult<string>> {
  try {
    const res = await fetch(buildApiUrl(path, params), {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    })

    if (!res.ok) {
      const payload = await res.json().catch(() => null)
      return { ok: false, status: res.status, message: extractApiError(res.status, payload) }
    }

    return { ok: true, data: await res.text() }
  } catch (err) {
    return {
      ok: false,
      status: 0,
      message: err instanceof Error ? err.message : 'YouTube caption download failed.',
    }
  }
}

/** Clears the in-memory token cache (used after rotating credentials). */
export function resetYoutubeAccessTokenCache(): void {
  cachedToken = null
}
