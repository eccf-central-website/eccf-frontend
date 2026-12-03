'use client'

import { useMemo } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { useTheme } from '@/components/dashboard/theme/ThemeProvider'
import PwaPromptSuppressor from '@/components/common/PwaPromptSuppressor'
import LoadingState from '@/components/common/LoadingState'

/**
 * Shared borderless, canvas-first auth shell for /login and /sign-up.
 *
 * Aligns Clerk Core 2 styling with the ECCF dashboard theme settings
 * (Midnight dark / Cool-mist light) and mirrors /register's clean editorial
 * rhythm: depth-layered emblem + uppercase eyebrow + Belleza display
 * heading + borderless tonal fields and gradient CTA directly on the canvas.
 */

function readCssHslVar(name: string): string | undefined {
  if (typeof window === 'undefined') return undefined
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  const match = raw.match(/^(\d+(?:\.\d+)?)\s+([\d.]+)%\s+([\d.]+)%$/)
  if (!match) return undefined
  return `hsl(${Math.round(Number(match[1]))}, ${match[2]}%, ${match[3]}%)`
}

export function useClerkAuthAppearance() {
  const { theme } = useTheme()
  const isDark = theme === 'dark'

  return useMemo(() => {
    const colorBackground =
      readCssHslVar('--background') || (isDark ? 'hsl(222, 47%, 7%)' : 'hsl(214, 24%, 95%)')
    const colorPrimary =
      readCssHslVar('--primary') || (isDark ? 'hsl(205, 100%, 55%)' : 'hsl(205, 100%, 40%)')
    const colorText =
      readCssHslVar('--foreground') || (isDark ? 'hsl(216, 28%, 88%)' : 'hsl(222, 42%, 6%)')
    const colorTextSecondary =
      readCssHslVar('--muted-foreground') ||
      (isDark ? 'hsl(215, 16%, 62%)' : 'hsl(215, 19%, 35%)')
    const colorDanger =
      readCssHslVar('--destructive') || (isDark ? 'hsl(0, 76%, 64%)' : 'hsl(0, 72%, 46%)')
    const colorSuccess =
      readCssHslVar('--success') || (isDark ? 'hsl(155, 65%, 48%)' : 'hsl(161, 94%, 24%)')

    return {
      layout: {
        logoPlacement: 'none' as const,
        socialButtonsVariant: 'blockButton' as const,
        socialButtonsPlacement: 'top' as const,
      },
      variables: {
        colorPrimary,
        colorTextOnPrimaryBackground: '#ffffff',
        colorBackground,
        colorInputBackground: isDark ? '#151c2e' : '#ffffff',
        colorInputText: colorText,
        colorText,
        colorTextSecondary,
        colorNeutral: isDark ? '#d8e0ea' : '#090d16',
        colorDanger,
        colorSuccess,
        borderRadius: '1rem',
        spacingUnit: '1rem',
        fontFamily: 'var(--font-work-sans), system-ui, sans-serif',
        fontFamilyButtons: 'var(--font-work-sans), system-ui, sans-serif',
      },
      elements: {
        rootBox: 'w-full flex justify-center overflow-visible',
        cardBox: 'w-full bg-transparent border-0 shadow-none rounded-none overflow-visible',
        card: 'w-full bg-transparent border-0 shadow-none rounded-none p-0 m-0 gap-6 overflow-visible',
        header: 'items-center text-center gap-2 mb-1',
        logoBox: 'hidden',
        headerTitle:
          'font-heading font-normal text-[1.875rem] sm:text-[2.25rem] leading-tight tracking-tight text-foreground',
        headerSubtitle:
          'text-sm sm:text-[15px] text-muted-foreground font-normal leading-relaxed max-w-sm mx-auto',
        main: 'gap-5 overflow-visible',
        socialButtons: 'gap-3 overflow-visible',
        socialButtonsBlockButton:
          'h-[54px] w-full rounded-2xl border-0 px-5 overflow-visible font-medium transition-all duration-150 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/25',
        socialButtonsBlockButtonText: 'text-[15px] font-medium text-foreground',
        badge:
          'bg-[#dff0ff] text-[#0066b8] dark:bg-[#102a46] dark:text-[#7cc4ff] border-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold shadow-none',
        dividerRow: 'my-1',
        dividerLine: 'bg-foreground/10',
        dividerText:
          'text-muted-foreground/75 text-[11px] font-mono font-semibold uppercase tracking-[0.18em] px-2',
        form: 'gap-5 overflow-visible',
        formFieldRow: 'gap-4',
        formField: 'gap-2',
        formFieldLabelRow: 'mb-0',
        formFieldLabel:
          'text-muted-foreground text-xs font-bold uppercase tracking-[0.12em]',
        formFieldInput:
          'h-[54px] w-full rounded-2xl border-0 px-4 text-base text-foreground placeholder:text-muted-foreground/60 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/25 transition-all duration-150',
        formFieldInputGroup: 'rounded-2xl border-0',
        formFieldInputShowPasswordButton:
          'border-0 bg-transparent text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 rounded-xl',
        formButtonPrimary:
          'h-[54px] w-full rounded-2xl border-0 bg-gradient-to-r from-[#006ec4] to-[#008ef5] hover:brightness-110 active:scale-[0.99] text-white font-semibold text-[15px] tracking-wide shadow-[0_6px_16px_-4px_rgba(0,125,230,0.28)] transition-all duration-150 mt-1 mb-2 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/35',
        formButtonReset:
          'h-12 rounded-2xl border-0 text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors',
        footer: 'bg-transparent border-0 shadow-none pt-5 mt-1 overflow-visible',
        footerAction: 'hidden',
        footerActionText: 'text-muted-foreground',
        footerActionLink:
          'text-primary hover:text-primary/80 font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 rounded',
        footerPages: 'bg-transparent border-0',
        footerPagesLink: 'text-muted-foreground/70 hover:text-foreground text-xs',
        identityPreview:
          'border-0 rounded-2xl px-4 py-3',
        identityPreviewText: 'text-foreground text-sm font-medium',
        identityPreviewEditButton:
          'text-primary hover:text-primary/80 text-xs font-semibold',
        formResendCodeLink: 'text-primary hover:text-primary/80 text-[13px] font-semibold',
        otpCodeFieldInput:
          'h-14 rounded-2xl border-0 text-foreground text-2xl font-mono font-bold focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/25 transition-all',
        alternativeMethodsBlockButton:
          'h-12 rounded-2xl border-0 text-foreground text-sm font-medium transition-all',
        alert: 'rounded-2xl border-0 bg-destructive/15 text-foreground px-4 py-3 text-sm',
        alertText: 'text-foreground text-sm',
        formFieldErrorText: 'text-destructive text-xs font-medium mt-1',
        formFieldSuccessText: 'text-success text-xs font-medium mt-1',
        formFieldAction: 'text-primary hover:text-primary/80 text-xs font-semibold',
      },
    }
  }, [isDark])
}

