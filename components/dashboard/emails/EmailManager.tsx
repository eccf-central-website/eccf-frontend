'use client'

/**
 * EmailManager — the automated email desk.
 *
 * Three surfaces:
 *  - Preview: live HTML rendered by the exact same template renderer used when
 *    real emails are sent (desktop / mobile width toggle).
 *  - Content: subject, preheader, eyebrow, headline, body blocks, signature and
 *    footer note for each of the registered automated emails.
 *  - Branding: logo, wordmark, footer lines and the shared colour palette.
 *
 * Saves go through server actions into the Sanity dataset; the page reloads
 * with the stored values.
 */

import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  Eye,
  FileText,
  Loader2,
  Mail,
  Palette,
  Plus,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react'
import { Button } from '@/components/dashboard/ui/button'
import { Input } from '@/components/dashboard/ui/input'
import { cn } from '@/lib/utils'
import {
  MANAGED_EMAILS,
  MANAGED_EMAIL_MAP,
  sampleVariables,
  type EmailBlockStyle,
  type EmailBranding,
  type EmailTemplateBlock,
  type EmailTemplateContent,
} from '@/lib/email/registry'
import {
  renderTemplateHtml,
  renderTemplateSubject,
  renderTemplateText,
} from '@/lib/email/template-render'
import {
  resetEmailTemplateAction,
  saveEmailBrandingAction,
  saveEmailTemplateAction,
  uploadEmailLogoAction,
} from '@/app/actions/email-template-actions'

interface EmailManagerProps {
  branding: EmailBranding
  storedTemplates: Record<string, EmailTemplateContent>
}

type View = 'preview' | 'content' | 'branding'
type Toast = { tone: 'ok' | 'err'; text: string } | null

const CATEGORY_ORDER = ['Workforce', 'Leadership', 'Bulletins', 'Intake alerts'] as const

const BLOCK_STYLES: EmailBlockStyle[] = [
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
]

const COLOUR_FIELDS: Array<{ key: keyof EmailBranding; label: string }> = [
  { key: 'brandColor', label: 'Brand' },
  { key: 'brandLightColor', label: 'Brand accent' },
  { key: 'inkColor', label: 'Headings' },
  { key: 'bodyColor', label: 'Body text' },
  { key: 'mutedColor', label: 'Muted text' },
  { key: 'hairlineColor', label: 'Hairlines' },
  { key: 'backgroundColor', label: 'Background' },
]

function blockPlaceholder(style: EmailBlockStyle): string {
  switch (style) {
    case 'list':
      return 'One list item per line…'
    case 'details':
      return 'Label | Value\nLabel | Value'
    case 'button':
      return 'Button label'
    case 'notice':
      return 'Notice body…'
    case 'sectionTitle':
      return 'Section heading'
    default:
      return 'Text… supports {{variables}} and basic HTML'
  }
}

