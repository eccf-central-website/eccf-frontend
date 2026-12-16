import { draftMode } from 'next/headers'
import { redirect } from 'next/navigation'
import { constantTimeStringEqual } from '@/lib/security/constant-time'

function safeRedirectPath(slug: string | null): string {
  if (!slug) return '/'
  // Ensure the path is an internal relative path starting with / and not // or /\ or containing backslashes
  if (!slug.startsWith('/') || slug.startsWith('//') || slug.includes('\\')) {
    return '/'
  }
  return slug
}

export async function GET(request: Request) {
  // F10 fix (SDD §12.3): preview requires the shared secret; a bare
  // ?preview=true or an unsigned cookie is never authorisation.
  const secret = process.env.SANITY_PREVIEW_SECRET
  if (!secret || Buffer.byteLength(secret, 'utf8') < 16) {
    return new Response('Preview is not configured.', { status: 503 })
  }
  const { searchParams } = new URL(request.url)
  const provided = searchParams.get('secret') || request.headers.get('x-preview-secret') || ''
  if (!provided || !constantTimeStringEqual(provided, secret)) {
    return new Response('Invalid preview token.', { status: 401 })
  }

  const slug = safeRedirectPath(searchParams.get('slug'))

  // Enable Draft Mode by setting the cookie
  draftMode().enable()

  // Redirect to the validated relative path
  redirect(slug)
}
