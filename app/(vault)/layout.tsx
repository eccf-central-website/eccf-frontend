/**
 * Academic Resources Vault Layout — its own route group (ADR-004).
 *
 * Deliberately NOT nested inside `(public)`, which forces force-dynamic and
 * queries Sanity on every request. This layout renders the public site
 * chrome (Navbar + Footer) while keeping the vault pages statically
 * generated / ISR, and omits the heavy public overlays (framer-motion
 * launcher, AI search modal, progress bar, scroll-to-top) to protect the
 * client bundle budget (SDD §11.7).
 */

import type { Metadata } from 'next'
import { Toaster } from 'sonner'
import Navbar from '@/components/layout/Navbar'
import Footer from '@/components/layout/Footer'
import { getVaultFooterSettings } from '@/lib/resources/settings'

export const revalidate = 3600

function vaultMetadataBase(): URL | undefined {
  const raw =
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    'https://eccffamily.org'
  const cleaned = /^https?:\/\//i.test(raw) && !/localhost|127\.0\.0\.1/i.test(raw)
    ? raw
    : 'https://eccffamily.org'
  try {
    return new URL(cleaned)
  } catch {
    return new URL('https://eccffamily.org')
  }
}

export const metadata: Metadata = {
  metadataBase: vaultMetadataBase(),
  title: {
    default: 'Academic Resources Vault — ECCF',
    template: '%s — ECCF Academic Vault',
  },
  description:
    'Past questions, marking schemes and course materials for every faculty, department and level at Edo State University, Uzairue. Free, public, sorted by session.',
  robots: { index: true, follow: true },
}

export default async function VaultLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const settings = await getVaultFooterSettings()
  return (
    <>
      <Navbar />
      {/* Offset the fixed navbar so page eyebrows/headings are never hidden under it. */}
      <main className="public-site flex w-full max-w-full flex-1 flex-col overflow-x-clip pt-16 sm:pt-20">
        {children}
      </main>
      <Footer settings={settings} />
      <Toaster position="top-center" richColors closeButton />
    </>
  )
}
