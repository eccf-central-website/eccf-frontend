import 'server-only'

import { Resend } from 'resend'
import { resolveResendFrom } from './from'
import { emailDetails, escapeHtml, resolveSiteUrl } from './layout'
import { renderManagedEmail } from './template-store'

const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null

export interface SendExecutiveAppointmentEmailInput {
  recipientName: string
  recipientEmail: string
  positionTitle: string
  category: 'csgb' | 'hall' | 'team' | string
  rank?: 'lead' | 'assistant'
  hallName?: string
  teamName?: string
  /**
   * True when the leader has not registered yet. The role is already reserved,
   * so the email asks them to register with this exact address to activate it
   * instead of linking straight to the dashboard.
   */
  invitation?: boolean
}

export interface SendExecutiveAppointmentEmailResult {
  ok: boolean
  error?: string
}

/**
 * Dispatches an official leadership appointment guidance email to a newly linked or appointed executive.
 * Includes a direct link to access the ECCF Executive Leadership Dashboard.
 */
export async function sendExecutiveAppointmentEmail(
  input: SendExecutiveAppointmentEmailInput
): Promise<SendExecutiveAppointmentEmailResult> {
  const cleanEmail = (input.recipientEmail || '').trim().toLowerCase()
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { ok: false, error: 'Invalid recipient email address.' }
  }

  const siteUrl = resolveSiteUrl()
  const dashboardUrl = `${siteUrl}/dashboard`
  const registerUrl = `${siteUrl}/register`

  const categoryLabel =
    input.category === 'csgb'
      ? 'CSGB Christian Student Governing Board'
      : input.category === 'hall'
      ? 'Hall of Residence Pastorate'
      : 'Ministry Team Leadership'

  const rankLabel =
    input.category === 'csgb'
      ? 'Executive Officer'
      : input.rank === 'assistant'
      ? 'Assistant Lead / Coordinator'
      : 'Team Lead / Coordinator'

  const invitation = Boolean(input.invitation)

  const appointmentDetails = emailDetails([
    { label: 'Appointed Office', value: escapeHtml(input.positionTitle), accent: true },
    { label: 'Leadership Division', value: escapeHtml(categoryLabel) },
    { label: 'Designation / Rank', value: escapeHtml(rankLabel) },
    ...(input.hallName ? [{ label: 'Assigned Hall', value: escapeHtml(input.hallName) }] : []),
    ...(input.teamName && input.category === 'team'
      ? [{ label: 'Ministry Team', value: escapeHtml(input.teamName) }]
      : []),
    {
      label: invitation ? 'Reserved Email' : 'Registered Email',
      value: escapeHtml(cleanEmail),
      muted: true,
    },
  ])

  const managed = await renderManagedEmail(
    invitation ? 'leadership.invitation' : 'leadership.appointment',
    {
      vars: {
        recipientName: escapeHtml(input.recipientName),
        positionTitle: escapeHtml(input.positionTitle),
        reservedEmail: escapeHtml(cleanEmail),
        dashboardUrl,
        registerUrl,
      },
      details: [
        { label: 'Appointed Office', value: escapeHtml(input.positionTitle), accent: true },
        { label: 'Leadership Division', value: escapeHtml(categoryLabel) },
        { label: 'Designation / Rank', value: escapeHtml(rankLabel) },
        ...(input.hallName ? [{ label: 'Assigned Hall', value: escapeHtml(input.hallName) }] : []),
        ...(input.teamName && input.category === 'team'
          ? [{ label: 'Ministry Team', value: escapeHtml(input.teamName) }]
          : []),
        {
          label: invitation ? 'Reserved Email' : 'Registered Email',
          value: escapeHtml(cleanEmail),
          muted: true,
        },
      ],
    }
  )

  const subject =
    managed?.subject ||
    (invitation
      ? `Your Reserved Leadership Appointment: ${input.positionTitle} · ECCF`
      : `Your Executive Appointment: ${input.positionTitle} · ECCF Leadership`)
  const emailHtml = managed?.html || appointmentDetails

  if (!resend) {
    console.warn('[sendExecutiveAppointmentEmail] RESEND_API_KEY not configured. Simulating delivery.')
    return { ok: true }
  }

  try {
    const fromAddress = resolveResendFrom('ECCF Leadership')
    await resend.emails.send({
      from: fromAddress,
      to: cleanEmail,
      subject,
      html: emailHtml,
    })
    return { ok: true }
  } catch (err: unknown) {
    console.error(`[sendExecutiveAppointmentEmail] Failed to send email to ${cleanEmail}:`, err)
    const msg = err instanceof Error ? err.message : String(err)
    if (msg.includes('only send testing emails to your own email address')) {
      console.warn('[sendExecutiveAppointmentEmail] Resend free testing domain restriction noted.')
      return { ok: true }
    }
    return { ok: false, error: msg }
  }
}
