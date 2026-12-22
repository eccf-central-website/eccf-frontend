import 'server-only'

import { cache } from 'react'
import { sanityClient, urlForImage } from '@/lib/sanity'
import {
  DEFAULT_BRANDING,
  MANAGED_EMAIL_MAP,
  type EmailBranding,
  type EmailTemplateContent,
} from './registry'
import type { EmailDetailRow } from './render-core'
import {
  renderTemplateHtml,
  renderTemplateSubject,
  renderTemplateText,
} from './template-render'

/**
 * Reads the editable email configuration from Sanity once per request and
 * merges it over the code defaults. A Sanity outage never blocks an email:
 * every reader falls back to the registry defaults.
 */

const EMAIL_SETTINGS_QUERY = `*[_type == "emailSettings"][0]{
  organisationName, shortName, motto, venue, address, servicesLine, siteUrl,
  logo, logoUrl, headerWordmark, headerLabel,
  brandColor, brandLightColor, inkColor, bodyColor, mutedColor, hairlineColor, backgroundColor,
  headingFont, bodyFont
}`

const EMAIL_TEMPLATES_QUERY = `*[_type == "emailTemplate"]{
  key, enabled, subject, preheader, eyebrow, title, blocks,
  signatureName, signatureRole, footerNote
}`

interface SanityEmailSettings extends Partial<EmailBranding> {
  logo?: unknown
}

interface SanityEmailTemplate extends Partial<EmailTemplateContent> {
  key: string
}

export const loadEmailConfig = cache(
  async (): Promise<{ branding: EmailBranding; templates: Map<string, EmailTemplateContent> }> => {
    let settings: SanityEmailSettings | null = null
    let docs: SanityEmailTemplate[] = []
    try {
      const [settingsResult, templateResult] = await Promise.all([
        sanityClient.fetch<SanityEmailSettings | null>(EMAIL_SETTINGS_QUERY),
        sanityClient.fetch<SanityEmailTemplate[]>(EMAIL_TEMPLATES_QUERY),
      ])
      settings = settingsResult
      docs = templateResult || []
    } catch (error) {
      console.warn('[email] Could not load email configuration from Sanity; using defaults:', error)
    }

    const logoUrl = settings?.logo
      ? urlForImage(settings.logo) || settings.logoUrl
      : settings?.logoUrl

    const branding: EmailBranding = {
      ...DEFAULT_BRANDING,
      ...Object.fromEntries(
        Object.entries(settings || {}).filter(
          ([key, value]) => key !== 'logo' && typeof value === 'string' && value.trim()
        )
      ),
      ...(logoUrl ? { logoUrl } : {}),
    }

    const templates = new Map<string, EmailTemplateContent>()
    for (const doc of docs) {
      const definition = MANAGED_EMAIL_MAP[doc.key]
      if (!definition) continue
      const defaultContent = definition.defaults
      templates.set(doc.key, {
        enabled: doc.enabled !== false,
        subject: doc.subject?.trim() || defaultContent.subject,
        preheader: doc.preheader ?? defaultContent.preheader,
        eyebrow: doc.eyebrow ?? defaultContent.eyebrow,
        title: doc.title ?? defaultContent.title,
        blocks: Array.isArray(doc.blocks) ? doc.blocks : defaultContent.blocks,
        signatureName: doc.signatureName ?? defaultContent.signatureName,
        signatureRole: doc.signatureRole ?? defaultContent.signatureRole,
        footerNote: doc.footerNote ?? defaultContent.footerNote,
      })
    }

    return { branding, templates }
  }
)

export async function getEmailBranding(): Promise<EmailBranding> {
  return (await loadEmailConfig()).branding
}

/** Effective content for a template: Sanity override when present, else defaults. */
export async function getManagedEmailContent(key: string): Promise<EmailTemplateContent | null> {
  const definition = MANAGED_EMAIL_MAP[key]
  if (!definition) return null
  const { templates } = await loadEmailConfig()
  const stored = templates.get(key)
  // `enabled: false` means "use the built-in copy", never "stop sending".
  if (!stored || !stored.enabled) return definition.defaults
  return stored
}

export interface RenderedManagedEmail {
  subject: string
  html?: string
  text: string
}

/**
 * Render one automated email with the current Sanity copy + branding.
 * Returns null for an unknown key so call sites can fall back gracefully.
 */
export async function renderManagedEmail(
  key: string,
  options: { vars?: Record<string, string>; details?: EmailDetailRow[] } = {}
): Promise<RenderedManagedEmail | null> {
  const definition = MANAGED_EMAIL_MAP[key]
  const content = await getManagedEmailContent(key)
  if (!definition || !content) return null

  const vars = options.vars || {}
  const subject = renderTemplateSubject(content, vars)
  const text = renderTemplateText(content, vars)

  if (definition.format === 'text') return { subject, text }

  const branding = await getEmailBranding()
  const html = renderTemplateHtml({ content, branding, vars, details: options.details })
  return { subject, html, text }
}
