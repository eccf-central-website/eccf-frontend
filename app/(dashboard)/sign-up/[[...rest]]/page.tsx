'use client'

import { Suspense } from 'react'
import { SignUp, ClerkLoaded, ClerkLoading, useAuth } from '@clerk/nextjs'
import {
  ClerkAuthLoadingView,
  ClerkAuthShell,
  useClerkAuthAppearance,
} from '@/components/dashboard/auth/ClerkAuthShell'

function ClerkSignUpCard() {
  const { isLoaded } = useAuth()
  const appearance = useClerkAuthAppearance()

  if (!isLoaded) {
    return (
      <ClerkAuthLoadingView
        message="Loading Account Setup"
        subtext="Preparing secure fellowship onboarding..."
      />
    )
  }

  return (
    <ClerkAuthShell eyebrow="ECCF Exco Onboarding">
      <SignUp
        routing="path"
        path="/sign-up"
        signInUrl="/login"
        afterSignUpUrl="/dashboard"
        appearance={appearance}
      />
    </ClerkAuthShell>
  )
}

export default function SignUpPage() {
  return (
    <>
      <ClerkLoading>
        <ClerkAuthLoadingView
          message="Loading Account Setup"
          subtext="Preparing secure fellowship onboarding..."
        />
      </ClerkLoading>
      <ClerkLoaded>
        <Suspense
          fallback={
            <ClerkAuthLoadingView
              message="Loading Account Setup"
              subtext="Preparing secure fellowship onboarding..."
            />
          }
        >
          <ClerkSignUpCard />
        </Suspense>
      </ClerkLoaded>
    </>
  )
}
