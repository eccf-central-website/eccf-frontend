import 'server-only'

import { cache } from 'react'
import { sanityClient } from '@/lib/sanity'
import {
  FALLBACK_DEPARTMENT_OPTIONS,
  type DepartmentOption,
} from '@/lib/department-constants'

/**
 * Canonical list of university departments / programmes, read from Sanity
 * `department` documents.
 *
 * Adding, renaming, or reordering a department in Sanity immediately updates
 * the searchable picker on the worker registration form without a frontend
 * deployment. Inactive departments are excluded.
 *
 * Falls back to the seeded ESU Uzairue programme list when Sanity is
 * unreachable so the form never renders empty.
 */
export const getDepartmentOptions = cache(async (): Promise<DepartmentOption[]> => {
  try {
    const rows = await sanityClient.fetch<
      Array<{
        _id: string
        name: string
        code?: string
        faculty?: string
        order?: number
      }>
    >(
      `*[_type == "department" && defined(name) && name != "" && coalesce(isActive, true) == true]
        | order(coalesce(order, 999) asc, name asc) {
          "_id": _id,
          name,
          code,
          faculty,
          order
        }`
    )

    if (!rows || rows.length === 0) {
      return FALLBACK_DEPARTMENT_OPTIONS
    }

    const seen = new Set<string>()
    const options: DepartmentOption[] = []
    for (const row of rows) {
      const dedupeKey = row.name.trim().toLowerCase()
      if (!dedupeKey || seen.has(dedupeKey)) continue
      seen.add(dedupeKey)
      options.push({
        id: row._id,
        name: row.name.trim(),
        code: row.code,
        faculty: row.faculty,
        order: row.order,
      })
    }

    return options.length > 0 ? options : FALLBACK_DEPARTMENT_OPTIONS
  } catch (error) {
    console.error('[getDepartmentOptions] Sanity lookup failed; using fallback list:', error)
    return FALLBACK_DEPARTMENT_OPTIONS
  }
})
