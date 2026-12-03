import { redirect } from 'next/navigation'

/**
 * Self-serve Exco sign-up is disabled: executives are onboarded directly from
 * the backend worker/appointment pipeline. Redirect any visit to `/login`.
 */
export default function SignUpRedirectPage() {
  redirect('/login')
}
