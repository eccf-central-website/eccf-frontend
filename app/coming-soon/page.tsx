/**
 * Pre-launch countdown page — /coming-soon
 *
 * Middleware rewrites every public marketing route here while LAUNCH_AT is in
 * the future (see lib/launch.ts). The dashboard, auth, registration, and API
 * routes are exempt, so the fellowship can keep working behind the curtain.
 */

import type { Metadata } from 'next'
import ComingSoon from '@/components/common/ComingSoon'
import { getLaunchAt } from '@/lib/launch'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'ECCF Family | Launching Soon',
  description: 'The official ECCF Family website is getting ready to launch.',
  robots: { index: false, follow: false },
}

export default function ComingSoonPage() {
  const launchAt = getLaunchAt()
  const launchLabel = launchAt
    ? new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Africa/Lagos',
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      }).format(launchAt)
    : null

  return <ComingSoon launchAtIso={launchAt?.toISOString() ?? null} launchLabel={launchLabel} />
}
