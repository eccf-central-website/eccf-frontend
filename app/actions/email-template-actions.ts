'use server'

import { revalidatePath } from 'next/cache'
import { getSession } from '@/lib/dashboard/auth'
import { canAccessSection } from '@/lib/dashboard/rbac'
import { sanityWriteClient } from '@/lib/sanity'
import {
  MANAGED_EMAIL_MAP,
  type EmailBranding,
  type EmailTemplateBlock,
  type EmailTemplateContent,
} from '@/lib/email/registry'

/**
 * Email desk server actions. Every mutation re-checks the section grant and
 * writes through the server-only Sanity write client.
 */

type ActionResult<T = undefined> =
  | (T extends undefined ? { ok: true } : { ok: true; data: T })
  | { ok: false; error: string }

async function guard(): Promise<boolean> {
  const session = await getSession()
  return Boolean(session && canAccessSection(session.role, 'emails', session))
}

const DENIED = 'You do not have permission to manage automated emails.'

function cleanString(value: unknown, maxLength: number): string {
  return typeof value === 'string' ? value.slice(0, maxLength) : ''
}

const BLOCK_STYLES = new Set<EmailTemplateBlock['style']>([
  'paragraph',
  'lead',
  'sectionTitle',
  'notice',
  'divider',
  'list',
  'button',
  'code',
  'details',
  'raw',
])

const NOTICE_TONES = new Set(['info', 'success', 'warning', 'neutral'])

export async function saveEmailTemplateAction(
  key: string,
  content: EmailTemplateContent
): Promise<ActionResult> {
  if (!(await guard())) return { ok: false, error: DENIED }
  const definition = MANAGED_EMAIL_MAP[key]
  if (!definition) return { ok: false, error: 'Unknown email template.' }

  const blocks = (Array.isArray(content.blocks) ? content.blocks : [])
    .slice(0, 40)
    .map((block, index) => ({
      _key: `block-${index + 1}`,
      _type: 'emailBlock',
      style: BLOCK_STYLES.has(block.style) ? block.style : 'paragraph',
      ...(block.text !== undefined ? { text: cleanString(block.text, 8000) } : {}),
      ...(block.title ? { title: cleanString(block.title, 300) } : {}),
      ...(block.href ? { href: cleanString(block.href, 1000) } : {}),
      ...(block.caption ? { caption: cleanString(block.caption, 300) } : {}),
      ...(block.note ? { note: cleanString(block.note, 500) } : {}),
      ...(block.tone && NOTICE_TONES.has(block.tone) ? { tone: block.tone } : {}),
    }))

  try {
    await sanityWriteClient.createOrReplace({
      _id: `emailTemplate-${key}`,
      _type: 'emailTemplate',
      key,
      enabled: content.enabled !== false,
      subject: cleanString(content.subject, 300),
      preheader: cleanString(content.preheader, 300),
      eyebrow: cleanString(content.eyebrow, 300),
      title: cleanString(content.title, 300),
      blocks,
      signatureName: cleanString(content.signatureName, 200),
      signatureRole: cleanString(content.signatureRole, 200),
      footerNote: cleanString(content.footerNote, 2000),
    })
  } catch (error) {
    console.error('[email-desk] save template failed:', error)
    return { ok: false, error: 'Could not save the template. Please try again.' }
  }

  revalidatePath('/dashboard/emails')
  return { ok: true }
}

export async function resetEmailTemplateAction(key: string): Promise<ActionResult> {
  if (!(await guard())) return { ok: false, error: DENIED }
  if (!MANAGED_EMAIL_MAP[key]) return { ok: false, error: 'Unknown email template.' }

  try {
    await sanityWriteClient.delete(`emailTemplate-${key}`)
  } catch (error) {
    // A missing document is a successful reset.
    const message = error instanceof Error ? error.message : String(error)
    if (!/not found|does not exist|404/i.test(message)) {
      console.error('[email-desk] reset template failed:', error)
      return { ok: false, error: 'Could not reset the template. Please try again.' }
    }
  }

  revalidatePath('/dashboard/emails')
  return { ok: true }
}

export async function saveEmailBrandingAction(branding: EmailBranding): Promise<ActionResult> {
  if (!(await guard())) return { ok: false, error: DENIED }

  const colour = (value: unknown, fallback: string) => {
    const cleaned = cleanString(value, 32).trim()
    return /^#[0-9a-f]{3,8}$/i.test(cleaned) ? cleaned : fallback
  }

  try {
    await sanityWriteClient.createIfNotExists({ _id: 'emailSettings', _type: 'emailSettings' })
    await sanityWriteClient
      .patch('emailSettings')
      .set({
        organisationName: cleanString(branding.organisationName, 200),
        shortName: cleanString(branding.shortName, 40),
        motto: cleanString(branding.motto, 300),
        venue: cleanString(branding.venue, 200),
        address: cleanString(branding.address, 300),
        servicesLine: cleanString(branding.servicesLine, 300),
        siteUrl: cleanString(branding.siteUrl, 300),
        logoUrl: cleanString(branding.logoUrl, 1000),
        headerWordmark: cleanString(branding.headerWordmark, 300),
        headerLabel: cleanString(branding.headerLabel, 200),
        brandColor: colour(branding.brandColor, '#0077cc'),
        brandLightColor: colour(branding.brandLightColor, '#0095ff'),
        inkColor: colour(branding.inkColor, '#0f172a'),
        bodyColor: colour(branding.bodyColor, '#3d4c63'),
        mutedColor: colour(branding.mutedColor, '#71809a'),
        hairlineColor: colour(branding.hairlineColor, '#e6ecf4'),
        backgroundColor: colour(branding.backgroundColor, '#f4f7fb'),
        headingFont: cleanString(branding.headingFont, 300),
        bodyFont: cleanString(branding.bodyFont, 300),
      })
      .commit()
  } catch (error) {
    console.error('[email-desk] save branding failed:', error)
    return { ok: false, error: 'Could not save branding. Please try again.' }
  }

  revalidatePath('/dashboard/emails')
  return { ok: true }
}

export async function uploadEmailLogoAction(
  formData: FormData
): Promise<ActionResult<{ logoUrl: string }>> {
  if (!(await guard())) return { ok: false, error: DENIED }
  const file = formData.get('logo')
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, error: 'Choose an image file first.' }
  }
  if (!file.type.startsWith('image/')) return { ok: false, error: 'The logo must be an image.' }
  if (file.size > 5 * 1024 * 1024) return { ok: false, error: 'The logo must be under 5 MB.' }

  try {
    const asset = await sanityWriteClient.assets.upload(
      'image',
      Buffer.from(await file.arrayBuffer()),
      { filename: file.name, contentType: file.type }
    )
    await sanityWriteClient.createIfNotExists({ _id: 'emailSettings', _type: 'emailSettings' })
    await sanityWriteClient
      .patch('emailSettings')
      .set({ logo: { _type: 'image', asset: { _type: 'reference', _ref: asset._id } } })
      .commit()
    revalidatePath('/dashboard/emails')
    return { ok: true, data: { logoUrl: asset.url } }
  } catch (error) {
    console.error('[email-desk] logo upload failed:', error)
    return { ok: false, error: 'Could not upload the logo. Please try again.' }
  }
}
