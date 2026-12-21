'use client'

/**
 * Live countdown to LAUNCH_AT. Renders placeholders on the server and starts
 * ticking after hydration so the markup never mismatches.
 */

import { useEffect, useState } from 'react'

type CountdownUnit = 'days' | 'hours' | 'minutes' | 'seconds'

interface CountdownParts {
  days: number
  hours: number
  minutes: number
  seconds: number
  elapsed: boolean
}

const UNITS: Array<{ key: CountdownUnit; label: string }> = [
  { key: 'days', label: 'Days' },
  { key: 'hours', label: 'Hours' },
  { key: 'minutes', label: 'Minutes' },
  { key: 'seconds', label: 'Seconds' },
]

function partsUntil(targetMs: number): CountdownParts {
  const remaining = Math.max(0, targetMs - Date.now())
  return {
    days: Math.floor(remaining / 86_400_000),
    hours: Math.floor((remaining % 86_400_000) / 3_600_000),
    minutes: Math.floor((remaining % 3_600_000) / 60_000),
    seconds: Math.floor((remaining % 60_000) / 1000),
    elapsed: remaining === 0,
  }
}

interface LaunchCountdownProps {
  launchAtIso: string
  /** Pre-formatted launch moment (Africa/Lagos) for the summary line. */
  launchLabel?: string | null
}

export default function LaunchCountdown({ launchAtIso, launchLabel }: LaunchCountdownProps) {
  const targetMs = new Date(launchAtIso).getTime()
  const [parts, setParts] = useState<CountdownParts | null>(null)

  useEffect(() => {
    const tick = () => setParts(partsUntil(targetMs))
    tick()
    const timer = window.setInterval(tick, 1000)
    return () => window.clearInterval(timer)
  }, [targetMs])

  return (
    <div className="mt-9">
      <div
        role="timer"
        aria-live="off"
        aria-label="Time remaining until launch"
        className="grid grid-cols-4 gap-2.5 sm:gap-4"
      >
        {UNITS.map((unit) => (
          <div
            key={unit.key}
            className="rounded-2xl border border-white/10 bg-white/[0.05] px-2 py-4 text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] backdrop-blur-sm"
          >
            <span className="block font-mono text-2xl font-bold tabular-nums tracking-tight text-white sm:text-4xl">
              {parts ? String(parts[unit.key]).padStart(2, '0') : '--'}
            </span>
            <span className="mt-1.5 block text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-400">
              {unit.label}
            </span>
          </div>
        ))}
      </div>

      {launchLabel && (
        <p className="mt-5 text-sm text-slate-400">
          Launching{' '}
          <time dateTime={launchAtIso} className="font-medium text-slate-200">
            {launchLabel}
          </time>
        </p>
      )}

      {parts?.elapsed && (
        <p className="mt-3 text-sm font-medium text-emerald-300">
          Launch time reached. Refresh to enter the site.
        </p>
      )}
    </div>
  )
}
