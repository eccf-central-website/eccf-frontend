'use client'

import { useState, useEffect } from 'react'
import Image from 'next/image'

export const THEME_STORAGE_KEY = 'eccf_dashboard_theme'

export interface LoadingStateProps {
  /** When true, renders a centered full-viewport overlay. */
  fullscreen?: boolean
  /** Size variant of the spinner and emblem. */
  size?: 'sm' | 'md' | 'lg'
  /**
   * Theme palette: 'light', 'dark', or 'auto'.
   * When 'auto' (default), dynamically adapts to the user's dashboard theme
   * setting (stored in localStorage under 'eccf_dashboard_theme'), the active
   * <html> dark class, or the current route context.
   */
  theme?: 'light' | 'dark' | 'auto'
  /** Minimum milliseconds to display before allowing fade-out. */
  minDurationMs?: number
  /** Optional callback fired when the minimum display duration finishes. */
  onReady?: () => void
  /** Primary label message. Set to null or empty string to hide. */
  message?: string | null
  /** Optional secondary subtitle or caption. */
  subtext?: string | null
  /** Additional custom classes for wrapper container. */
  className?: string
}

function resolveThemeSetting(explicitTheme?: 'light' | 'dark' | 'auto'): 'light' | 'dark' {
  if (explicitTheme === 'light' || explicitTheme === 'dark') {
    return explicitTheme
  }
  if (typeof window !== 'undefined') {
    try {
      const stored = localStorage.getItem(THEME_STORAGE_KEY)
      if (stored === 'light' || stored === 'dark') return stored

      // If document element already has dark class, respect it
      if (document.documentElement.classList.contains('dark')) return 'dark'

      // Dashboard routes default to dark mode identity
      const pathname = window.location.pathname || ''
      if (
        pathname.startsWith('/dashboard') ||
        pathname.startsWith('/login') ||
        pathname.startsWith('/sign-up')
      ) {
        return 'dark'
      }
    } catch {
      // In restricted environments, fallback below
    }
  }
  return 'light'
}

export default function LoadingState({
  fullscreen = false,
  size = 'md',
  theme = 'auto',
  minDurationMs,
  onReady,
  message = 'Connecting to fellowship...',
  subtext,
  className = '',
}: LoadingStateProps) {
  const [visible, setVisible] = useState(true)
  const [fading, setFading] = useState(false)
  const [mounted, setMounted] = useState(false)
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(() =>
    resolveThemeSetting(theme)
  )

  // The theme can only be resolved in the browser. Render nothing on the
  // server and during hydration so the loader never paints one theme and then
  // snaps to the other.
  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    if (theme === 'light' || theme === 'dark') {
      setResolvedTheme(theme)
      return
    }

    const syncTheme = () => {
      setResolvedTheme(resolveThemeSetting('auto'))
    }

    syncTheme()

    // Sync across tabs/windows when user toggles dashboard theme
    window.addEventListener('storage', syncTheme)

    // Observe class attribute changes on <html> (e.g. ThemeToggle clicking)
    const observer = new MutationObserver(() => {
      syncTheme()
    })
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    })

    return () => {
      window.removeEventListener('storage', syncTheme)
      observer.disconnect()
    }
  }, [theme])

  useEffect(() => {
    if (!minDurationMs || minDurationMs <= 0) return

    const timer = setTimeout(() => {
      setFading(true)
      const hideTimer = setTimeout(() => {
        setVisible(false)
        onReady?.()
      }, 300) // fade duration
      return () => clearTimeout(hideTimer)
    }, minDurationMs)

    return () => clearTimeout(timer)
  }, [minDurationMs, onReady])

  if (!visible || !mounted) return null

  const isDark = resolvedTheme === 'dark'

  const sizeMap = {
    sm: { ring: 'h-12 w-12', logo: 20, fontSize: 'text-xs' },
    md: { ring: 'h-20 w-20', logo: 34, fontSize: 'text-sm' },
    lg: { ring: 'h-28 w-28', logo: 48, fontSize: 'text-base' },
  }[size]

  const content = (
    <div
      className={`relative z-10 flex flex-col items-center justify-center text-center select-none transition-opacity duration-300 ${
        fading ? 'opacity-0' : 'opacity-100'
      } ${className}`}
    >
      {/* Emblem: one spinner ring around the crest, nothing else. */}
      <div className="relative flex items-center justify-center">
        <div
          className={`animate-spin rounded-full border-2 motion-reduce:animate-none ${
            isDark
              ? 'border-white/15 border-t-sky-400'
              : 'border-slate-300 border-t-[#0077cc]'
          } ${sizeMap.ring}`}
          style={{ animationDuration: '1.1s' }}
          aria-hidden="true"
        />
        <div className="absolute flex items-center justify-center">
          <Image
            src="/logos/ECCF LOGO.png"
            alt=""
            width={sizeMap.logo}
            height={sizeMap.logo}
            className="object-contain"
            priority
          />
        </div>
      </div>

      {message && (
        <div className="mt-5 space-y-1">
          <p
            className={`font-sans font-semibold tracking-tight transition-colors duration-300 ${
              isDark ? 'text-white' : 'text-slate-900'
            } ${sizeMap.fontSize}`}
          >
            {message}
          </p>
          {subtext && (
            <p
              className={`mx-auto max-w-xs text-xs font-normal tracking-wide transition-colors duration-300 ${
                isDark ? 'text-slate-400' : 'text-slate-600'
              }`}
            >
              {subtext}
            </p>
          )}
        </div>
      )}
    </div>
  )

  if (fullscreen) {
    return (
      <div
        role="status"
        aria-live="polite"
        className={`fixed inset-0 z-50 flex items-center justify-center transition-opacity duration-300 ${
          fading ? 'pointer-events-none opacity-0' : 'opacity-100'
        } ${isDark ? 'bg-[#0a0e19] text-slate-100' : 'bg-[#fafaf9] text-slate-900'}`}
      >
        {content}
      </div>
    )
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex w-full items-center justify-center py-12 transition-opacity duration-300 ${
        fading ? 'opacity-0' : 'opacity-100'
      }`}
    >
      {content}
    </div>
  )
}