export function ClerkAuthLoadingView({
  message = 'Loading Exco Portal',
  subtext = 'Connecting to fellowship authentication...',
}: {
  message?: string
  subtext?: string
}) {
  return (
    <div className="flex min-h-screen flex-1 items-center justify-center bg-background p-8 text-foreground">
      <LoadingState
        size="md"
        theme="auto"
        message={message}
        subtext={subtext}
      />
    </div>
  )
}

interface ClerkAuthShellProps {
  eyebrow?: string
  banner?: React.ReactNode
  children: React.ReactNode
  afterContent?: React.ReactNode
}

export function ClerkAuthShell({
  eyebrow = 'ECCF Exco Portal',
  banner,
  children,
  afterContent,
}: ClerkAuthShellProps) {
  return (
    <main
      id="main-content"
      className="relative flex min-h-screen flex-1 flex-col items-center justify-center overflow-x-clip bg-background px-4 py-12 text-foreground sm:px-6 sm:py-16"
    >
      <PwaPromptSuppressor />

      {/* Depth 1: Subtle celestial atmospheric glow — seamless continuation from loader */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div
          className="absolute left-1/2 top-[18%] h-[420px] w-[540px] -translate-x-1/2 -translate-y-1/2 rounded-full blur-3xl opacity-70 dark:opacity-100"
          style={{
            background:
              'radial-gradient(circle, rgba(0, 149, 255, 0.14) 0%, rgba(0, 149, 255, 0) 70%)',
          }}
        />
      </div>

      {/* Depth 3 & 4: Clean centered column directly on canvas — zero outer box borders */}
      <div
        data-clerk-canvas
        className="relative z-10 flex w-full max-w-[420px] flex-col items-center space-y-6 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300"
      >
        {/* Brand Emblem Anchor + /register-style Editorial Eyebrow */}
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="relative flex h-14 w-14 items-center justify-center">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-full bg-[#0095ff]/20 blur-xl dark:bg-[#0095ff]/25"
            />
            <div className="relative flex h-12 w-12 items-center justify-center rounded-full bg-white/90 p-1 shadow-sm dark:bg-white/[0.06] dark:shadow-[0_0_24px_rgba(0,149,255,0.22)]">
              <Image
                src="/logos/ECCF LOGO.png"
                alt="ECCF Emblem"
                width={40}
                height={40}
                className="h-full w-full object-contain"
                priority
              />
            </div>
          </div>

          <p className="font-mono text-[11px] font-bold uppercase tracking-[0.22em] text-primary">
            {eyebrow}
          </p>
        </div>

        {banner}

        {/* Borderless Clerk Component */}
        <div className="w-full">{children}</div>

        {afterContent}

        {/* Quiet Return Link */}
        <div className="pt-1 text-center">
          <Link
            href="/"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-4 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
          >
            <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
            <span>Return to main fellowship website</span>
          </Link>
        </div>
      </div>
    </main>
  )
}
