/**
 * GET /api/resources/index            → manifest (faculties, departments, sessions, types)
 * GET /api/resources/index?faculty=x  → faculty shard of the prebuilt search index
 *
 * The index is built from the cached vault tree (tag `resources`) and served
 * with edge cache headers so students never hit Sanity Content Lake.
 */

import { NextResponse, type NextRequest } from 'next/server'
import { getVaultTree } from '@/lib/resources/catalog'
import { buildVaultIndex } from '@/lib/resources/index-builder'

export const runtime = 'nodejs'

const CACHE_HEADERS = {
  'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
}

export async function GET(request: NextRequest) {
  const faculty = request.nextUrl.searchParams.get('faculty')?.trim().toLowerCase()

  try {
    const tree = await getVaultTree()
    const { manifest, shards } = buildVaultIndex(tree)

    if (faculty) {
      const shard = shards[faculty]
      if (!shard) {
        return NextResponse.json(
          { faculty, generatedAt: manifest.generatedAt, entries: [] },
          { headers: CACHE_HEADERS }
        )
      }
      return NextResponse.json(shard, { headers: CACHE_HEADERS })
    }

    return NextResponse.json(manifest, { headers: CACHE_HEADERS })
  } catch (error) {
    console.error('[api/resources/index] Failed to build index:', error)
    return NextResponse.json(
      { error: 'index_unavailable' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    )
  }
}
