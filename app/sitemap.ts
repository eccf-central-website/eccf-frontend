/**
 * XML sitemap — public site routes plus every generated Academic Vault page
 * (hub, faculties, departments and course pages) per SDD §13.2.
 */

import type { MetadataRoute } from 'next'
import { getVaultTree } from '@/lib/resources/catalog'
import { coursePath, departmentPath, facultyPath } from '@/lib/resources/taxonomy'

export const revalidate = 3600

function siteOrigin(): string {
  const candidate = (
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    'https://eccffamily.org'
  ).replace(/\/$/, '')
  return /^https?:\/\//i.test(candidate) && !/localhost|127\.0\.0\.1/i.test(candidate)
    ? candidate
    : 'https://eccffamily.org'
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = siteOrigin()
  const now = new Date()

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${origin}/`, lastModified: now, changeFrequency: 'weekly', priority: 1 },
    { url: `${origin}/about`, lastModified: now, changeFrequency: 'monthly', priority: 0.7 },
    { url: `${origin}/sermons`, lastModified: now, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${origin}/updates`, lastModified: now, changeFrequency: 'weekly', priority: 0.7 },
    { url: `${origin}/connect`, lastModified: now, changeFrequency: 'monthly', priority: 0.6 },
    { url: `${origin}/give`, lastModified: now, changeFrequency: 'monthly', priority: 0.6 },
    { url: `${origin}/register`, lastModified: now, changeFrequency: 'monthly', priority: 0.5 },
    { url: `${origin}/privacy`, lastModified: now, changeFrequency: 'yearly', priority: 0.2 },
    { url: `${origin}/terms`, lastModified: now, changeFrequency: 'yearly', priority: 0.2 },
    { url: `${origin}/resources`, lastModified: now, changeFrequency: 'daily', priority: 0.9 },
  ]

  try {
    const tree = await getVaultTree()
    const vaultRoutes: MetadataRoute.Sitemap = []
    for (const faculty of tree.faculties) {
      vaultRoutes.push({
        url: `${origin}${facultyPath(faculty.slug)}`,
        lastModified: now,
        changeFrequency: 'weekly',
        priority: 0.7,
      })
      for (const department of faculty.departments) {
        vaultRoutes.push({
          url: `${origin}${departmentPath(faculty.slug, department.slug)}`,
          lastModified: now,
          changeFrequency: 'weekly',
          priority: 0.7,
        })
        for (const course of department.courses) {
          vaultRoutes.push({
            url: `${origin}${coursePath(faculty.slug, department.slug, course.slug)}`,
            lastModified: now,
            changeFrequency: 'weekly',
            priority: 0.8,
          })
        }
      }
    }
    return [...staticRoutes, ...vaultRoutes]
  } catch (error) {
    console.error('[sitemap] Failed to build vault routes:', error)
    return staticRoutes
  }
}
