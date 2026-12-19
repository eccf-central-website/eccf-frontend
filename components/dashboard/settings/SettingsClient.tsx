'use client'

/**
 * Personal Settings — /dashboard/settings
 *
 * Everyone signed in can manage their own profile photo, review the identity
 * details attached to their dashboard account, and choose the appearance
 * theme. Workforce operations (approvals, offboarding, roster imports) live on
 * the Workers and Executives pages, not here.
 */

import { useState } from 'react'
import { Check, Moon, Sun, UserRound } from 'lucide-react'
import type { WorkerRole } from '@/types'
import { ROLE_LABELS, getLeaderPostTitle } from '@/lib/dashboard/rbac'
import { useTheme, type Theme } from '@/components/dashboard/theme/ThemeProvider'
import ProfilePhotoDialog from '@/components/dashboard/profile/ProfilePhotoDialog'
import { cn } from '@/lib/utils'

interface SettingsClientProps {
  name?: string
  email?: string
  role: WorkerRole
  team?: string
  teams?: string[]
  excoPosition?: string
  hall?: string
  /** Teams the executive leads or assists over, e.g. "Media (Lead)". */
  ledTeams?: string[]
  /** Teams the executive belongs to as a member (can differ from ledTeams). */
  memberTeams?: string[]
  profileImageUrl?: string
}

const THEME_OPTIONS: Array<{
  value: Theme
  label: string
  description: string
  icon: typeof Sun
}> = [
  {
    value: 'light',
    label: 'Light',
    description: 'Bright surfaces for daytime and well-lit rooms.',
    icon: Sun,
  },
  {
    value: 'dark',
    label: 'Dark',
    description: 'Low-glare surfaces for evening and low light.',
    icon: Moon,
  },
]

export default function SettingsClient({
  name,
  email,
  role,
  team,
  teams,
  excoPosition,
  hall,
  ledTeams = [],
  memberTeams = [],
  profileImageUrl,
}: SettingsClientProps) {
  const { theme, setTheme } = useTheme()

  const [currentPhoto, setCurrentPhoto] = useState<string | undefined>(profileImageUrl)
  const [imgError, setImgError] = useState(false)
  const [isPhotoDialogOpen, setIsPhotoDialogOpen] = useState(false)

  const displayName = name || excoPosition || ROLE_LABELS[role]
  const initials = name
    ? name
        .trim()
        .split(/\s+/)
        .map((part) => part[0])
        .slice(0, 2)
        .join('')
        .toUpperCase()
    : null

  const identityRows: Array<{ label: string; value?: string }> = [
    { label: 'Full name', value: name },
    { label: 'Email address', value: email },
    { label: 'Leadership role', value: getLeaderPostTitle({ role, excoPosition, team, teams }) },
    { label: 'Teams led', value: ledTeams.join(', ') },
    { label: 'Team membership', value: memberTeams.join(', ') },
    { label: 'Hall', value: hall },
    { label: 'Account type', value: ROLE_LABELS[role] },
  ]

  return (
    <div className="space-y-6">
      {/* Profile */}
      <section
        aria-labelledby="settings-profile-heading"
        className="rounded-[var(--radius-card)] bg-card p-5 shadow-sm sm:p-6"
      >
        <div>
          <h2
            id="settings-profile-heading"
            className="font-sans text-lg font-semibold text-foreground"
          >
            Profile
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Your photo and identity details across the Exco Dashboard.
          </p>
        </div>

        <div className="mt-5 flex flex-col gap-5 sm:flex-row sm:items-start">
          <div className="flex shrink-0 flex-col items-center gap-3 sm:items-start">
            <div className="relative h-24 w-24 overflow-hidden rounded-full bg-primary/10 ring-2 ring-primary/25">
              {currentPhoto && !imgError ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={currentPhoto}
                  alt={displayName}
                  className="h-full w-full object-cover"
                  onError={() => setImgError(true)}
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-2xl font-semibold text-primary">
                  {initials || (
                    <UserRound className="h-8 w-8 text-primary/70" aria-hidden="true" />
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setIsPhotoDialogOpen(true)}
              className="inline-flex min-h-11 items-center justify-center rounded-[var(--radius-control)] border border-input bg-background px-3.5 text-sm font-medium text-foreground shadow-sm transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-10"
            >
              Change photo
            </button>
          </div>

          <dl className="grid min-w-0 flex-1 gap-x-8 gap-y-4 sm:grid-cols-2">
            {identityRows.map((row) => (
              <div key={row.label} className="min-w-0">
                <dt className="text-[13px] font-medium text-muted-foreground">{row.label}</dt>
                <dd className="mt-0.5 truncate text-sm font-medium text-foreground">
                  {row.value || 'Not set'}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* Appearance */}
      <section
        aria-labelledby="settings-appearance-heading"
        className="rounded-[var(--radius-card)] bg-card p-5 shadow-sm sm:p-6"
      >
        <div>
          <h2
            id="settings-appearance-heading"
            className="font-sans text-lg font-semibold text-foreground"
          >
            Appearance
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Choose how the dashboard looks on this device. The choice is remembered for your next
            visit.
          </p>
        </div>

        <div role="group" aria-label="Theme" className="mt-5 grid gap-3 sm:grid-cols-2">
          {THEME_OPTIONS.map((option) => {
            const Icon = option.icon
            const isActive = theme === option.value
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={isActive}
                onClick={() => setTheme(option.value)}
                className={cn(
                  'flex min-h-11 items-center gap-3 rounded-[var(--radius-control)] border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  isActive
                    ? 'border-primary bg-primary/5'
                    : 'border-border bg-background hover:bg-muted/60'
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'flex h-10 w-10 shrink-0 items-center justify-center rounded-[calc(var(--radius-control)-2px)]',
                    isActive ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'
                  )}
                >
                  <Icon className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-foreground">
                    {option.label}
                  </span>
                  <span className="block text-[13px] text-muted-foreground">
                    {option.description}
                  </span>
                </span>
                {isActive && (
                  <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                )}
              </button>
            )
          })}
        </div>
      </section>

      <ProfilePhotoDialog
        open={isPhotoDialogOpen}
        onOpenChange={setIsPhotoDialogOpen}
        name={name}
        team={team}
        currentPhotoUrl={currentPhoto}
        onSaved={(url) => {
          setCurrentPhoto(url)
          setImgError(false)
        }}
      />
    </div>
  )
}
