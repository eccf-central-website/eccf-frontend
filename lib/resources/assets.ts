/**
 * Paper download URL construction — pure and client-safe.
 *
 * PDFs are served directly from cdn.sanity.io (immutable, hash-addressed).
 * The `dl` query parameter renames the saved file so a student downloading
 * several papers gets distinguishable filenames.
 */

import type { ResourceSemester, ResourceType } from './types'
import { paperFileName } from './slug'

export function paperDownloadUrl(
  asset: { url: string },
  filename: string
): string {
  try {
    const url = new URL(asset.url)
    url.searchParams.set('dl', filename)
    return url.toString()
  } catch {
    return asset.url
  }
}

export function buildPaperDownloadHref({
  url,
  code,
  session,
  semester,
  resourceType,
  label,
  index,
}: {
  url: string
  code: string
  session: string
  semester: ResourceSemester
  resourceType: ResourceType | string
  label?: string
  index?: number
}): string {
  return paperDownloadUrl(
    { url },
    paperFileName({ code, session, semester, resourceType, label, index })
  )
}

/** Accessible label for a download link, e.g. "Download CSC 301 2023/2024 First Semester past questions, PDF, 1.2 megabytes". */
export function downloadAriaLabel({
  code,
  session,
  semester,
  label,
  sizeLabel,
}: {
  code: string
  session: string
  semester: ResourceSemester
  label: string
  sizeLabel: string
}): string {
  const sem = semester === 'Both' ? 'both semesters' : `${semester} semester`
  return `Download ${code} ${session} ${sem} ${label.toLowerCase()}, PDF, ${sizeLabel}`
}
