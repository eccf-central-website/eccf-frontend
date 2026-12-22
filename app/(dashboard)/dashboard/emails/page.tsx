/**
 * Automated Emails — /dashboard/emails
 *
 * Manage every automated email the fellowship sends: subject lines, body copy,
 * header/footer, colours and logo, with a live preview rendered by the same
 * code the send sites use. Guarded by requireSection('emails').
 */

import type { Metadata } from 'next'
import PageContainer from '@/components/dashboard/shell/PageContainer'
import EmailManager from '@/components/dashboard/emails/EmailManager'
import { requireSection } from '@/lib/dashboard/auth'
import { loadEmailConfig } from '@/lib/email/template-store'

export const metadata: Metadata = {
  title: 'Automated Emails — ECCF Exco Dashboard',
  description: 'Manage every automated email the fellowship sends.',
}

export const dynamic = 'force-dynamic'

export default async function EmailsPage() {
  await requireSection('emails')
  const { branding, templates } = await loadEmailConfig()

  return (
    <PageContainer>
      <EmailManager branding={branding} storedTemplates={Object.fromEntries(templates.entries())} />
    </PageContainer>
  )
}
