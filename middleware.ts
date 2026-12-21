/**
 * Route-Level RBAC Guard & Preview Bridge — middleware.ts
 *
 * Implements Clerk Authentication (ADR-003) & SDD §4.2, §6.2, and §7.3:
 * - Protects /dashboard(.*) routes via clerkMiddleware()
 * - Retains DASHBOARD_MOCK_AUTH=1 pass-through outside production
 * - Retains ?preview=true or draft cookies bridging (x-preview-mode)
 * - Redirects /dashboard/login to /login preserving search parameters
 */

import { NextResponse, type NextRequest, type NextFetchEvent } from 'next/server'
import { clerkMiddleware, createRouteMatcher } from '@clerk/nextjs/server'
import { isLaunchExempt, isPreLaunch } from '@/lib/launch'

const isDashboardRoute = createRouteMatcher(['/dashboard(.*)'])

/** Edge-safe constant-time string comparison for the preview secret. */
function safeEqual(left: string, right: string): boolean {
  if (!left || !right || left.length !== right.length) return false
  let diff = 0
  for (let i = 0; i < left.length; i += 1) {
    diff |= left.charCodeAt(i) ^ right.charCodeAt(i)
  }
  return diff === 0
}

const clerkHandler = clerkMiddleware((auth, req) => {
  const { pathname } = req.nextUrl
  // F10 fix: a bare ?preview=true is no longer authorisation. The preview
  // bridge requires the shared secret (SANITY_PREVIEW_SECRET).
  const previewSecret = process.env.SANITY_PREVIEW_SECRET || ''
  const providedSecret = req.nextUrl.searchParams.get('secret') || ''
  const hasValidPreviewSecret =
    previewSecret.length >= 16 && safeEqual(providedSecret, previewSecret)
  const isPreviewParam =
    req.nextUrl.searchParams.get('preview') === 'true' && hasValidPreviewSecret
  // Draft Mode's own __prerender_bypass cookie is the authoritative signal.
  const isPreviewCookie = req.cookies.has('__prerender_bypass')
  const isPreview = isPreviewParam || isPreviewCookie

  const requestHeaders = new Headers(req.headers)
  // Forward the resolved pathname so server components (public layout) can
  // evaluate per-page maintenance switches from Sanity without a client hop.
  requestHeaders.set('x-pathname', pathname)
  if (isPreview) {
    requestHeaders.set('x-preview-mode', 'true')
  }

  // Pre-launch gate: rewrite the public site to the countdown page until
  // LAUNCH_AT. Editors in preview/draft mode bypass it; the dashboard, auth,
  // registration, and API routes are exempt (see lib/launch.ts).
  if (!isPreview && isPreLaunch() && !isLaunchExempt(pathname)) {
    return NextResponse.rewrite(new URL('/coming-soon', req.url), {
      request: { headers: requestHeaders },
    })
  }

  // Explicit redirect from /dashboard/login or /dashboard/sign-up preserving search parameters
  if (pathname === '/dashboard/login' || pathname === '/dashboard/login/') {
    const loginUrl = new URL('/login', req.url)
    req.nextUrl.searchParams.forEach((value, key) => {
      // Prevent callbackUrl loop if it pointed back to /dashboard/login
      if (key === 'callbackUrl' && (value === '/dashboard/login' || value === '/dashboard/login/')) {
        loginUrl.searchParams.set(key, '/dashboard')
      } else {
        loginUrl.searchParams.set(key, value)
      }
    })
    return NextResponse.redirect(loginUrl)
  }

  if (
    pathname === '/sign-up' ||
    pathname.startsWith('/sign-up/') ||
    pathname === '/dashboard/sign-up' ||
    pathname === '/dashboard/sign-up/'
  ) {
    return NextResponse.redirect(new URL('/login', req.url))
  }

  // When DASHBOARD_MOCK_AUTH=1 is set outside production, pass through
  const isMockAuth = process.env.NODE_ENV !== 'production' && process.env.DASHBOARD_MOCK_AUTH === '1'

  if (isDashboardRoute(req) && !isMockAuth) {
    auth().protect()
  }

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  })

  // Only a valid secret may set the preview cookie (iframe rendering bridge).
  if (isPreviewParam && !req.cookies.has('preview')) {
    response.cookies.set('preview', 'true', {
      path: '/',
      sameSite: 'none',
      secure: true,
      maxAge: 60 * 60 * 24, // 24 hours
    })
  }

  return response
})

export default async function middleware(req: NextRequest, event: NextFetchEvent) {
  try {
    return await clerkHandler(req, event)
  } catch (error) {
    console.error('[Middleware] Clerk execution bypassed due to initialization error:', error)
    // If not a protected dashboard route, permit public pages to render cleanly
    if (!isDashboardRoute(req)) {
      const fallbackHeaders = new Headers(req.headers)
      fallbackHeaders.set('x-pathname', req.nextUrl.pathname)
      return NextResponse.next({ request: { headers: fallbackHeaders } })
    }
    // If on a protected dashboard route, redirect to /login
    return NextResponse.redirect(new URL('/login', req.url))
  }
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico, sitemap.xml, robots.txt (metadata files)
     */
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|pdf|webmanifest)).*)',
    '/(api|trpc)(.*)',
  ],
}
