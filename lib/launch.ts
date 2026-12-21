/**
 * Pre-launch gate helpers (edge-safe: no Node or server-only imports).
 *
 * Set LAUNCH_AT to an ISO timestamp with an offset (for example
 * "2027-01-10T09:00:00+01:00") to hide the public site behind /coming-soon
 * until that moment. Unset, invalid, or past dates disable the gate.
 */

export function getLaunchAt(now: Date = new Date()): Date | null {
  const raw = process.env.LAUNCH_AT?.trim()
  if (!raw) return null
  const date = new Date(raw)
  if (Number.isNaN(date.getTime()) || date <= now) return null
  return date
}

export function isPreLaunch(now: Date = new Date()): boolean {
  return getLaunchAt(now) !== null
}

/**
 * Routes that stay available before launch: the Exco dashboard, auth and
 * registration flows, APIs, and metadata files. Everything else is rewritten
 * to /coming-soon while the gate is active.
 */
export function isLaunchExempt(pathname: string): boolean {
  return (
    pathname === '/coming-soon' ||
    pathname.startsWith('/dashboard') ||
    pathname.startsWith('/login') ||
    pathname.startsWith('/sign-up') ||
    pathname.startsWith('/register') ||
    pathname.startsWith('/api/') ||
    pathname.startsWith('/trpc') ||
    pathname === '/robots.txt' ||
    pathname === '/sitemap.xml'
  )
}
