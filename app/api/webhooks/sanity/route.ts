/**
 * POST /api/webhooks/sanity — Sanity publish webhook for the Academic Vault.
 *
 * Catches edits made directly in Sanity Studio (the dashboard Server Actions
 * already invalidate immediately for the editor's own navigation). The
 * shared secret is verified in constant time; nothing in the payload is
 * trusted beyond triggering a cache invalidation.
 *
 * Configure in Sanity Manage → API → Webhooks:
 *   URL: https://<site>/api/webhooks/sanity
 *   Method: POST
 *   Header: Authorization: Bearer $SANITY_RESOURCE_WEBHOOK_SECRET
 *   Filter: _type in ["academicResource", "course", "faculty", "department"]
 */

import { NextResponse, type NextRequest } from 'next/server'
import { revalidatePath, revalidateTag } from 'next/cache'
import { constantTimeStringEqual } from '@/lib/security/constant-time'

export const runtime = 'nodejs'

export async function POST(request: NextRequest) {
  const secret = process.env.SANITY_RESOURCE_WEBHOOK_SECRET
  if (!secret || Buffer.byteLength(secret, 'utf8') < 32) {
    console.error('[sanity-webhook] SANITY_RESOURCE_WEBHOOK_SECRET is not configured; refusing to run.')
    return NextResponse.json({ error: 'Resource webhook is not configured.' }, { status: 503 })
  }

  const headerSecret = request.headers.get('x-sanity-webhook-secret')
  const authHeader = request.headers.get('authorization')
  const authorised =
    (authHeader ? constantTimeStringEqual(authHeader, `Bearer ${secret}`) : false) ||
    (headerSecret ? constantTimeStringEqual(headerSecret, secret) : false)
  if (!authorised) {
    return NextResponse.json({ error: 'Unauthorized webhook request' }, { status: 401 })
  }

  // Drain the body (Sanity sends projection JSON) but never trust or store it.
  await request.text().catch(() => '')

  try {
    revalidateTag('resources')
    revalidatePath('/resources', 'layout')
    revalidatePath('/dashboard/resources')
    return NextResponse.json({ ok: true, revalidatedAt: new Date().toISOString() })
  } catch (error) {
    console.error('[sanity-webhook] Revalidation failed:', error)
    return NextResponse.json({ error: 'Revalidation failed.' }, { status: 500 })
  }
}
