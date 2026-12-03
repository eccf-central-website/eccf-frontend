'use client'

import { useState, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { SignIn, ClerkLoaded, ClerkLoading, useAuth } from '@clerk/nextjs'
import { ChevronDown, Loader2 } from 'lucide-react'
import { activateRegisteredWorkerLogin } from '@/app/actions/worker-registration'
import {
  ClerkAuthLoadingView,
  ClerkAuthShell,
  useClerkAuthAppearance,
} from '@/components/dashboard/auth/ClerkAuthShell'

function ClerkLoginCard() {
  const { isLoaded } = useAuth()
  const searchParams = useSearchParams()
  const isApprovalPending = searchParams?.get('denied') === 'approval_pending'
  const appearance = useClerkAuthAppearance()

  const [showSyncHelper, setShowSyncHelper] = useState(false)
  const [activateEmail, setActivateEmail] = useState('')
  const [activateStatus, setActivateStatus] = useState<{
    ok?: boolean
    message?: string
    error?: string
  } | null>(null)
  const [activating, setActivating] = useState(false)

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault()
    setActivating(true)
    setActivateStatus(null)
    try {
      const result = await activateRegisteredWorkerLogin(activateEmail)
      setActivateStatus(result)
    } finally {
      setActivating(false)
    }
  }

  if (!isLoaded) {
    return <ClerkAuthLoadingView />
  }

  const approvalBanner = isApprovalPending ? (
    <div
      role="alert"
      className="w-full space-y-1.5 rounded-2xl bg-warning/15 px-5 py-4 text-center text-[13px] text-foreground"
    >
      <p className="font-semibold text-foreground">Executive Approval Required</p>
      <p className="leading-relaxed text-muted-foreground">
        Your sign-in succeeded, but this account does not have an approved executive appointment in
        fellowship records. If you were recently appointed, please ask the President or fellowship
        administrator to approve your position.
      </p>
    </div>
  ) : null

  const troubleshootingHelper = (
    <div className="w-full pt-1 text-center">
      <button
        type="button"
        aria-expanded={showSyncHelper}
        aria-controls="legacy-sync-panel"
        onClick={() => setShowSyncHelper((prev) => !prev)}
        className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-4 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
      >
        <span>Trouble accessing your account with Google?</span>
        <ChevronDown
          aria-hidden="true"
          className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${
            showSyncHelper ? 'rotate-180' : ''
          }`}
        />
      </button>

      {showSyncHelper && (
        <div
          id="legacy-sync-panel"
          className="mt-3 space-y-3 rounded-2xl bg-card p-5 text-left shadow-sm dark:bg-white/[0.04] dark:shadow-none"
        >
          <p className="text-center text-[13px] leading-relaxed text-muted-foreground">
            Enter your registered workforce email below to sync your login access.
          </p>
          <form onSubmit={handleActivate} className="space-y-3">
            <label htmlFor="sync-workforce-email" className="sr-only">
              Registered workforce email
            </label>
            <input
              id="sync-workforce-email"
              name="syncWorkforceEmail"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              value={activateEmail}
              onChange={(e) => setActivateEmail(e.target.value)}
              placeholder="Your registered email"
              className="h-12 w-full rounded-2xl border-0 bg-muted/60 px-4 text-base text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus-visible:ring-4 focus-visible:ring-primary/25 dark:bg-white/[0.07] dark:focus:bg-white/[0.11]"
              required
            />
            <button
              type="submit"
              disabled={activating}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl border-0 bg-secondary text-sm font-semibold text-secondary-foreground transition-colors hover:bg-secondary/80 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/25 disabled:opacity-50 dark:bg-white/[0.09] dark:text-foreground dark:hover:bg-white/[0.14]"
            >
              {activating ? (
                <>
                  <Loader2 aria-hidden="true" className="h-4 w-4 shrink-0 animate-spin" />
                  <span>Syncing...</span>
                </>
              ) : (
                <span>Sync Account Access</span>
              )}
            </button>
          </form>
          {activateStatus?.ok && (
            <p
              role="status"
              aria-live="polite"
              className="rounded-xl bg-success/15 px-3.5 py-2.5 text-center text-[13px] font-medium text-success"
            >
              {activateStatus.message}
            </p>
          )}
          {activateStatus && !activateStatus.ok && (
            <p
              role="alert"
              className="rounded-xl bg-destructive/15 px-3.5 py-2.5 text-center text-[13px] font-medium text-destructive"
            >
              {activateStatus.error}
            </p>
          )}
        </div>
      )}
    </div>
  )

  return (
    <ClerkAuthShell
      eyebrow="ECCF Exco Portal"
      banner={approvalBanner}
      afterContent={troubleshootingHelper}
    >
      <SignIn
        routing="path"
        path="/login"
        signUpUrl="/sign-up"
        afterSignInUrl="/dashboard"
        appearance={appearance}
      />
    </ClerkAuthShell>
  )
}

export default function LoginPage() {
  return (
    <>
      <ClerkLoading>
        <ClerkAuthLoadingView />
      </ClerkLoading>
      <ClerkLoaded>
        <Suspense fallback={<ClerkAuthLoadingView />}>
          <ClerkLoginCard />
        </Suspense>
      </ClerkLoaded>
    </>
  )
}
