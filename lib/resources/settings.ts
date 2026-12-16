import 'server-only'

import { unstable_cache } from 'next/cache'
import { sanityCatalogClient } from '@/lib/sanity'
import { SITE_SETTINGS_QUERY } from '@/lib/queries'
import type { FooterSettings } from '@/components/layout/Footer'

async function loadFooterSettings(): Promise<FooterSettings | null> {
  try {
    const data = await sanityCatalogClient.fetch<Record<string, unknown> | null>(SITE_SETTINGS_QUERY)
    if (!data) return null
    return data as unknown as FooterSettings
  } catch (error) {
    console.error('[vault] Failed to fetch footer settings:', error)
    return null
  }
}

/**
 * Footer settings for the vault layout, cached under the same `resources`
 * tag so the layout stays static/ISR instead of becoming force-dynamic.
 */
export const getVaultFooterSettings = unstable_cache(loadFooterSettings, ['vault:footer:v1'], {
  revalidate: 3600,
  tags: ['resources'],
})
