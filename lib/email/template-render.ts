/**
 * Template renderer for the automated email system.
 *
 * Pure module (no server-only imports) shared by the real send sites and the
 * dashboard live preview, so what an editor sees is exactly what is sent.
 */

import {
  emailButton,
  emailCodeBlock,
  emailDetails,
  emailDivider,
  emailLead,
  emailList,
  emailNotice,
  emailParagraph,
  emailSectionTitle,
  escapeHtml,
  FONT_SANS,
  FONT_SERIF,
  renderEmailLayout,
  type EmailDetailRow,
} from './render-core'
import {
  DEFAULT_BRANDING,
  type EmailBranding,
  type EmailTemplateBlock,
  type EmailTemplateContent,
} from './registry'

export interface RenderEmailInput {
  content: EmailTemplateContent
  branding?: EmailBranding
  vars?: Record<string, string>
  /** Rows for the `details` block when the email carries dynamic data. */
  details?: EmailDetailRow[]
}

/** Replace {{tokens}} with values. Unknown tokens render empty. */
export function interpolate(text: string | undefined, vars: Record<string, string>): string {
  if (!text) return ''
  return text.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, key: string) => vars[key] ?? '')
}

/** Parse editor-authored detail rows written as `Label | Value` lines. */
export function parseDetailLines(text: string | undefined): EmailDetailRow[] {
  if (!text) return []
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [label, ...rest] = line.split('|')
      return {
        label: escapeHtml((label || '').trim()),
        value: escapeHtml(rest.join('|').trim()),
      }
    })
}

/** Strip HTML to a legible plain-text equivalent for the `text` part. */
export function htmlToText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h1|h2|h3)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&middot;/g, '·')
    .replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&rsquo;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function renderBlock(block: EmailTemplateBlock, vars: Record<string, string>, details?: EmailDetailRow[]): string {
  switch (block.style) {
    case 'paragraph':
      return emailParagraph(interpolate(block.text, vars))
    case 'lead':
      return emailLead(interpolate(block.text, vars))
    case 'sectionTitle':
      return emailSectionTitle(interpolate(block.text, vars))
    case 'notice':
      return emailNotice({
        title: interpolate(block.title, vars) || undefined,
        body: interpolate(block.text, vars),
        tone: block.tone || 'info',
      })
    case 'divider':
      return emailDivider()
    case 'list':
      return emailList(
        interpolate(block.text, vars)
          .split('\n')
          .map((item) => item.trim())
          .filter(Boolean)
      )
    case 'button': {
      const label = interpolate(block.text, vars)
      const href = interpolate(block.href, vars)
      return label && href ? emailButton({ href, label }) : ''
    }
    case 'code':
      return emailCodeBlock({
        code: vars.otp || '',
        caption: interpolate(block.caption, vars),
        note: interpolate(block.note, vars) || undefined,
      })
    case 'details':
      return emailDetails(details && details.length > 0 ? details : parseDetailLines(interpolate(block.text, vars)))
    case 'raw':
      // Dynamic HTML supplied by the send site (e.g. an announcement body).
      return interpolate(block.text, vars)
    default:
      return ''
  }
}

export function renderTemplateBody(
  content: EmailTemplateContent,
  vars: Record<string, string> = {},
  details?: EmailDetailRow[]
): string {
  return (content.blocks || []).map((block) => renderBlock(block, vars, details)).join('')
}

/**
 * Colour tokens used across the design system. Editors control the palette by
 * overriding these exact hex values, which are inlined everywhere in the HTML.
 */
const COLOR_TOKENS: Array<[keyof EmailBranding, string]> = [
  ['brandColor', '#0077cc'],
  ['brandLightColor', '#0095ff'],
  ['inkColor', '#0f172a'],
  ['bodyColor', '#3d4c63'],
  ['mutedColor', '#71809a'],
  ['hairlineColor', '#e6ecf4'],
  ['backgroundColor', '#f4f7fb'],
]

export function applyBranding(html: string, branding: EmailBranding): string {
  let output = html
  for (const [key, token] of COLOR_TOKENS) {
    const replacement = (branding[key] as string) || token
    if (!replacement || replacement.toLowerCase() === token) continue
    output = output.split(token).join(replacement)
    output = output.split(token.toUpperCase()).join(replacement)
  }
  // Typography: the design system inlines its font stacks everywhere, so the
  // editable stacks are swapped in the same way as the palette.
  if (branding.headingFont?.trim()) output = output.split(FONT_SERIF).join(branding.headingFont.trim())
  if (branding.bodyFont?.trim()) output = output.split(FONT_SANS).join(branding.bodyFont.trim())
  return output
}

function absoluteLogo(branding: EmailBranding): string {
  const logo = (branding.logoUrl || DEFAULT_BRANDING.logoUrl).trim()
  if (/^https?:\/\//i.test(logo)) return logo
  const site = (branding.siteUrl || DEFAULT_BRANDING.siteUrl).replace(/\/$/, '')
  return `${site}${logo.startsWith('/') ? '' : '/'}${logo}`
}

export function renderTemplateHtml({
  content,
  branding = DEFAULT_BRANDING,
  vars = {},
  details,
}: RenderEmailInput): string {
  const html = renderEmailLayout({
    preheader: interpolate(content.preheader, vars),
    eyebrow: interpolate(content.eyebrow, vars),
    title: interpolate(content.title, vars),
    content: renderTemplateBody(content, vars, details),
    signature:
      content.signatureName?.trim()
        ? { name: interpolate(content.signatureName, vars), role: interpolate(content.signatureRole, vars) || undefined }
        : undefined,
    footerNote: interpolate(content.footerNote, vars) || undefined,
    siteUrl: branding.siteUrl || DEFAULT_BRANDING.siteUrl,
    logoUrl: absoluteLogo(branding),
    wordmark: branding.headerWordmark || branding.organisationName,
    headerLabel: branding.headerLabel,
    footerOrganisation: branding.organisationName,
    footerAddress: branding.address,
    footerVenue: branding.venue,
    footerServices: branding.servicesLine,
  })
  return applyBranding(html, branding)
}

export function renderTemplateText(content: EmailTemplateContent, vars: Record<string, string> = {}): string {
  return (content.blocks || [])
    .map((block) => {
      if (block.style === 'details') {
        return parseDetailLines(interpolate(block.text, vars))
          .map((row) => `${row.label}: ${row.value}`)
          .join('\n')
      }
      return htmlToText(interpolate(block.text, vars))
    })
    .filter(Boolean)
    .join('\n\n')
}

/** Subject line with variables filled in. */
export function renderTemplateSubject(content: EmailTemplateContent, vars: Record<string, string> = {}): string {
  return interpolate(content.subject, vars)
}
