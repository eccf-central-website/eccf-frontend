/**
 * Name token extraction and normalization utilities for executive matching.
 */

export function cleanHonorifics(s: string): string {
  return s
    .replace(/\b(bro|brother|sis|sister|pastor|pst|evang|evangelist|mr|mrs|miss|dr|engr)\b\.?/gi, ' ')
    .replace(/[-_.,;:/\\()\[\]{}'"`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function extractNameTokens(nameStr: string): string[] {
  const cleaned = cleanHonorifics(nameStr)
  return cleaned
    .toLowerCase()
    .split(/\s+/)
    .map((t) => t.replace(/[^a-z0-9]/g, ''))
    .filter((t) => t.length >= 2)
}

export function normalizeTokensKey(tokens: string[]): string {
  return tokens.slice().sort().join(' ')
}

export type NameMatchQuality = 'none' | 'single' | 'multiple' | 'exact'

export interface NameMatchResult {
  quality: NameMatchQuality
  matchingTokens: string[]
  appTokens: string[]
  workerTokens: string[]
}

/**
 * Count how many name tokens match between an appointment name and a worker name.
 *
 * Match quality levels:
 * - 'exact'    - Same set of tokens (e.g. "Gift Bello" vs "Bello Gift")
 * - 'multiple' - 2+ tokens match in any order (e.g. "Timothy Igbinovia" vs "Efosa Timothy Igbinovia")
 * - 'single'   - Exactly 1 token matches (e.g. "Gift" vs "Gift Okafor") — needs CSGB manual review
 * - 'none'     - No tokens match
 */
export function countMatchingTokens(appName: string, workerName: string): NameMatchResult {
  const appTokens = extractNameTokens(appName)
  const workerTokens = extractNameTokens(workerName)

  const matchingTokens = appTokens.filter((t) => workerTokens.includes(t))

  let quality: NameMatchQuality
  if (matchingTokens.length === 0) {
    quality = 'none'
  } else if (matchingTokens.length === 1) {
    quality = 'single'
  } else if (normalizeTokensKey(appTokens) === normalizeTokensKey(workerTokens)) {
    quality = 'exact'
  } else {
    quality = 'multiple'
  }

  return { quality, matchingTokens, appTokens, workerTokens }
}

/**
 * Determine if an appointment name matches a worker's full name well enough
 * to auto-claim without CSGB review.
 *
 * Auto-claim requires:
 * - Exact token match ('exact'), OR
 * - 2+ matching tokens in any order ('multiple')
 *
 * A single matching token ('single') is NOT sufficient for auto-claim —
 * it must be reviewed manually by CSGB.
 */
export function appointmentNameMatchesWorker(appName: string, workerName: string): boolean {
  const result = countMatchingTokens(appName, workerName)
  return result.quality === 'exact' || result.quality === 'multiple'
}
