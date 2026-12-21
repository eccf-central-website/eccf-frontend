/**
 * ComingSoon — the pre-launch screen rendered instead of the public site
 * while LAUNCH_AT is in the future (see lib/launch.ts and middleware.ts).
 *
 * Deliberately chrome-free: no Navbar, Footer, or launcher. The Exco
 * dashboard, auth, registration, and API routes remain reachable.
 */

import Image from 'next/image'
import { Sparkles } from 'lucide-react'
import LaunchCountdown from './LaunchCountdown'

interface ComingSoonProps {
  launchAtIso?: string | null
  /** Pre-formatted launch moment (Africa/Lagos). */
  launchLabel?: string | null
}

export default function ComingSoon({ launchAtIso, launchLabel }: ComingSoonProps) {
  return (
    <div className="relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-[#0d1117] px-6 py-20 text-white">
      {/* Ambient light */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(0,149,255,0.16),transparent_58%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-24 bottom-0 h-72 w-72 rounded-full bg-sky-500/10 blur-[120px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-16 top-10 h-72 w-72 rounded-full bg-emerald-400/10 blur-[130px]"
      />

      <div className="relative z-10 w-full max-w-xl text-center">
        <Image
          src="/logos/ECCF LOGO.png"
          alt="ECCF crest"
          width={56}
          height={56}
          className="mx-auto h-14 w-14 object-contain drop-shadow-[0_6px_18px_rgba(0,149,255,0.35)]"
          priority
        />

        <span className="mt-7 inline-flex items-center gap-2 rounded-full bg-white/[0.06] px-3.5 py-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-sky-300 ring-1 ring-white/10">
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          Launching soon
        </span>

        <h1 className="mt-5 font-serif text-3xl leading-[1.12] tracking-tight sm:text-5xl">
          Something good is coming.
        </h1>

        <p className="mx-auto mt-4 max-w-lg text-sm leading-relaxed text-slate-300 sm:text-base">
          The ECCF Family website is getting its final polish. We are preparing a fresh home for
          fellowship updates, sermons, resources, and more.
        </p>

        {launchAtIso ? (
          <LaunchCountdown launchAtIso={launchAtIso} launchLabel={launchLabel} />
        ) : (
          <p className="mt-8 inline-flex items-center rounded-full bg-white/[0.04] px-3.5 py-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-slate-300 ring-1 ring-white/10">
            Launch date to be announced
          </p>
        )}

        <p className="mt-10 font-mono text-[9.5px] uppercase tracking-[0.24em] text-slate-600">
          ESUI Christian Campus Fellowship
        </p>
      </div>
    </div>
  )
}