export default function EmailManager({ branding, storedTemplates }: EmailManagerProps) {
  const [selectedKey, setSelectedKey] = useState<string>(MANAGED_EMAILS[0].key)
  const [drafts, setDrafts] = useState<Record<string, EmailTemplateContent>>(() =>
    Object.fromEntries(
      MANAGED_EMAILS.map((definition) => [
        definition.key,
        storedTemplates[definition.key] ?? definition.defaults,
      ])
    )
  )
  const [customised, setCustomised] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(MANAGED_EMAILS.map((d) => [d.key, Boolean(storedTemplates[d.key])]))
  )
  const [brandingDraft, setBrandingDraft] = useState<EmailBranding>(branding)
  const [view, setView] = useState<View>('preview')
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop')
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [toast, setToast] = useState<Toast>(null)

  const definition = MANAGED_EMAIL_MAP[selectedKey]
  const draft = drafts[selectedKey]

  const preview = useMemo(() => {
    const vars = sampleVariables(definition)
    const subject = renderTemplateSubject(draft, vars)
    const text = renderTemplateText(draft, vars)
    const html =
      definition.format === 'html'
        ? renderTemplateHtml({
            content: draft,
            branding: brandingDraft,
            vars,
            details: definition.sampleDetails,
          })
        : ''
    return { subject, text, html }
  }, [definition, draft, brandingDraft])

  function updateDraft(patch: Partial<EmailTemplateContent>) {
    setDrafts((current) => ({ ...current, [selectedKey]: { ...current[selectedKey], ...patch } }))
  }

  function updateBlock(index: number, patch: Partial<EmailTemplateBlock>) {
    updateDraft({
      blocks: draft.blocks.map((block, i) => (i === index ? { ...block, ...patch } : block)),
    })
  }

  function addBlock(style: EmailBlockStyle) {
    updateDraft({ blocks: [...draft.blocks, { style }] })
  }

  function removeBlock(index: number) {
    updateDraft({ blocks: draft.blocks.filter((_, i) => i !== index) })
  }

  function moveBlock(index: number, direction: -1 | 1) {
    const target = index + direction
    if (target < 0 || target >= draft.blocks.length) return
    const blocks = [...draft.blocks]
    ;[blocks[index], blocks[target]] = [blocks[target], blocks[index]]
    updateDraft({ blocks })
  }

  async function saveTemplate() {
    setSaving(true)
    setToast(null)
    const result = await saveEmailTemplateAction(selectedKey, draft)
    setSaving(false)
    if (result.ok) {
      setCustomised((current) => ({ ...current, [selectedKey]: true }))
      setToast({ tone: 'ok', text: `Saved “${definition.name}”.` })
    } else {
      setToast({ tone: 'err', text: result.error })
    }
  }

  async function resetTemplate() {
    setSaving(true)
    setToast(null)
    const result = await resetEmailTemplateAction(selectedKey)
    setSaving(false)
    if (result.ok) {
      setDrafts((current) => ({ ...current, [selectedKey]: definition.defaults }))
      setCustomised((current) => ({ ...current, [selectedKey]: false }))
      setToast({ tone: 'ok', text: `“${definition.name}” is back to the built-in copy.` })
    } else {
      setToast({ tone: 'err', text: result.error })
    }
  }

  async function saveBranding() {
    setSaving(true)
    setToast(null)
    const result = await saveEmailBrandingAction(brandingDraft)
    setSaving(false)
    setToast(
      result.ok
        ? { tone: 'ok', text: 'Branding saved.' }
        : { tone: 'err', text: result.error }
    )
  }

  async function uploadLogo(file: File) {
    setUploading(true)
    setToast(null)
    const formData = new FormData()
    formData.set('logo', file)
    const result = await uploadEmailLogoAction(formData)
    setUploading(false)
    if (result.ok) {
      setBrandingDraft((current) => ({ ...current, logoUrl: result.data.logoUrl }))
      setToast({ tone: 'ok', text: 'Logo uploaded.' })
    } else {
      setToast({ tone: 'err', text: result.error })
    }
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-xs font-bold uppercase tracking-[0.18em] text-primary">
            Communications
          </p>
          <h1 className="mt-1 font-heading text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Automated Emails
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Every email the fellowship sends automatically, with its full text, header, footer,
            colours and logo. Changes apply immediately after saving.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant={view === 'branding' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setView('branding')}
          >
            <Palette /> Branding
          </Button>
          <Button
            variant={view !== 'branding' && view === 'preview' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setView('preview')}
          >
            <Eye /> Preview
          </Button>
          <Button
            variant={view !== 'branding' && view === 'content' ? 'default' : 'outline'}
            size="sm"
            onClick={() => setView('content')}
          >
            <FileText /> Content
          </Button>
        </div>
      </div>

      {toast && (
        <div
          role="status"
          className={cn(
            'flex items-center gap-2 rounded-lg border px-3 py-2 text-sm',
            toast.tone === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-800'
          )}
        >
          {toast.tone === 'ok' ? <Check className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
          {toast.text}
        </div>
      )}

      {view === 'branding' ? (
        <BrandingPanel
          branding={brandingDraft}
          saving={saving}
          uploading={uploading}
          onChange={(patch) => setBrandingDraft((current) => ({ ...current, ...patch }))}
          onUploadLogo={uploadLogo}
          onSave={saveBranding}
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
          {/* Email list */}
          <aside className="rounded-xl border border-border bg-card p-2">
            {CATEGORY_ORDER.map((category) => {
              const items = MANAGED_EMAILS.filter((item) => item.category === category)
              if (items.length === 0) return null
              return (
                <div key={category} className="mb-2 last:mb-0">
                  <p className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                    {category}
                  </p>
                  <ul className="space-y-0.5">
                    {items.map((item) => (
                      <li key={item.key}>
                        <button
                          type="button"
                          onClick={() => setSelectedKey(item.key)}
                          className={cn(
                            'flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm transition-colors',
                            item.key === selectedKey
                              ? 'bg-primary/10 font-semibold text-primary'
                              : 'text-foreground hover:bg-muted'
                          )}
                        >
                          <Mail className="h-4 w-4 shrink-0" />
                          <span className="min-w-0 flex-1 truncate">{item.name}</span>
                          {customised[item.key] && (
                            <span
                              className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary"
                              title="Customised"
                            />
                          )}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )
            })}
          </aside>

          {/* Editor / preview */}
          <section className="min-w-0 space-y-4">
            <div className="rounded-xl border border-border bg-card p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="font-heading text-lg font-bold text-foreground">{definition.name}</h2>
                  <p className="mt-0.5 text-sm text-muted-foreground">{definition.description}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    <strong>Trigger:</strong> {definition.trigger} · <strong>Audience:</strong>{' '}
                    {definition.audience}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-2 text-xs font-medium text-foreground">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-[var(--primary)]"
                      checked={draft.enabled}
                      onChange={(event) => updateDraft({ enabled: event.target.checked })}
                    />
                    Use this template
                  </label>
                </div>
              </div>

              {view === 'preview' ? (
                <div className="mt-4 space-y-3">
                  <div className="rounded-lg border border-border bg-muted/40 p-3 text-sm">
                    <p className="text-muted-foreground">
                      <span className="font-semibold text-foreground">Subject:</span> {preview.subject}
                    </p>
                    <p className="mt-1 text-muted-foreground">
                      <span className="font-semibold text-foreground">Preheader:</span>{' '}
                      {renderTemplateSubject({ ...draft, subject: draft.preheader }, sampleVariables(definition))}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant={device === 'desktop' ? 'default' : 'outline'}
                      onClick={() => setDevice('desktop')}
                    >
                      Desktop
                    </Button>
                    <Button
                      size="sm"
                      variant={device === 'mobile' ? 'default' : 'outline'}
                      onClick={() => setDevice('mobile')}
                    >
                      Mobile
                    </Button>
                    <span className="ml-auto text-xs text-muted-foreground">
                      Live preview · sample data
                    </span>
                  </div>

                  {definition.format === 'html' ? (
                    <div className={cn('mx-auto w-full', device === 'mobile' && 'max-w-[390px]')}>
                      <iframe
                        title={`Preview of ${definition.name}`}
                        srcDoc={preview.html}
                        className="h-[620px] w-full rounded-lg border border-border bg-white"
                      />
                    </div>
                  ) : (
                    <pre className="max-h-[620px] overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-muted/30 p-4 font-mono text-sm text-foreground">
                      {preview.text}
                    </pre>
                  )}
                </div>
              ) : (
                <div className="mt-4 space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Subject line">
                      <Input
                        value={draft.subject}
                        onChange={(event) => updateDraft({ subject: event.target.value })}
                      />
                    </Field>
                    <Field label="Preheader (inbox preview)">
                      <Input
                        value={draft.preheader}
                        onChange={(event) => updateDraft({ preheader: event.target.value })}
                      />
                    </Field>
                    <Field label="Eyebrow label">
                      <Input
                        value={draft.eyebrow}
                        onChange={(event) => updateDraft({ eyebrow: event.target.value })}
                      />
                    </Field>
                    <Field label="Headline">
                      <Input
                        value={draft.title}
                        onChange={(event) => updateDraft({ title: event.target.value })}
                      />
                    </Field>
                  </div>

                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                      Body blocks
                    </p>
                    <div className="space-y-2">
                      {draft.blocks.map((block, index) => (
                        <div key={index} className="rounded-lg border border-border p-2.5">
                          <div className="mb-2 flex items-center gap-1.5">
                            <select
                              value={block.style}
                              onChange={(event) =>
                                updateBlock(index, { style: event.target.value as EmailBlockStyle })
                              }
                              className="h-8 rounded-md border border-input bg-background px-2 text-xs font-semibold"
                            >
                              {BLOCK_STYLES.map((style) => (
                                <option key={style} value={style}>
                                  {style}
                                </option>
                              ))}
                            </select>
                            <div className="ml-auto flex items-center gap-1">
                              <IconAction
                                label="Move up"
                                disabled={index === 0}
                                onClick={() => moveBlock(index, -1)}
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </IconAction>
                              <IconAction
                                label="Move down"
                                disabled={index === draft.blocks.length - 1}
                                onClick={() => moveBlock(index, 1)}
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </IconAction>
                              <IconAction label="Remove block" onClick={() => removeBlock(index)}>
                                <Trash2 className="h-3.5 w-3.5" />
                              </IconAction>
                            </div>
                          </div>

                          {block.style !== 'divider' && (
                            <textarea
                              value={block.text ?? ''}
                              onChange={(event) => updateBlock(index, { text: event.target.value })}
                              placeholder={blockPlaceholder(block.style)}
                              rows={block.style === 'paragraph' || block.style === 'lead' ? 3 : 2}
                              className="w-full resize-y rounded-md border border-input bg-background px-2.5 py-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            />
                          )}

                          <div className="mt-2 grid gap-2 sm:grid-cols-2">
                            {block.style === 'notice' && (
                              <>
                                <Input
                                  value={block.title ?? ''}
                                  onChange={(event) => updateBlock(index, { title: event.target.value })}
                                  placeholder="Notice title"
                                  className="h-8 text-xs"
                                />
                                <select
                                  value={block.tone ?? 'info'}
                                  onChange={(event) =>
                                    updateBlock(index, {
                                      tone: event.target.value as EmailTemplateBlock['tone'],
                                    })
                                  }
                                  className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                                >
                                  {['info', 'success', 'warning', 'neutral'].map((tone) => (
                                    <option key={tone} value={tone}>
                                      {tone}
                                    </option>
                                  ))}
                                </select>
                              </>
                            )}
                            {block.style === 'button' && (
                              <Input
                                value={block.href ?? ''}
                                onChange={(event) => updateBlock(index, { href: event.target.value })}
                                placeholder="Button URL (supports {{variables}})"
                                className="h-8 text-xs sm:col-span-2"
                              />
                            )}
                            {block.style === 'code' && (
                              <>
                                <Input
                                  value={block.caption ?? ''}
                                  onChange={(event) => updateBlock(index, { caption: event.target.value })}
                                  placeholder="Code caption"
                                  className="h-8 text-xs"
                                />
                                <Input
                                  value={block.note ?? ''}
                                  onChange={(event) => updateBlock(index, { note: event.target.value })}
                                  placeholder="Code note"
                                  className="h-8 text-xs"
                                />
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="mt-2 flex items-center gap-2">
                      <select
                        defaultValue=""
                        onChange={(event) => {
                          if (!event.target.value) return
                          addBlock(event.target.value as EmailBlockStyle)
                          event.target.value = ''
                        }}
                        className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                      >
                        <option value="">Add block…</option>
                        {BLOCK_STYLES.map((style) => (
                          <option key={style} value={style}>
                            {style}
                          </option>
                        ))}
                      </select>
                      <Plus className="h-4 w-4 text-muted-foreground" />
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Signature name">
                      <Input
                        value={draft.signatureName}
                        onChange={(event) => updateDraft({ signatureName: event.target.value })}
                      />
                    </Field>
                    <Field label="Signature role">
                      <Input
                        value={draft.signatureRole}
                        onChange={(event) => updateDraft({ signatureRole: event.target.value })}
                      />
                    </Field>
                  </div>
                  <Field label="Footer note">
                    <textarea
                      value={draft.footerNote}
                      onChange={(event) => updateDraft({ footerNote: event.target.value })}
                      rows={2}
                      className="w-full rounded-md border border-input bg-background px-2.5 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </Field>

                  {definition.variables.length > 0 && (
                    <div className="rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground">
                      <p className="font-semibold text-foreground">Available variables</p>
                      <ul className="mt-1 grid gap-1 sm:grid-cols-2">
                        {definition.variables.map((variable) => (
                          <li key={variable.key}>
                            <code className="font-mono text-foreground">{`{{${variable.key}}}`}</code>{' '}
                            — {variable.description}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-3">
                <Button size="sm" onClick={saveTemplate} disabled={saving}>
                  {saving ? <Loader2 className="animate-spin" /> : <Save />} Save template
                </Button>
                <Button size="sm" variant="outline" onClick={resetTemplate} disabled={saving}>
                  <RotateCcw /> Reset to built-in
                </Button>
                {customised[selectedKey] && (
                  <span className="text-xs font-medium text-primary">Customised</span>
                )}
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-semibold text-foreground">{label}</span>
      {children}
    </label>
  )
}

function IconAction({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string
  onClick: () => void
  disabled?: boolean
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40"
    >
      {children}
    </button>
  )
}

function BrandingPanel({
  branding,
  saving,
  uploading,
  onChange,
  onUploadLogo,
  onSave,
}: {
  branding: EmailBranding
  saving: boolean
  uploading: boolean
  onChange: (patch: Partial<EmailBranding>) => void
  onUploadLogo: (file: File) => void
  onSave: () => void
}) {
  return (
    <div className="space-y-4 rounded-xl border border-border bg-card p-4">
      <div>
        <h2 className="font-heading text-lg font-bold text-foreground">Email branding</h2>
        <p className="text-sm text-muted-foreground">
          Shared by every automated email: masthead, footer, logo and palette.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Organisation name">
          <Input
            value={branding.organisationName}
            onChange={(event) => onChange({ organisationName: event.target.value })}
          />
        </Field>
        <Field label="Short name">
          <Input value={branding.shortName} onChange={(event) => onChange({ shortName: event.target.value })} />
        </Field>
        <Field label="Header wordmark">
          <Input
            value={branding.headerWordmark}
            onChange={(event) => onChange({ headerWordmark: event.target.value })}
          />
        </Field>
        <Field label="Header label">
          <Input
            value={branding.headerLabel}
            onChange={(event) => onChange({ headerLabel: event.target.value })}
          />
        </Field>
        <Field label="Motto">
          <Input value={branding.motto} onChange={(event) => onChange({ motto: event.target.value })} />
        </Field>
        <Field label="Public site URL">
          <Input value={branding.siteUrl} onChange={(event) => onChange({ siteUrl: event.target.value })} />
        </Field>
        <Field label="Venue line">
          <Input value={branding.venue} onChange={(event) => onChange({ venue: event.target.value })} />
        </Field>
        <Field label="Address line">
          <Input value={branding.address} onChange={(event) => onChange({ address: event.target.value })} />
        </Field>
        <Field label="Weekly services line">
          <Input
            value={branding.servicesLine}
            onChange={(event) => onChange({ servicesLine: event.target.value })}
          />
        </Field>
        <Field label="Heading font">
          <Input
            value={branding.headingFont}
            onChange={(event) => onChange({ headingFont: event.target.value })}
            placeholder="'Belleza', 'Segoe UI', Arial, sans-serif"
            className="font-mono text-xs"
          />
        </Field>
        <Field label="Body font">
          <Input
            value={branding.bodyFont}
            onChange={(event) => onChange({ bodyFont: event.target.value })}
            placeholder="'Work Sans', -apple-system, 'Segoe UI', Arial, sans-serif"
            className="font-mono text-xs"
          />
        </Field>
        <Field label="Logo URL">
          <Input value={branding.logoUrl} onChange={(event) => onChange({ logoUrl: event.target.value })} />
        </Field>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-border p-3">
        <label className="text-sm font-medium text-foreground">
          Upload logo
          <input
            type="file"
            accept="image/*"
            className="mt-1 block text-xs text-muted-foreground"
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) onUploadLogo(file)
              event.target.value = ''
            }}
          />
        </label>
        {uploading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
        <span className="text-xs text-muted-foreground">PNG or SVG, up to 5 MB.</span>
      </div>

      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          Palette
        </p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {COLOUR_FIELDS.map((field) => (
            <label
              key={field.key}
              className="flex items-center gap-2 rounded-lg border border-border p-2"
            >
              <input
                type="color"
                value={branding[field.key] as string}
                onChange={(event) => onChange({ [field.key]: event.target.value })}
                className="h-8 w-10 cursor-pointer rounded border-0 bg-transparent p-0"
              />
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-semibold text-foreground">{field.label}</span>
                <Input
                  value={branding[field.key] as string}
                  onChange={(event) => onChange({ [field.key]: event.target.value })}
                  className="mt-1 h-7 font-mono text-xs"
                />
              </span>
            </label>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-2 border-t border-border pt-3">
        <Button size="sm" onClick={onSave} disabled={saving}>
          {saving ? <Loader2 className="animate-spin" /> : <Save />} Save branding
        </Button>
      </div>
    </div>
  )
}
