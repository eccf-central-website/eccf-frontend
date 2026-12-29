/**
 * Outreach follow-up WhatsApp message template.
 *
 * Browser-safe: imported by both the first-timers client component and the
 * server-side data/action layers. The persisted template lives in Sanity
 * (`outreachSettings.followUpMessage`); the default below is used until a
 * custom message is saved.
 */

export const OUTREACH_MESSAGE_MAX_LENGTH = 2000

export const OUTREACH_MESSAGE_PLACEHOLDERS = [
  '{firstName}',
  '{hall}',
  '{senderIdentity}',
] as const

export const DEFAULT_OUTREACH_FOLLOW_UP_MESSAGE =
  "Hello {firstName}, greetings in Christ! This is {senderIdentity} from Edo State University Christian Campus Fellowship (ECCF). We were truly delighted to connect with you during fellowship! We're checking in to see how you are settling into {hall} and how your studies are going. Please let us know if there is anything you need or if you have any prayer points. God bless you richly!"

export interface OutreachMessageValues {
  firstName: string
  hall: string
  senderIdentity: string
}

/** Fill the supported placeholders in an outreach message template. */
export function renderOutreachMessage(
  template: string,
  values: OutreachMessageValues
): string {
  const source = template.trim() || DEFAULT_OUTREACH_FOLLOW_UP_MESSAGE
  return source
    .replace(/\{firstName\}/gi, values.firstName)
    .replace(/\{hall\}/gi, values.hall)
    .replace(/\{senderIdentity\}/gi, values.senderIdentity)
}
